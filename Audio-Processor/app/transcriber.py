"""
app/transcriber.py

Near-real-time transcription using faster-whisper.

Pipeline:
  - Audio chunks are fed in from the recorder callback
  - Every CHUNK_SECONDS, the accumulated chunk is transcribed
  - faster-whisper receives a numpy array directly (no temp files needed)
  - Previous confirmed text is passed as initial_prompt for context continuity
  - Segments emitted via callback and written to .data JSON file

Latency:   ~CHUNK_SECONDS (1.5 s default) from speech to text appearing
RAM usage: CHUNK_SECONDS × sample_rate × 4B ≈ 265 KB max buffer
"""

from __future__ import annotations

import json
import os
import threading
import time
from typing import Callable, Optional, NamedTuple

import numpy as np

CHUNK_SECONDS: float = 1.5     # transcribe every N seconds — lower = more real-time
_WHISPER_SR:   int   = 16_000  # Whisper expects 16 kHz mono


class TranscriptSegment(NamedTuple):
    start: float   # seconds from recording start
    end:   float
    text:  str


class Transcriber:
    """
    Near-real-time faster-whisper transcription in a background thread.

    Audio is fed in float32 chunks; every CHUNK_SECONDS the accumulated audio
    is resampled to 16 kHz and passed directly to the WhisperModel as a numpy
    array (no temp files). Previous confirmed text is fed as ``initial_prompt``
    so context is preserved across chunk boundaries.

    Usage::

        t = Transcriber("small", on_segment=callback, data_path="rec.data")
        t.start(sample_rate=44100)
        t.feed(audio_chunk)   # called from recorder audio callback
        t.stop()
    """

    def __init__(
        self,
        model_name: str,
        on_segment: Optional[Callable[[TranscriptSegment], None]] = None,
        data_path:  Optional[str] = None,
    ) -> None:
        self._model_name  = model_name
        self._on_segment  = on_segment
        self._data_path   = data_path

        self._model = None
        self._sample_rate:     int   = 44100
        self._elapsed_audio:   float = 0.0    # total seconds processed

        # Rolling chunk buffer (cleared after each transcription)
        self._buffer:          list[np.ndarray] = []
        self._buffer_duration: float = 0.0

        # Accumulated confirmed text — used as initial_prompt for context
        self._confirmed_text: str = ""

        self._lock        = threading.Lock()
        self._queue_event = threading.Event()
        self._stop_event  = threading.Event()
        self._worker:     Optional[threading.Thread] = None

        if data_path:
            _init_data_file(data_path, model_name)

    # ── Public API ────────────────────────────────────────────────────────────

    def start(self, sample_rate: int, model_name: Optional[str] = None) -> None:
        if model_name:
            self._model_name = model_name
        self._sample_rate    = sample_rate
        self._elapsed_audio  = 0.0
        self._confirmed_text = ""
        self._buffer         = []
        self._buffer_duration = 0.0
        self._stop_event.clear()
        self._queue_event.clear()

        self._worker = threading.Thread(
            target=self._worker_loop, daemon=True, name="TranscriberWorker"
        )
        self._worker.start()

    def feed(self, audio: np.ndarray) -> None:
        """
        Feed a chunk of mono float32 audio at self._sample_rate.
        Called from the recorder's audio callback thread.
        """
        chunk_dur = len(audio) / self._sample_rate
        with self._lock:
            self._buffer.append(audio.copy())
            self._buffer_duration += chunk_dur
            if self._buffer_duration >= CHUNK_SECONDS:
                self._queue_event.set()

    def stop(self) -> None:
        """Stop — flush any remaining audio before returning."""
        self._queue_event.set()
        self._stop_event.set()
        if self._worker:
            self._worker.join(timeout=30.0)

    # ── Worker ────────────────────────────────────────────────────────────────

    def _worker_loop(self) -> None:
        try:
            from .whisper_models import load_model
            self._model = load_model(self._model_name)
        except Exception as e:
            print(f"[Transcriber] Model load failed: {e}")
            return

        while not self._stop_event.is_set():
            triggered = self._queue_event.wait(timeout=CHUNK_SECONDS + 1)
            if not triggered and not self._stop_event.is_set():
                continue
            self._queue_event.clear()
            self._process_buffer()

        # Final flush
        self._process_buffer()

    def _process_buffer(self) -> None:
        with self._lock:
            if not self._buffer:
                return
            chunks     = list(self._buffer)
            chunk_dur  = self._buffer_duration
            self._buffer          = []
            self._buffer_duration = 0.0

        audio        = np.concatenate(chunks)
        chunk_start  = self._elapsed_audio
        self._elapsed_audio += chunk_dur

        # Resample to 16 kHz for Whisper
        audio_16k = _resample(audio, self._sample_rate, _WHISPER_SR)

        # Build initial_prompt from tail of confirmed text (max 200 chars)
        prompt = self._confirmed_text[-200:].strip() if self._confirmed_text else None

        try:
            # Pass numpy array DIRECTLY — no temp file needed with faster-whisper
            segments, _ = self._model.transcribe(
                audio_16k,
                beam_size=3,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 300},
                language=None,
                initial_prompt=prompt,
                condition_on_previous_text=bool(prompt),
            )
            for seg in segments:
                text = seg.text.strip()
                if not text:
                    continue
                ts = TranscriptSegment(
                    start=round(chunk_start + seg.start, 3),
                    end=round(chunk_start + seg.end, 3),
                    text=text,
                )
                # Accumulate for next prompt
                self._confirmed_text += (" " if self._confirmed_text else "") + text
                self._emit(ts)

        except Exception as e:
            print(f"[Transcriber] Transcription error: {e}")

    def _emit(self, seg: TranscriptSegment) -> None:
        if self._data_path:
            _append_segment(self._data_path, seg)
        if self._on_segment:
            try:
                self._on_segment(seg)
            except Exception as e:
                print(f"[Transcriber] Callback error: {e}")


# ── Audio helpers ─────────────────────────────────────────────────────────────

def _resample(audio: np.ndarray, src_sr: int, dst_sr: int) -> np.ndarray:
    """Linear-interpolation resample (lightweight, no scipy dependency)."""
    if src_sr == dst_sr:
        return audio
    n_out = int(len(audio) * dst_sr / src_sr)
    x_in  = np.linspace(0, 1, len(audio))
    x_out = np.linspace(0, 1, n_out)
    return np.interp(x_out, x_in, audio).astype(np.float32)


# ── .data file helpers ────────────────────────────────────────────────────────

def _init_data_file(path: str, model_name: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump({"model": model_name, "segments": []}, f, indent=2)


def _append_segment(path: str, seg: TranscriptSegment) -> None:
    try:
        with open(path, "r+", encoding="utf-8") as f:
            data = json.load(f)
            data["segments"].append({"start": seg.start, "end": seg.end, "text": seg.text})
            f.seek(0)
            json.dump(data, f, indent=2)
            f.truncate()
    except Exception as e:
        print(f"[Transcriber] .data write failed: {e}")


def load_transcript(data_path: str) -> list[TranscriptSegment]:
    try:
        with open(data_path, encoding="utf-8") as f:
            data = json.load(f)
        return [TranscriptSegment(s["start"], s["end"], s["text"])
                for s in data.get("segments", [])]
    except Exception:
        return []
