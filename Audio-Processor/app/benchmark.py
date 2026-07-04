"""
app/benchmark.py

Hardware-adaptive performance benchmark system for Whisper models.

Storage key format: {hw_hash}__{model_name}__{audio_format}
e.g.  "a3f2c1d8e9b0f1a2__small__WAV"

The benchmark JSON is stored at benchmark_cache.json in the project root.

Workflow:
1. On app start, a background thread checks which (model, format) combos
   are missing for the current hardware hash.
2. Missing combos are benchmarked using audio files from
   Assets/Audio Files for Testing/.
3. Results (realtime_x, ram_mb, cpu_pct) replace the hardcoded predictions
   in the UI display.
4. Hardcoded predictions from whisper_models.py are shown until real data exists.
"""

from __future__ import annotations

import json
import os
import threading
import time
import traceback
from dataclasses import asdict, dataclass
from typing import Callable, Optional

from .hardware_fingerprint import get_hardware_hash

_CACHE_FILE = os.path.join(os.path.dirname(os.path.dirname(__file__)), "benchmark_cache.json")
_TEST_AUDIO_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)),
                                "Assets", "Audio Files for Testing")


@dataclass
class BenchmarkResult:
    realtime_x: float       # e.g. 4.2 means 4.2× faster than real-time
    ram_mb: int             # Peak RAM during transcription (MB)
    cpu_pct: float          # Average CPU % during transcription
    measured: bool = True   # False = hardcoded prediction
    hw_hash: str = ""
    model: str = ""
    audio_format: str = ""
    timestamp: str = ""


# ── Cache I/O ─────────────────────────────────────────────────────────────────

def _load_cache() -> dict:
    try:
        if os.path.exists(_CACHE_FILE):
            with open(_CACHE_FILE, encoding="utf-8") as f:
                return json.load(f)
    except Exception:
        pass
    return {}


def _save_cache(data: dict) -> None:
    try:
        with open(_CACHE_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)
    except Exception as e:
        print(f"[Benchmark] Cache save failed: {e}")


def _cache_key(model: str, audio_format: str) -> str:
    hw = get_hardware_hash()
    fmt = audio_format.replace("(", "").replace(")", "").replace(" ", "_")
    return f"{hw}__{model}__{fmt}"


def get_cached_result(model: str, audio_format: str) -> Optional[BenchmarkResult]:
    """Return stored benchmark result for current hardware, or None."""
    cache = _load_cache()
    key = _cache_key(model, audio_format)
    entry = cache.get(key)
    if not entry:
        return None
    return BenchmarkResult(**entry)


def store_result(result: BenchmarkResult) -> None:
    """Persist a benchmark result."""
    key = _cache_key(result.model, result.audio_format)
    cache = _load_cache()
    cache[key] = asdict(result)
    _save_cache(cache)


# ── Benchmark runner ──────────────────────────────────────────────────────────

def _find_test_file(audio_format: str) -> Optional[str]:
    """Find a matching test audio file for the given recording format string."""
    # audio_format examples: "WAV(Stereo)", "MP3(Mono)", "AAC(Stereo)"
    ext_map = {"WAV": ".wav", "MP3": ".mp3", "AAC": ".aac"}
    prefix = audio_format.split("(")[0]  # "WAV", "MP3", "AAC"
    ext = ext_map.get(prefix, ".wav")

    for fname in os.listdir(_TEST_AUDIO_DIR):
        if fname.lower().endswith(ext):
            return os.path.join(_TEST_AUDIO_DIR, fname)
    # fallback: any wav
    for fname in os.listdir(_TEST_AUDIO_DIR):
        if fname.lower().endswith(".wav"):
            return os.path.join(_TEST_AUDIO_DIR, fname)
    return None


