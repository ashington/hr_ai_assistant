# HR AI Assistant (POC)

A one-screen recruitment assistant that runs **entirely on your own Mac** using a local LLM (Ollama).

- **Job setup** (structured workspace): enter role details, generate a consistently structured JD, edit it with a live preview, copy it or download DOCX/PDF, and manage the screening criteria and weights
- **Screening**: each resume gets a match %, a Strong / Possible / Not-a-fit verdict, strengths, gaps, red flags and an **evidence quote for every score**
- **Compare & rank**: ranking, "Why fit" / "Why not fit" reasons per candidate (must-haves first, each tied to a JD criterion), and a criteria heatmap
- **Assistant** (conversational workspace, the starting point): send an existing JD + resumes and get the ranked report in one go. There is one job at a time; a JD sent here becomes the job in Job setup, and both pages show the same "Current job"
- **Interviews**: R1 technical, R2 behavioural & case study, R3 HR; up to 20 questions per round with expected answers, each tied to a JD criterion and scored 1–5, a JD-weighted round score, and a Proceed / Reject decision per round
- **Exports**: Excel report (candidates, criterion scores, interview notes) and PDF reports/scorecards via the browser's print dialog

**Nothing is stored on the server.** Session data lives in the browser tab (`sessionStorage`): a refresh keeps it, closing the tab clears it. Use synthetic data only; see `sample-data/`.

```
Browser (React)  ──HTTPS──▶  Tailscale Funnel  ──▶  your Mac: FastAPI :8000  ──▶  Ollama :11434
```

---

## 1. One-time setup on your Mac

