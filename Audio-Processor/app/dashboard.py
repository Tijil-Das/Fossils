"""
app/dashboard.py

Main UI for Audio Processor.

Layout:
  ┌─────────────┬──────────────────────────────────────┐
  │  Sidebar    │  Main content                        │
  │  (250 px)   │  ┌─ Recording view ─────────────┐   │
  │  • Logo     │  │  Auto-scrolling waveform      │   │
  │  • Device   │  │  canvas (dark, coloured bars) │   │
  │  • Start /  │  └───────────────────────────────┘   │
  │    Stop btn │                                       │
  │  • Settings │  OR: Settings view                    │
  └─────────────┴──────────────────────────────────────┘

Waveform rendering:
  - Flet canvas.Canvas: one vertical Line per WaveformColumn.
  - Colors computed live by recorder.waveform_color() — not stored.
  - Canvas redrawn every 150 ms while recording via a background timer thread.
  - Wrapped in a horizontal-scrolling ListView; auto-scrolls to end during recording.

RAM strategy:
  - Only WaveformColumn list (2 bytes/col) lives in RAM.
  - Canvas shapes list is rebuilt from that on every redraw — never cached.
"""

from __future__ import annotations

import os
import threading
import time
from typing import Optional

import flet as ft
import flet.canvas as cv

from .audio_devices import DeviceManager, AudioDeviceInfo
from .recorder import Recorder, waveform_color
from .settings import AppSettings, RECORDING_FORMATS, BITRATE_OPTIONS

# ── Constants ─────────────────────────────────────────────────────────────────

COL_WIDTH: int = 3          # pixels wide per waveform column
COL_GAP: int = 1            # gap between columns
WAVEFORM_HEIGHT: int = 180  # canvas height in pixels
REDRAW_INTERVAL: float = 0.15   # seconds between canvas redraws during recording

_BASE_DIR = os.path.dirname(os.path.dirname(__file__))
_PNG_ICON = os.path.join(_BASE_DIR, "AppInfo", "Icon", "Rounded", "128 x 128px.png")

# ── Colours ───────────────────────────────────────────────────────────────────

_BG        = "#0d0f14"
_SIDEBAR   = "#12151c"
_SURFACE   = "#1a1e28"
_BORDER    = "#2a2f3f"
_ACCENT    = "#6c63ff"
_ACCENT2   = "#ff6584"
_TEXT      = "#e8eaf0"
_SUBTEXT   = "#8890a8"
_REC_RED   = "#ff4b6e"
_STOP_BG   = "#2d1a20"


