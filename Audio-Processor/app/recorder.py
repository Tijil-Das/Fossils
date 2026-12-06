"""
app/recorder.py

Audio recording engine.

Pipeline per audio chunk:
  1. Receive from sounddevice InputStream callback
  2. Pass through NoiseFilter (RNNoise) → denoised float32
  3. Write denoised audio to disk (WAV via soundfile) — NOT stored in RAM
  4. Extract mono mix → update compact waveform data (2 bytes/column)
  5. Feed mono mix to Transcriber (if enabled) — only CHUNK_SECONDS held in RAM

RAM usage:
  - Waveform: 2 bytes/col × 20 cols/sec ≈ 144 KB/hour
  - Transcription buffer: ≤ 6s × 44100 × 4B ≈ 882 KB max
  - No raw audio kept in RAM
"""

from __future__ import annotations

import os
import tempfile
import threading
import time
from typing import Callable, Optional, NamedTuple

import numpy as np
import sounddevice as sd
import soundfile as sf

from .noise_filter import NoiseFilter
from .transcriber import Transcriber, TranscriptSegment

WAVEFORM_COLS_PER_SEC: int = 20
_BLOCK_DIVISOR: int = 10
_RECORDINGS_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "recordings")


class WaveformColumn(NamedTuple):
    min_amp: int   # int8 range: −127 … 127
    max_amp: int


# ── Coloring algorithm (zero storage — computed at render time) ───────────────

def _hsl_to_hex(h: float, s: float, l: float) -> str:
    h /= 360.0
    if s == 0:
        v = int(l * 255)
        return f"#{v:02x}{v:02x}{v:02x}"

    def _h2rgb(p: float, q: float, t: float) -> float:
        t %= 1.0
        if t < 1 / 6: return p + (q - p) * 6 * t
        if t < 1 / 2: return q
        if t < 2 / 3: return p + (q - p) * (2 / 3 - t) * 6
        return p

    q = l * (1 + s) if l < 0.5 else l + s - l * s
    p = 2 * l - q
    r = _h2rgb(p, q, h + 1 / 3)
    g = _h2rgb(p, q, h)
    b = _h2rgb(p, q, h - 1 / 3)
    return f"#{int(r * 255):02x}{int(g * 255):02x}{int(b * 255):02x}"


def waveform_color(col_idx: int, amplitude: float) -> str:
    """
    Color for a waveform column. Hue sweeps rainbow every 600 cols (30s at 20/s).
    Loud = vivid+bright, silent = dark+desaturated. No data stored — pure algorithm.
    """
    hue = (col_idx / 600) * 360 % 360
    amp = max(0.0, min(1.0, amplitude))
    s = 0.55 + amp * 0.45
    l = 0.15 + amp * 0.47
    return _hsl_to_hex(hue, s, l)


# ── Recorder ──────────────────────────────────────────────────────────────────

