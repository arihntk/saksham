# Multi-stage Dockerfile for Saksham backend on Render/Railway free tier.
# Uses Azure Speech-to-Text and Azure OpenAI embeddings so the service fits
# in ~512 MB RAM without PyTorch or local Whisper models.

FROM python:3.11-slim

WORKDIR /app

# Install ffmpeg (video pipeline) and Azure Speech SDK native dependencies.
# libicu-dev pulls in the correct ICU runtime for the base image Debian version.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libssl3 \
    libasound2 \
    libpulse0 \
    libicu-dev \
    && rm -rf /var/lib/apt/lists/*

# Copy package metadata and source.
COPY pyproject.toml README.md ./
COPY src ./src

# Install the package without heavy local extras (no PyTorch / faster-whisper).
RUN pip install --no-cache-dir -e .

# Runtime directories (ephemeral on Render/Railway free).
RUN mkdir -p data/uploads data/outputs qdrant_edge_data

ENV PYTHONUNBUFFERED=1
ENV PORT=8000

EXPOSE 8000

CMD uvicorn saksham.main:app --host 0.0.0.0 --port ${PORT:-8000}
