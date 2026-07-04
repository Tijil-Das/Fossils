"""
app/settings.py

Application settings — persisted as JSON in the project directory.
"""

from __future__ import annotations

import json
import os
from dataclasses import asdict, dataclass, field
from typing import Optional

_SETTINGS_FILE = os.path.join(os.path.dirname(os.path.dirname(__file__)), "app_settings.json")

RECORDING_FORMATS = [
    "AAC(Stereo)",
    "AAC(Mono)",
    "MP3(Stereo)",
    "MP3(Mono)",
    "WAV(Stereo)",
    "WAV(Mono)",
]

BITRATE_OPTIONS = [32, 64, 96, 128, 160, 192, 256, 320]


@dataclass
class AppSettings:
    # Fingerprint (SHA-256[:12]) of the preferred input device.
    # None = always use the system default.
    preferred_device_fingerprint: Optional[str] = None
    preferred_device_name: Optional[str] = None   # Human label for display only

    recording_format: str = "AAC(Stereo)"         # From RECORDING_FORMATS
    bitrate_kbps: int = 128

    # Transcription
    auto_transcribe: bool = True
    whisper_model: str = "small"

    def save(self) -> None:
        try:
            with open(_SETTINGS_FILE, "w", encoding="utf-8") as f:
                json.dump(asdict(self), f, indent=2)
        except Exception as e:
            print(f"[Settings] Could not save: {e}")

    @classmethod
    def load(cls) -> "AppSettings":
        try:
            if os.path.exists(_SETTINGS_FILE):
                with open(_SETTINGS_FILE, encoding="utf-8") as f:
                    data = json.load(f)
                return cls(**{k: v for k, v in data.items() if k in cls.__dataclass_fields__})
        except Exception as e:
            print(f"[Settings] Could not load: {e}")
        return cls()

    @property
    def channels(self) -> int:
        return 1 if "Mono" in self.recording_format else 2

    @property
    def audio_format_ext(self) -> str:
        if self.recording_format.startswith("AAC"):
            return "m4a"
        if self.recording_format.startswith("MP3"):
            return "mp3"
        return "wav"
