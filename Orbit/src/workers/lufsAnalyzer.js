import { ebur128_integrated_mono, ebur128_integrated_stereo } from 'ebur128-wasm';

self.onmessage = async (e) => {
    const { id, channels, sampleRate } = e.data;

    try {
        if (!channels || channels.length === 0) {
            throw new Error("No channels provided for LUFS analysis");
        }

        let lufs;
        if (channels.length === 1) {
            lufs = ebur128_integrated_mono(sampleRate, channels[0]);
        } else {
            // If more than 2 channels, we only analyze L and R for stereo LUFS standard
            lufs = ebur128_integrated_stereo(sampleRate, channels[0], channels[1]);
        }

        // Return the successfully calculated LUFS and release memory
        self.postMessage({ id, lufs, success: true });

    } catch (error) {
        self.postMessage({ id, error: error.message || String(error), success: false });
    }
};
