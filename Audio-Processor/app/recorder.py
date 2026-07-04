"""
app/recorder.py

Audio recording engine.

RAM strategy:
- Raw audio is written DIRECTLY to a temp WAV file on disk via a streaming
  soundfile.SoundFile writer. Audio buffers are never kept in RAM.
- Only a compact waveform summary is stored in RAM:
    WaveformColumn = (min_amp: int8, max_amp: int8)  →  2 bytes per column
    At WAVEFORM_COLS_PER_SEC=20: 40 bytes/sec, ≈144 KB/hour of recording.

Color algorithm:
- Computed at render time from (column_index, amplitude). Zero bytes stored.

Post-processing:
- If format is MP3/AAC: attempts pydub conversion after recording stops.
- If pydub/ffmpeg unavailable: output is left as WAV (notified via callback).
"""

from __future__ import annotations

import math
import os
import tempfile
import threading
from typing import Callable, NamedTuple, Optional

import numpy as np
import sounddevice as sd
import soundfile as sf

WAVEFORM_COLS_PER_SEC: int = 20   # visual columns produced per second of audio
_BLOCK_DIVISOR: int = 10          # audio callback block = sample_rate / this


class WaveformColumn(NamedTuple):
    """2 bytes in RAM. Enough to draw a single vertical bar of the waveform."""
    min_amp: int   # int8 range: −127 … 127
    max_amp: int


# ── Coloring algorithm (zero storage — computed at render time) ───────────────

def _hsl_to_hex(h: float, s: float, l: float) -> str:
    """Convert HSL (degrees, 0–1, 0–1) to #rrggbb hex."""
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
    Aesthetically color a waveform column.
    - Hue: cycles the full spectrum once every 30 seconds (600 cols at 20/s).
      Creates a smooth rainbow sweep across the waveform over time.
    - Saturation: 55 % base + amplitude boost up to 100 %  →  loud = vivid.
    - Lightness: 15 % silent up to 62 % loud  →  silence is dark, peaks glow.
    """
    hue = (col_idx / 600) * 360 % 360
    amp = max(0.0, min(1.0, amplitude))
    s = 0.55 + amp * 0.45   # 0.55 – 1.0
    l = 0.15 + amp * 0.47   # 0.15 – 0.62
    return _hsl_to_hex(hue, s, l)


# ── Recorder ─────────────────────────────────────────────────────────────────

class Recorder:
    """
    Thread-safe audio recorder.

    Usage::
        rec = Recorder()
        rec.start(device_index=1, sample_rate=44100, channels=2,
                  fmt="AAC(Stereo)", bitrate_kbps=128,
                  on_column=my_callback)
        ...
        path = rec.stop()
    """

    def __init__(self) -> None:
        self._stream: Optional[sd.InputStream] = None
        self._wav_writer: Optional[sf.SoundFile] = None
        self._temp_wav_path: Optional[str] = None

        self._fmt: str = "WAV(Stereo)"
        self._bitrate_kbps: int = 128

        # Compact in-RAM waveform (2 bytes per column)
        self.waveform_data: list[WaveformColumn] = []
        self._accum: list[float] = []        # raw float32 accumulator (temporary between columns)
        self._samples_per_col: int = 2205    # updated on start()
        self._lock = threading.Lock()
        self._recording = False

        # Optional callback: called from audio thread for each new column
        self._on_column: Optional[Callable[[int, WaveformColumn], None]] = None

    # ── Public ───────────────────────────────────────────────────────────────

    @property
    def is_recording(self) -> bool:
        return self._recording

    @property
    def column_count(self) -> int:
        return len(self.waveform_data)

    def start(
        self,
        device_index: int,
        sample_rate: int,
        channels: int,
        fmt: str,
        bitrate_kbps: int,
        on_column: Optional[Callable[[int, WaveformColumn], None]] = None,
    ) -> None:
        if self._recording:
            return

        self._fmt = fmt
        self._bitrate_kbps = bitrate_kbps
        self._on_column = on_column
        self._samples_per_col = max(1, sample_rate // WAVEFORM_COLS_PER_SEC)
        self.waveform_data = []
        self._accum = []

        # Open temp WAV for streaming writes
        fd, self._temp_wav_path = tempfile.mkstemp(suffix=".wav", prefix="ap_rec_")
        os.close(fd)
        self._wav_writer = sf.SoundFile(
            self._temp_wav_path, mode="w",
            samplerate=sample_rate, channels=channels,
            format="WAV", subtype="PCM_16",
        )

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
        """Stop recording. Returns path to the finished audio file."""
        if not self._recording:
            return None
        self._recording = False

        if self._stream:
            self._stream.stop()
            self._stream.close()
            self._stream = None

        if self._wav_writer:
            self._wav_writer.close()
            self._wav_writer = None

        return self._finish()

    def get_waveform_slice(self, start: int, end: int) -> list[WaveformColumn]:
        """Thread-safe slice of waveform_data."""
        with self._lock:
            return self.waveform_data[start:end]

    # ── Audio callback (runs in PortAudio thread) ────────────────────────────

    def _audio_callback(
        self, indata: np.ndarray, frames: int, time_info, status
    ) -> None:
        # ── Write to disk immediately — never stored in RAM beyond this call ──
        if self._wav_writer:
            self._wav_writer.write(indata)

        # ── Build waveform columns (mono mix) ─────────────────────────────────
        mono = indata[:, 0] if indata.ndim > 1 else indata.ravel()
        self._accum.extend(mono.tolist())

        while len(self._accum) >= self._samples_per_col:
            chunk = np.array(self._accum[:self._samples_per_col], dtype=np.float32)
            self._accum = self._accum[self._samples_per_col:]

            min_v = int(np.min(chunk) * 127)
            max_v = int(np.max(chunk) * 127)
            col = WaveformColumn(
                min_amp=max(-127, min(127, min_v)),
                max_amp=max(-127, min(127, max_v)),
            )

            with self._lock:
                idx = len(self.waveform_data)
                self.waveform_data.append(col)

            if self._on_column:
                try:
                    self._on_column(idx, col)
                except Exception:
                    pass

    # ── Post-processing ───────────────────────────────────────────────────────

    def _finish(self) -> str:
        src = self._temp_wav_path
        if not src or not os.path.exists(src):
            return src or ""

        fmt = self._fmt
        if fmt.startswith("WAV"):
            return src

        # Try pydub for MP3/AAC
        try:
            from pydub import AudioSegment

            audio = AudioSegment.from_wav(src)
            if fmt.startswith("MP3"):
                ext, pydub_fmt = "mp3", "mp3"
            else:
                ext, pydub_fmt = "m4a", "mp4"

            out_path = src.replace(".wav", f".{ext}")
            audio.export(out_path, format=pydub_fmt, bitrate=f"{self._bitrate_kbps}k")
            os.remove(src)
            return out_path

        except Exception as e:
            print(f"[Recorder] Conversion failed ({e}), keeping WAV.")
            return src
