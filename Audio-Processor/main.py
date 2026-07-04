"""
Audio Processor - Main Entry Point
"""

import flet as ft
from app.dashboard import dashboard_main

if __name__ == "__main__":
    # Start the Flet application (ft.run is the modern equivalent of ft.app)
    ft.app(target=dashboard_main)
