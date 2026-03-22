// Mock context
const gradient = {
    addColorStop: (stop, color) => {
        if (stop < 0 || stop > 1 || isNaN(stop)) {
            throw new Error(`Invalid stop: ${stop}`);
        }
        if (!color) {
            throw new Error("Invalid color");
        }
        console.log(`addColorStop(${stop}, ${color})`);
    }
};

const gradientPreset = 'sunsetGlow';
const colours = ['#ff3399', '#ff1744', '#ff6600', '#ffaa00', '#cc33ff', '#9933ff'];

const stops = gradientPreset === 'nightSky' ? [0, 0.5, 1] : gradientPreset === 'oceanWaves' ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.2, 0.4, 0.6, 0.8, 1];

try {
    colours.forEach((color, i) => {
        const stopValue = stops[i] !== undefined ? stops[i] : (i / (colours.length - 1));
        const oldStopValue = stops[i] || i / (colours.length - 1);
        console.log(`Index ${i}: exact=${stopValue}, old=${oldStopValue}`);
        gradient.addColorStop(oldStopValue, color);
    });
    console.log("Success!");
} catch (e) {
    console.error("Error:", e.message);
}
