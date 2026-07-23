# Saksham — Agents Guide

## Non-negotiable: Hybrid translation approach

Never translate educational content 1:1. Keep **all technical terms, keywords, formulas, names, and important English words in English**. Immediately after each English term, explain it in simple regional language. This preserves meaning and builds bilingual fluency. See prompts in `src/saksham/prompts/` (`saksham_translate.txt`, `doubt_agent.txt`, `study_material.txt`) for the exact style.

## Tech stack

| Layer | Tech |
|---|---|
| Backend | Python 3.11, FastAPI, `uv` |
| Frontend | React 18, TypeScript, Vite |
| LLM | Gemma 4 (Google AI Studio primary, NVIDIA fallback, LiteRT-LM local) |
| Vector DB | Qdrant Edge (embedded, no server) |
| Embeddings | `google/embeddinggemma-300m` (768d), fallback `all-MiniLM-L6-v2` |
| ASR | faster-whisper (`small` default) |
| TTS | edge-tts (free Microsoft neural voices) |

Supported languages: Hindi (`hi`), Telugu (`te`), Bengali (`bn`), English (`en`).

## Project structure

```
src/saksham/          # Python package (installed via `uv pip install -e .`)
  main.py             # FastAPI app entrypoint
  config.py           # pydantic-settings (loads .env)
  agents/doubt_agent.py  # RAG doubt solver (agentic tool-use loop + direct)
  audio/              # ASR (faster-whisper) + TTS (edge-tts)
  models/llm_client.py   # RotatingLLMClient: Google → NVIDIA → local LiteRT
  models/embedding_model.py
  pipelines/          # video_pipeline.py, study_material.py, progress.py
  prompts/            # Text files used as LLM system prompts
  rag/                # qdrant_store.py (singleton), document_ingest.py
  utils/text.py       # clean_reasoning_tokens, strip_markdown, etc.
frontend/             # Vite React app (deployed to Cloudflare Pages)
tests/                # pytest tests
deploy/               # systemd unit, Caddyfile, VPS bootstrap script
```

## Git workflow

Commit each and every change individually — one commit per logical unit of work. Never batch unrelated changes. Use conventional commit prefixes: `feat:`, `fix:`, `style:`, `refactor:`, `docs:`, `test:`. Keep messages short and descriptive.

```bash
git status                           # review what changed
git diff                             # inspect before staging
git add <file>                       # stage only intended files
git commit -m "feat: short description"
```

Do not `--amend`, force-push, or skip hooks. Before committing, verify with `git diff --cached` that nothing unintended is staged.

## Setup & commands

```bash
uv venv --python=3.11 && source .venv/bin/activate
uv pip install -e ".[dev]"         # includes pytest, ruff, mypy
cp .env.example .env               # fill in API keys
uvicorn saksham.main:app --reload --host 0.0.0.0 --port 8000

cd frontend && npm install && npm run dev   # Vite at :5173
```

## Tests

```bash
uv run pytest                    # all tests
uv run pytest tests/test_basic.py -v
```

Tests use `TestClient(app)` with no external dependencies. RAG tests (`test_rag.py`) test chunking and query variants in isolation — no server needed.

## Lint & typecheck

```bash
uv run ruff check .              # select: E, F, I, N, W, UP; line-length=100
uv run mypy src/saksham/         # strict=false; warn_return_any, warn_unused_ignores
```

Order: `ruff check .` → `mypy src/saksham/` → `uv run pytest`

## Key architecture notes

- **Singleton vector store**: `QdrantEdgeStore` is a singleton (`_instance`); call `get_store()` to get it. Data persists on disk at `qdrant_edge_data/`.
- **LLM rotation**: `RotatingLLMClient` tries Google AI Studio → NVIDIA → local LiteRT-LM. Providers have cooldowns on failure (15s normal, 60s timeout). The rotation index advances per call under a lock but generation runs outside it so concurrent segments race freely.
- **Video pipeline** (`video_pipeline.py`): Translates ASR segments concurrently (semaphore of 4–6). TTS clips are generated per-segment, dynamically sped up to fit the source timeline (tempo 0.85×–1.35×). Requires `ffmpeg` and `ffprobe` on `$PATH`.
- **RAG hybrid search** (dense + BM25 + RRF): Applies compound-term query variants (e.g. "self attention" → "self-attention") and an evidence boost for exact keyword presence. Stops early on reference/author blocks.

## Deployment

- **Backend**: Azure B2s VM, systemd (`deploy/saksham.service`), Caddy reverse proxy (`deploy/Caddyfile`). Bootstrap with `deploy/setup-azure-vps.sh`.
- **Frontend**: Cloudflare Pages. Build: `cd frontend && npm ci && npm run build && wrangler pages deploy dist --project-name=saksham-frontend`
- No CI workflows in this repo.

## Imports

Package is `saksham`, not `src.saksham`. setuptools finds packages under `src/` via `[tool.setuptools.packages.find] where = ["src"]`.

## gotchas

- `settings.qdrant_edge_dir` defaults to repo root `qdrant_edge_data/`, which is gitignored. It is created on first access.
- The local LiteRT-LM server runs on `:8001` (separate from the API on `:8000`). The backend probes `/models` with a 30s health cache.
- `clean_reasoning_tokens()` strips `<thought>`, `<though>`, `<think>`, `<analysis>` tags that Gemma 4 sometimes emits.
- No codegen, migrations, or build step for the Python backend — it's pure Python.