class Recorder:
    """
    Thread-safe audio recorder with integrated noise filtering and transcription.
    """

    def __init__(self) -> None:
        self._stream: Optional[sd.InputStream] = None
        self._wav_writer: Optional[sf.SoundFile] = None
        self._temp_wav_path: Optional[str] = None
        self._final_path: Optional[str] = None   # after conversion

        self._fmt: str = "WAV(Stereo)"
        self._bitrate_kbps: int = 128
        self._sample_rate: int = 44100
        self._channels: int = 2

        # Compact in-RAM waveform (2 bytes per column)
        self.waveform_data: list[WaveformColumn] = []
        self._accum: list[float] = []
        self._samples_per_col: int = 2205
        self._lock = threading.Lock()
        self._recording = False

        # Callbacks
        self._on_column: Optional[Callable[[int, WaveformColumn], None]] = None

        # Sub-components
        self._noise_filter: Optional[NoiseFilter] = None
        self._transcriber: Optional[Transcriber] = None

        # Session metadata
        self._session_name: str = ""
        self._data_path: Optional[str] = None

    # ── Public ────────────────────────────────────────────────────────────────

    @property
    def is_recording(self) -> bool:
        return self._recording

    @property
    def column_count(self) -> int:
        return len(self.waveform_data)

    @property
    def data_path(self) -> Optional[str]:
        return self._data_path

    @property
    def session_name(self) -> str:
        return self._session_name

    def start(
        self,
        device_index: int,
        sample_rate: int,
        channels: int,
        fmt: str,
        bitrate_kbps: int,
        on_column: Optional[Callable[[int, WaveformColumn], None]] = None,
        # Transcription
        auto_transcribe: bool = False,
        whisper_model: str = "small",
        on_segment: Optional[Callable[[TranscriptSegment], None]] = None,
    ) -> None:
        if self._recording:
            return

        self._fmt = fmt
        self._bitrate_kbps = bitrate_kbps
        self._sample_rate = sample_rate
        self._channels = channels
        self._on_column = on_column
        self._samples_per_col = max(1, sample_rate // WAVEFORM_COLS_PER_SEC)
        self.waveform_data = []
        self._accum = []

        # Session name based on timestamp
        self._session_name = time.strftime("recording_%Y%m%d_%H%M%S")
        os.makedirs(_RECORDINGS_DIR, exist_ok=True)

        # Temp WAV for recording
        fd, self._temp_wav_path = tempfile.mkstemp(
            suffix=".wav", prefix="ap_rec_", dir=_RECORDINGS_DIR
        )
        os.close(fd)
        self._wav_writer = sf.SoundFile(
            self._temp_wav_path, mode="w",
            samplerate=sample_rate, channels=channels,
            format="WAV", subtype="PCM_16",
        )

        # .data file for transcript
        self._data_path = os.path.join(_RECORDINGS_DIR, f"{self._session_name}.data")

        # Noise filter
        self._noise_filter = NoiseFilter(capture_sample_rate=sample_rate)

        # Transcriber
        if auto_transcribe:
            self._transcriber = Transcriber(
                model_name=whisper_model,
                on_segment=on_segment,
                data_path=self._data_path,
            )
            self._transcriber.start(sample_rate=sample_rate)
        else:
            self._transcriber = None

        self._stream = sd.InputStream(
            device=device_index,
            channels=channels,
            samplerate=sample_rate,
            dtype="float32",
            blocksize=sample_rate // _BLOCK_DIVISOR,
            callback=self._audio_callback,
        )
        self._stream.start()
        self._recording = True

    def stop(self) -> Optional[str]:
        if not self._recording:
            return None
        self._recording = False

        if self._stream:
            self._stream.stop()
            self._stream.close()
            self._stream = None

        if self._transcriber:
            self._transcriber.stop()
            self._transcriber = None

        if self._wav_writer:
            self._wav_writer.close()
            self._wav_writer = None

        self._final_path = self._finish()
        return self._final_path

    def get_waveform_slice(self, start: int, end: int) -> list[WaveformColumn]:
        with self._lock:
            return self.waveform_data[start:end]

    # ── Audio callback (PortAudio thread) ─────────────────────────────────────

    def _audio_callback(
        self, indata: np.ndarray, frames: int, time_info, status
    ) -> None:
        # 1. Denoise
        denoised = self._noise_filter.process(indata) if self._noise_filter else indata

        # 2. Write denoised audio to disk
        if self._wav_writer:
            self._wav_writer.write(denoised)

        # 3. Mono mix for waveform + transcription
        mono = denoised[:, 0] if denoised.ndim > 1 else denoised.ravel()

        # 4. Update waveform data (compact)
        self._accum.extend(mono.tolist())
        while len(self._accum) >= self._samples_per_col:
            chunk = np.array(self._accum[:self._samples_per_col], dtype=np.float32)
            self._accum = self._accum[self._samples_per_col:]

            min_v = max(-127, min(127, int(np.min(chunk) * 127)))
            max_v = max(-127, min(127, int(np.max(chunk) * 127)))
            col = WaveformColumn(min_amp=min_v, max_amp=max_v)

            with self._lock:
                idx = len(self.waveform_data)
                self.waveform_data.append(col)

            if self._on_column:
                try:
                    self._on_column(idx, col)
                except Exception:
                    pass

        # 5. Feed to transcriber
        if self._transcriber:
            try:
                self._transcriber.feed(mono.copy())
            except Exception:
                pass

    # ── Post-processing ───────────────────────────────────────────────────────

    def _finish(self) -> str:
        src = self._temp_wav_path
        if not src or not os.path.exists(src):
            return src or ""

        # Rename to final name (WAV)
        final_wav = os.path.join(_RECORDINGS_DIR, f"{self._session_name}.wav")
        os.replace(src, final_wav)

        fmt = self._fmt
        if fmt.startswith("WAV"):
            return final_wav

        try:
            from pydub import AudioSegment
            audio = AudioSegment.from_wav(final_wav)
            if fmt.startswith("MP3"):
                ext, pydub_fmt = "mp3", "mp3"
            else:
                ext, pydub_fmt = "m4a", "mp4"
            out = os.path.join(_RECORDINGS_DIR, f"{self._session_name}.{ext}")
            audio.export(out, format=pydub_fmt, bitrate=f"{self._bitrate_kbps}k")
            os.remove(final_wav)
            return out
        except Exception as e:
            print(f"[Recorder] Conversion failed ({e}), keeping WAV.")
            return final_wav
