"""
app/dashboard.py  (full rewrite)

UI layout:
  ┌────────────┬──────────────────────────────────────────────┐
  │  Sidebar   │  Main content (routed)                       │
  │  • Logo    │  Recording view:                             │
  │  • Device  │    [Audio] [Transcription] toggle            │
  │  • Start/  │    ┌─ Waveform canvas ─────────────────┐    │
  │    Stop    │    │  coloured bars, auto-scroll        │    │
  │  • Nav     │    └───────────────────────────────────┘    │
  │            │    OR live transcription text               │
  │            │                                              │
  │            │  Settings view (scrollable)                  │
  └────────────┴──────────────────────────────────────────────┘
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
from .whisper_models import WHISPER_MODELS, MODEL_ORDER, is_model_cached, download_model
from .benchmark import get_display_metrics, start_background_benchmark
from .transcriber import TranscriptSegment

# ── Constants ─────────────────────────────────────────────────────────────────

COL_WIDTH: int = 3
COL_GAP: int = 1
WAVEFORM_HEIGHT: int = 200
REDRAW_INTERVAL: float = 0.15

_BASE_DIR = os.path.dirname(os.path.dirname(__file__))
_PNG_ICON = os.path.join(_BASE_DIR, "AppInfo", "Icon", "Rounded", "128 x 128px.png")

# ── Colours ───────────────────────────────────────────────────────────────────
_BG       = "#0d0f14"
_SIDEBAR  = "#12151c"
_SURFACE  = "#1a1e28"
_SURFACE2 = "#202535"
_BORDER   = "#2a2f3f"
_ACCENT   = "#6c63ff"
_ACCENT2  = "#ff6584"
_TEXT     = "#e8eaf0"
_SUBTEXT  = "#8890a8"
_REC_RED  = "#ff4b6e"
_STOP_BG  = "#2d1a20"
_GREEN    = "#4caf50"
_AMBER    = "#ffb300"


def setup_dashboard(page: ft.Page) -> None:

    page.title = "Audio Processor"
    page.theme_mode = ft.ThemeMode.DARK
    page.window.width = 1200
    page.window.height = 680
    page.bgcolor = _BG
    page.padding = 0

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

    _view = {"current": "main"}          # "main" | "settings"
    _tab  = {"current": "audio"}         # "audio" | "transcription"
    _stop_redraw = threading.Event()
    _redraw_thread: list[Optional[threading.Thread]] = [None]
    _stop_elapsed = threading.Event()
    _elapsed_thread: list[Optional[threading.Thread]] = [None]
    _rec_start: list[float] = [0.0]

    # Transcript accumulation
    _transcript_segments: list[TranscriptSegment] = []
    _transcript_lock = threading.Lock()

    def _resolve_device() -> Optional[AudioDeviceInfo]:
        if settings.preferred_device_fingerprint:
            d = device_mgr.get_device_by_fingerprint(settings.preferred_device_fingerprint)
            if d:
                return d
        return device_mgr.get_default_input_device()

    # ── Waveform canvas ───────────────────────────────────────────────────────

    waveform_canvas = cv.Canvas(shapes=[], width=0, height=WAVEFORM_HEIGHT)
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
        clip_behavior=ft.ClipBehavior.HARD_EDGE,
    )

    def _redraw_waveform() -> None:
        data = recorder.waveform_data
        n = len(data)
        if n == 0:
            return
        step = COL_WIDTH + COL_GAP
        total_w = n * step
        cx_y = WAVEFORM_HEIGHT / 2
        shapes: list = [
            cv.Line(x1=0, y1=cx_y, x2=total_w, y2=cx_y,
                    paint=cv.Paint(color=_BORDER, stroke_width=1))
        ]
        for i, col in enumerate(data):
            x = i * step + COL_WIDTH / 2
            amp = max(abs(col.min_amp), abs(col.max_amp)) / 127.0
            color = waveform_color(i, amp)
            top = cx_y - max(1, abs(col.max_amp) / 127 * cx_y)
            bot = cx_y + max(1, abs(col.min_amp) / 127 * cx_y)
            shapes.append(cv.Line(
                x1=x, y1=top, x2=x, y2=bot,
                paint=cv.Paint(color=color, stroke_width=COL_WIDTH,
                               stroke_cap=ft.StrokeCap.ROUND),
            ))
        waveform_canvas.shapes = shapes
        waveform_canvas.width = max(total_w, page.window.width - 280)
        page.update()

    def _redraw_loop():
        while not _stop_redraw.wait(REDRAW_INTERVAL):
            if recorder.is_recording:
                try:
                    _redraw_waveform()
                except Exception:
                    pass

    # ── Transcription view ────────────────────────────────────────────────────

    transcript_text = ft.Text(
        "", size=15, color=_TEXT, selectable=True,
        text_align=ft.TextAlign.LEFT,
    )
    transcript_scroll = ft.ListView(
        controls=[
            ft.Container(
                content=transcript_text,
                padding=ft.padding.all(20),
            )
        ],
        expand=True,
        auto_scroll=True,
    )
    transcription_container = ft.Container(
        content=transcript_scroll,
        expand=True,
        bgcolor=_SURFACE,
        border=ft.border.all(1, _BORDER),
        border_radius=12,
    )

    def on_new_segment(seg: TranscriptSegment):
        with _transcript_lock:
            _transcript_segments.append(seg)
            mins = int(seg.start / 60)
            secs = seg.start % 60
            ts_label = f"[{mins:02d}:{secs:05.2f}]"
            current = transcript_text.value or ""
            transcript_text.value = current + f"\n{ts_label}  {seg.text}"
        try:
            page.update()
        except Exception:
            pass

    # ── View toggle (Audio / Transcription) ───────────────────────────────────

    toggle_audio_btn = ft.ElevatedButton(
        "Audio",
        style=ft.ButtonStyle(
            bgcolor={ft.MaterialState.DEFAULT: _ACCENT},
            color={ft.MaterialState.DEFAULT: "#ffffff"},
            shape=ft.RoundedRectangleBorder(radius=8),
            padding=ft.padding.symmetric(horizontal=20, vertical=8),
        ),
    )
    toggle_trans_btn = ft.ElevatedButton(
        "Transcription",
        style=ft.ButtonStyle(
            bgcolor={ft.MaterialState.DEFAULT: _SURFACE2},
            color={ft.MaterialState.DEFAULT: _SUBTEXT},
            shape=ft.RoundedRectangleBorder(radius=8),
            padding=ft.padding.symmetric(horizontal=20, vertical=8),
        ),
    )

    view_toggle_row = ft.Row(
        controls=[toggle_audio_btn, toggle_trans_btn],
        spacing=4,
        visible=settings.auto_transcribe,
    )

    def _set_tab(tab: str):
        _tab["current"] = tab
        if tab == "audio":
            toggle_audio_btn.style.bgcolor = {ft.MaterialState.DEFAULT: _ACCENT}
            toggle_audio_btn.style.color   = {ft.MaterialState.DEFAULT: "#ffffff"}
            toggle_trans_btn.style.bgcolor = {ft.MaterialState.DEFAULT: _SURFACE2}
            toggle_trans_btn.style.color   = {ft.MaterialState.DEFAULT: _SUBTEXT}
            waveform_container.visible = True
            transcription_container.visible = False
        else:
            toggle_trans_btn.style.bgcolor = {ft.MaterialState.DEFAULT: _ACCENT}
            toggle_trans_btn.style.color   = {ft.MaterialState.DEFAULT: "#ffffff"}
            toggle_audio_btn.style.bgcolor = {ft.MaterialState.DEFAULT: _SURFACE2}
            toggle_audio_btn.style.color   = {ft.MaterialState.DEFAULT: _SUBTEXT}
            waveform_container.visible = False
            transcription_container.visible = True
        page.update()

    toggle_audio_btn.on_click = lambda _: _set_tab("audio")
    toggle_trans_btn.on_click = lambda _: _set_tab("transcription")

    # ── Idle hint ─────────────────────────────────────────────────────────────

    idle_hint = ft.Container(
        content=ft.Column(
            controls=[
                ft.Icon(ft.icons.GRAPHIC_EQ, size=64, color=_BORDER),
                ft.Text("Press Start Recording", color=_SUBTEXT, size=16,
                        text_align=ft.TextAlign.CENTER),
            ],
            alignment=ft.MainAxisAlignment.CENTER,
            horizontal_alignment=ft.CrossAxisAlignment.CENTER,
            spacing=16,
        ),
        expand=True,
        alignment=ft.alignment.center,
    )

    # ── Sidebar controls ──────────────────────────────────────────────────────

    device_name_text = ft.Text("", size=12, color=_SUBTEXT, max_lines=2,
                               overflow=ft.TextOverflow.ELLIPSIS)
    elapsed_text     = ft.Text("", size=11, color=_SUBTEXT)
    record_btn = ft.ElevatedButton(
        text="Start Recording",
        icon=ft.icons.FIBER_MANUAL_RECORD,
        icon_color=_REC_RED,
        width=210, height=52,
        style=ft.ButtonStyle(
            color={ft.MaterialState.DEFAULT: _TEXT},
            bgcolor={ft.MaterialState.DEFAULT: _SURFACE},
            shape=ft.RoundedRectangleBorder(radius=12),
            elevation={"pressed": 0, "": 4},
        ),
    )

    # ── Recording control ─────────────────────────────────────────────────────

    def _elapsed_loop():
        while not _stop_elapsed.wait(1.0):
            s = int(time.time() - _rec_start[0])
            elapsed_text.value = f"● {s//3600:02d}:{(s%3600)//60:02d}:{s%60:02d}"
            try:
                page.update()
            except Exception:
                pass

    def _start_recording(e):
        active = _resolve_device()
        if not active:
            _snack("No input device found!", error=True)
            return

        channels = settings.channels
        sr = int(active.default_sample_rate) or 44100
        if sr not in (8000, 16000, 22050, 44100, 48000, 96000):
            sr = 44100

        # Reset transcript
        with _transcript_lock:
            _transcript_segments.clear()
        transcript_text.value = ""

        recorder.start(
            device_index=active.index,
            sample_rate=sr,
            channels=channels,
            fmt=settings.recording_format,
            bitrate_kbps=settings.bitrate_kbps,
            auto_transcribe=settings.auto_transcribe,
            whisper_model=settings.whisper_model,
            on_segment=on_new_segment if settings.auto_transcribe else None,
        )

        record_btn.text = "Stop Recording"
        record_btn.icon = ft.icons.STOP
        record_btn.icon_color = _REC_RED
        record_btn.style.bgcolor = {ft.MaterialState.DEFAULT: _STOP_BG}
        idle_hint.visible = False
        waveform_container.visible = (_tab["current"] == "audio")
        transcription_container.visible = (_tab["current"] == "transcription")

        _stop_redraw.clear()
        _redraw_thread[0] = threading.Thread(target=_redraw_loop, daemon=True)
        _redraw_thread[0].start()

        _rec_start[0] = time.time()
        _stop_elapsed.clear()
        _elapsed_thread[0] = threading.Thread(target=_elapsed_loop, daemon=True)
        _elapsed_thread[0].start()

        page.update()

    def _stop_recording(e):
        _stop_redraw.set()
        _stop_elapsed.set()
        out = recorder.stop()
        try:
            _redraw_waveform()
        except Exception:
            pass

        record_btn.text = "Start Recording"
        record_btn.icon = ft.icons.FIBER_MANUAL_RECORD
        record_btn.icon_color = _REC_RED
        record_btn.style.bgcolor = {ft.MaterialState.DEFAULT: _SURFACE}
        elapsed_text.value = ""

        if out:
            _snack(f"Saved: {os.path.basename(out)}")
        page.update()

    def handle_record_btn(e):
        if recorder.is_recording:
            _stop_recording(e)
        else:
            _start_recording(e)

    record_btn.on_click = handle_record_btn

    # ── Settings page ─────────────────────────────────────────────────────────

    def _build_model_card(model_name: str) -> ft.Control:
        """Build a single model info row for the settings UI."""
        info = WHISPER_MODELS[model_name]
        rt_x, ram_mb, cpu_pct, measured = get_display_metrics(
            model_name, settings.recording_format
        )

        is_selected = (model_name == settings.whisper_model)
        is_cached   = is_model_cached(model_name)
        tag         = "★ Default" if info.bundled else ("✓ Downloaded" if is_cached else "↓ Download required")

        speed_color = _GREEN if rt_x >= 1.0 else _AMBER
        source_label = "" if measured else " (estimated)"
        speed_label  = f"{rt_x:.1f}× Realtime{source_label}"

        ram_label    = f"{ram_mb/1024:.1f} GB" if ram_mb >= 1024 else f"{ram_mb} MB"
        cpu_label    = f"~{cpu_pct:.0f}% CPU"

        border_color = _ACCENT if is_selected else _BORDER
        bg_color     = _SURFACE2 if is_selected else _SURFACE

        return ft.Container(
            content=ft.Row(
                controls=[
                    ft.Column(
                        controls=[
                            ft.Row([
                                ft.Text(model_name, size=14, weight=ft.FontWeight.BOLD,
                                        color=_TEXT),
                                ft.Text(f"  {info.params_m}M params", size=11,
                                        color=_SUBTEXT),
                            ], spacing=0),
                            ft.Text(info.description, size=11, color=_SUBTEXT),
                            ft.Text(tag, size=10,
                                    color=_GREEN if is_cached else _AMBER),
                        ],
                        spacing=3,
                        expand=True,
                    ),
                    ft.Column(
                        controls=[
                            ft.Text(speed_label, size=12, color=speed_color,
                                    weight=ft.FontWeight.W_600),
                            ft.Text(ram_label, size=11, color=_SUBTEXT),
                            ft.Text(cpu_label, size=11, color=_SUBTEXT),
                        ],
                        horizontal_alignment=ft.CrossAxisAlignment.END,
                        spacing=3,
                    ),
                ],
                alignment=ft.MainAxisAlignment.SPACE_BETWEEN,
                vertical_alignment=ft.CrossAxisAlignment.CENTER,
            ),
            padding=ft.padding.symmetric(horizontal=16, vertical=12),
            bgcolor=bg_color,
            border=ft.border.all(2 if is_selected else 1, border_color),
            border_radius=10,
            on_click=lambda _, m=model_name: _select_model(m),
        )

    def _select_model(model_name: str):
        if not is_model_cached(model_name):
            # Show download confirmation dialog
            def do_download(e):
                dlg.open = False
                page.update()
                def _dl():
                    def _prog(s):
                        _snack(s)
                    download_model(model_name, progress_callback=_prog)
                    settings.whisper_model = model_name
                    settings.save()
                    _show_settings()
                threading.Thread(target=_dl, daemon=True).start()

            def cancel_download(e):
                dlg.open = False
                page.update()

            info = WHISPER_MODELS[model_name]
            dlg = ft.AlertDialog(
                title=ft.Text(f"Download {model_name}?", color=_TEXT),
                content=ft.Text(
                    f"{info.params_m}M parameters — "
                    f"will be downloaded from Hugging Face (free, open-weight model).\n\n"
                    f"Estimated size: ~{info.predicted_ram_mb} MB",
                    color=_SUBTEXT,
                ),
                actions=[
                    ft.TextButton("Cancel", on_click=cancel_download),
                    ft.ElevatedButton(
                        "Download",
                        on_click=do_download,
                        style=ft.ButtonStyle(
                            bgcolor={ft.MaterialState.DEFAULT: _ACCENT},
                            color={ft.MaterialState.DEFAULT: "#fff"},
                        ),
                    ),
                ],
                bgcolor=_SURFACE,
            )
            page.dialog = dlg
            dlg.open = True
            page.update()
        else:
            settings.whisper_model = model_name
            settings.save()
            _show_settings()

    def _build_settings_view() -> ft.Control:
        devices = device_mgr.enumerate_input_devices()
        dev_opts = [ft.dropdown.Option(key="__default__", text="System Default")]
        for d in devices:
            dev_opts.append(
                ft.dropdown.Option(key=d.fingerprint,
                                   text=f"{d.name}  ({d.host_api_name})")
            )

        dev_dd = ft.Dropdown(
            label="Preferred Input Device",
            hint_text="Falls back to system default if not plugged in",
            value=settings.preferred_device_fingerprint or "__default__",
            options=dev_opts,
            width=440,
            bgcolor=_SURFACE, border_color=_BORDER, focused_border_color=_ACCENT,
            label_style=ft.TextStyle(color=_SUBTEXT),
            text_style=ft.TextStyle(color=_TEXT),
        )
        fmt_dd = ft.Dropdown(
            label="Format", value=settings.recording_format,
            options=[ft.dropdown.Option(f) for f in RECORDING_FORMATS],
            width=230, bgcolor=_SURFACE, border_color=_BORDER,
            focused_border_color=_ACCENT,
            label_style=ft.TextStyle(color=_SUBTEXT),
            text_style=ft.TextStyle(color=_TEXT),
        )
        br_dd = ft.Dropdown(
            label="Bitrate", value=str(settings.bitrate_kbps),
            options=[ft.dropdown.Option(str(b), f"{b} kbps") for b in BITRATE_OPTIONS],
            width=160, bgcolor=_SURFACE, border_color=_BORDER,
            focused_border_color=_ACCENT,
            label_style=ft.TextStyle(color=_SUBTEXT),
            text_style=ft.TextStyle(color=_TEXT),
        )

        # Transcription toggle
        auto_trans_switch = ft.Switch(
            value=settings.auto_transcribe,
            active_color=_ACCENT,
            label="Auto transcribe simultaneously with recording",
            label_style=ft.TextStyle(color=_TEXT, size=14),
        )

        # Model cards
        model_cards = ft.Column(
            controls=[_build_model_card(m) for m in MODEL_ORDER],
            spacing=6,
        )

        trans_sub = ft.Column(
            controls=[
                ft.Text("Whisper Model", size=13, color=_SUBTEXT,
                        weight=ft.FontWeight.W_500),
                ft.Text(
                    "Speed multiplier shown is for your hardware. "
                    "Estimated values replace measured ones once benchmark completes.",
                    size=11, color=_SUBTEXT,
                ),
                model_cards,
            ],
            spacing=8,
            visible=settings.auto_transcribe,
        )

        def on_trans_toggle(e):
            settings.auto_transcribe = auto_trans_switch.value
            trans_sub.visible = settings.auto_transcribe
            view_toggle_row.visible = settings.auto_transcribe
            page.update()

        auto_trans_switch.on_change = on_trans_toggle

        def save_settings(e):
            fp = dev_dd.value
            settings.preferred_device_fingerprint = None if fp == "__default__" else fp
            if fp != "__default__":
                match = next((d for d in devices if d.fingerprint == fp), None)
                settings.preferred_device_name = match.name if match else None
            else:
                settings.preferred_device_name = None
            settings.recording_format = fmt_dd.value
            settings.bitrate_kbps = int(br_dd.value)
            settings.save()
            _refresh_device_label()
            _snack("Settings saved")
            # Kick off benchmark for new combo if needed
            start_background_benchmark(
                settings.whisper_model,
                settings.recording_format,
                on_complete=lambda _: None,
            )

        return ft.Column(
            controls=[
                ft.Text("Settings", size=22, weight=ft.FontWeight.BOLD, color=_TEXT),
                ft.Divider(color=_BORDER, height=24),

                ft.Text("Input Device", size=13, color=_SUBTEXT,
                        weight=ft.FontWeight.W_500),
                dev_dd,

                ft.Container(height=16),
                ft.Text("Recording", size=13, color=_SUBTEXT,
                        weight=ft.FontWeight.W_500),
                ft.Row([fmt_dd, br_dd], spacing=16),

                ft.Container(height=16),
                ft.Text("Transcription", size=13, color=_SUBTEXT,
                        weight=ft.FontWeight.W_500),
                auto_trans_switch,
                trans_sub,

                ft.Container(height=20),
                ft.ElevatedButton(
                    "Save Settings", icon=ft.icons.SAVE_OUTLINED,
                    on_click=save_settings,
                    style=ft.ButtonStyle(
                        bgcolor={ft.MaterialState.DEFAULT: _ACCENT},
                        color={ft.MaterialState.DEFAULT: "#fff"},
                        shape=ft.RoundedRectangleBorder(radius=10),
                    ),
                ),
            ],
            spacing=10,
            scroll=ft.ScrollMode.AUTO,
            expand=True,
        )

    # ── Content area routing ──────────────────────────────────────────────────

    recording_body = ft.Column(
        controls=[
            view_toggle_row,
            idle_hint,
            waveform_container,
            transcription_container,
        ],
        expand=True,
        spacing=12,
    )
    waveform_container.visible = False
    transcription_container.visible = False

    content_area = ft.Container(
        content=recording_body,
        expand=True,
        padding=ft.padding.all(28),
    )

    def _show_main(e=None):
        _view["current"] = "main"
        content_area.content = recording_body
        content_area.padding = ft.padding.all(28)
        page.update()

    def _show_settings(e=None):
        _view["current"] = "settings"
        sv = _build_settings_view()
        content_area.content = ft.Container(
            content=sv,
            expand=True,
            padding=ft.padding.all(28),
        )
        page.update()

    # ── Helpers ───────────────────────────────────────────────────────────────

    def _snack(msg: str, error: bool = False):
        page.snack_bar = ft.SnackBar(
            content=ft.Text(msg, color="#fff"),
            bgcolor=_REC_RED if error else "#2e7d32",
            duration=3500,
        )
        page.snack_bar.open = True
        page.update()

    def _refresh_device_label():
        d = _resolve_device()
        device_name_text.value = d.name if d else "No device found"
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
            ft.Text("Audio Processor", size=15, weight=ft.FontWeight.BOLD,
                    color=_TEXT),
        ],
        spacing=10,
    )

    device_section = ft.Column(
        controls=[
            ft.Text("INPUT DEVICE", size=10, color=_SUBTEXT,
                    weight=ft.FontWeight.W_600, letter_spacing=1.2),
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
                bgcolor=_SURFACE, border_radius=8,
                border=ft.border.all(1, _BORDER),
            ),
        ],
        spacing=8,
    )

    nav_buttons = ft.Column(
        controls=[
            ft.TextButton(
                content=ft.Row([
                    ft.Icon(ft.icons.HOME_OUTLINED, size=16, color=_SUBTEXT),
                    ft.Text("Recording", size=13, color=_SUBTEXT),
                ], spacing=8),
                on_click=_show_main,
            ),
            ft.TextButton(
                content=ft.Row([
                    ft.Icon(ft.icons.SETTINGS_OUTLINED, size=16, color=_SUBTEXT),
                    ft.Text("Settings", size=13, color=_SUBTEXT),
                ], spacing=8),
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
                ft.Container(height=24),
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

    # ── Root ──────────────────────────────────────────────────────────────────

    page.add(ft.Row(controls=[sidebar, content_area], expand=True, spacing=0))

    # Kick off background benchmark for current model/format on startup
    start_background_benchmark(
        settings.whisper_model,
        settings.recording_format,
        on_complete=lambda _: None,
        delay_s=8.0,
    )
