import customtkinter as ctk
import tkinter as tk
from tkinter import filedialog
import os
from .processor import AudioProcessor
# Set appearance mode and color theme
ctk.set_appearance_mode("Dark")  # Modes: "System" (standard), "Dark", "Light"
ctk.set_default_color_theme("blue")  # Themes: "blue" (standard), "green", "dark-blue"

class AudioProcessorApp(ctk.CTk):
    def __init__(self):
        super().__init__()

        self.processor = AudioProcessor()

        # Configure window
        self.title("Audio Processor Dashboard")
        self.geometry(f"{1100}x{580}")

        # Set App Icon
        try:
            icon_path = os.path.join(os.path.dirname(os.path.dirname(__file__)), "AppInfo", "Icon", "Rounded", "64 x 64px.png")
            if os.path.exists(icon_path):
                self.iconphoto(False, tk.PhotoImage(file=icon_path))
        except Exception as e:
            print(f"Failed to load icon: {e}")

        # Configure grid layout (4x4)
        self.grid_columnconfigure(1, weight=1) # Main content area expands
        self.grid_columnconfigure((2, 3), weight=0)
        self.grid_rowconfigure((0, 1, 2), weight=1)

        # Create sidebar frame with widgets
        self.sidebar_frame = ctk.CTkFrame(self, width=200, corner_radius=0)
        self.sidebar_frame.grid(row=0, column=0, rowspan=4, sticky="nsew")
        self.sidebar_frame.grid_rowconfigure(4, weight=1)

        self.logo_label = ctk.CTkLabel(self.sidebar_frame, text="Audio Processor", font=ctk.CTkFont(size=20, weight="bold"))
        self.logo_label.grid(row=0, column=0, padx=20, pady=(20, 10))

        self.sidebar_button_1 = ctk.CTkButton(self.sidebar_frame, text="Load Audio", command=self.load_audio)
        self.sidebar_button_1.grid(row=1, column=0, padx=20, pady=10)

        self.sidebar_button_2 = ctk.CTkButton(self.sidebar_frame, text="Process", command=self.process_audio)
        self.sidebar_button_2.grid(row=2, column=0, padx=20, pady=10)
        
        self.sidebar_button_3 = ctk.CTkButton(self.sidebar_frame, text="Export", command=self.export_audio)
        self.sidebar_button_3.grid(row=3, column=0, padx=20, pady=10)

        self.appearance_mode_label = ctk.CTkLabel(self.sidebar_frame, text="Appearance Mode:", anchor="w")
        self.appearance_mode_label.grid(row=5, column=0, padx=20, pady=(10, 0))
        self.appearance_mode_optionemenu = ctk.CTkOptionMenu(self.sidebar_frame, values=["Light", "Dark", "System"],
                                                                       command=self.change_appearance_mode_event)
        self.appearance_mode_optionemenu.grid(row=6, column=0, padx=20, pady=(10, 10))
        self.appearance_mode_optionemenu.set("Dark")

        # Create main frame
        self.main_frame = ctk.CTkFrame(self, corner_radius=10)
        self.main_frame.grid(row=0, column=1, rowspan=4, columnspan=3, padx=20, pady=20, sticky="nsew")
        self.main_frame.grid_rowconfigure(0, weight=1)
        self.main_frame.grid_columnconfigure(0, weight=1)

        self.main_label = ctk.CTkLabel(self.main_frame, text="Audio Visualization / Controls will go here", font=ctk.CTkFont(size=16))
        self.main_label.grid(row=0, column=0, padx=20, pady=20)


    def change_appearance_mode_event(self, new_appearance_mode: str):
        ctk.set_appearance_mode(new_appearance_mode)
        
    def load_audio(self):
        filepath = filedialog.askopenfilename(
            title="Select Audio File",
            filetypes=(("Audio Files", "*.wav *.mp3 *.ogg *.flac"), ("All Files", "*.*"))
        )
        if filepath:
            success = self.processor.load_audio(filepath)
            if success:
                self.main_label.configure(text=f"Loaded: {filepath}")
            else:
                self.main_label.configure(text=f"Error loading {filepath}")
        
    def process_audio(self):
        # Placeholder for processing logic (e.g., apply 5dB gain)
        success = self.processor.apply_gain(5.0)
        if success:
            self.main_label.configure(text="Applied +5dB gain to audio")
        else:
            self.main_label.configure(text="No audio loaded to process")
        
    def export_audio(self):
        filepath = filedialog.asksaveasfilename(
            title="Export Audio File",
            defaultextension=".wav",
            filetypes=(("WAV files", "*.wav"), ("All Files", "*.*"))
        )
        if filepath:
            success = self.processor.export_audio(filepath)
            if success:
                self.main_label.configure(text=f"Exported successfully to {filepath}")
            else:
                self.main_label.configure(text="Error exporting audio (maybe no audio is loaded?)")

