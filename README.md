# Saksham 🎓

**Enabling rural India's education stack with Gemma 4 voice-to-voice translation.**

Saksham helps rural students understand English educational content by translating it into **Hindi, Telugu, Bengali, and Tamil** while keeping technical keywords in English — preserving meaning and building bilingual fluency.

---

## Table of Contents

1. [Problem & Solution](#problem--solution)
2. [Features](#features)
3. [Why Gemma 4?](#why-gemma-4)
4. [On-Device Deployment: Gemma 2B/4B for Offline Use](#on-device-deployment-gemma-2b4b-for-offline-use)
5. [System Architecture](#system-architecture)
6. [Pipelines in Detail](#pipelines-in-detail)
   - [Voice-to-Voice Video Dubbing](#voice-to-voice-video-dubbing)
   - [Agentic RAG Doubt Solver](#agentic-rag-doubt-solver)
   - [PDF → Structured Study Material](#pdf--structured-study-material)
7. [Fine-Tuning Strategy](#fine-tuning-strategy)
8. [Tech Stack](#tech-stack)
9. [Local Setup](#local-setup)
10. [Deployment](#deployment)
    - [Render / Railway Free Tier](#render--railway-free-tier)
    - [Azure VM](#azure-vm)
11. [Roadblocks Faced & How We Solved Them](#roadblocks-faced--how-we-solved-them)
12. [API Endpoints](#api-endpoints)
13. [License](#license)

---

## Problem & Solution

Millions of Indian students study in regional-language schools but only have access to high-quality educational content in English. Pure machine translation often:

- Loses technical accuracy (e.g. "self attention" becomes something nonsensical)
- Removes English keywords that are essential for exams and higher education
- Sounds robotic and disengaging

**Saksham's hybrid translation approach** keeps all technical terms, names, formulas, and important English words in English, immediately followed by a simple regional-language explanation. This builds **bilingual fluency** rather than replacing English.

---

## Features

| Feature | What it does |
|---|---|
| **Voice-to-Voice Video Translation** | Upload an English video; get a dubbed regional-language video with subtitles |
| **Agentic RAG Doubt Solver** | Ask a question by voice or text; get an answer grounded in uploaded PDFs |
| **PDF → Structured Study Material** | Convert English PDF pages into translated, overlay-style study PDFs |
| **Multilingual UI** | Interface available in English, Hindi, Bengali, and Tamil |
| **Cloud + Local LLM** | Gemma 4 served from Google AI Studio / OpenRouter, with optional local LiteRT-LM |

---

## Why Gemma 4?

We chose **Gemma 4** (Google's latest open-weight multimodal model family) as the core LLM for several reasons:

1. **Strong Indic language support**  
   Gemma 4 handles Hindi, Telugu, Bengali, and Tamil far better than earlier open models, producing natural-sounding regional explanations.

2. **Multiple sizes for flexible deployment**
   - **E2B (~2B)** — runs on laptop CPUs and budget Android phones
   - **E4B (~4B)** — runs smoothly on-device with LiteRT-LM
   - **31B** — powerful reasoning for cloud API use

3. **Easy to fine-tune**  
   LoRA/QLoRA adapters train on consumer 24GB VRAM. Adapter files are only ~50–200MB, so a school can keep a lightweight, domain-specific model without retraining the full weights.

4. **Open weights + permissive license**  
   Gemma 4 can be downloaded, fine-tuned, and deployed locally — critical for regions with unreliable internet or strict data-privacy requirements.

5. **Excellent instruction following**  
   Gemma 4 follows the "hybrid translation" system prompt reliably, preserving English technical terms while explaining them in the regional language.

---

## On-Device Deployment: Gemma 2B/4B for Offline Use

Saksham is built for rural India, where internet connectivity is often unreliable, expensive, or unavailable entirely. While the cloud-hosted **Gemma 4 31B** model gives the highest accuracy, the smaller **Gemma 4 E2B (~2B)** and **E4B (~4B)** variants can run directly on student devices, enabling a fully offline mode.

### Why On-Device Inference Matters

- **No internet required**: Once the model is downloaded, every core feature — doubt solving, PDF study-material translation, and even segment-by-segment video translation — can work without any network connection.
- **Low-cost hardware**: A 4–6 GB Android phone or an entry-level Raspberry Pi 4/5 is enough to run the E2B model comfortably, and the E4B model fits on phones with 6–8 GB RAM.
- **Data privacy**: Student questions and uploaded PDFs never leave the device, which is critical for schools with strict data policies or sensitive exam material.
- **Consistent access**: Offline inference removes dependency on cloud API uptime, quota limits, and regional blocking issues.

### Device Compatibility

| Device | Suitable Model | Approximate RAM | Notes |
|---|---|---|---|
| Raspberry Pi 4/5 (4 GB) | Gemma 4 E2B | 2.5–3.5 GB | Works with quantized weights; slower but usable for text doubts |
| Mid-range Android phone (4–6 GB RAM) | Gemma 4 E2B | 2.5–3.5 GB | Best for voice-to-text doubts and short translations |
| Mid-range phone / budget laptop (6–8 GB RAM) | Gemma 4 E4B | 4–5 GB | Good balance of speed and quality for PDFs and study material |
| Higher-end phone / laptop (8 GB+) | Gemma 4 E4B | 5–7 GB | Smoother multi-turn doubt solving and longer context |

### Why Gemma 2B/4B Is Ideal for Saksham

Gemma 4's **high intelligence per parameter** makes the small variants surprisingly capable for bilingual hybrid translation. In rural India, where devices are constrained and every megabyte of RAM and every watt of battery matters, this density is essential. The E2B and E4B models reliably preserve English technical terms — like `self attention` (attention अपना आप), `photosynthesis` (prakaash-saṃsleṣaṇ), and `Pythagoras theorem` (Pythagoras theorem) — while adding simple regional-language explanations. That combination of high intelligence per parameter and low resource footprint is what makes offline, bilingual education at the edge practical.

### Deployment via LiteRT-LM

We use **LiteRT-LM** to serve Gemma 4 E2B/E4B locally. The backend's `RotatingLLMClient` can automatically fall back to the local endpoint when cloud providers are unreachable or when `USE_LOCAL_LITERT=true` is set.

- Download the `.litertlm` checkpoint for the desired size.
- Serve it with `litert-lm` on `localhost:8001`.
- The FastAPI backend probes `/models` with a health cache and treats the local model as a first-class provider.

### Trade-offs vs. Cloud 31B

| Factor | Local E2B/E4B | Cloud Gemma 4 31B |
|---|---|---|
| **Accuracy** | Good for short answers and simple translations | Best for complex reasoning, long context, and nuanced citations |
| **Latency** | Depends on device; slower on phones | Fast, GPU-backed |
| **Cost** | Zero ongoing cost; one-time download | Pay-per-use API |
| **Offline** | Yes | No |
| **Context length** | Shorter effective context | Longer context window |

### Local Embeddings

Embedding models also run offline. We use **google/embeddinggemma-300m** as the first choice, and **all-MiniLM-L6-v2** as a robust fallback. Both are lightweight enough to run on the same low-resource devices, so the RAG doubt solver can retrieve relevant textbook chunks without any network call.

### Recommended Setup

For a school with no internet, start with the E2B model on an old Android phone or Raspberry Pi. It handles short doubts and simple study-material translation. Add a 6–8 GB phone running E4B for the best offline experience across all three features. Keep the cloud 31B endpoint as a fallback for complex, high-stakes questions.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Frontend["Frontend (Cloudflare Pages)"]
        UI[React + Vite + TypeScript]
    end

    subgraph Backend["Backend (FastAPI)"]
        API[FastAPI Router]
        ASR[Azure Speech-to-Text]
        TTS[edge-tts]
        EMB[Azure OpenAI Embeddings]
        RAG[Qdrant Edge Hybrid Search]
        LLM[Rotating LLM Client<br/>Gemma 4 via Google AI Studio / OpenRouter / LiteRT-LM]
        PDF[PyMuPDF PDF Engine]
    end

    subgraph Cloud["Cloud AI Services"]
        AZURE_SPEECH[Azure Speech]
        AZURE_OPENAI[Azure OpenAI Embeddings]
        GEMMA[Google AI Studio Gemma 4]
        OPENROUTER[OpenRouter Gemma 4]
    end

    UI -->|HTTP / multipart| API
    API --> ASR
    API --> TTS
    API --> EMB
    API --> RAG
    API --> LLM
    API --> PDF

    ASR --> AZURE_SPEECH
    EMB --> AZURE_OPENAI
    LLM --> GEMMA
    LLM --> OPENROUTER
```

---

## Pipelines in Detail

### Voice-to-Voice Video Dubbing

```mermaid
flowchart LR
    A[YouTube URL or Uploaded Video] --> B[Download / Validate]
    B --> C[Extract Audio with ffmpeg]
    C --> D[Azure Speech-to-Text]
    D --> E[Timed Transcript Segments]
    E --> F[Translate Each Segment with Gemma 4]
    F --> G[Generate TTS Clips with edge-tts]
    G --> H[Adjust Clip Tempo to Fit Timeline]
    H --> I[Merge Audio + Video with ffmpeg]
    I --> J[Dubbed Video + SRT Subtitles]
```

**How it works**

1. **Source** — Accepts either a YouTube URL or an uploaded video file.
2. **Audio extraction** — ffmpeg extracts a mono MP3 audio track.
3. **Speech recognition** — Azure Speech-to-Text returns timestamped transcript segments.
4. **Translation** — Each segment is translated independently by Gemma 4 using the hybrid style, so the dubbed speech can follow the original timeline.
5. **TTS** — edge-tts generates regional-language speech clips with Microsoft neural voices.
6. **Timeline fitting** — Long translations are sped up (tempo 0.85×–1.35×) so each clip fits its original time slot.
7. **Final merge** — ffmpeg mixes all clips onto a silent track and overlays them on the original video.

> **Deployment note:** Video dubbing is disabled on Render/Railway free tier because it requires more than 0.1 vCPU. The code remains in the repository and can be enabled on larger hosts by setting `DISABLE_VIDEO_PROCESSING=false`.

---

### Agentic RAG Doubt Solver

```mermaid
flowchart TD
    A[Student Question<br/>Text or Voice] --> B{Input Mode}
    B -->|Voice| C[Azure Speech-to-Text]
    B -->|Text| D[Raw Text]
    C --> E[Question Text]
    D --> E
    E --> F[Hybrid Search over Knowledge Base]
    F --> G[Dense Search<br/>Azure OpenAI Embeddings]
    F --> H[BM25 Sparse Search]
    F --> I[RRF Fusion + Evidence Boost]
    I --> J[Retrieved Context Chunks]
    J --> K{Agentic Mode?}
    K -->|Yes| L[LLM Decides Search / Answer Tools]
    L -->|Needs more context| F
    L -->|Ready| M[Gemma 4 Generates Answer]
    K -->|No| M
    M --> N[Clean Reasoning Tokens]
    N --> O[Return Answer + Sources]
```

**How it works**

1. **Input** — Accepts text or voice. Voice is transcribed with Azure Speech-to-Text.
2. **Retrieval** — The question is embedded with Azure OpenAI embeddings and also run through BM25 lexical search.
3. **Fusion** — Dense and sparse results are combined with Reciprocal Rank Fusion (RRF), plus an evidence boost for chunks containing exact query terms.
4. **Generation** — Gemma 4 receives the retrieved context and the question, then answers in the regional language while citing sources like `[Source 1]`.
5. **Agentic mode** — Optionally, the LLM can call `hybrid_search` again with a refined query before producing the final answer.

---

### PDF → Structured Study Material

```mermaid
flowchart LR
    A[Upload English PDF] --> B[Render Pages to Images with PyMuPDF]
    B --> C[Extract Text Blocks]
    C --> D[Translate Each Block with Gemma 4]
    D --> E[Overlay Translated Text on Original Image]
    E --> F[Use Noto Fonts for Indic Scripts]
    F --> G[Save Hybrid PDF]
```

**How it works**

1. Each page is rasterized to an image at 200 DPI.
2. Text blocks are extracted and translated by Gemma 4.
3. Original text blocks are whitened out and replaced with translated text.
4. Noto regional fonts are used so Hindi, Telugu, Bengali, and Tamil render correctly.
5. The output is a new PDF that preserves original diagrams and formulas while replacing explanatory text.

> **Resource cap:** Only the first 2 pages are processed by default on low-resource hosts.

---

## Fine-Tuning Strategy

Saksham is designed to be fine-tuned per subject or board (e.g. NCERT, CBSE, State Board) using **LoRA / QLoRA adapters** on Gemma 4. The adapter files are small (~50–200MB) and can be swapped at runtime.

### Video Translation

| Aspect | Detail |
|---|---|
| **Goal** | Adapt translation style, voice, and pacing to educational lecture transcripts |
| **Technique** | LoRA rank-16 to rank-64 on attention layers; QLoRA 4-bit for 31B on RTX 4090 |
| **Datasets** | 5K–20K aligned transcript-translation pairs; subject-specific vocabulary lists |
| **Cost** | LoRA on 31B: ₹4,000–10,000 on A100 spot; QLoRA on E4B: ₹1,200–2,500 |

### Doubt Solving

| Aspect | Detail |
|---|---|
| **Goal** | Improve factual recall, citation style, and hybrid explanation quality for a specific textbook |
| **Deployment** | Small adapter on E4B/E2B for on-device use; large adapter on 31B for cloud accuracy |
| **Technique** | QLoRA rank-32 (E4B), rank-16 (E2B), LoRA rank-64 (31B) |
| **Datasets** | 5K–15K textbook Q&A pairs with source citations |
| **Cost** | QLoRA on E4B: ₹1,500–3,500; LoRA on 31B: ₹4,000–10,000 |

### Study Material

| Aspect | Detail |
|---|---|
| **Goal** | Adapt translation and formatting to textbook layout and terminology |
| **Technique** | LoRA rank-32 on translation/formatting heads; QLoRA on E4B for on-device deployment |
| **Datasets** | 5K–15K English → regional-language section pairs |
| **Cost** | LoRA on 31B: ₹4,000–8,500; QLoRA on E4B: ₹1,200–2,500 |

### Embedding Model Fine-Tuning

For the doubt solver, the embedding model can also be fine-tuned on domain-specific text so that hybrid search retrieves the exact textbook paragraphs that answer a student's question. This is typically done with contrastive learning on (question, relevant paragraph) pairs.

---

## Why We Didn't Fine-Tune (Yet)

The current system uses the **base Gemma 4 instruction-tuned model** out of the box. We did not fine-tune it for three practical reasons:

### 1. No curated domain dataset yet

Fine-tuning requires thousands of high-quality, aligned examples:
- English lecture transcript → regional-language transcript pairs (for video)
- Textbook question → cited regional-language answer pairs (for doubt)
- English textbook section → formatted regional-language section pairs (for study PDF)

Collecting, cleaning, and verifying these datasets for NCERT/CBSE/State Board content is a separate project that needs subject-matter experts and bilingual reviewers.

### 2. GPU cost and infrastructure

Even efficient QLoRA fine-tuning of the 31B model needs a 24GB GPU for several hours:
- A100 spot instance: ₹4,000–10,000 per run
- RTX 4090 locally: feasible but requires hardware access
- E2B/E4B QLoRA: cheaper, but the adapter must be evaluated carefully because smaller models lose nuance faster

For a first deployment, we prioritized getting a working end-to-end pipeline rather than training custom adapters.

### 3. Base Gemma 4 is already strong for zero-shot hybrid translation

Gemma 4 follows the "keep English technical terms + explain in regional language" system prompt reliably without any task-specific training. This gives good results immediately and lets us validate the product before investing in fine-tuning.

---

## How to Achieve Better Results

Here is a practical roadmap to improve quality without requiring massive resources.

### Short-term improvements (no fine-tuning)

| Technique | Effort | Impact |
|---|---|---|
| **Prompt engineering** | Hours | Medium — refine the system prompt, add few-shot examples, enforce citation format |
| **Better retrieval** | Days | Medium — chunk smaller, add metadata (chapter, page), re-rank with cross-encoder |
| **Hybrid answer post-processing** | Days | Medium — detect and fix hallucinated formulas, re-ask LLM if citation is missing |
| **Voice-specific prompts** | Hours | Low-Medium — shorter sentences, simpler words for TTS |
| **PDF layout analysis** | Days | Medium — use PyMuPDF layout flags to preserve headings, lists, and tables |

### Medium-term improvements (lightweight adaptation)

| Technique | Effort | Cost | Impact |
|---|---|---|---|
| **Few-shot examples in prompt** | Collect 20–50 examples | Free | Medium — stabilizes output format and domain style |
| **LoRA adapter on E4B (4B)** | 1–2 hours on RTX 4090 | ₹1,200–3,500 | High for on-device use — adapts terminology, tone, and citation style |
| **Embedding model fine-tuning** | 1–2 hours on GPU | ₹1,000–2,500 | High for retrieval — teaches the model what paragraphs answer typical student questions |
| **Domain glossary injection** | Build a JSON glossary | Free | Medium — force the model to use board-approved translations for key terms |

### Long-term improvements (full fine-tuning)

| Technique | Effort | Cost | Impact |
|---|---|---|---|
| **LoRA on Gemma 4 31B** | 2–4 hours on A100 | ₹4,000–10,000 | Very high for cloud quality — best reasoning and citation behavior |
| **Curated subject datasets** | Weeks of expert work | Free if volunteer | Very high — the single biggest quality lever |
| **Multi-task adapter** | Combine video + doubt + study tasks | ₹2,000–6,000 | High — one adapter handles all three features consistently |
| **Evaluation benchmark** | Build test set + automatic scoring | Days | Critical — prevents regressions when changing models or prompts |

### Recommended first step

1. Collect **50–100 real examples** per feature (video transcript, doubt Q&A, PDF section)
2. Run them through the current system and identify failure patterns
3. Fix the top 30% with prompt engineering and better retrieval
4. Only then start LoRA fine-tuning on the smallest model (E4B QLoRA) for the feature that fails most

This measured approach gives you measurable gains before spending GPU money.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Python 3.11, FastAPI, uv |
| Frontend | React 18, TypeScript, Vite, Cloudflare Pages |
| Core LLM | Gemma 4 (Google AI Studio / OpenRouter / local LiteRT-LM) |
| Local LLM | LiteRT-LM with Gemma 4 E2B/E4B |
| ASR | Azure Speech-to-Text |
| Embeddings | Azure OpenAI `text-embedding-3-small` (primary), `all-MiniLM-L6-v2` (fallback) |
| Vector DB | Qdrant Edge |
| Hybrid Search | Dense + BM25 + RRF |
| TTS | edge-tts (Microsoft neural voices) |
| PDF | PyMuPDF |
| Video | ffmpeg, ffprobe |
| Deployment | Render / Railway free tier, or Azure VM + Caddy + systemd |

---

## Local Setup

### 1. Clone and setup

```bash
git clone https://github.com/YOUR_USERNAME/saksham.git
cd saksham
uv venv --python=3.11
source .venv/bin/activate
uv pip install -e ".[dev]"
```

For local embedding fallback and optional local LiteRT-LM:

```bash
uv pip install -e ".[local]"
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env` with at least:

```env
GOOGLE_AI_STUDIO_API_KEY=your_key
AZURE_SPEECH_KEY=your_key
AZURE_SPEECH_REGION=southeastasia
AZURE_OPENAI_API_KEY=your_key
AZURE_OPENAI_ENDPOINT=https://your-resource.openai.azure.com/
AZURE_OPENAI_EMBEDDING_DEPLOYMENT=text-embedding-3-small
```

### 3. Run backend locally

```bash
uvicorn saksham.main:app --reload --host 0.0.0.0 --port 8000
```

### 4. Run frontend locally

```bash
cd frontend
npm install
npm run dev
```

Vite serves the app at `http://localhost:5173`. It talks to the backend at `http://localhost:8000` by default; override with `VITE_API_BASE`.

### 5. On-device inference (optional)

```bash
python scripts/download_models.py --model gemma-4-e2b
litert-lm serve \
  --from-huggingface-repo=litert-community/gemma-4-E2B-it-litert-lm \
  gemma-4-E2B-it.litertlm \
  --host=localhost --port=8001
```

Set `USE_LOCAL_LITERT=true` in `.env`.

---

## Deployment

### Render / Railway Free Tier

This is the recommended low-cost deployment. The backend uses Azure-managed ASR and embeddings so it fits in ~512 MB RAM + 0.1 vCPU.

#### 1. Create Azure resources

- **Azure Speech** — region `southeastasia` (or any supported region), Free F0 tier
- **Azure OpenAI** — deploy `text-embedding-3-small`

#### 2. Set environment variables on Render

```env
CORS_ORIGINS=https://saksham-india.pages.dev
GOOGLE_AI_STUDIO_API_KEY=your_key
GOOGLE_AI_STUDIO_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/

AZURE_SPEECH_KEY=your_key
AZURE_SPEECH_REGION=southeastasia

AZURE_OPENAI_API_KEY=your_key
AZURE_OPENAI_ENDPOINT=https://your-resource.openai.azure.com/
AZURE_OPENAI_EMBEDDING_DEPLOYMENT=text-embedding-3-small
AZURE_OPENAI_API_VERSION=2023-05-15

EMBEDDING_MODEL=azure-openai
VECTOR_SIZE=1536
USE_LOCAL_LITERT=false
DISABLE_VIDEO_PROCESSING=true
```

#### 3. Deploy backend

1. In Render dashboard → **New +** → **Web Service**
2. Connect your GitHub repo
3. Render auto-detects `Dockerfile` and `render.yaml`
4. Choose the **Free** plan
5. Add the environment variables above
6. Wait for the build and health check on `/health`

For Railway, the repo contains `railway.toml` with equivalent settings.

#### 4. Deploy frontend

```bash
cd frontend
export VITE_API_BASE=https://your-backend.onrender.com
npm ci
npm run build
npx wrangler pages deploy dist --project-name=saksham-india
```

### Azure VM

For persistent storage and full video processing, deploy on an Azure B2s (4 GB RAM) or larger VM with Caddy and systemd. See **[DEPLOYMENT.md](DEPLOYMENT.md)** for the full step-by-step guide.

---

## Roadblocks Faced & How We Solved Them

### 1. Google AI Studio blocked the Azure VM IP

**Problem:** Deploying on an Azure VM in some regions returned:
```json
{"error": {"message": "User location is not supported for the API use."}}
```

**Solution:** Use Render/Railway in a supported region, or switch the LLM provider to OpenRouter. The `RotatingLLMClient` supports multiple providers.

### 2. Azure B2ats_v2 (1 GB RAM) kept OOM-killing the backend

**Problem:** Loading local Whisper, sentence-transformers, or LiteRT-LM exceeded 1 GB RAM.

**Solution:**
- Moved ASR to **Azure Speech-to-Text**
- Moved embeddings to **Azure OpenAI**
- Disabled local LiteRT-LM (`USE_LOCAL_LITERT=false`)
- Added swap space as a safety net

### 3. YouTube blocked VPS IP addresses

**Problem:** `yt-dlp` failed with "Sign in to confirm you're not a bot" on Azure and other cloud IPs.

**Solution:** The frontend now disables YouTube URL input on cloud deployments and uses uploaded videos instead. The backend still supports YouTube downloads when run locally with cookies.

### 4. Docker build failed on Render

**Problem:** `libicu72` package was not available in the Render builder's Debian image, causing apt to exit with code 100.

**Solution:** Replaced `libicu72` with `libicu-dev` in the Dockerfile.

### 5. Render deploy crashed with `ModuleNotFoundError: No module named 'numpy'`

**Problem:** After removing `sentence-transformers` from main dependencies, `numpy` was no longer installed as a transitive dependency, but we still import it directly.

**Solution:** Added `numpy>=1.26.0` as a direct dependency.

### 6. Render free tier only provides 0.1 vCPU

**Problem:** ffmpeg-based video dubbing is too CPU-heavy for 0.1 vCPU.

**Solution:** Added `DISABLE_VIDEO_PROCESSING` flag. Render/Railway configs set it to `true`, so only doubt and study features run on free tier. Video processing remains available on larger hosts.

### 7. uv.lock was out of sync with pyproject.toml

**Problem:** After adding `numpy`, `uv.lock` was not regenerated before pushing.

**Solution:** Committed the regenerated `uv.lock`.

---

## API Endpoints

| Endpoint | Description |
|---|---|
| `GET /health` | Health + Azure config status |
| `GET /languages` | Supported regional languages |
| `POST /doubt/text` | Answer text doubt |
| `POST /doubt/voice` | Answer voice doubt with voice output |
| `GET /doubt/progress/{job_id}` | Poll doubt job progress |
| `POST /video/youtube` | Dub YouTube video (disabled on Render free) |
| `POST /video/upload` | Dub uploaded video (disabled on Render free) |
| `GET /video/stream/{job_id}` | Stream dubbed video (disabled on Render free) |
| `GET /video/download/{job_id}` | Download dubbed video (disabled on Render free) |
| `GET /video/progress/{job_id}` | Poll video job progress (disabled on Render free) |
| `POST /study/convert` | Convert PDF to translated PDF |
| `GET /study/progress/{job_id}` | Poll study job progress |
| `POST /knowledge/ingest/pdf` | Replace existing knowledge base and ingest PDF |
| `POST /knowledge/ingest/text` | Ingest text into RAG |
| `POST /knowledge/search` | Hybrid search |
| `POST /knowledge/clear` | Clear all indexed knowledge chunks |
| `GET /knowledge/status` | Check if knowledge base has documents |
| `POST /tts` | Generate TTS audio and return base64 |

---

## License

Apache-2.0
