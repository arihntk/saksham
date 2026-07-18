#!/usr/bin/env python3
"""Download required LiteRT-LM models for on-device inference."""

from __future__ import annotations

import argparse
import logging
import subprocess
import sys
from pathlib import Path

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

MODELS = {
    "gemma-4-e2b": {
        "repo": "litert-community/gemma-4-E2B-it-litert-lm",
        "file": "gemma-4-E2B-it.litertlm",
    },
    "gemma-4-e4b": {
        "repo": "litert-community/gemma-4-E4B-it-litert-lm",
        "file": "gemma-4-E4B-it.litertlm",
    },
}


def ensure_litert_lm() -> None:
    """Ensure litert-lm is installed."""
    try:
        import litert_lm  # noqa: F401
    except ImportError:
        logger.info("Installing litert-lm...")
        subprocess.run([sys.executable, "-m", "pip", "install", "litert-lm>=0.14.0"], check=True)


def download_model(name: str, output_dir: Path) -> Path:
    """Download a specific LiteRT-LM model."""
    ensure_litert_lm()
    info = MODELS[name]
    output_dir.mkdir(parents=True, exist_ok=True)
    output_file = output_dir / info["file"]

    logger.info(f"Downloading {name} from {info['repo']}...")
    subprocess.run(
        [
            "litert-lm",
            "run",
            f"--from-huggingface-repo={info['repo']}",
            str(output_file),
            "--prompt=hello",
        ],
        check=True,
        cwd=output_dir,
    )
    return output_file


def main() -> None:
    parser = argparse.ArgumentParser(description="Download Saksham on-device models")
    parser.add_argument(
        "--model",
        choices=list(MODELS.keys()),
        default="gemma-4-e2b",
        help="Which Gemma 4 variant to download",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=Path.home() / ".cache" / "saksham" / "models",
        help="Output directory for models",
    )
    args = parser.parse_args()

    output_file = download_model(args.model, args.output_dir)
    logger.info(f"Model saved to: {output_file}")


if __name__ == "__main__":
    main()