def setup_dashboard(page: ft.Page) -> None:
    """Entry point — called once from main.py after the Flet page is ready."""

    page.title = "Audio Processor"
    page.theme_mode = ft.ThemeMode.DARK
    page.window.width = 1180
    page.window.height = 640
    page.bgcolor = _BG
    page.padding = 0
    page.fonts = {
        "Inter": "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
    }

    icon_path = os.path.join(_BASE_DIR, "AppInfo", "Icon", "Rounded", "icon.ico")
    if os.path.exists(icon_path):
        page.window.icon = icon_path

    def on_window_event(e):
        if e.data == "close":
            page.window.visible = False
            page.update()

    page.window.on_event = on_window_event

    # ── State ─────────────────────────────────────────────────────────────────

    settings = AppSettings.load()
    device_mgr = DeviceManager()
    recorder = Recorder()

    active_device: Optional[AudioDeviceInfo] = None
    _view = {"current": "main"}          # "main" | "settings"
    _redraw_thread: Optional[threading.Thread] = None
    _stop_redraw = threading.Event()

    def _resolve_device() -> Optional[AudioDeviceInfo]:
        """Return preferred device if plugged in, else system default."""
        if settings.preferred_device_fingerprint:
            d = device_mgr.get_device_by_fingerprint(settings.preferred_device_fingerprint)
            if d:
                return d
        return device_mgr.get_default_input_device()

    # ── Waveform canvas ───────────────────────────────────────────────────────

    waveform_canvas = cv.Canvas(
        shapes=[],
        width=0,
        height=WAVEFORM_HEIGHT,
        expand=False,
    )

    waveform_scroll = ft.ListView(
        controls=[waveform_canvas],
        horizontal=True,
        expand=True,
        auto_scroll=True,
    )

    waveform_container = ft.Container(
        content=waveform_scroll,
        height=WAVEFORM_HEIGHT + 2,
        expand=True,
        bgcolor=_BG,
        border=ft.border.all(1, _BORDER),
        border_radius=12,
        visible=False,
        clip_behavior=ft.ClipBehavior.HARD_EDGE,
    )

    idle_hint = ft.Container(
        content=ft.Column(
            controls=[
                ft.Icon(ft.icons.GRAPHIC_EQ, size=60, color=_BORDER),
                ft.Text(
                    "Press Start Recording to begin",
                    color=_SUBTEXT, size=15,
                    text_align=ft.TextAlign.CENTER,
                ),
            ],
            alignment=ft.MainAxisAlignment.CENTER,
            horizontal_alignment=ft.CrossAxisAlignment.CENTER,
            spacing=16,
        ),
        expand=True,
        alignment=ft.alignment.center,
    )

    def _redraw_waveform() -> None:
        """Rebuild canvas shapes from the compact waveform_data list."""
        data = recorder.waveform_data          # list of WaveformColumn
        n = len(data)
        if n == 0:
            return

        step = COL_WIDTH + COL_GAP
        total_width = n * step

        shapes: list = []
        cx_y = WAVEFORM_HEIGHT / 2

        for i, col in enumerate(data):
            x = i * step + COL_WIDTH / 2
            amp = max(abs(col.min_amp), abs(col.max_amp)) / 127.0
            color = waveform_color(i, amp)

            top    = cx_y - max(1, abs(col.max_amp) / 127 * cx_y)
            bottom = cx_y + max(1, abs(col.min_amp) / 127 * cx_y)

            shapes.append(
                cv.Line(
                    x1=x, y1=top,
                    x2=x, y2=bottom,
                    paint=cv.Paint(
                        color=color,
                        stroke_width=COL_WIDTH,
                        stroke_cap=ft.StrokeCap.ROUND,
                    ),
                )
            )

        # Silent-level centre line
        shapes.append(
            cv.Line(
                x1=0, y1=cx_y,
                x2=total_width, y2=cx_y,
                paint=cv.Paint(color=_BORDER, stroke_width=1),
            )
        )

        waveform_canvas.shapes = shapes
        waveform_canvas.width = max(total_width, page.window.width - 280)
        page.update()

    def _redraw_loop() -> None:
        while not _stop_redraw.wait(REDRAW_INTERVAL):
            if recorder.is_recording:
                try:
                    _redraw_waveform()
                except Exception:
                    pass

    # ── Sidebar refs (set later) ──────────────────────────────────────────────

    device_name_text = ft.Text("", size=12, color=_SUBTEXT, max_lines=2, overflow=ft.TextOverflow.ELLIPSIS)
    record_btn = ft.ElevatedButton(
        text="Start Recording",
        icon=ft.icons.FIBER_MANUAL_RECORD,
        icon_color=_REC_RED,
        width=210,
        height=52,
        style=ft.ButtonStyle(
            color={ft.MaterialState.DEFAULT: _TEXT},
            bgcolor={ft.MaterialState.DEFAULT: _SURFACE},
            overlay_color=ft.colors.with_opacity(0.06, _ACCENT),
            shape=ft.RoundedRectangleBorder(radius=12),
            shadow_color=_ACCENT,
            elevation={"pressed": 0, "": 4},
        ),
    )
    elapsed_text = ft.Text("", size=11, color=_SUBTEXT)

    # ── Recording control ─────────────────────────────────────────────────────

    _elapsed_timer: Optional[threading.Thread] = None
    _stop_elapsed = threading.Event()
    _rec_start_time: float = 0.0

    def _elapsed_loop() -> None:
        while not _stop_elapsed.wait(1.0):
            secs = int(time.time() - _rec_start_time)
            h, m, s = secs // 3600, (secs % 3600) // 60, secs % 60
            elapsed_text.value = f"● {h:02d}:{m:02d}:{s:02d}"
            try:
                page.update()
            except Exception:
                pass

    def _start_recording(e) -> None:
        nonlocal active_device, _redraw_thread, _elapsed_timer, _rec_start_time

        active_device = _resolve_device()
        if not active_device:
            _show_snack("No input device found!", error=True)
            return

        channels = settings.channels
        sample_rate = int(active_device.default_sample_rate) or 44100
        if sample_rate not in (8000, 16000, 22050, 44100, 48000, 96000):
            sample_rate = 44100

        recorder.start(
            device_index=active_device.index,
            sample_rate=sample_rate,
            channels=channels,
            fmt=settings.recording_format,
            bitrate_kbps=settings.bitrate_kbps,
        )

        # UI → recording state
        record_btn.text = "Stop Recording"
        record_btn.icon = ft.icons.STOP
        record_btn.icon_color = _REC_RED
        record_btn.style.bgcolor = {ft.MaterialState.DEFAULT: _STOP_BG}
        idle_hint.visible = False
        waveform_container.visible = True

        # Start redraw loop
        _stop_redraw.clear()
        _redraw_thread = threading.Thread(target=_redraw_loop, daemon=True)
        _redraw_thread.start()

        # Start elapsed timer
        _rec_start_time = time.time()
        _stop_elapsed.clear()
        _elapsed_timer = threading.Thread(target=_elapsed_loop, daemon=True)
        _elapsed_timer.start()

        page.update()

    def _stop_recording(e) -> None:
        nonlocal _redraw_thread, _elapsed_timer

        _stop_redraw.set()
        _stop_elapsed.set()
        output_path = recorder.stop()

        # Final redraw
        try:
            _redraw_waveform()
        except Exception:
            pass

        # UI → idle state
        record_btn.text = "Start Recording"
        record_btn.icon = ft.icons.FIBER_MANUAL_RECORD
        record_btn.icon_color = _REC_RED
        record_btn.style.bgcolor = {ft.MaterialState.DEFAULT: _SURFACE}
        elapsed_text.value = ""

        if output_path:
            _show_snack(f"Saved: {os.path.basename(output_path)}")

        page.update()

    def handle_record_btn(e) -> None:
        if recorder.is_recording:
            _stop_recording(e)
        else:
            _start_recording(e)

    record_btn.on_click = handle_record_btn

    # ── Settings page ─────────────────────────────────────────────────────────

    def _build_settings_view() -> ft.Control:
        devices = device_mgr.enumerate_input_devices()

        dev_options = [ft.dropdown.Option(key="__default__", text="System Default")]
        for d in devices:
            dev_options.append(
                ft.dropdown.Option(key=d.fingerprint, text=f"{d.name}  ({d.host_api_name})")
            )

        current_fp = settings.preferred_device_fingerprint or "__default__"

        dev_dd = ft.Dropdown(
            label="Preferred Input Device",
            hint_text="Used if plugged in; falls back to system default",
            value=current_fp,
            options=dev_options,
            width=440,
            bgcolor=_SURFACE,
            border_color=_BORDER,
            focused_border_color=_ACCENT,
            label_style=ft.TextStyle(color=_SUBTEXT),
            text_style=ft.TextStyle(color=_TEXT),
        )

        fmt_dd = ft.Dropdown(
            label="Recording Format",
            value=settings.recording_format,
            options=[ft.dropdown.Option(f) for f in RECORDING_FORMATS],
            width=260,
            bgcolor=_SURFACE,
            border_color=_BORDER,
            focused_border_color=_ACCENT,
            label_style=ft.TextStyle(color=_SUBTEXT),
            text_style=ft.TextStyle(color=_TEXT),
        )

        bitrate_label = ft.Text(
            f"Bitrate: {settings.bitrate_kbps} kbps",
            color=_TEXT, size=14,
        )
        bitrate_dd = ft.Dropdown(
            label="Bitrate",
            value=str(settings.bitrate_kbps),
            options=[ft.dropdown.Option(str(b), f"{b} kbps") for b in BITRATE_OPTIONS],
            width=160,
            bgcolor=_SURFACE,
            border_color=_BORDER,
            focused_border_color=_ACCENT,
            label_style=ft.TextStyle(color=_SUBTEXT),
            text_style=ft.TextStyle(color=_TEXT),
        )

        def save_settings(e):
            fp = dev_dd.value
            settings.preferred_device_fingerprint = None if fp == "__default__" else fp
            if fp != "__default__":
                match = next((d for d in devices if d.fingerprint == fp), None)
                settings.preferred_device_name = match.name if match else None
            else:
                settings.preferred_device_name = None
            settings.recording_format = fmt_dd.value
            settings.bitrate_kbps = int(bitrate_dd.value)
            settings.save()
            _refresh_device_label()
            _show_snack("Settings saved")

        return ft.Column(
            controls=[
                ft.Text("Settings", size=22, weight=ft.FontWeight.BOLD, color=_TEXT),
                ft.Divider(color=_BORDER, height=28),

                ft.Text("Input Device", size=13, color=_SUBTEXT, weight=ft.FontWeight.W_500),
                dev_dd,
                ft.Text(
                    "If the selected device is not plugged in, the system default is used.",
                    size=11, color=_SUBTEXT,
                ),
                ft.Container(height=20),

                ft.Text("Recording", size=13, color=_SUBTEXT, weight=ft.FontWeight.W_500),
                ft.Row([fmt_dd, bitrate_dd], spacing=16),
                ft.Container(height=24),

                ft.ElevatedButton(
                    "Save Settings",
                    icon=ft.icons.SAVE_OUTLINED,
                    on_click=save_settings,
                    style=ft.ButtonStyle(
                        bgcolor={ft.MaterialState.DEFAULT: _ACCENT},
                        color={ft.MaterialState.DEFAULT: "#ffffff"},
                        shape=ft.RoundedRectangleBorder(radius=10),
                    ),
                ),
            ],
            spacing=10,
            scroll=ft.ScrollMode.AUTO,
        )

    # ── Main content switcher ─────────────────────────────────────────────────

    main_body = ft.Column(
        controls=[idle_hint, waveform_container],
        expand=True,
    )

    settings_body_ref: list = []    # holds current settings Column

    content_area = ft.Container(
        content=main_body,
        expand=True,
        padding=ft.padding.all(32),
    )

    def _show_main(e=None):
        _view["current"] = "main"
        content_area.content = main_body
        page.update()

    def _show_settings(e=None):
        _view["current"] = "settings"
        sv = _build_settings_view()
        settings_body_ref.clear()
        settings_body_ref.append(sv)
        content_area.content = ft.Container(
            content=sv,
            expand=True,
            padding=ft.padding.all(32),
        )
        page.update()

    # ── Helper ────────────────────────────────────────────────────────────────

    def _show_snack(msg: str, error: bool = False) -> None:
        page.snack_bar = ft.SnackBar(
            content=ft.Text(msg, color="#ffffff"),
            bgcolor=_REC_RED if error else "#2e7d32",
            duration=3000,
        )
        page.snack_bar.open = True
        page.update()

    def _refresh_device_label() -> None:
        d = _resolve_device()
        if d:
            device_name_text.value = d.name
        else:
            device_name_text.value = "No device found"
        try:
            page.update()
        except Exception:
            pass

    _refresh_device_label()

    # ── Sidebar ───────────────────────────────────────────────────────────────

    logo_row = ft.Row(
        controls=[
            ft.Image(src=_PNG_ICON, width=34, height=34, border_radius=8)
            if os.path.exists(_PNG_ICON)
            else ft.Icon(ft.icons.AUDIOTRACK, size=28, color=_ACCENT),
            ft.Column(
                controls=[
                    ft.Text("Audio Processor", size=15, weight=ft.FontWeight.BOLD, color=_TEXT),
                ],
                spacing=0,
            ),
        ],
        spacing=10,
    )

    device_section = ft.Column(
        controls=[
            ft.Text("INPUT DEVICE", size=10, color=_SUBTEXT, weight=ft.FontWeight.W_600,
                    letter_spacing=1.2),
            ft.Container(
                content=ft.Row(
                    controls=[
                        ft.Icon(ft.icons.MIC, size=14, color=_ACCENT),
                        device_name_text,
                    ],
                    spacing=6,
                    vertical_alignment=ft.CrossAxisAlignment.START,
                ),
                padding=ft.padding.symmetric(vertical=6, horizontal=10),
                bgcolor=_SURFACE,
                border_radius=8,
                border=ft.border.all(1, _BORDER),
            ),
        ],
        spacing=8,
    )

    nav_buttons = ft.Column(
        controls=[
            ft.TextButton(
                content=ft.Row(
                    controls=[ft.Icon(ft.icons.HOME_OUTLINED, size=16, color=_SUBTEXT),
                               ft.Text("Recording", size=13, color=_SUBTEXT)],
                    spacing=8,
                ),
                on_click=_show_main,
            ),
            ft.TextButton(
                content=ft.Row(
                    controls=[ft.Icon(ft.icons.SETTINGS_OUTLINED, size=16, color=_SUBTEXT),
                               ft.Text("Settings", size=13, color=_SUBTEXT)],
                    spacing=8,
                ),
                on_click=_show_settings,
            ),
        ],
        spacing=2,
    )

    sidebar = ft.Container(
        width=240,
        bgcolor=_SIDEBAR,
        padding=ft.padding.symmetric(vertical=28, horizontal=18),
        border=ft.border.only(right=ft.BorderSide(1, _BORDER)),
        content=ft.Column(
            controls=[
                logo_row,
                ft.Container(height=28),
                device_section,
                ft.Container(height=20),
                record_btn,
                elapsed_text,
                ft.Container(expand=True),
                ft.Divider(color=_BORDER, height=24),
                nav_buttons,
            ],
            expand=True,
        ),
    )

    # ── Root layout ───────────────────────────────────────────────────────────

    page.add(
        ft.Row(
            controls=[sidebar, content_area],
            expand=True,
            spacing=0,
        )
    )
