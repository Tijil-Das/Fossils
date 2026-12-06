"""
app/noise_filter.py

Real-time RNNoise audio denoiser via pyrnnoise.

RNNoise requirements:
  - 48 000 Hz sample rate
  - Mono (single channel)
  - 480-sample frames (10 ms at 48 kHz)

NoiseFilter handles resampling from any capture rate → 48 kHz → back,
and processes audio in the required 480-sample frames internally.

If pyrnnoise is unavailable, it falls back gracefully to pass-through.
"""

from __future__ import annotations

import numpy as np
from typing import Optional

_RNNOISE_SR = 48_000
_FRAME_LEN = 480   # 10 ms at 48 kHz

_rnnoise_available = False
try:
    from pyrnnoise import RNNoise as _RNNoise
    _rnnoise_available = True
except ImportError:
    pass


class NoiseFilter:
    """
    Stateful per-recording noise filter.

    Usage::
        nf = NoiseFilter(capture_sample_rate=44100)
        denoised = nf.process(chunk)   # numpy float32 array (mono or stereo)
    """

    def __init__(self, capture_sample_rate: int = 44100) -> None:
        self._capture_sr = capture_sample_rate
        self._denoiser: Optional[object] = None
        self._leftover = np.array([], dtype=np.float32)
        self._enabled = _rnnoise_available

        if self._enabled:
            try:
                self._denoiser = _RNNoise(sample_rate=_RNNOISE_SR)
            except Exception as e:
                print(f"[NoiseFilter] RNNoise init failed: {e}. Using pass-through.")
                self._enabled = False

    @property
    def enabled(self) -> bool:
        return self._enabled

    def process(self, audio: np.ndarray) -> np.ndarray:
        """
        Denoise an audio chunk.

        Args:
            audio: float32 numpy array, shape (frames,) or (frames, channels).
                   Values expected in −1.0 … 1.0.

        Returns:
            Denoised float32 array, same shape as input.
        """
        if not self._enabled or self._denoiser is None:
            return audio

        original_shape = audio.shape

        # Convert to mono float32
        if audio.ndim > 1:
            mono = audio.mean(axis=1).astype(np.float32)
        else:
            mono = audio.astype(np.float32)

        # Resample to 48 kHz if needed
        if self._capture_sr != _RNNOISE_SR:
            mono = self._resample(mono, self._capture_sr, _RNNOISE_SR)

        # Prepend leftover samples from previous call
        combined = np.concatenate([self._leftover, mono])
        denoised_parts: list[np.ndarray] = []

        i = 0
        while i + _FRAME_LEN <= len(combined):
            frame = combined[i: i + _FRAME_LEN]
            try:
                # pyrnnoise expects shape (1, N) → returns (vad_prob, denoised_frame)
                _, out_frame = self._denoiser.denoise_frame(frame[np.newaxis, :])
                denoised_parts.append(np.asarray(out_frame, dtype=np.float32).ravel())
            except Exception:
                denoised_parts.append(frame)
            i += _FRAME_LEN

        # Keep leftover
        self._leftover = combined[i:]

        if not denoised_parts:
            return audio  # Not enough samples yet; return original

        denoised_mono = np.concatenate(denoised_parts)

        # Resample back to capture rate
        if self._capture_sr != _RNNOISE_SR:
            denoised_mono = self._resample(denoised_mono, _RNNOISE_SR, self._capture_sr)

        # Trim/pad to match original length
        original_len = original_shape[0]
        if len(denoised_mono) > original_len:
            denoised_mono = denoised_mono[:original_len]
        elif len(denoised_mono) < original_len:
            denoised_mono = np.pad(denoised_mono, (0, original_len - len(denoised_mono)))

        # Restore original shape (expand to stereo if needed)
        if audio.ndim > 1:
            n_ch = audio.shape[1]
            return np.stack([denoised_mono] * n_ch, axis=1)
        return denoised_mono

    @staticmethod
    def _resample(audio: np.ndarray, src_sr: int, dst_sr: int) -> np.ndarray:
        """Simple linear interpolation resample."""
        if src_sr == dst_sr:
            return audio
        duration = len(audio) / src_sr
        n_out = int(duration * dst_sr)
        x_in = np.linspace(0, 1, len(audio))
        x_out = np.linspace(0, 1, n_out)
        return np.interp(x_out, x_in, audio).astype(np.float32)
