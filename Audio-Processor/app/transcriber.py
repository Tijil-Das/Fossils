"""
app/transcriber.py

Real-time transcription engine using faster-whisper.

Pipeline:
  - Accumulates denoised audio chunks in a float32 buffer (in RAM, but small:
    only the last CHUNK_SECONDS of audio while waiting to transcribe)
  - Every CHUNK_SECONDS seconds of audio, runs faster-whisper transcription
  - Emits (start_time, end_time, text) segments via callback
  - Writes segments to a .data JSON file alongside the recording

Buffer memory: CHUNK_SECONDS * sample_rate * 4 bytes ≈ 5 × 44100 × 4 ≈ 882 KB max
"""

from __future__ import annotations

import json
import os
import threading
import time
import wave
import tempfile
from typing import Callable, Optional, NamedTuple

import numpy as np

CHUNK_SECONDS: float = 6.0      # Transcribe every N seconds of accumulated audio
_WHISPER_SR: int = 16_000       # Whisper expects 16 kHz


class TranscriptSegment(NamedTuple):
    start: float        # seconds from recording start
    end: float
    text: str


class Transcriber:
    """
    Runs faster-whisper on accumulated audio chunks in a background thread.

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
        data_path: Optional[str] = None,
    ) -> None:
        self._model_name = model_name
        self._on_segment = on_segment
        self._data_path = data_path

        self._model = None
        self._sample_rate: int = 44100
        self._recording_start: float = 0.0
        self._elapsed_audio: float = 0.0   # seconds of audio processed so far

        self._buffer: list[np.ndarray] = []
        self._buffer_duration: float = 0.0
        self._lock = threading.Lock()
        self._queue_event = threading.Event()
        self._stop_event = threading.Event()
        self._worker: Optional[threading.Thread] = None

        # Initialise .data file
        if data_path:
            _init_data_file(data_path, model_name)

    # ── Public ────────────────────────────────────────────────────────────────

    def start(self, sample_rate: int, model_name: Optional[str] = None) -> None:
        if model_name:
            self._model_name = model_name
        self._sample_rate = sample_rate
        self._recording_start = time.time()
        self._elapsed_audio = 0.0
        self._buffer = []
        self._buffer_duration = 0.0
        self._stop_event.clear()
        self._queue_event.clear()

        # Load model in background (non-blocking)
        self._worker = threading.Thread(
            target=self._worker_loop, daemon=True, name="TranscriberWorker"
        )
        self._worker.start()

    def feed(self, audio: np.ndarray) -> None:
        """
        Feed a chunk of mono float32 audio at self._sample_rate.
        Called from the recorder's audio callback.
        """
        chunk_dur = len(audio) / self._sample_rate
        with self._lock:
            self._buffer.append(audio.copy())
            self._buffer_duration += chunk_dur
            if self._buffer_duration >= CHUNK_SECONDS:
                self._queue_event.set()

    def stop(self) -> None:
        """Stop transcription. Flush any remaining buffered audio."""
        self._queue_event.set()   # trigger final flush
        self._stop_event.set()
        if self._worker:
            self._worker.join(timeout=30.0)

    # ── Worker ────────────────────────────────────────────────────────────────

    def _worker_loop(self) -> None:
        # Load model once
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
            chunks = list(self._buffer)
            chunk_dur = self._buffer_duration
            self._buffer = []
            self._buffer_duration = 0.0

        audio = np.concatenate(chunks)
        chunk_start = self._elapsed_audio
        self._elapsed_audio += chunk_dur

        # Resample to 16 kHz (Whisper requirement)
        audio_16k = self._resample(audio, self._sample_rate, _WHISPER_SR)

        # Write to temp WAV for faster-whisper
        tmp_path = _write_temp_wav(audio_16k, _WHISPER_SR)
        if not tmp_path:
            return

        try:
            segments, _ = self._model.transcribe(
                tmp_path,
                beam_size=3,
                vad_filter=True,
                language=None,
            )
            for seg in segments:
                ts = TranscriptSegment(
                    start=round(chunk_start + seg.start, 3),
                    end=round(chunk_start + seg.end, 3),
                    text=seg.text.strip(),
                )
                if ts.text:
                    self._emit(ts)
        except Exception as e:
            print(f"[Transcriber] Transcription error: {e}")
        finally:
            try:
                os.remove(tmp_path)
            except Exception:
                pass

    def _emit(self, seg: TranscriptSegment) -> None:
        if self._data_path:
            _append_segment(self._data_path, seg)
        if self._on_segment:
            try:
                self._on_segment(seg)
            except Exception as e:
                print(f"[Transcriber] Callback error: {e}")

    @staticmethod
    def _resample(audio: np.ndarray, src_sr: int, dst_sr: int) -> np.ndarray:
        if src_sr == dst_sr:
            return audio
        n_out = int(len(audio) * dst_sr / src_sr)
        x_in = np.linspace(0, 1, len(audio))
        x_out = np.linspace(0, 1, n_out)
        return np.interp(x_out, x_in, audio).astype(np.float32)


# ── .data file helpers ────────────────────────────────────────────────────────

def _init_data_file(path: str, model_name: str) -> None:
    """Create a fresh .data file for a new recording."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = {"model": model_name, "segments": []}
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2)


def _append_segment(path: str, seg: TranscriptSegment) -> None:
    """Append a transcript segment to an existing .data file."""
    try:
        with open(path, "r+", encoding="utf-8") as f:
            data = json.load(f)
            data["segments"].append({
                "start": seg.start,
                "end": seg.end,
                "text": seg.text,
            })
            f.seek(0)
            json.dump(data, f, indent=2)
            f.truncate()
    except Exception as e:
        print(f"[Transcriber] .data write failed: {e}")


def load_transcript(data_path: str) -> list[TranscriptSegment]:
    """Load all transcript segments from a .data file."""
    try:
        with open(data_path, encoding="utf-8") as f:
            data = json.load(f)
        return [
            TranscriptSegment(s["start"], s["end"], s["text"])
            for s in data.get("segments", [])
        ]
    except Exception:
        return []


def _write_temp_wav(audio: np.ndarray, sr: int) -> Optional[str]:
    """Write float32 mono audio to a temp WAV file. Returns path or None."""
    try:
        fd, path = tempfile.mkstemp(suffix=".wav", prefix="ap_trans_")
        os.close(fd)
        pcm = (audio * 32767).astype(np.int16)
        with wave.open(path, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes(pcm.tobytes())
        return path
    except Exception as e:
        print(f"[Transcriber] Temp WAV write error: {e}")
        return None