def run_benchmark(
    model_name: str,
    audio_format: str,
    on_progress: Optional[Callable[[str], None]] = None,
) -> Optional[BenchmarkResult]:
    """
    Transcribe a test file with the given model and measure:
    - Realtime multiplier (audio_duration / transcription_time)
    - Peak RAM (via psutil if available, else estimated)
    - Average CPU (via psutil if available, else estimated)

    Returns BenchmarkResult or None on failure.
    """
    test_file = _find_test_file(audio_format)
    if not test_file or not os.path.exists(test_file):
        if on_progress:
            on_progress(f"No test file for {audio_format}")
        return None

    if on_progress:
        on_progress(f"Benchmarking {model_name} on {os.path.basename(test_file)}…")

    try:
        import soundfile as sf
        from .whisper_models import load_model

        # Get audio duration
        info = sf.info(test_file)
        audio_dur = info.duration   # seconds

        model = load_model(model_name)

        # Try psutil for resource tracking
        proc = None
        try:
            import psutil
            proc = psutil.Process()
            proc.cpu_percent(interval=None)  # reset
            baseline_ram = proc.memory_info().rss / 1024 / 1024
        except ImportError:
            baseline_ram = 0

        t_start = time.perf_counter()
        segments, _ = model.transcribe(test_file, beam_size=1, vad_filter=True)
        list(segments)  # force evaluation
        t_elapsed = time.perf_counter() - t_start

        # Resource measurements
        ram_mb = 0
        cpu_pct = 0.0
        if proc:
            try:
                ram_mb = max(0, int(proc.memory_info().rss / 1024 / 1024 - baseline_ram))
                cpu_pct = proc.cpu_percent(interval=None)
            except Exception:
                pass

        realtime_x = audio_dur / max(t_elapsed, 0.001)

        result = BenchmarkResult(
            realtime_x=round(realtime_x, 2),
            ram_mb=ram_mb,
            cpu_pct=round(cpu_pct, 1),
            measured=True,
            hw_hash=get_hardware_hash(),
            model=model_name,
            audio_format=audio_format,
            timestamp=time.strftime("%Y-%m-%dT%H:%M:%S"),
        )
        store_result(result)
        if on_progress:
            on_progress(f"Done: {realtime_x:.1f}× realtime, {ram_mb} MB RAM")
        return result

    except Exception as e:
        if on_progress:
            on_progress(f"Benchmark error: {e}")
        traceback.print_exc()
        return None


# ── Startup background benchmarking ──────────────────────────────────────────

def start_background_benchmark(
    model_name: str,
    audio_format: str,
    on_complete: Optional[Callable[[BenchmarkResult], None]] = None,
    delay_s: float = 5.0,
) -> None:
    """
    Launch a daemon thread that runs the benchmark after `delay_s` seconds
    (to let the app finish loading first). Calls on_complete when done.
    Only runs if no cached result exists for the current hardware + combo.
    """
    cached = get_cached_result(model_name, audio_format)
    if cached and cached.measured:
        return  # Already have real data — skip

    def _worker():
        time.sleep(delay_s)
        result = run_benchmark(model_name, audio_format)
        if result and on_complete:
            try:
                on_complete(result)
            except Exception:
                pass

    t = threading.Thread(target=_worker, daemon=True, name="BenchmarkWorker")
    t.start()


def get_display_metrics(
    model_name: str,
    audio_format: str,
) -> tuple[float, int, float, bool]:
    """
    Return (realtime_x, ram_mb, cpu_pct, is_measured) for UI display.
    Falls back to hardcoded predictions if not yet measured.
    """
    from .whisper_models import WHISPER_MODELS

    cached = get_cached_result(model_name, audio_format)
    if cached and cached.measured:
        return cached.realtime_x, cached.ram_mb, cached.cpu_pct, True

    # Use hardcoded prediction
    info = WHISPER_MODELS.get(model_name)
    if info:
        return info.predicted_realtime_x, info.predicted_ram_mb, info.predicted_cpu_pct, False
    return 1.0, 500, 20, False