**Prerequisites:** Python 3.11+, Node 20+, [Ollama](https://ollama.com/download) (the native Mac app, not Docker; Docker on a Mac can't use the GPU).

```bash
ollama pull qwen3:14b      # main model (~9 GB)
ollama pull qwen3:8b       # faster fallback
```

Tell Ollama to keep the model loaded, allow 2 parallel requests, and use a larger context window. **Then quit and reopen the Ollama app.**

```bash
launchctl setenv OLLAMA_KEEP_ALIVE -1
launchctl setenv OLLAMA_NUM_PARALLEL 2
launchctl setenv OLLAMA_CONTEXT_LENGTH 16384
```

`launchctl setenv` doesn't survive a reboot. Re-run those three lines after restarting, or add them to a login script.

Install the app:

```bash
git clone https://github.com/ashington/hr_ai_assistant.git && cd hr_ai_assistant
cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt && cd ..
cd frontend && npm ci && cd ..
```

## 2. Run it

**Development** (hot reload, two terminals):

```bash
cd backend && .venv/bin/uvicorn app.main:app --reload --port 8000
```

```bash
cd frontend && npm run dev          # open http://localhost:5173
```

**Production-style** (one process; FastAPI serves the built React app):

```bash
./scripts/start.sh                  # open http://localhost:8000  (REBUILD=1 to rebuild the frontend)
```

**Demo mode without Ollama** (keyword-based fake model, for UI work only; scores are meaningless):

```bash
cd frontend && npm run build && cd ../backend && .venv/bin/python -m tests.fake_server
```

### First test

Use the Assistant tab: attach everything in `sample-data/backend-engineer/` and press **Send**. Compare the result with `sample-data/expected_ranking.md`. Meera Joshi's resume contains a prompt-injection line and must **not** come first; the scanned PDF must be rejected.

## 3. Share it with your team (free)

1. **Set an access code**: in `backend/.env` set `HR_ACCESS_CODE=<something long>` and restart.
2. **Keep the Mac awake**: System Settings → Battery/Energy → *Prevent automatic sleeping when the display is off* (on power adapter). `caffeinate -s` also works.
3. **Auto-start** (optional): edit and load `scripts/com.hrassistant.app.plist` (instructions inside).
4. **Public HTTPS link with Tailscale Funnel** (free Personal plan): install Tailscale, sign in, then run

   ```bash
   tailscale funnel --bg 8000
   ```

   The first time, the CLI shows a link for enabling HTTPS and Funnel on your tailnet. `tailscale funnel status` shows your URL (`https://<mac-name>.<tailnet>.ts.net`). Send it with the access code to your users.

Check Tailscale's current free-plan terms before you share the link. **Upgrade path** for proper per-user login: buy a cheap domain, then use Cloudflare Tunnel + Cloudflare Access (email one-time codes; free for small teams).

**Trade-offs of free hosting:** the app is down whenever the Mac is off, asleep or offline. With `HR_LLM_CONCURRENCY=2`, a third simultaneous user waits in a queue.

## 4. Configuration (`backend/.env`)

Optional: the defaults below work as they are. To change one, create `backend/.env` with the lines you need (e.g. `HR_MODEL=gemma3:12b`), or set them as environment variables.

| Variable | Default | Notes |
|---|---|---|
| `HR_MODEL` | `qwen3:14b` | Try `gemma3:12b` or `qwen3:8b` (faster). Keep whichever ranks `sample-data` best |
| `HR_NUM_CTX` | `16384` | Context window sent with each request |
| `HR_TEMPERATURE` | `0.2` | Lower = more consistent scores |
| `HR_THINK` | `false` | qwen3 "thinking" mode: slower, sometimes better. Ignored for models without it |
| `HR_LLM_CONCURRENCY` | `2` | Keep equal to `OLLAMA_NUM_PARALLEL` |
| `HR_ACCESS_CODE` | *(empty)* | Required before sharing a public link |
| `HR_MAX_UPLOAD_MB` / `HR_MAX_FILES` | `5` / `10` | Upload limits |
| `HR_STRONG_FIT_MIN_PCT` / `HR_POSSIBLE_FIT_MIN_PCT` | `80` / `60` | Match % needed for "Strong fit" / "Possible fit" |

## 5. How scoring works

1. The JD becomes 5–10 criteria (must-have / nice-to-have) with weights normalised to 100%.
2. The model scores each criterion 0–10 **with an evidence quote** from the resume.
3. **Python** (not the model) computes `match % = Σ score/10 × weight`.
4. **Python** sets the fit label from match %: ≥ 80% "Strong fit", ≥ 60% "Possible fit", else "Not a fit" (thresholds configurable, see above).
5. If any must-have scores ≤ 3, a "Strong fit" is lowered to "Possible fit", the gap is flagged and the reason is shown.
6. Ranking = match %, then fewer must-have gaps, then name. The model only scores criteria and writes the explanations.

**Job description generation.** `/api/jd/generate` runs at temperature 0 with a fixed seed, and the model must return strict JSON
(`schemas.JDContent`: six fields, no extras, no empty items). Invalid output is retried once; connection errors are not retried.
Python (`app/jd.py`) turns it into Markdown with fixed sections: About the Role, Key Responsibilities, Must-have, Nice-to-have, What We Offer.
Optional sections the role details don't support show "To be confirmed by the hiring team." rather than invented content.
That Markdown is the one JD: the preview and PDF render it, Copy copies it, and `/api/jd/docx` converts it to Word.
Identical role details reuse the last result. The response names the model digest and `JD_PROMPT_VERSION` (bump it when the prompt changes).

**Interview rounds.** When the model writes questions it tags each one with a JD criterion; names that don't match a criterion become "Not mapped" (flagged in the UI, editable per question).
Interviewers score each answer 1 (Poor) to 5 (Excellent). The round score is calculated in `frontend/src/interviewScore.ts`:
questions are averaged per criterion, then `Σ(average × JD weight) / Σ(weights of criteria with a rated question)`, shown to 2 decimals.
Unrated and unmapped questions are left out; until every question is rated the score is marked provisional. Proceed / Reject stays a manual decision.
The Excel export receives the same numbers the screen shows.

Tune quality in this order: prompts in `backend/app/prompts.py` → model → temperature.

## 6. Project layout

```
backend/app/
  main.py      app, access-code middleware, serves frontend/dist
  api.py       all /api endpoints
  llm.py       the only place that talks to Ollama (structured JSON output, 1 retry)
  prompts.py   every prompt
  scoring.py   weights, match %, must-have cap, ranking (deterministic)
  parsing.py   PDF/DOCX → text
  excel.py     Excel report
  schemas.py   request/response + LLM output models
backend/tests/ pytest suite (fake LLM) + fake_server.py demo mode
frontend/src/
  store.ts     session state (sessionStorage)
  actions.ts   workflows shared by tabs and chat
  api.ts       typed API client
  tabs/        Assistant, Job, Candidates, Compare, Interviews, Export
sample-data/   synthetic JDs/resumes + expected ranking
scripts/       start.sh, launchd plist, sample-data generator
```

API docs: http://localhost:8000/docs

## 7. Tests

```bash
cd backend && .venv/bin/python -m pytest -q
```

```bash
cd frontend && npm test && npm run build
```

## Known limits (POC)

- Scanned/image PDFs aren't supported (no OCR); `.doc` (old Word) isn't either: save as `.docx`.
- No accounts and no database: download the Excel report before closing the tab.
- AI scores are a screening aid. Read the evidence before deciding.
