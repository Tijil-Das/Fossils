import flet as ft
import os
from .processor import AudioProcessor

def dashboard_main(page: ft.Page):
    page.title = "Audio Processor Dashboard"
    page.theme_mode = ft.ThemeMode.DARK
    page.window_width = 1100
    page.window_height = 580
    
    # Set the window icon natively via Flet (handles Windows scaling perfectly)
    icon_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "AppInfo", "Icon", "Rounded", "icon.ico")
    if os.path.exists(icon_path):
        page.window.icon = icon_path

    processor = AudioProcessor()

    # UI Elements
    status_text = ft.Text("Audio Visualization / Controls will go here", size=16)
    
    # File picker result handlers
    def on_load_result(e: ft.FilePickerResultEvent):
        if e.files and len(e.files) > 0:
            filepath = e.files[0].path
            if processor.load_audio(filepath):
                status_text.value = f"Loaded: {filepath}"
                page.snack_bar = ft.SnackBar(ft.Text("Audio loaded successfully!"))
                page.snack_bar.open = True
            else:
                status_text.value = f"Error loading {filepath}"
                page.snack_bar = ft.SnackBar(ft.Text("Failed to load audio.", color=ft.colors.ERROR))
                page.snack_bar.open = True
            page.update()

    def on_export_result(e: ft.FilePickerResultEvent):
        if e.path:
            if processor.export_audio(e.path):
                status_text.value = f"Exported successfully to {e.path}"
                page.snack_bar = ft.SnackBar(ft.Text("Audio exported successfully!"))
                page.snack_bar.open = True
            else:
                status_text.value = "Error exporting audio (maybe no audio is loaded?)"
                page.snack_bar = ft.SnackBar(ft.Text("Failed to export audio.", color=ft.colors.ERROR))
                page.snack_bar.open = True
            page.update()

    # File pickers (added at page startup overlay so they are registered correctly)
    load_picker = ft.FilePicker(on_result=on_load_result)
    export_picker = ft.FilePicker(on_result=on_export_result)
    page.overlay.extend([load_picker, export_picker])

    # Button click handlers
    def handle_load(e):
        load_picker.pick_files(
            dialog_title="Select Audio File",
            allowed_extensions=["wav", "mp3", "ogg", "flac"]
        )

    def handle_process(e):
        if processor.apply_gain(5.0):
            status_text.value = "Applied +5dB gain to audio"
        else:
            status_text.value = "No audio loaded to process"
        page.update()

    def handle_export(e):
        export_picker.save_file(
            dialog_title="Export Audio File",
            allowed_extensions=["wav"]
        )

    def toggle_theme(e):
        page.theme_mode = ft.ThemeMode.DARK if page.theme_mode == ft.ThemeMode.LIGHT else ft.ThemeMode.LIGHT
        e.control.icon = ft.icons.DARK_MODE if page.theme_mode == ft.ThemeMode.LIGHT else ft.icons.LIGHT_MODE
        page.update()

    # Load UI logo
    png_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "AppInfo", "Icon", "Rounded", "128 x 128px.png")
    
    sidebar = ft.Container(
        width=250,
        bgcolor=ft.colors.SURFACE_VARIANT,
        padding=20,
        content=ft.Column(
            controls=[
                ft.Row(
                    controls=[
                        ft.Image(src=png_path, width=40, height=40) if os.path.exists(png_path) else ft.Icon(ft.icons.AUDIOTRACK),
                        ft.Text("Audio Processor", size=18, weight=ft.FontWeight.BOLD),
                    ],
                    alignment=ft.MainAxisAlignment.START
                ),
                ft.Divider(height=30),
                ft.ElevatedButton("Load Audio", icon=ft.icons.FILE_UPLOAD, on_click=handle_load, width=200),
                ft.ElevatedButton("Process (+5dB)", icon=ft.icons.BUILD, on_click=handle_process, width=200),
                ft.ElevatedButton("Export", icon=ft.icons.SAVE, on_click=handle_export, width=200),
                ft.Container(expand=True), # Spacer
                ft.IconButton(
                    icon=ft.icons.LIGHT_MODE,
                    on_click=toggle_theme,
                    tooltip="Toggle Theme"
                )
            ]
        )
    )

    main_content = ft.Container(
        expand=True,
        padding=40,
        content=ft.Column(
            controls=[
                status_text
            ],
            alignment=ft.MainAxisAlignment.CENTER,
            horizontal_alignment=ft.CrossAxisAlignment.CENTER
        )
    )

    page.add(
        ft.Row(
            controls=[sidebar, main_content],
            expand=True
        )
    )
