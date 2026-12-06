import numpy as np
import librosa
import soundfile as sf
import sounddevice as sd

class AudioProcessor:
    def __init__(self):
        self.audio_data = None
        self.sample_rate = None
        self.file_path = None

    def load_audio(self, path: str):
        """Loads audio from the specified path."""
        try:
            self.audio_data, self.sample_rate = librosa.load(path, sr=None)
            self.file_path = path
            print(f"Loaded {path} successfully. Sample rate: {self.sample_rate}")
            return True
        except Exception as e:
            print(f"Error loading audio: {e}")
            return False

    def play_audio(self):
        """Plays the loaded audio."""
        if self.audio_data is not None and self.sample_rate is not None:
            sd.play(self.audio_data, self.sample_rate)
        else:
            print("No audio loaded.")

    def stop_audio(self):
        """Stops audio playback."""
        sd.stop()

    def apply_gain(self, gain_db: float):
        """Applies gain (in dB) to the loaded audio."""
        if self.audio_data is None:
            return False
            
        gain_linear = 10 ** (gain_db / 20)
        self.audio_data = self.audio_data * gain_linear
        return True
        
    def export_audio(self, output_path: str):
        """Exports the processed audio to a file."""
        if self.audio_data is not None and self.sample_rate is not None:
            try:
                sf.write(output_path, self.audio_data, self.sample_rate)
                return True
            except Exception as e:
                print(f"Error exporting audio: {e}")
                return False
        return False
