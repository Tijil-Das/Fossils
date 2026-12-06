"""
app/dashboard.py

Architecture: single persistent _recording_view Column.
  - _inner_slot.content swaps between waveform_box / transcript_box
  - content_area.content swaps between: idle Column, _recording_view, settings ListView
  - waveform_box is NEVER moved between parents (fixes the blank waveform bug)

Waveform rendering:
  - ft.ListView(horizontal=True, auto_scroll=True) with Container bars
  - Incrementally appended every REDRAW_INTERVAL seconds
  - Trimmed to MAX_BARS so memory stays bounded
"""

from __future__ import annotations

import os
import threading
import time
from typing import Optional

import flet as ft

from .audio_devices import DeviceManager, AudioDeviceInfo
from .recorder import Recorder, waveform_color
from .settings import AppSettings, RECORDING_FORMATS, BITRATE_OPTIONS
from .whisper_models import WHISPER_MODELS, MODEL_ORDER, is_model_cached, download_model
from .benchmark import get_display_metrics, start_background_benchmark
from .transcriber import TranscriptSegment

# ── Constants ─────────────────────────────────────────────────────────────────

COL_W: int   = 6           # strand pixel width
COL_GAP: int = 3           # gap between strands
WAVE_H: int  = 180         # waveform height in px
MAX_BARS: int = 900        # unused (kept for reference)
REDRAW_INTERVAL: float = 0.12

_BASE_DIR = os.path.dirname(os.path.dirname(__file__))
_PNG_ICON  = os.path.join(_BASE_DIR, "AppInfo", "Icon", "Rounded", "128 x 128px.png")

# ── Colours ───────────────────────────────────────────────────────────────────
_BG       = "#0d0f14"
_SIDEBAR  = "#12151c"
_SURFACE  = "#1a1e28"
_SURFACE2 = "#202535"
_BORDER   = "#2a2f3f"
_ACCENT   = "#6c63ff"
_TEXT     = "#e8eaf0"
_SUBTEXT  = "#8890a8"
_REC_RED  = "#ff4b6e"
_STOP_BG  = "#2d1a20"
_GREEN    = "#4caf50"
_AMBER    = "#ffb300"


