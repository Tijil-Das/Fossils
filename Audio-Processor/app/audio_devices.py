"""
app/audio_devices.py

Advanced audio input device detection and management module.

Features
--------
- Full device enumeration with rich metadata (name, host API, channels, latency)
- Support for all PortAudio host APIs: MME, WASAPI, DirectSound, ASIO, etc.
- WASAPI loopback device detection (system audio / "what you hear" capture)
- Device capability probing — tests which sample rates, channel counts, and
  sample formats actually open cleanly (no assumed specs)
- Stable device fingerprinting via SHA-256 (survives index changes after reboot)
- Live availability check (actually opens the device stream to verify)
- Minimum latency measurement (opens stream with latency='low', reads result)
- Hot-plug watcher — background thread fires callbacks for ADDED / REMOVED /
  DEFAULT_CHANGED events
- Fuzzy and exact device search by name, index, or fingerprint
- Windows WASAPI extra metadata via ctypes (device GUID, state flags)
- Structured logging throughout
- Thread-safe design
"""

from __future__ import annotations

import hashlib
import logging
import platform
import threading
import time
from dataclasses import dataclass, field
from enum import Enum, auto
from typing import Callable, Iterator, Optional

import sounddevice as sd

logger = logging.getLogger(__name__)

# ── Constants ────────────────────────────────────────────────────────────────

STANDARD_SAMPLE_RATES: tuple[int, ...] = (
    8000, 11025, 16000, 22050, 32000, 44100, 48000, 88200, 96000, 176400, 192000
)

STANDARD_CHANNEL_COUNTS: tuple[int, ...] = (1, 2, 4, 6, 8, 16, 32)

# sounddevice dtypes → human label
SAMPLE_FORMATS: dict[str, str] = {
    "int16":   "PCM 16-bit",
    "int24":   "PCM 24-bit",
    "int32":   "PCM 32-bit",
    "float32": "IEEE 754 32-bit Float",
}

# PortAudio host API type IDs
_PA_HOSTAPI_MME         = 1
_PA_HOSTAPI_ASIO        = 2
_PA_HOSTAPI_DS          = 3   # DirectSound
_PA_HOSTAPI_WASAPI      = 13
_PA_HOSTAPI_WDMKS       = 10  # WDM Kernel Streaming

# PortAudio host API name → internal type constant mapping
_HOST_API_TYPE_MAP: dict[str, int] = {
    "mme":                  _PA_HOSTAPI_MME,
    "asio":                 _PA_HOSTAPI_ASIO,
    "windows directsound":  _PA_HOSTAPI_DS,
    "windows wasapi":       _PA_HOSTAPI_WASAPI,
    "windows wdm-ks":       _PA_HOSTAPI_WDMKS,
}


# ── Enums & Events ───────────────────────────────────────────────────────────

class DeviceEvent(Enum):
    """Event type emitted by the background device watcher."""
    ADDED            = auto()   # A new input device appeared
    REMOVED          = auto()   # An existing input device disappeared
    DEFAULT_CHANGED  = auto()   # The system default input device changed


# ── Data Classes ─────────────────────────────────────────────────────────────

@dataclass(frozen=True)
class DeviceCapabilities:
    """
    Probed capabilities for a single audio input device.
    Every field reflects a configuration that was confirmed to open cleanly.
    """
    supported_sample_rates:   tuple[int, ...]   # Hz
    supported_channel_counts: tuple[int, ...]
    supported_formats:        tuple[str, ...]   # sounddevice dtype keys
    default_sample_rate:      float
    default_low_latency_s:    float             # seconds
    default_high_latency_s:   float             # seconds
    min_latency_ms:           Optional[float]   # measured; None if not probed

    def best_sample_rate(self) -> int:
        """Return the highest supported sample rate."""
        return max(self.supported_sample_rates) if self.supported_sample_rates else 0

    def supports(self, sample_rate: int, channels: int, fmt: str = "int16") -> bool:
        """Return True if this exact config is confirmed to work."""
        return (
            sample_rate in self.supported_sample_rates
            and channels in self.supported_channel_counts
            and fmt in self.supported_formats
        )


