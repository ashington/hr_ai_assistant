"""The single gateway to the local model. Every feature calls LLM.generate()."""
import asyncio
import json
import logging
import re
import time
from typing import TypeVar

import ollama
from pydantic import BaseModel, ValidationError

from . import prompts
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
        self._model_id: str | None = None

    async def _chat(self, messages: list[dict], schema: dict, options: dict) -> str:
        kwargs = dict(
            model=self.s.model,
            messages=messages,
            format=schema,
            options={"temperature": self.s.temperature, "num_ctx": self.s.num_ctx, **options},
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

    async def generate(
        self, system: str, prompt: str, schema: type[T], *, task: str = "llm",
        temperature: float | None = None, seed: int | None = None,
    ) -> T:
        """Retries once, and only when the reply fails JSON parsing or schema validation.
        temperature/seed override the settings for this call (temperature 0 + fixed seed = repeatable)."""
        options = {k: v for k, v in (("temperature", temperature), ("seed", seed)) if v is not None}
        messages = [{"role": "system", "content": system}, {"role": "user", "content": prompt}]
        json_schema = schema.model_json_schema()
        async with self.sem:
            for attempt in (1, 2):
                t0 = time.perf_counter()
                try:
                    raw = await self._chat(messages, json_schema, options)
                except Exception as e:  # noqa: BLE001 - connection errors, HTTP errors, timeouts
                    log.exception("%s: model call failed", task)
                    raise LLMError("Could not reach the AI model. Check that Ollama is running on the host computer, then try again.") from e
                log.info("%s attempt %d took %.1fs", task, attempt, time.perf_counter() - t0)
                try:
                    return schema.model_validate_json(_extract_json(raw))
                except (ValidationError, json.JSONDecodeError) as e:
                    log.warning("%s: invalid model output (attempt %d): %s", task, attempt, e)
                    messages += [
                        {"role": "assistant", "content": raw[:4000]},
                        {"role": "user", "content": prompts.RETRY_INVALID_JSON.format(error=str(e)[:800])},
                    ]
        # The details are in the log above; the user gets a message they can act on.
        raise LLMError("The AI model returned invalid output twice. Try again in a moment.")

    async def model_id(self) -> str:
        """Model name plus the first 12 characters of its digest, e.g. "qwen3:14b@a1b2c3d4e5f6".
        A re-pulled tag gets a new digest, so the JD shows which build wrote it."""
        if self._model_id is None:
            try:
                listed = await self.client.list()
                digest = next((m.digest for m in listed.models if m.model == self.s.model), "") or ""
                self._model_id = f"{self.s.model}@{digest[:12]}" if digest else self.s.model
            except Exception:  # noqa: BLE001 - only a label; never fail a request over it
                return self.s.model
        return self._model_id

    async def health(self) -> dict:
        try:
            listed = await self.client.list()
            names = [m.model for m in listed.models]
            return {"ollama_up": True, "model_available": any(n == self.s.model or n.split(":")[0] == self.s.model for n in names)}
        except Exception as e:  # noqa: BLE001
            return {"ollama_up": False, "model_available": False, "error": str(e)[:200]}
