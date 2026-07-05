"""
Audio Processor - Main Entry Point

Zero-flash tray startup.

Root cause of the flash: flet_runtime calls asyncio.create_subprocess_exec()
to launch flet.exe, but without STARTUPINFO SW_HIDE. Even with
FLET_HIDE_WINDOW_ON_START env var, the Win32 window may flash before
the Flutter app reads the env var.

Fix: Monkey-patch asyncio.create_subprocess_exec() to inject SW_HIDE into
STARTUPINFO for the flet.exe process. The window is created hidden at the
OS level — before Flutter's code runs — making flash physically impossible.

Tray is on the main thread; Flet is on a background thread.
signal.signal() is patched to be no-op when called from non-main thread.
"""

import os
import sys
import time
import signal
import asyncio
import subprocess
import threading
import psutil

import pystray
from PIL import Image as PILImage

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PNG_ICON = os.path.join(BASE_DIR, "AppInfo", "Icon", "Rounded", "128 x 128px.png")
APP_NAME = "Audio Processor"

# ── Patch 1: signal.signal ────────────────────────────────────────────────────
# Flet calls signal.signal(SIGINT, ...) which crashes on non-main threads.
_orig_signal = signal.signal
def _safe_signal(sig, handler):
    try:
        return _orig_signal(sig, handler)
    except (ValueError, OSError):
        pass
signal.signal = _safe_signal

# ── Patch 2: asyncio.create_subprocess_exec ───────────────────────────────────
# Inject STARTUPINFO SW_HIDE for flet.exe so its Win32 window is created
# in a hidden state before Flutter renders anything — zero OS-level flash.
_orig_cse = asyncio.create_subprocess_exec

async def _hidden_create_subprocess_exec(*args, **kwargs):
    cmd = str(args[0]) if args else ""
    if "flet" in cmd.lower():
        si = subprocess.STARTUPINFO()
        si.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        si.wShowWindow = 0  # SW_HIDE
        kwargs.setdefault("startupinfo", si)
    return await _orig_cse(*args, **kwargs)

asyncio.create_subprocess_exec = _hidden_create_subprocess_exec

# ── Now safe to import flet ───────────────────────────────────────────────────
import flet as ft

_page = None
_tray = None


def _show_window(icon=None, item=None):
    """Left-click / 'Open': reveal the Flet window."""
    global _page
    deadline = time.time() + 10.0
    while _page is None and time.time() < deadline:
        time.sleep(0.05)
    if _page:
        _page.window.visible = True
        _page.window.to_front()
        _page.update()


def _quit_app(icon=None, item=None):
    """'Close': terminate all child processes and exit."""
    if icon:
        icon.stop()
    try:
        parent = psutil.Process(os.getpid())
        for child in parent.children(recursive=True):
            child.kill()
    except Exception:
        pass
    os._exit(0)


def _flet_main(page: ft.Page):
    global _page
    _page = page
    # Keep window hidden — flet.exe was already launched with SW_HIDE,
    # so this is belt-and-suspenders.
    page.window.visible = False
    page.window.prevent_close = True

    from app.dashboard import setup_dashboard
    setup_dashboard(page)


def _run_flet():
    # FLET_APP_HIDDEN sets FLET_HIDE_WINDOW_ON_START env var inside flet.exe
    # (third layer of protection alongside the SW_HIDE startupinfo patch).
    ft.app(target=_flet_main, name=APP_NAME, view=ft.AppView.FLET_APP_HIDDEN)


if __name__ == "__main__":
    # Start Flet in background thread
    threading.Thread(target=_run_flet, daemon=True).start()

    # Build tray icon
    icon_img = (PILImage.open(PNG_ICON).convert("RGBA")
                if os.path.exists(PNG_ICON)
                else PILImage.new("RGBA", (64, 64), (255, 120, 0, 255)))

    _tray = pystray.Icon(
        "audio_processor",
        icon_img,
        APP_NAME,
        menu=pystray.Menu(
            pystray.MenuItem("Open", _show_window, default=True),
            pystray.MenuItem("Close", _quit_app),
        ),
    )

    # ONE startup notification
    def _notify_once():
        time.sleep(1.0)
        try:
            _tray.notify("Audio Processor is running in the background.", APP_NAME)
        except Exception:
            pass
    threading.Thread(target=_notify_once, daemon=True).start()

    _tray.run()  # Blocks on main thread