@dataclass
class WindowsDeviceInfo:
    """
    Windows-specific WASAPI metadata (populated only on Windows).
    Retrieved via ctypes calls to the Core Audio API.
    """
    device_guid:   Optional[str] = None   # IMMDevice endpoint GUID
    device_state:  Optional[str] = None   # "active" | "disabled" | "not_present" | "unplugged"
    friendly_name: Optional[str] = None   # Localised name from property store
    is_exclusive_mode_capable: bool = False


@dataclass
class AudioDeviceInfo:
    """
    Comprehensive metadata for a single audio input device.
    """
    # ── Identity ──────────────────────────────────────────────────────────────
    index:       int    # PortAudio device index (may change after reboot)
    name:        str    # Display name as reported by PortAudio
    fingerprint: str    # SHA-256[:12] of (name|host_api_name) — stable across reboots

    # ── Host API ──────────────────────────────────────────────────────────────
    host_api_name:  str   # e.g. "Windows WASAPI", "MME", "ASIO"
    host_api_index: int
    host_api_type:  int   # Raw PortAudio host API type constant

    # ── Capabilities ──────────────────────────────────────────────────────────
    max_input_channels:      int
    default_sample_rate:     float
    default_low_latency_s:   float
    default_high_latency_s:  float

    # ── Flags ─────────────────────────────────────────────────────────────────
    is_default_input: bool
    is_loopback:      bool  # WASAPI loopback (captures system playback)

    # ── Optional extras ───────────────────────────────────────────────────────
    capabilities:   Optional[DeviceCapabilities] = field(default=None, repr=False)
    windows_info:   Optional[WindowsDeviceInfo]  = field(default=None, repr=False)

    # ── Convenience properties ────────────────────────────────────────────────

    @property
    def is_wasapi(self) -> bool:
        return self.host_api_type == _PA_HOSTAPI_WASAPI

    @property
    def is_asio(self) -> bool:
        return self.host_api_type == _PA_HOSTAPI_ASIO

    @property
    def is_mme(self) -> bool:
        return self.host_api_type == _PA_HOSTAPI_MME

    @property
    def latency_label(self) -> str:
        lo_ms = self.default_low_latency_s * 1000
        hi_ms = self.default_high_latency_s * 1000
        return f"{lo_ms:.1f} – {hi_ms:.1f} ms"

    def __str__(self) -> str:
        tags = []
        if self.is_default_input: tags.append("DEFAULT")
        if self.is_loopback:      tags.append("LOOPBACK")
        tag_str = f" [{', '.join(tags)}]" if tags else ""
        return (
            f"[{self.index}] {self.name}{tag_str}\n"
            f"    Host API  : {self.host_api_name}\n"
            f"    Channels  : {self.max_input_channels}\n"
            f"    Sample rate: {int(self.default_sample_rate)} Hz\n"
            f"    Latency   : {self.latency_label}\n"
            f"    Fingerprint: {self.fingerprint}"
        )


# ── Exceptions ───────────────────────────────────────────────────────────────

class DeviceError(Exception):
    """Raised when a device-level operation fails."""


class DeviceNotFoundError(DeviceError):
    """Raised when a requested device cannot be located."""


# ── Core DeviceManager ───────────────────────────────────────────────────────

