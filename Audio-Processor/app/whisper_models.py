"""
app/whisper_models.py

Whisper model registry with:
- Hardcoded web-researched CPU baseline benchmarks (predicted values)
- Download logic via faster-whisper / huggingface_hub
- Model size check (is it already cached locally?)

All performance figures are for CPU inference with INT8 quantization
on a mid-range laptop (Intel Core i5/i7, 8–16 GB RAM).
Real measured values replace these once the benchmark runs on actual hardware.
"""

from __future__ import annotations

import os

# Suppress the HuggingFace hub symlinks warning on Windows
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

from dataclasses import dataclass, field
from typing import Optional

# ── Model registry ────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class WhisperModelInfo:
    name: str                       # Display name / faster-whisper model ID
    hf_repo: str                    # Hugging Face repository ID
    params_m: int                   # Parameter count in millions
    description: str

    # Hardcoded web-researched CPU baselines (INT8, mid-range laptop)
    predicted_realtime_x: float     # >1 = faster than realtime, <1 = slower
    predicted_ram_mb: int           # Model RAM footprint while loaded
    predicted_cpu_pct: int          # Approximate CPU % during transcription

    bundled: bool = False           # Ships with the app (pre-downloaded)

    @property
    def realtime_label(self) -> str:
        x = self.predicted_realtime_x
        if x >= 1.0:
            return f"{x:.1f}× Realtime"
        else:
            return f"{x:.1f}× Realtime  ⚠ slower than real-time"

    @property
    def ram_label(self) -> str:
        mb = self.predicted_ram_mb
        if mb >= 1024:
            return f"{mb/1024:.1f} GB"
        return f"{mb} MB"


# All models supported by faster-whisper, sourced from:
# SYSTRAN/faster-whisper GitHub + community benchmarks (2024)
WHISPER_MODELS: dict[str, WhisperModelInfo] = {
    "tiny": WhisperModelInfo(
        name="tiny",
        hf_repo="Systran/faster-whisper-tiny",
        params_m=39,
        description="Fastest, lowest accuracy. Good for quick drafts.",
        predicted_realtime_x=18.0,
        predicted_ram_mb=200,
        predicted_cpu_pct=8,
    ),
    "tiny.en": WhisperModelInfo(
        name="tiny.en",
        hf_repo="Systran/faster-whisper-tiny.en",
        params_m=39,
        description="English-only tiny. Slightly faster than multilingual tiny.",
        predicted_realtime_x=20.0,
        predicted_ram_mb=200,
        predicted_cpu_pct=7,
    ),
    "base": WhisperModelInfo(
        name="base",
        hf_repo="Systran/faster-whisper-base",
        params_m=74,
        description="Balanced speed/accuracy for general use.",
        predicted_realtime_x=10.0,
        predicted_ram_mb=280,
        predicted_cpu_pct=12,
    ),
    "base.en": WhisperModelInfo(
        name="base.en",
        hf_repo="Systran/faster-whisper-base.en",
        params_m=74,
        description="English-only base. Best speed/accuracy for English.",
        predicted_realtime_x=12.0,
        predicted_ram_mb=280,
        predicted_cpu_pct=10,
    ),
    "small": WhisperModelInfo(
        name="small",
        hf_repo="Systran/faster-whisper-small",
        params_m=244,
        description="Recommended default. Good accuracy, comfortable CPU load.",
        predicted_realtime_x=4.5,
        predicted_ram_mb=500,
        predicted_cpu_pct=20,
        bundled=True,
    ),
    "small.en": WhisperModelInfo(
        name="small.en",
        hf_repo="Systran/faster-whisper-small.en",
        params_m=244,
        description="English-only small. Slightly more accurate for English.",
        predicted_realtime_x=5.0,
        predicted_ram_mb=500,
        predicted_cpu_pct=18,
    ),
    "medium": WhisperModelInfo(
        name="medium",
        hf_repo="Systran/faster-whisper-medium",
        params_m=769,
        description="High accuracy, moderate CPU. Good for important recordings.",
        predicted_realtime_x=1.5,
        predicted_ram_mb=1200,
        predicted_cpu_pct=35,
    ),
    "medium.en": WhisperModelInfo(
        name="medium.en",
        hf_repo="Systran/faster-whisper-medium.en",
        params_m=769,
        description="English-only medium. Recommended for English-heavy workloads.",
        predicted_realtime_x=1.7,
        predicted_ram_mb=1200,
        predicted_cpu_pct=32,
    ),
    "turbo": WhisperModelInfo(
        name="turbo",
        hf_repo="Systran/faster-whisper-large-v3-turbo",
        params_m=809,
        description="Distilled large-v3. Best quality-per-second ratio. Recommended for realtime.",
        predicted_realtime_x=4.2,
        predicted_ram_mb=1500,
        predicted_cpu_pct=40,
    ),
    "large-v2": WhisperModelInfo(
        name="large-v2",
        hf_repo="Systran/faster-whisper-large-v2",
        params_m=1550,
        description="Professional grade. Highest accuracy, heavy CPU load.",
        predicted_realtime_x=0.7,
        predicted_ram_mb=2500,
        predicted_cpu_pct=70,
    ),
    "large-v3": WhisperModelInfo(
        name="large-v3",
        hf_repo="Systran/faster-whisper-large-v3",
        params_m=1550,
        description="Latest large model. Best overall accuracy. Heavy CPU.",
        predicted_realtime_x=0.7,
        predicted_ram_mb=2500,
        predicted_cpu_pct=70,
    ),
}

# Ordered list for UI display
MODEL_ORDER = [
    "tiny", "tiny.en",
    "base", "base.en",
    "small", "small.en",
    "medium", "medium.en",
    "turbo",
    "large-v2", "large-v3",
]

DEFAULT_MODEL = "small"

# ── Cache path ────────────────────────────────────────────────────────────────

_HF_CACHE = os.path.join(os.path.expanduser("~"), ".cache", "huggingface", "hub")


def is_model_cached(model_name: str) -> bool:
    """Return True if the model files are already downloaded locally."""
    info = WHISPER_MODELS.get(model_name)
    if not info:
        return False
    # Hugging Face hub stores models as models--{owner}--{repo}
    safe_name = info.hf_repo.replace("/", "--")
    model_dir = os.path.join(_HF_CACHE, f"models--{safe_name}")
    return os.path.isdir(model_dir)


def download_model(model_name: str, progress_callback=None) -> bool:
    """
    Download a faster-whisper model from Hugging Face.
    Returns True on success, False on failure.
    progress_callback(status_str) is called with progress updates.
    """
    info = WHISPER_MODELS.get(model_name)
    if not info:
        return False
    try:
        from faster_whisper import WhisperModel
        if progress_callback:
            progress_callback(f"Downloading {model_name} ({info.params_m}M params)…")
        # WhisperModel.__init__ triggers the download automatically
        WhisperModel(model_name, device="cpu", compute_type="int8")
        if progress_callback:
            progress_callback(f"{model_name} downloaded successfully.")
        return True
    except Exception as e:
        if progress_callback:
            progress_callback(f"Download failed: {e}")
        return False


def load_model(model_name: str):
    """Load and return a WhisperModel instance (CPU, INT8)."""
    from faster_whisper import WhisperModel
    return WhisperModel(model_name, device="cpu", compute_type="int8")
