"""
app/hardware_fingerprint.py

Generate a stable, machine-unique hardware hash.

Collects: CPU name, MAC address, Windows disk serial (wmic),
motherboard serial (wmic), BIOS serial (wmic).
Combines them deterministically and returns a SHA-256[:16] hex string.

If a wmic call fails (e.g. non-Windows, permissions), that component is
skipped and the remaining ones still produce a usable hash.
"""

from __future__ import annotations

import hashlib
import platform
import subprocess
import uuid
from functools import lru_cache


def _wmic(query: str) -> str:
    """Run a wmic query, return the first non-empty value line or ''."""
    try:
        out = subprocess.check_output(
            ["wmic"] + query.split(),
            stderr=subprocess.DEVNULL,
            timeout=5,
        ).decode(errors="replace")
        for line in out.splitlines():
            line = line.strip()
            if line and line.lower() not in ("", "sn", "serialnumber",
                                              "processorid", "uuid"):
                return line
    except Exception:
        pass
    return ""


@lru_cache(maxsize=1)
def get_hardware_hash() -> str:
    """
    Return a stable 16-character hex hash that identifies this hardware.
    Result is cached after the first call (process lifetime).
    """
    parts: list[str] = []

    # CPU identifier
    parts.append(platform.processor() or platform.machine())

    # MAC address (first physical NIC)
    mac = uuid.getnode()
    parts.append(f"{mac:012x}")

    # Windows: disk serial
    parts.append(_wmic("diskdrive get SerialNumber"))

    # Windows: motherboard serial
    parts.append(_wmic("baseboard get SerialNumber"))

    # Windows: BIOS serial
    parts.append(_wmic("bios get SerialNumber"))

    combined = "|".join(p.strip() for p in parts)
    return hashlib.sha256(combined.encode()).hexdigest()[:16]


def hardware_changed(stored_hash: str) -> bool:
    """Return True if current hardware hash differs from stored_hash."""
    return get_hardware_hash() != stored_hash