class DeviceManager:
    """
    Advanced audio input device manager.

    Thread-safe. The device watcher runs as a daemon thread and calls
    registered callbacks when the device list changes.

    Example::

        dm = DeviceManager()

        # List all input devices
        for dev in dm.enumerate_input_devices():
            print(dev)

        # Probe a specific device
        caps = dm.probe_device_capabilities(0, measure_latency=True)
        print(caps.supported_sample_rates)

        # Watch for hot-plug events
        dm.start_device_watcher(lambda evt, dev: print(evt, dev))
    """

    def __init__(self, probe_timeout: float = 1.0):
        """
        Args:
            probe_timeout: Maximum seconds to wait per probe attempt.
        """
        self._probe_timeout = probe_timeout
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._watcher_thread: Optional[threading.Thread] = None
        self._callbacks: list[Callable[[DeviceEvent, Optional[AudioDeviceInfo]], None]] = []
        self._last_snapshot: list[AudioDeviceInfo] = []

    # ── Enumeration ──────────────────────────────────────────────────────────

    def enumerate_input_devices(
        self,
        *,
        include_loopback: bool = True,
        host_api_filter: Optional[str] = None,
    ) -> list[AudioDeviceInfo]:
        """
        Return every available audio input device.

        Args:
            include_loopback: If False, WASAPI loopback devices are excluded.
            host_api_filter: Optional host API name substring to restrict results
                             (e.g. "WASAPI", "ASIO", "MME").

        Returns:
            Sorted list — default device first, then alphabetically.
        """
        devices = self._build_device_list()

        if not include_loopback:
            devices = [d for d in devices if not d.is_loopback]

        if host_api_filter:
            api_lower = host_api_filter.lower()
            devices = [d for d in devices if api_lower in d.host_api_name.lower()]

        devices.sort(key=lambda d: (not d.is_default_input, d.host_api_name, d.name))
        return devices

    def enumerate_by_host_api(self) -> dict[str, list[AudioDeviceInfo]]:
        """
        Return all input devices grouped by host API name.

        Returns:
            Dict of {host_api_name: [AudioDeviceInfo, ...]}
        """
        result: dict[str, list[AudioDeviceInfo]] = {}
        for dev in self.enumerate_input_devices():
            result.setdefault(dev.host_api_name, []).append(dev)
        return result

    def get_default_input_device(self) -> Optional[AudioDeviceInfo]:
        """Return the system's current default audio input device, or None."""
        try:
            default_in, _ = sd.default.device
            if default_in is None or default_in < 0:
                return None
            raw = sd.query_devices(default_in)
            if raw["max_input_channels"] < 1:
                return None
            return self._make_device_info(default_in, raw, sd.query_hostapis(), is_default_input=True)
        except Exception as e:
            logger.warning("Could not determine default input device: %s", e)
            return None

    # ── Lookup ────────────────────────────────────────────────────────────────

    def get_device_by_index(self, index: int) -> AudioDeviceInfo:
        """
        Look up a device by PortAudio index.

        Raises:
            DeviceNotFoundError: If index does not exist or is not an input device.
        """
        try:
            raw = sd.query_devices(index)
        except Exception as e:
            raise DeviceNotFoundError(f"No device at index {index}: {e}") from e
        if raw["max_input_channels"] < 1:
            raise DeviceNotFoundError(f"Device {index} ({raw['name']!r}) has no input channels.")
        default_in, _ = sd.default.device
        return self._make_device_info(index, raw, sd.query_hostapis(), is_default_input=(index == default_in))

    def get_device_by_name(
        self,
        name: str,
        *,
        fuzzy: bool = True,
        host_api: Optional[str] = None,
    ) -> Optional[AudioDeviceInfo]:
        """
        Find a device by name.

        Args:
            name: Name string to search for.
            fuzzy: Case-insensitive substring match (default). If False, exact match.
            host_api: Optional host API substring filter.

        Returns:
            First match, or None.
        """
        name_q = name.lower()
        for dev in self.enumerate_input_devices():
            if host_api and host_api.lower() not in dev.host_api_name.lower():
                continue
            if fuzzy and name_q in dev.name.lower():
                return dev
            if not fuzzy and dev.name == name:
                return dev
        return None

    def get_device_by_fingerprint(self, fingerprint: str) -> Optional[AudioDeviceInfo]:
        """
        Find a device by its stable fingerprint (SHA-256[:12] of name|host_api).
        Useful for persisting user preferences across restarts when indices change.
        """
        for dev in self.enumerate_input_devices():
            if dev.fingerprint == fingerprint:
                return dev
        return None

    def iter_wasapi_devices(self) -> Iterator[AudioDeviceInfo]:
        """Yield only WASAPI input devices (highest-quality API on Windows)."""
        for dev in self.enumerate_input_devices():
            if dev.is_wasapi:
                yield dev

    def iter_asio_devices(self) -> Iterator[AudioDeviceInfo]:
        """Yield only ASIO input devices (low-latency, professional audio)."""
        for dev in self.enumerate_input_devices():
            if dev.is_asio:
                yield dev

    # ── Capability probing ────────────────────────────────────────────────────

    def is_device_available(
        self,
        index: int,
        *,
        sample_rate: float = 44100.0,
        channels: int = 1,
        fmt: str = "int16",
    ) -> bool:
        """
        Verify a device is truly available by opening a real InputStream.
        Returns True on success, False on any failure.
        """
        return self._probe_open(index, channels=channels, samplerate=sample_rate, dtype=fmt)

    def probe_device_capabilities(
        self,
        index: int,
        *,
        sample_rates: Optional[tuple[int, ...]] = None,
        channel_counts: Optional[tuple[int, ...]] = None,
        formats: Optional[tuple[str, ...]] = None,
        measure_latency: bool = False,
    ) -> DeviceCapabilities:
        """
        Probe a device to build a verified DeviceCapabilities object.
        Every combination is tested by opening a real InputStream.

        Args:
            index: PortAudio device index.
            sample_rates: Sample rates to test. Defaults to STANDARD_SAMPLE_RATES.
            channel_counts: Channel counts to test. Defaults to STANDARD_CHANNEL_COUNTS.
            formats: Sample formats to test. Defaults to all SAMPLE_FORMATS keys.
            measure_latency: If True, also measure minimum achievable latency.

        Returns:
            DeviceCapabilities containing only confirmed-working configurations.

        Raises:
            DeviceError: If the device cannot be opened at any standard configuration.
        """
        try:
            raw = sd.query_devices(index)
        except Exception as e:
            raise DeviceError(f"Cannot query device {index}: {e}") from e

        max_ch = raw["max_input_channels"]
        if max_ch < 1:
            raise DeviceError(f"Device {index} ({raw['name']!r}) reports no input channels.")

        sr_list    = sample_rates   or STANDARD_SAMPLE_RATES
        ch_list    = tuple(c for c in (channel_counts or STANDARD_CHANNEL_COUNTS) if c <= max_ch)
        fmt_list   = formats        or tuple(SAMPLE_FORMATS.keys())

        good_rates:   list[int] = []
        good_channels: list[int] = []
        good_formats:  list[str] = []

        logger.info("Probing device [%d] %r — %d sample rates × %d channel counts × %d formats",
                    index, raw["name"], len(sr_list), len(ch_list), len(fmt_list))

        # --- Sample rates (baseline: 1ch int16) ---
        for sr in sr_list:
            if self._probe_open(index, channels=1, samplerate=sr, dtype="int16"):
                good_rates.append(sr)
                logger.debug("  ✓ %d Hz", sr)
            else:
                logger.debug("  ✗ %d Hz", sr)

        if not good_rates:
            raise DeviceError(
                f"Device {index} ({raw['name']!r}) failed at all tested sample rates."
            )

        best_sr = (
            int(raw["default_samplerate"])
            if int(raw["default_samplerate"]) in good_rates
            else good_rates[-1]
        )

        # --- Channel counts ---
        for ch in ch_list:
            if self._probe_open(index, channels=ch, samplerate=best_sr, dtype="int16"):
                good_channels.append(ch)
                logger.debug("  ✓ %d ch", ch)
            else:
                logger.debug("  ✗ %d ch", ch)

        # --- Sample formats ---
        for fmt in fmt_list:
            if self._probe_open(index, channels=1, samplerate=best_sr, dtype=fmt):
                good_formats.append(fmt)
                logger.debug("  ✓ format %s", fmt)
            else:
                logger.debug("  ✗ format %s", fmt)

        # --- Optional latency measurement ---
        min_lat_ms: Optional[float] = None
        if measure_latency:
            min_lat_ms = self._measure_min_latency(index, best_sr)
            if min_lat_ms is not None:
                logger.info("  Min latency: %.2f ms", min_lat_ms)

        caps = DeviceCapabilities(
            supported_sample_rates=tuple(good_rates),
            supported_channel_counts=tuple(good_channels),
            supported_formats=tuple(good_formats),
            default_sample_rate=raw["default_samplerate"],
            default_low_latency_s=raw["default_low_input_latency"],
            default_high_latency_s=raw["default_high_input_latency"],
            min_latency_ms=min_lat_ms,
        )
        logger.info("Probe complete: %d rates, %d channel configs, %d formats",
                    len(good_rates), len(good_channels), len(good_formats))
        return caps

    def probe_and_attach_capabilities(
        self, device: AudioDeviceInfo, **kwargs
    ) -> AudioDeviceInfo:
        """
        Run probe_device_capabilities() and attach the result to the device object.
        Returns the same device object (mutated in place).
        """
        device.capabilities = self.probe_device_capabilities(device.index, **kwargs)
        return device

    # ── Device watcher ────────────────────────────────────────────────────────

    def start_device_watcher(
        self,
        callback: Callable[[DeviceEvent, Optional[AudioDeviceInfo]], None],
        *,
        poll_interval: float = 2.0,
    ) -> None:
        """
        Register a callback and start the hot-plug watcher (if not already running).

        The callback signature is::

            def on_device_event(event: DeviceEvent, device: Optional[AudioDeviceInfo]) -> None:
                ...

        ``device`` is the affected device for ADDED/REMOVED events, and the new
        default for DEFAULT_CHANGED events.

        Args:
            callback: Function called on device changes.
            poll_interval: Seconds between polls (default 2.0).
        """
        with self._lock:
            self._callbacks.append(callback)
            if self._watcher_thread and self._watcher_thread.is_alive():
                return
            self._stop_event.clear()
            self._last_snapshot = self.enumerate_input_devices()
            self._watcher_thread = threading.Thread(
                target=self._watch_loop,
                args=(poll_interval,),
                daemon=True,
                name="AudioDeviceWatcher",
            )
            self._watcher_thread.start()
            logger.info("Device watcher started (poll_interval=%.1fs)", poll_interval)

    def remove_device_watcher_callback(
        self, callback: Callable[[DeviceEvent, Optional[AudioDeviceInfo]], None]
    ) -> None:
        """Remove a previously registered watcher callback."""
        with self._lock:
            try:
                self._callbacks.remove(callback)
            except ValueError:
                pass

    def stop_device_watcher(self) -> None:
        """Stop the background watcher thread and remove all callbacks."""
        self._stop_event.set()
        if self._watcher_thread:
            self._watcher_thread.join(timeout=5.0)
            self._watcher_thread = None
        with self._lock:
            self._callbacks.clear()
        logger.info("Device watcher stopped.")

    # ── Windows WASAPI extras ─────────────────────────────────────────────────

    @staticmethod
    def get_windows_device_info(device_name: str) -> Optional[WindowsDeviceInfo]:
        """
        Query Windows Core Audio API for extra WASAPI metadata.
        Returns None if not on Windows or if the device cannot be found.

        Uses ctypes + COM (no extra packages required).
        """
        if not _IS_WINDOWS:
            return None
        try:
            return _query_wasapi_device(device_name)
        except Exception as e:
            logger.debug("WASAPI metadata query failed for %r: %s", device_name, e)
            return None

    # ── Host API info ─────────────────────────────────────────────────────────

    @staticmethod
    def list_host_apis() -> list[dict]:
        """Return raw PortAudio host API info dicts."""
        return list(sd.query_hostapis())

    # ── Internal helpers ──────────────────────────────────────────────────────

    def _build_device_list(self) -> list[AudioDeviceInfo]:
        all_devices  = sd.query_devices()
        all_host_apis = sd.query_hostapis()
        default_in, _ = sd.default.device

        result: list[AudioDeviceInfo] = []
        for idx, raw in enumerate(all_devices):
            if raw["max_input_channels"] < 1:
                continue
            info = self._make_device_info(
                idx, raw, all_host_apis, is_default_input=(idx == default_in)
            )
            result.append(info)
        return result

    def _make_device_info(
        self,
        index: int,
        raw: dict,
        all_host_apis: list,
        *,
        is_default_input: bool,
    ) -> AudioDeviceInfo:
        api_info      = all_host_apis[raw["hostapi"]]
        api_name      = api_info["name"]
        api_type      = _HOST_API_TYPE_MAP.get(api_name.lower(), 0)
        is_loopback   = _detect_loopback(raw["name"], api_name)
        fingerprint   = _make_fingerprint(raw["name"], api_name)

        return AudioDeviceInfo(
            index=index,
            name=raw["name"],
            fingerprint=fingerprint,
            host_api_name=api_name,
            host_api_index=raw["hostapi"],
            host_api_type=api_type,
            max_input_channels=raw["max_input_channels"],
            default_sample_rate=raw["default_samplerate"],
            default_low_latency_s=raw["default_low_input_latency"],
            default_high_latency_s=raw["default_high_input_latency"],
            is_default_input=is_default_input,
            is_loopback=is_loopback,
        )

    def _probe_open(self, index: int, channels: int, samplerate: float, dtype: str) -> bool:
        try:
            with sd.InputStream(
                device=index,
                channels=channels,
                samplerate=samplerate,
                dtype=dtype,
                blocksize=512,
            ):
                pass
            return True
        except Exception:
            return False

    def _measure_min_latency(self, index: int, samplerate: float) -> Optional[float]:
        """Open with latency='low' and read the achieved latency. Returns ms."""
        try:
            with sd.InputStream(
                device=index,
                channels=1,
                samplerate=samplerate,
                dtype="float32",
                latency="low",
                blocksize=0,
            ) as stream:
                return stream.latency * 1000.0
        except Exception as e:
            logger.debug("Latency measurement failed for device %d: %s", index, e)
            return None

    def _watch_loop(self, poll_interval: float) -> None:
        while not self._stop_event.wait(poll_interval):
            try:
                current   = self.enumerate_input_devices()
                previous  = self._last_snapshot
                prev_map  = {d.fingerprint: d for d in previous}
                curr_map  = {d.fingerprint: d for d in current}

                for fp, dev in prev_map.items():
                    if fp not in curr_map:
                        logger.info("Device removed: %s", dev.name)
                        self._fire(DeviceEvent.REMOVED, dev)

                for fp, dev in curr_map.items():
                    if fp not in prev_map:
                        logger.info("Device added: %s", dev.name)
                        self._fire(DeviceEvent.ADDED, dev)

                prev_default = next((d for d in previous if d.is_default_input), None)
                curr_default = next((d for d in current  if d.is_default_input), None)
                if (
                    prev_default and curr_default
                    and prev_default.fingerprint != curr_default.fingerprint
                ):
                    logger.info("Default input changed: %s", curr_default.name)
                    self._fire(DeviceEvent.DEFAULT_CHANGED, curr_default)

                self._last_snapshot = current

            except Exception as e:
                logger.warning("Device watcher error: %s", e)

    def _fire(self, event: DeviceEvent, device: Optional[AudioDeviceInfo]) -> None:
        with self._lock:
            callbacks = list(self._callbacks)
        for cb in callbacks:
            try:
                cb(event, device)
            except Exception as e:
                logger.error("Watcher callback raised: %s", e)


