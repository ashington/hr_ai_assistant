"""The single gateway to the local model. Every feature calls LLM.generate()."""
import asyncio
import json
import logging
import re
import time
from typing import TypeVar

import ollama
from pydantic import BaseModel, ValidationError

from .config import Settings

log = logging.getLogger("hr.llm")
T = TypeVar("T", bound=BaseModel)


class LLMError(Exception):
    """The model was unreachable or kept returning invalid output."""


_THINK_BLOCK = re.compile(r"<think>.*?</think>", re.DOTALL)


def _extract_json(text: str) -> str:
    text = _THINK_BLOCK.sub("", text).strip()
    if text.startswith("```"):
        text = text.strip("`")
        text = text[text.find("{"):] if "{" in text else text
    start, end = text.find("{"), text.rfind("}")
    return text[start : end + 1] if start != -1 and end != -1 else text


class LLM:
    def __init__(self, settings: Settings):
        self.s = settings
        self.client = ollama.AsyncClient(host=settings.ollama_url, timeout=settings.llm_timeout_s)
        self.sem = asyncio.Semaphore(settings.llm_concurrency)
        self._think_supported = True

    async def _chat(self, messages: list[dict], schema: dict) -> str:
        kwargs = dict(
            model=self.s.model,
            messages=messages,
            format=schema,
            options={"temperature": self.s.temperature, "num_ctx": self.s.num_ctx},
            keep_alive=-1,
        )
        if self._think_supported:
            kwargs["think"] = self.s.think
        try:
            resp = await self.client.chat(**kwargs)
        except ollama.ResponseError as e:
            if "think" in str(e).lower() and self._think_supported:
                # e.g. gemma3: model has no thinking mode, retry without the flag
                self._think_supported = False
                kwargs.pop("think", None)
                resp = await self.client.chat(**kwargs)
            else:
                raise
        return resp.message.content or ""

    async def generate(self, system: str, prompt: str, schema: type[T], *, task: str = "llm") -> T:
        messages = [{"role": "system", "content": system}, {"role": "user", "content": prompt}]
        json_schema = schema.model_json_schema()
        last_err: Exception | None = None
        async with self.sem:
            for attempt in (1, 2):
                t0 = time.perf_counter()
                try:
                    raw = await self._chat(messages, json_schema)
                except Exception as e:  # noqa: BLE001 - connection errors, HTTP errors, timeouts
                    log.exception("%s: model call failed", task)
                    raise LLMError(f"Could not reach the AI model ({self.s.model}): {e}") from e
                log.info("%s attempt %d took %.1fs", task, attempt, time.perf_counter() - t0)
                try:
                    return schema.model_validate_json(_extract_json(raw))
                except (ValidationError, json.JSONDecodeError) as e:
                    last_err = e
                    log.warning("%s: invalid model output (attempt %d): %s", task, attempt, e)
                    messages += [
                        {"role": "assistant", "content": raw[:4000]},
                        {
                            "role": "user",
                            "content": "Your reply did not match the required JSON schema. "
                            f"Error: {str(e)[:800]}. Reply again with ONLY valid JSON.",
                        },
                    ]
        raise LLMError(f"The AI model returned invalid output twice. Try again. ({last_err})")

    async def health(self) -> dict:
        try:
            listed = await self.client.list()
            names = [m.model for m in listed.models]
            return {"ollama_up": True, "model_available": any(n == self.s.model or n.split(":")[0] == self.s.model for n in names)}
        except Exception as e:  # noqa: BLE001
            return {"ollama_up": False, "model_available": False, "error": str(e)[:200]}