def setup_dashboard(page: ft.Page) -> None:

    page.title        = "Audio Processor"
    page.theme_mode   = ft.ThemeMode.DARK
    page.window.width  = 1200
    page.window.height = 680
    page.bgcolor      = _BG
    page.padding      = 0

    icon_path = os.path.join(_BASE_DIR, "AppInfo", "Icon", "Rounded", "icon.ico")
    if os.path.exists(icon_path):
        page.window.icon = icon_path

    page.window.on_event = lambda e: _on_win(e)

    def _on_win(e):
        if e.data == "close":
            page.window.visible = False
            page.update()

    # ── App state ─────────────────────────────────────────────────────────────

    settings   = AppSettings.load()
    device_mgr = DeviceManager()
    recorder   = Recorder()

    _stop_redraw  = threading.Event()
    _stop_elapsed = threading.Event()
    _rec_start    = [0.0]
    _rendered     = [0]        # how many waveform bars have been appended

    _transcript_lock = threading.Lock()
    _ui_lock = threading.Lock()  # Synchronizes Flet tree mutations and updates

    def _resolve_device() -> Optional[AudioDeviceInfo]:
        if settings.preferred_device_fingerprint:
            d = device_mgr.get_device_by_fingerprint(settings.preferred_device_fingerprint)
            if d:
                return d
        return device_mgr.get_default_input_device()

    # ── Waveform (incremental ListView — all history preserved) ────────────────
    # Only NEW bars are appended each frame via .controls.extend().
    # Flutter virtualises rendering so 100,000+ items stay fast.
    # auto_scroll=True pins the view to the latest bar automatically.

    _wave_lv = ft.ListView(
        horizontal=True,
        auto_scroll=True,
        spacing=COL_GAP,
    )
    _rendered = [0]   # count of waveform columns rendered into the ListView

    waveform_box = ft.Container(
        content=_wave_lv,
        height=WAVE_H + 20,
        bgcolor="#0a0c10",
        border=ft.border.all(1, _BORDER),
        border_radius=12,
        clip_behavior=ft.ClipBehavior.HARD_EDGE,
    )

    def _make_bar(idx: int, min_a: int, max_a: int) -> ft.Container:
        raw_amp = max(abs(min_a), abs(max_a)) / 127.0
        amp     = raw_amp ** 0.6         # gamma curve — quiet audio looks bigger
        bar_h   = max(6.0, amp * WAVE_H)
        color   = waveform_color(idx, raw_amp)
        return ft.Container(
            width=COL_W,
            height=WAVE_H + 20,
            alignment=ft.alignment.center,
            content=ft.Container(
                width=COL_W,
                height=bar_h,
                bgcolor=color,
                border_radius=COL_W // 2,   # fully rounded caps
            ),
        )

    def _redraw_waveform():
        data     = recorder.waveform_data
        n        = len(data)
        rendered = _rendered[0]
        if n <= rendered:
            return
        # Only append NEW bars — never rebuild the full list
        new_bars = [_make_bar(i, data[i].min_amp, data[i].max_amp)
                    for i in range(rendered, n)]
        with _ui_lock:
            _wave_lv.controls.extend(new_bars)
            _rendered[0] = n
            try:
                page.update()
            except Exception:
                pass

    def _redraw_loop():
        while not _stop_redraw.wait(REDRAW_INTERVAL):
            if recorder.is_recording:
                try:
                    _redraw_waveform()
                except Exception as exc:
                    import traceback
                    traceback.print_exc()
                    print(f"[Waveform] {type(exc).__name__}: {exc}")

    # ── Transcription view ────────────────────────────────────────────────────

    _transcript_text = ft.Text(
        "", size=15, color=_TEXT, selectable=True,
        text_align=ft.TextAlign.LEFT,
    )
    transcript_box = ft.Container(
        content=ft.ListView(
            controls=[ft.Container(content=_transcript_text, padding=20)],
            expand=True,
            auto_scroll=True,
        ),
        expand=True,
        bgcolor=_SURFACE,
        border=ft.border.all(1, _BORDER),
        border_radius=12,
    )

    def _on_segment(seg: TranscriptSegment):
        # Just the text, no timestamps
        new_text = seg.text.strip()
        if new_text:
            with _ui_lock:
                if _transcript_text.value:
                    _transcript_text.value += f"\n{new_text}"
                else:
                    _transcript_text.value = new_text
                try:
                    page.update()
                except Exception:
                    pass

    # ── Tab toggle ────────────────────────────────────────────────────────────

    _btn_audio = ft.ElevatedButton(
        "Audio",
        style=ft.ButtonStyle(
            bgcolor={ft.MaterialState.DEFAULT: _ACCENT},
            color={ft.MaterialState.DEFAULT: "#fff"},
            shape=ft.RoundedRectangleBorder(radius=8),
            padding=ft.padding.symmetric(horizontal=20, vertical=8),
        ),
    )
    _btn_trans = ft.ElevatedButton(
        "Transcription",
        style=ft.ButtonStyle(
            bgcolor={ft.MaterialState.DEFAULT: _SURFACE2},
            color={ft.MaterialState.DEFAULT: _SUBTEXT},
            shape=ft.RoundedRectangleBorder(radius=8),
            padding=ft.padding.symmetric(horizontal=20, vertical=8),
        ),
    )
    _toggle_row = ft.Row(controls=[_btn_audio, _btn_trans], spacing=4,
                         visible=settings.auto_transcribe)

    # ── Persistent recording view (NEVER recreated — prevents double-parent bug) ──

    _inner_slot = ft.Container(content=waveform_box, expand=True)

    _recording_view = ft.Column(
        controls=[_toggle_row, _inner_slot],
        expand=True,
        spacing=12,
    )

    def _set_tab(tab: str):
        """Swap inner slot ONLY — does not touch content_area."""
        if tab == "audio":
            _inner_slot.content = waveform_box
            _btn_audio.style.bgcolor = {ft.MaterialState.DEFAULT: _ACCENT}
            _btn_audio.style.color   = {ft.MaterialState.DEFAULT: "#fff"}
            _btn_trans.style.bgcolor = {ft.MaterialState.DEFAULT: _SURFACE2}
            _btn_trans.style.color   = {ft.MaterialState.DEFAULT: _SUBTEXT}
        else:
            _inner_slot.content = transcript_box
            _btn_trans.style.bgcolor = {ft.MaterialState.DEFAULT: _ACCENT}
            _btn_trans.style.color   = {ft.MaterialState.DEFAULT: "#fff"}
            _btn_audio.style.bgcolor = {ft.MaterialState.DEFAULT: _SURFACE2}
            _btn_audio.style.color   = {ft.MaterialState.DEFAULT: _SUBTEXT}
        page.update()

    _btn_audio.on_click = lambda _: _set_tab("audio")
    _btn_trans.on_click = lambda _: _set_tab("transcription")

    # ── Idle view ─────────────────────────────────────────────────────────────

    def _idle_view() -> ft.Control:
        return ft.Column(
            controls=[
                ft.Icon(ft.icons.GRAPHIC_EQ, size=64, color=_BORDER),
                ft.Text("Press Start Recording", color=_SUBTEXT, size=16,
                        text_align=ft.TextAlign.CENTER),
            ],
            alignment=ft.MainAxisAlignment.CENTER,
            horizontal_alignment=ft.CrossAxisAlignment.CENTER,
            expand=True,
        )

    # ── Main content area — ONE Container, swap .content ─────────────────────

    content_area = ft.Container(
        content=_idle_view(),
        expand=True,
        padding=ft.padding.all(28),
    )

    def _show_idle():
        content_area.content = _idle_view()
        content_area.padding = ft.padding.all(28)
        page.update()

    def _show_recording():
        """Attach _recording_view (already built, just reattach)."""
        _toggle_row.visible   = settings.auto_transcribe
        _inner_slot.content   = waveform_box
        content_area.content  = _recording_view
        content_area.padding  = ft.padding.all(28)
        page.update()

    def _show_settings():
        content_area.content = _build_settings()
        content_area.padding = ft.padding.all(0)
        page.update()

    # ── Settings (ft.ListView for smooth scroll) ──────────────────────────────

    def _model_card(model_name: str) -> ft.Control:
        info                        = WHISPER_MODELS[model_name]
        rt_x, ram_mb, cpu_pct, msd = get_display_metrics(model_name, settings.recording_format)
        selected = (model_name == settings.whisper_model)
        cached   = is_model_cached(model_name)
        tag      = ("★ Bundled"     if info.bundled
                    else "✓ Downloaded" if cached
                    else "↓ Needs download")
        speed_lbl = f"{rt_x:.1f}× Realtime{'  (est.)' if not msd else ''}"
        ram_lbl   = f"{ram_mb/1024:.1f} GB" if ram_mb >= 1024 else f"{ram_mb} MB"
        cpu_lbl   = f"~{cpu_pct:.0f}% CPU"

        def _click(e, mn=model_name):
            _select_model(mn)

        return ft.Container(
            on_click=_click,
            padding=ft.padding.symmetric(horizontal=14, vertical=10),
            bgcolor=_SURFACE2 if selected else _SURFACE,
            border=ft.border.all(2 if selected else 1,
                                  _ACCENT if selected else _BORDER),
            border_radius=10,
            content=ft.Row(
                controls=[
                    ft.Column(
                        controls=[
                            ft.Row([
                                ft.Text(model_name, size=14,
                                        weight=ft.FontWeight.BOLD, color=_TEXT),
                                ft.Text(f"  {info.params_m}M", size=11, color=_SUBTEXT),
                            ], spacing=0),
                            ft.Text(info.description, size=11, color=_SUBTEXT),
                            ft.Text(tag, size=10,
                                    color=_GREEN if cached else _AMBER),
                        ],
                        spacing=2,
                        expand=True,
                    ),
                    ft.Column(
                        controls=[
                            ft.Text(speed_lbl, size=12,
                                    color=_GREEN if rt_x >= 1.0 else _AMBER,
                                    weight=ft.FontWeight.W_600),
                            ft.Text(ram_lbl, size=11, color=_SUBTEXT),
                            ft.Text(cpu_lbl, size=11, color=_SUBTEXT),
                        ],
                        horizontal_alignment=ft.CrossAxisAlignment.END,
                        spacing=2,
                    ),
                ],
                alignment=ft.MainAxisAlignment.SPACE_BETWEEN,
                vertical_alignment=ft.CrossAxisAlignment.CENTER,
            ),
        )

    def _select_model(model_name: str):
        if not is_model_cached(model_name):
            info = WHISPER_MODELS[model_name]

            def do_dl(e):
                dlg.open = False
                page.update()
                def _worker():
                    download_model(model_name,
                                   progress_callback=lambda s: _snack(s))
                    settings.whisper_model = model_name
                    settings.save()
                    _show_settings()
                threading.Thread(target=_worker, daemon=True).start()

            def cancel(e):
                dlg.open = False
                page.update()

            dlg = ft.AlertDialog(
                title=ft.Text(f"Download {model_name}?", color=_TEXT),
                content=ft.Text(
                    f"{info.params_m}M params — from Hugging Face (free, open-weight).\n"
                    f"Estimated size: ~{info.predicted_ram_mb} MB",
                    color=_SUBTEXT,
                ),
                actions=[
                    ft.TextButton("Cancel", on_click=cancel),
                    ft.ElevatedButton(
                        "Download", on_click=do_dl,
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

    def _build_settings() -> ft.Control:
        devices  = device_mgr.enumerate_input_devices()
        dev_opts = [ft.dropdown.Option(key="__default__", text="System Default")]
        for d in devices:
            dev_opts.append(ft.dropdown.Option(
                key=d.fingerprint, text=f"{d.name}  ({d.host_api_name})"
            ))

        def _dd(**kw):
            return ft.Dropdown(
                bgcolor=_SURFACE, border_color=_BORDER,
                focused_border_color=_ACCENT,
                label_style=ft.TextStyle(color=_SUBTEXT),
                text_style=ft.TextStyle(color=_TEXT),
                **kw,
            )

        dev_dd = _dd(label="Preferred Input Device",
                     hint_text="Falls back to system default if not plugged in",
                     value=settings.preferred_device_fingerprint or "__default__",
                     options=dev_opts, width=440)
        fmt_dd = _dd(label="Format", value=settings.recording_format,
                     options=[ft.dropdown.Option(f) for f in RECORDING_FORMATS],
                     width=230)
        br_dd  = _dd(label="Bitrate", value=str(settings.bitrate_kbps),
                     options=[ft.dropdown.Option(str(b), f"{b} kbps")
                               for b in BITRATE_OPTIONS],
                     width=160)

        auto_sw = ft.Switch(
            value=settings.auto_transcribe,
            active_color=_ACCENT,
            label="Auto transcribe simultaneously with recording",
            label_style=ft.TextStyle(color=_TEXT, size=14),
        )

        def on_sw(e):
            settings.auto_transcribe = auto_sw.value
            settings.save()
            _toggle_row.visible = settings.auto_transcribe
            _show_settings()

        auto_sw.on_change = on_sw

        def save(e):
            fp = dev_dd.value
            settings.preferred_device_fingerprint = (None if fp == "__default__" else fp)
            if fp != "__default__":
                m = next((d for d in devices if d.fingerprint == fp), None)
                settings.preferred_device_name = m.name if m else None
            else:
                settings.preferred_device_name = None
            settings.recording_format = fmt_dd.value
            settings.bitrate_kbps     = int(br_dd.value)
            settings.save()
            _refresh_device_label()
            _snack("Settings saved")
            start_background_benchmark(
                settings.whisper_model, settings.recording_format,
                on_complete=lambda _: None,
            )

        items: list[ft.Control] = [
            ft.Container(height=8),
            ft.Text("Settings", size=22, weight=ft.FontWeight.BOLD, color=_TEXT),
            ft.Divider(color=_BORDER, height=24),
            ft.Text("Input Device", size=13, color=_SUBTEXT,
                    weight=ft.FontWeight.W_500),
            dev_dd,
            ft.Container(height=6),
            ft.Text("Recording", size=13, color=_SUBTEXT,
                    weight=ft.FontWeight.W_500),
            ft.Row([fmt_dd, br_dd], spacing=16),
            ft.Container(height=6),
            ft.Text("Transcription", size=13, color=_SUBTEXT,
                    weight=ft.FontWeight.W_500),
            auto_sw,
        ]

        if settings.auto_transcribe:
            items += [
                ft.Container(height=6),
                ft.Text("Whisper Model", size=13, color=_SUBTEXT,
                        weight=ft.FontWeight.W_500),
                ft.Text("Estimated metrics shown until hardware benchmark completes.",
                        size=11, color=_SUBTEXT),
            ]
            items.extend(_model_card(m) for m in MODEL_ORDER)

        items += [
            ft.Container(height=16),
            ft.ElevatedButton(
                "Save Settings", icon=ft.icons.SAVE_OUTLINED, on_click=save,
                style=ft.ButtonStyle(
                    bgcolor={ft.MaterialState.DEFAULT: _ACCENT},
                    color={ft.MaterialState.DEFAULT: "#fff"},
                    shape=ft.RoundedRectangleBorder(radius=10),
                ),
            ),
            ft.Container(height=24),
        ]

        return ft.ListView(
            controls=items,
            expand=True,
            padding=ft.padding.symmetric(horizontal=28, vertical=10),
            spacing=8,
        )

    # ── Sidebar helpers ───────────────────────────────────────────────────────

    _device_lbl = ft.Text("", size=12, color=_SUBTEXT, max_lines=2,
                          overflow=ft.TextOverflow.ELLIPSIS)
    _elapsed    = ft.Text("", size=11, color=_SUBTEXT)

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

    def _refresh_device_label():
        d = _resolve_device()
        _device_lbl.value = d.name if d else "No device found"
        try:
            with _ui_lock:
                page.update()
        except Exception:
            pass

    def _snack(msg: str, error: bool = False):
        page.snack_bar = ft.SnackBar(
            content=ft.Text(msg, color="#fff"),
            bgcolor=_REC_RED if error else "#2e7d32",
            duration=3500,
        )
        page.snack_bar.open = True
        try:
            with _ui_lock:
                page.update()
        except Exception:
            pass

    # ── Elapsed timer ─────────────────────────────────────────────────────────

    def _elapsed_loop():
        while not _stop_elapsed.wait(1.0):
            s = int(time.time() - _rec_start[0])
            with _ui_lock:
                _elapsed.value = f"● {s//3600:02d}:{(s%3600)//60:02d}:{s%60:02d}"
                try:
                    page.update()
                except Exception:
                    pass

    # ── Recording start / stop ────────────────────────────────────────────────

    def _start_recording(e=None):
        active = _resolve_device()
        if not active:
            _snack("No input device found!", error=True)
            return

        channels = settings.channels
        sr       = int(active.default_sample_rate) or 44100
        if sr not in (8000, 16000, 22050, 44100, 48000, 96000):
            sr = 44100

        # Reset waveform and transcript
        with _ui_lock:
            _wave_lv.controls.clear()
            _rendered[0] = 0
            _transcript_text.value = ""

        recorder.start(
            device_index=active.index,
            sample_rate=sr,
            channels=channels,
            fmt=settings.recording_format,
            bitrate_kbps=settings.bitrate_kbps,
            auto_transcribe=settings.auto_transcribe,
            whisper_model=settings.whisper_model,
            on_segment=_on_segment if settings.auto_transcribe else None,
        )

        with _ui_lock:
            record_btn.text      = "Stop Recording"
            record_btn.icon      = ft.icons.STOP
            record_btn.icon_color = _REC_RED
            record_btn.style.bgcolor = {ft.MaterialState.DEFAULT: _STOP_BG}

            # Attach the persistent recording view to the page and flush to Flutter
            # BEFORE starting any background threads — controls must be registered
            # in the Flutter widget tree before the redraw thread calls page.update().
            _toggle_row.visible  = settings.auto_transcribe
            _inner_slot.content  = waveform_box
            content_area.content = _recording_view
            content_area.padding = ft.padding.all(28)

            # Tab button styles: audio active
            _btn_audio.style.bgcolor = {ft.MaterialState.DEFAULT: _ACCENT}
            _btn_audio.style.color   = {ft.MaterialState.DEFAULT: "#fff"}
            _btn_trans.style.bgcolor = {ft.MaterialState.DEFAULT: _SURFACE2}
            _btn_trans.style.color   = {ft.MaterialState.DEFAULT: _SUBTEXT}

            # *** page.update() FIRST — registers controls in Flutter before threads start ***
            page.update()

        # Now safe to start background threads
        _stop_redraw.clear()
        threading.Thread(target=_redraw_loop, daemon=True,
                         name="WaveformRedraw").start()

        _rec_start[0] = time.time()
        _stop_elapsed.clear()
        threading.Thread(target=_elapsed_loop, daemon=True,
                         name="ElapsedTimer").start()

    def _stop_recording(e=None):
        _stop_redraw.set()
        _stop_elapsed.set()
        out = recorder.stop()

        try:
            _redraw_waveform()   # flush remaining
        except Exception:
            pass

        with _ui_lock:
            record_btn.text       = "Start Recording"
            record_btn.icon       = ft.icons.FIBER_MANUAL_RECORD
            record_btn.icon_color = _REC_RED
            record_btn.style.bgcolor = {ft.MaterialState.DEFAULT: _SURFACE}
            _elapsed.value = ""
            page.update()

        if out:
            _snack(f"Saved: {os.path.basename(out)}")

        _show_idle()

    record_btn.on_click = lambda e: (
        _stop_recording(e) if recorder.is_recording else _start_recording(e)
    )

    # ── Sidebar ───────────────────────────────────────────────────────────────

    _refresh_device_label()

    logo_row = ft.Row(
        controls=[
            ft.Image(src=_PNG_ICON, width=34, height=34, border_radius=8)
            if os.path.exists(_PNG_ICON)
            else ft.Icon(ft.icons.AUDIOTRACK, size=28, color=_ACCENT),
            ft.Text("Audio Processor", size=15,
                    weight=ft.FontWeight.BOLD, color=_TEXT),
        ],
        spacing=10,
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
                ft.Column([
                    ft.Text("INPUT DEVICE", size=10, color=_SUBTEXT,
                            weight=ft.FontWeight.W_600),
                    ft.Container(
                        content=ft.Row(
                            controls=[ft.Icon(ft.icons.MIC, size=14,
                                              color=_ACCENT), _device_lbl],
                            spacing=6,
                            vertical_alignment=ft.CrossAxisAlignment.START,
                        ),
                        padding=ft.padding.symmetric(vertical=6, horizontal=10),
                        bgcolor=_SURFACE, border_radius=8,
                        border=ft.border.all(1, _BORDER),
                    ),
                ], spacing=8),
                ft.Container(height=20),
                record_btn,
                _elapsed,
                ft.Container(expand=True),
                ft.Divider(color=_BORDER, height=24),
                ft.Column(
                    controls=[
                        ft.TextButton(
                            content=ft.Row([
                                ft.Icon(ft.icons.HOME_OUTLINED, size=16, color=_SUBTEXT),
                                ft.Text("Recording", size=13, color=_SUBTEXT),
                            ], spacing=8),
                            on_click=lambda _: _show_idle(),
                        ),
                        ft.TextButton(
                            content=ft.Row([
                                ft.Icon(ft.icons.SETTINGS_OUTLINED, size=16,
                                        color=_SUBTEXT),
                                ft.Text("Settings", size=13, color=_SUBTEXT),
                            ], spacing=8),
                            on_click=lambda _: _show_settings(),
                        ),
                    ],
                    spacing=2,
                ),
            ],
            expand=True,
        ),
    )

    # ── Assemble page ─────────────────────────────────────────────────────────

    page.add(ft.Row(controls=[sidebar, content_area], expand=True, spacing=0))

    # Kick off background benchmark
    start_background_benchmark(
        settings.whisper_model, settings.recording_format,
        on_complete=lambda _: None,
        delay_s=10.0,
    )