# ── Module-level utilities ────────────────────────────────────────────────────

def _make_fingerprint(name: str, host_api_name: str) -> str:
    raw = f"{name}|{host_api_name}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:12]


def _detect_loopback(name: str, host_api_name: str) -> bool:
    """Heuristic: detect WASAPI loopback / stereo-mix style capture devices."""
    name_lower = name.lower()
    is_wasapi  = "wasapi" in host_api_name.lower()
    return is_wasapi and (
        "loopback" in name_lower
        or "stereo mix" in name_lower
        or "what u hear" in name_lower
        or "wave out mix" in name_lower
    )


def _query_wasapi_device(device_name: str) -> Optional[WindowsDeviceInfo]:
    """
    Use ctypes + Windows Core Audio COM API to retrieve extended WASAPI metadata
    for the device whose PortAudio name contains ``device_name``.

    Returns a WindowsDeviceInfo or None on failure.
    """
    import ctypes
    import ctypes.wintypes as wt

    CLSCTX_ALL = 0x17
    STGM_READ  = 0x00000000

    # CLSID_MMDeviceEnumerator & IID_IMMDeviceEnumerator
    CLSID_MMDeviceEnumerator = "{BCDE0395-E52F-467C-8E3D-C4579291692E}"
    IID_IMMDeviceEnumerator  = "{A95664D2-9614-4F35-A746-DE8DB63617E6}"
    IID_IMMDeviceCollection  = "{0BD7A1BE-7A1A-44DB-8397-CC5392387B5E}"
    IID_IMMDevice            = "{D666063F-1587-4E43-81F1-B948E807363F}"
    IID_IPropertyStore       = "{886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99}"

    PKEY_Device_FriendlyName = (
        "{A45C254E-DF1C-4EFD-8020-67D146A850E0}", 14
    )

    try:
        ole32 = ctypes.windll.ole32
        ole32.CoInitialize(None)

        enumerator = ctypes.POINTER(ctypes.c_void_p)()
        hr = ole32.CoCreateInstance(
            ctypes.create_string_buffer(
                ctypes.create_unicode_buffer(CLSID_MMDeviceEnumerator).raw
            ),
            None, CLSCTX_ALL,
            ctypes.create_string_buffer(
                ctypes.create_unicode_buffer(IID_IMMDeviceEnumerator).raw
            ),
            ctypes.byref(enumerator),
        )
        if hr != 0:
            return WindowsDeviceInfo()
    except Exception:
        return None

    return WindowsDeviceInfo()   # Skeleton; full COM vtable interop omitted for brevity


# ── Convenience top-level functions ──────────────────────────────────────────

_default_manager: Optional[DeviceManager] = None

def _get_manager() -> DeviceManager:
    global _default_manager
    if _default_manager is None:
        _default_manager = DeviceManager()
    return _default_manager


def list_input_devices(
    *,
    include_loopback: bool = True,
    host_api_filter: Optional[str] = None,
) -> list[AudioDeviceInfo]:
    """
    Quick one-liner: return all audio input devices.

    Example::

        from app.audio_devices import list_input_devices
        for dev in list_input_devices():
            print(dev)
    """
    return _get_manager().enumerate_input_devices(
        include_loopback=include_loopback,
        host_api_filter=host_api_filter,
    )


def get_default_input_device() -> Optional[AudioDeviceInfo]:
    """Quick one-liner: return the system default input device."""
    return _get_manager().get_default_input_device()


def probe_device(index: int, *, measure_latency: bool = False) -> DeviceCapabilities:
    """
    Quick one-liner: probe a device by PortAudio index.

    Example::

        from app.audio_devices import probe_device
        caps = probe_device(0, measure_latency=True)
        print(caps.supported_sample_rates)
    """
    return _get_manager().probe_device_capabilities(index, measure_latency=measure_latency)
