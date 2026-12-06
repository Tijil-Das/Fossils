import { useEffect, useRef, useCallback, useState, memo } from 'react';
import { Minus, X, Settings, Clock, Info } from 'lucide-react';

import { getGameSettings, setGameSettings } from '../utils/store';
import CloudBackground from './CloudBackground';
import { useGameAccess } from '../hooks/useGameAccess';
import { useGameTimer } from '../hooks/useGameTimer';
import GameAccessBlocker from './GameAccessBlocker';
import GameTimerDisplay from './GameTimerDisplay';

// Adjust color brightness helper
// Adjust color brightness helper (Kept for future theme expansion)
/*
function adjustBrightness(hex, percent) {
    const num = parseInt(hex.replace('#', ''), 16);
    const amt = Math.round(2.55 * percent);
    const R = Math.max(0, Math.min(255, (num >> 16) + amt));
    const G = Math.max(0, Math.min(255, ((num >> 8) & 0x00FF) + amt));
    const B = Math.max(0, Math.min(255, (num & 0x0000FF) + amt));
    return `#${(0x1000000 + R * 0x10000 + G * 0x100 + B).toString(16).slice(1)}`;
}
*/

// Audio Configuration (Values must be between 0.0 and 1.0)

// Base Audio Volumes
const BASE_VOLUMES = {
    BGM: 0.20,
    JUMP: 0.35,
    GAME_OVER: 0.4
};

// Character Configuration
const CHARACTER_SIZES = {
    eagle: { width: 220, height: 280 },
    flappy: { width: 80.7, height: 68 }
};

// Theme Configuration
const THEMES = {
    daylight: {
        name: 'Daylight',
        skyGradient: ['#1E90FF', '#40AAFF', '#87CEEB', '#E0F4FF'],
        celestialBody: { type: 'sun', color: '#FFD700', glow: 'rgba(255, 215, 0, 0.4)', x: 0.8, y: 0.15, r: 40 },
        cloudColors: {
            base: 'rgba(255, 255, 255, 0.95)',
            shadow: 'rgba(230, 235, 245, 0.5)',
            highlight: 'rgba(255, 255, 255, 1)'
        }
    },
    evening: {
        name: 'Evening',
        skyGradient: ['#1A237E', '#4A148C', '#FF6F00', '#FFCA28'],
        celestialBody: { type: 'sun', color: '#FF8F00', glow: 'rgba(255, 143, 0, 0.4)', x: 0.2, y: 0.6, r: 50 },
        cloudColors: {
            base: 'rgba(255, 224, 178, 0.85)',
            shadow: 'rgba(93, 64, 55, 0.4)',
            highlight: 'rgba(255, 248, 225, 0.9)'
        }
    },
    moonlight: {
        name: 'Moonlight',
        skyGradient: ['#050A19', '#0D1B3E', '#1B3B6F', '#325C99'],
        celestialBody: { type: 'moon', color: '#E0E0E0', glow: 'rgba(200, 220, 255, 0.15)', x: 0.85, y: 0.2, r: 35 },
        cloudColors: {
            base: 'rgba(176, 190, 217, 0.3)',
            shadow: 'rgba(10, 15, 30, 0.5)',
            highlight: 'rgba(200, 210, 230, 0.4)'
        }
    }
};

// ===== FAIRPLAY ENGINE =====
// Absolute values (baseline where difficulty contribution = 0)
const FAIRPLAY_ABSOLUTES = {
    eagle: { initialSpeed: 2.0, acceleration: 0.0, hitTolerance: 100, gravity: 0.210, gap: 400 },
    flappy: { initialSpeed: 2.0, acceleration: 0.0, hitTolerance: 100, gravity: 0.200, gap: 400 }
};

// Multiplication factors for each parameter
const FAIRPLAY_MULTIPLIERS = {
    initialSpeed: 0.5,
    acceleration: 100,
    hitTolerance: 0.03,
    gravity: 26.667,
    gap: 0.0183
};

// Calculate points per obstacle based on difficulty settings
function calculatePointsPerObstacle(character, config) {
    const abs = FAIRPLAY_ABSOLUTES[character] || FAIRPLAY_ABSOLUTES.eagle;
    const mul = FAIRPLAY_MULTIPLIERS;

    // Calculate absolute differences and multiply by factors
    const fInitialSpeed = Math.abs(config.initialSpeed - abs.initialSpeed) * mul.initialSpeed;
    const fAcceleration = Math.abs(config.acceleration - abs.acceleration) * mul.acceleration;
    const fHitTolerance = Math.abs(config.hitTolerance - abs.hitTolerance) * mul.hitTolerance;
    const fGravity = Math.abs(config.gravity - abs.gravity) * mul.gravity;
    const fGap = Math.abs(config.pillarGap - abs.gap) * mul.gap;

    // Sum of all f values
    const r = fInitialSpeed + fAcceleration + fHitTolerance + fGravity + fGap;

    // Boolean modifiers: 0.3 each if enabled
    const sRandomSpacing = config.randomSpacing ? 0.3 : 0;
    const sEnableWalls = config.enableWalls ? 0.3 : 0;
    const sDynamicPillars = config.enableDynamicPillars ? 0.3 : 0;
    const s = sRandomSpacing + sEnableWalls + sDynamicPillars;

    // Final calculation: n = ((s + r) / 8) + 1, rounded UP to 2 decimal places
    const n = ((s + r) / 8) + 1;
    return Math.ceil(n * 100) / 100; // Round UP to 2 decimals
}

// ===== DIFFICULTY MODE PRESETS =====
const DIFFICULTY_PRESETS = {
    eagle: {
        easy: {
            initialSpeed: 3.0, acceleration: 0.005, hitTolerance: 100,
            gravity: 0.210, pillarGap: 265, randomSpacing: true,
            enableWalls: false, enableDynamicPillars: false
        },
        medium: {
            initialSpeed: 3.6, acceleration: 0.008, hitTolerance: 70,
            gravity: 0.250, pillarGap: 220, randomSpacing: false,
            enableWalls: true, enableDynamicPillars: false
        },
        difficult: {
            initialSpeed: 4.3, acceleration: 0.012, hitTolerance: 40,
            gravity: 0.290, pillarGap: 170, randomSpacing: true,
            enableWalls: true, enableDynamicPillars: true
        }
    },
    flappy: {
        easy: {
            initialSpeed: 3.0, acceleration: 0.005, hitTolerance: 100,
            gravity: 0.200, pillarGap: 260, randomSpacing: true,
            enableWalls: false, enableDynamicPillars: false
        },
        medium: {
            initialSpeed: 3.6, acceleration: 0.008, hitTolerance: 70,
            gravity: 0.240, pillarGap: 215, randomSpacing: false,
            enableWalls: true, enableDynamicPillars: false
        },
        difficult: {
            initialSpeed: 4.3, acceleration: 0.012, hitTolerance: 40,
            gravity: 0.280, pillarGap: 165, randomSpacing: true,
            enableWalls: true, enableDynamicPillars: true
        }
    }
};

// Detect current difficulty mode based on config match
function getCurrentMode(character, config) {
    const presets = DIFFICULTY_PRESETS[character];
    if (!presets) return null;

    for (const [mode, preset] of Object.entries(presets)) {
        const matches =
            config.initialSpeed === preset.initialSpeed &&
            config.acceleration === preset.acceleration &&
            config.hitTolerance === preset.hitTolerance &&
            Math.abs(config.gravity - preset.gravity) < 0.001 &&
            config.pillarGap === preset.pillarGap &&
            config.randomSpacing === preset.randomSpacing &&
            config.enableWalls === preset.enableWalls &&
            config.enableDynamicPillars === preset.enableDynamicPillars;

        if (matches) return mode;
    }
    return null; // Custom configuration
}

const DEFAULT_CONFIGS = {
    eagle: {
        initialSpeed: 3.5,
        acceleration: 0.005,
        maxSpeed: 12.0,
        hitTolerance: 0,
        masterVolume: 1.0,
        gravity: 0.22,
        pillarGap: 270,
        randomSpacing: false,
        enableWalls: false,
        enableDynamicPillars: false
    },
    flappy: {
        initialSpeed: 4.0,
        acceleration: 0.002,
        maxSpeed: 10.0,
        hitTolerance: 0,
        masterVolume: 1.0,
        gravity: 0.35,
        pillarGap: 220,
        randomSpacing: false,
        enableWalls: true,
        enableDynamicPillars: false
    }
};

const EagleGame = memo(({ onGameReady, onGameActivityChange }) => {
    const { initialGameplaySeconds, isStudySessionActive } = useGameAccess();
    const [isGameReady, setIsGameReady] = useState(false);
    const [isGameActive, setIsGameActive] = useState(false);
    const { remainingSeconds, gameEnded } = useGameTimer(initialGameplaySeconds, isGameReady, isGameActive);

    const canvasRef = useRef(null);
    const animationIdRef = useRef(null);
    const framesRef = useRef([]); // Store all extracted frames
    const frameIndexRef = useRef(0);
    const lastFrameTimeRef = useRef(0);
    const frameIntervalRef = useRef(2); // Extremely fast wing animation
    const chromaCanvasRef = useRef(null);

    // Performance Optimization: Cached Assets
    const brickPatternRef = useRef(null);
    const cloudSpritesRef = useRef([]);
    const [framesReady, setFramesReady] = useState(false);



    // Pause state (using ref to avoid re-renders in game loop)
    const isPausedRef = useRef(false);

    // Track active character for fairplay calculation in game loop
    const activeCharacterRef = useRef('eagle');

    // New State for Settings
    const [showSettings, setShowSettings] = useState(false);

    // Helper to report activity to parent and internal timer
    const reportActivity = useCallback((overrideState = null) => {
        let isActive = false;
        // If override provided, use it. Otherwise calculate.
        if (overrideState !== null) {
            isActive = overrideState;
        } else {
            const state = gameStateRef.current;
            isActive = state.gameStarted && !state.gameOver && !isPausedRef.current && !showSettings;
        }
        setIsGameActive(isActive);
        if (onGameActivityChange) onGameActivityChange(isActive);
    }, [onGameActivityChange, showSettings]);

    // Report initial state (false)
    useEffect(() => {
        reportActivity();
    }, [reportActivity]);

    // Load saved settings or default
    const [activeCharacter, setActiveCharacter] = useState(() => {
        return getGameSettings('eagle').activeCharacter || 'eagle';
    });

    // Theme Selection
    const [currentTheme, setCurrentTheme] = useState(() => {
        return getGameSettings('eagle').theme || 'daylight';
    });

    const flappyImageRef = useRef(null);
    const eaglePreviewRef = useRef(null);

    // Default Configs for each character
    // Default Configs stored in constant outside component


    const [configs, setConfigs] = useState(() => {
        const saved = getGameSettings('eagle').configs;
        return saved || DEFAULT_CONFIGS;
    });

    const [gameConfig, setGameConfig] = useState(() => {
        // Initialize with the active character's config
        const char = getGameSettings('eagle').activeCharacter || 'eagle';
        const savedConfigs = getGameSettings('eagle').configs || DEFAULT_CONFIGS;
        // Merge with defaults to ensure all keys exist
        return { ...DEFAULT_CONFIGS[char], ...savedConfigs[char] };
    });

    // Ensure numeric masterVolume
    const masterVolume = Number.isFinite(gameConfig.masterVolume) ? gameConfig.masterVolume : 1.0;

    // Ref for game config to avoid stale closures in loop/events
    const gameConfigRef = useRef(gameConfig);

    // Initial load handling for Active Character - ONLY on mount
    useEffect(() => {
        const savedChar = getGameSettings('eagle').activeCharacter;
        if (savedChar) {
            setActiveCharacter(savedChar);
        }
    }, []);

    // Load configuration when character switches
    // Load configuration when character switches
    useEffect(() => {
        const newConfig = { ...DEFAULT_CONFIGS[activeCharacter], ...configs[activeCharacter] };
        setGameConfig(newConfig);
        // Sync activeCharacterRef for game loop access
        activeCharacterRef.current = activeCharacter;
        // Persist the switch
        setGameSettings('eagle', { activeCharacter });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeCharacter]); // Remove 'configs' to prevent loop

    // Save configuration changes specifically for the active character
    useEffect(() => {
        gameConfigRef.current = gameConfig;

        // Update the big configs object
        setConfigs(prev => {
            const updated = {
                ...prev,
                [activeCharacter]: gameConfig
            };
            setGameSettings('eagle', { configs: updated });
            return updated;
        });

        // Apply physics settings immediately to active game state
        if (gameStateRef.current) {
            gameStateRef.current.gravity = gameConfig.gravity;
            gameStateRef.current.pillarGap = gameConfig.pillarGap;
        }
    }, [gameConfig, activeCharacter]); // Added activeCharacter dependency to ensure we save to right slot

    // Save theme selection
    useEffect(() => {
        setGameSettings('eagle', { theme: currentTheme });
    }, [currentTheme]);

    // Audio Refs
    const bgmRef = useRef(null);
    const jumpRef = useRef(null);
    const gameOverRef = useRef(null);

    const gameStateRef = useRef({
        score: 0,
        highScore: 0,
        scrollSpeed: 3.5,
        baseScrollSpeed: 3.5,
        speedIncrement: 0.0001,

        eagle: {
            x: 200,
            y: 300,
            velocity: 0,
            rotation: 0,
            targetRotation: 0,
            width: CHARACTER_SIZES.eagle.width,
            height: CHARACTER_SIZES.eagle.height
        },

        gravity: 0.22,
        flapStrength: -5.5,
        rotationEasing: 0.04,
        maxFallRotation: Math.PI / 7,
        maxRiseRotation: -Math.PI / 12,

        pillars: [],
        pillarWidth: 120, // Slightly smaller pillar
        pillarGap: 270,
        pillarSpacing: 420,
        lastPillarX: 0,

        clouds: [],
        confettiParticles: [],
        hasTriggeredHighScoreCelebration: false,
        gameStarted: false,
        gameOver: false,
        lastTime: 0
    });

    const keysRef = useRef({ space: false });

    // Extract all frames from video for ping-pong playback
    useEffect(() => {
        const video = document.createElement('video');
        video.src = '/output.mp4';
        video.muted = true;
        video.playsInline = true;
        video.crossOrigin = 'anonymous';

        const chromaCanvas = document.createElement('canvas');
        chromaCanvasRef.current = chromaCanvas;

        const extractFrames = async () => {
            const frames = [];
            const fps = 30;
            const duration = video.duration;
            // SAFETY: Limit frames to prevent hanging (max 2 seconds loop)
            const MAX_FRAMES = 60;
            const frameCount = Math.min(Math.floor(duration * fps), MAX_FRAMES);

            chromaCanvas.width = 300; // Fixed small size for character
            chromaCanvas.height = 300;
            const ctx = chromaCanvas.getContext('2d', { willReadFrequently: true });

            console.log(`Extracting ${frameCount} frames (Optimized)...`);

            const applyChromaKey = (ctx, w, h) => {
                const imageData = ctx.getImageData(0, 0, w, h);
                const data = imageData.data;
                for (let j = 0; j < data.length; j += 4) {
                    const r = data[j];
                    const g = data[j + 1];
                    const b = data[j + 2];
                    const isGreen = g > 80 && g > r * 1.2 && g > b * 1.2;
                    if (isGreen) {
                        data[j + 3] = 0;
                    } else {
                        const greenRatio = g / Math.max(r, b, 1);
                        if (greenRatio > 1.0 && g > 60) {
                            data[j + 3] = Math.floor(255 * Math.max(0, 1 - (greenRatio - 1) * 0.8));
                        }
                    }
                }
                ctx.putImageData(imageData, 0, 0);
            };

            // Process Video Frames
            for (let i = 0; i < frameCount; i++) {
                // Yield to main thread every 5 frames to prevent UI freeze
                if (i % 5 === 0) await new Promise(r => setTimeout(r, 0));

                video.currentTime = i / fps;
                await new Promise(resolve => {
                    video.onseeked = resolve;
                });
                // Draw scaled down
                ctx.drawImage(video, 0, 0, video.videoWidth, video.videoHeight, 0, 0, 300, 300);
                applyChromaKey(ctx, 300, 300);

                const frameCanvas = document.createElement('canvas');
                frameCanvas.width = 300;
                frameCanvas.height = 300;
                const frameCtx = frameCanvas.getContext('2d');
                frameCtx.drawImage(chromaCanvas, 0, 0);
                frames.push(frameCanvas);
            }

            // Load & Process Flappy Bird Image
            const flappyImg = new Image();
            flappyImg.src = '/Flappy.png';
            await new Promise(r => flappyImg.onload = r);

            chromaCanvas.width = flappyImg.width; // Keep small flappy
            chromaCanvas.height = flappyImg.height;
            ctx.clearRect(0, 0, chromaCanvas.width, chromaCanvas.height);
            ctx.drawImage(flappyImg, 0, 0);
            applyChromaKey(ctx, chromaCanvas.width, chromaCanvas.height);

            const flappyCanvas = document.createElement('canvas');
            flappyCanvas.width = chromaCanvas.width;
            flappyCanvas.height = chromaCanvas.height;
            flappyCanvas.getContext('2d').drawImage(chromaCanvas, 0, 0);
            flappyImageRef.current = flappyCanvas;

            // Load & Process Eagle Preview Image
            const eagleImg = new Image();
            eagleImg.src = '/Bald Eagle.png';
            await new Promise(r => eagleImg.onload = r);

            // Eagle preview fits in 300x300
            chromaCanvas.width = 300;
            chromaCanvas.height = 300;
            ctx.clearRect(0, 0, 300, 300);
            // Draw scaled
            ctx.drawImage(eagleImg, 0, 0, eagleImg.width, eagleImg.height, 0, 0, 300, 300);
            applyChromaKey(ctx, 300, 300);

            const eaglePreviewCanvas = document.createElement('canvas');
            eaglePreviewCanvas.width = 300;
            eaglePreviewCanvas.height = 300;
            eaglePreviewCanvas.getContext('2d').drawImage(chromaCanvas, 0, 0);
            eaglePreviewRef.current = eaglePreviewCanvas;

            framesRef.current = frames;
            // frameIntervalRef is already set to 3ms at initialization
            setFramesReady(true);
            console.log(`Extracted ${frames.length} frames + Flappy Bird processing complete!`);
        };

        video.addEventListener('loadedmetadata', () => {
            console.log('Video metadata loaded:', video.videoWidth, 'x', video.videoHeight, 'duration:', video.duration);
            extractFrames();
        });

        video.addEventListener('error', (e) => {
            console.error('Video load error:', e);
        });

        video.load();

        return () => {
            video.src = '';
        };
    }, []);

    const [audioReady, setAudioReady] = useState(false);

    // Initialize Audio with Safe Loading - PERSISTENT (Run once)
    useEffect(() => {
        let timeoutId;
        const audioAssets = {
            bgm: new Audio('/Game_BGM.mp3'),
            jump: new Audio('/Jump.mp3'),
            gameOver: new Audio('/Game_Over.mp3')
        };

        // Track local load state for this effect instance
        const loaded = { bgm: false, jump: false, gameOver: false };

        const checkLocalReady = () => {
            if (loaded.bgm && loaded.jump && loaded.gameOver) {
                setAudioReady(true);
            }
        };

        // BGM
        bgmRef.current = audioAssets.bgm;
        bgmRef.current.loop = true;
        bgmRef.current.preload = 'auto';
        // Set initial volume safely
        bgmRef.current.volume = Math.max(0, Math.min(1, BASE_VOLUMES.BGM * (gameConfigRef.current?.masterVolume || 1)));
        bgmRef.current.oncanplaythrough = () => { loaded.bgm = true; checkLocalReady(); };
        bgmRef.current.onerror = () => { console.warn('BGM failed'); loaded.bgm = true; checkLocalReady(); };

        // JUMP
        jumpRef.current = audioAssets.jump;
        jumpRef.current.preload = 'auto';
        jumpRef.current.volume = Math.max(0, Math.min(1, BASE_VOLUMES.JUMP * (gameConfigRef.current?.masterVolume || 1)));
        jumpRef.current.oncanplaythrough = () => { loaded.jump = true; checkLocalReady(); };
        jumpRef.current.onerror = () => { console.warn('Jump FX failed'); loaded.jump = true; checkLocalReady(); };

        // GAME OVER
        gameOverRef.current = audioAssets.gameOver;
        gameOverRef.current.preload = 'auto';
        gameOverRef.current.volume = Math.max(0, Math.min(1, BASE_VOLUMES.GAME_OVER * (gameConfigRef.current?.masterVolume || 1)));
        gameOverRef.current.oncanplaythrough = () => { loaded.gameOver = true; checkLocalReady(); };
        gameOverRef.current.onerror = () => { console.warn('GameOver FX failed'); loaded.gameOver = true; checkLocalReady(); };

        // Start loading explicitly
        audioAssets.bgm.load();
        audioAssets.jump.load();
        audioAssets.gameOver.load();

        // Force load timeout
        timeoutId = setTimeout(() => {
            console.warn('Audio loading timed out - Forcing ready state');
            setAudioReady(true);
        }, 4000);

        return () => {
            clearTimeout(timeoutId);
            if (bgmRef.current) { bgmRef.current.pause(); bgmRef.current = null; }
            if (jumpRef.current) { jumpRef.current = null; }
            if (gameOverRef.current) { gameOverRef.current = null; }
        };
    }, []); // Empty dependency array -> Persistent Audio

    // Coordination Effect: Check if everything is ready
    useEffect(() => {
        if (audioReady && framesReady && flappyImageRef.current && eaglePreviewRef.current) {
            console.log('All game assets loaded & ready!');
            if (typeof window.hideNoteLoader === 'function') window.hideNoteLoader();
            setIsGameReady(true);
            if (onGameReady) onGameReady();
        }
    }, [audioReady, framesReady, onGameReady]);

    // Update audio volumes when master volume changes
    useEffect(() => {
        const vol = Math.max(0, Math.min(1, masterVolume));
        console.log('Updating Master Volume:', vol);

        if (bgmRef.current) bgmRef.current.volume = BASE_VOLUMES.BGM * vol;
        if (jumpRef.current) jumpRef.current.volume = BASE_VOLUMES.JUMP * vol;
        if (gameOverRef.current) gameOverRef.current.volume = BASE_VOLUMES.GAME_OVER * vol;
    }, [masterVolume]);

    const getRandomPillarColor = useCallback(() => {
        const colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7', '#DDA0DD', '#98D8C8', '#BB8FCE'];
        return colors[Math.floor(Math.random() * colors.length)];
    }, []);

    // Generate Brick Pattern ONCE
    const initBrickPattern = useCallback(() => {
        if (brickPatternRef.current) return brickPatternRef.current;

        const canvas = document.createElement('canvas');
        const brickW = 35;
        const brickH = 18;
        canvas.width = brickW * 2; // Two columns to allow staggering
        canvas.height = brickH * 2; // Two rows
        const ctx = canvas.getContext('2d');

        // Background (Mortar)
        ctx.fillStyle = 'rgb(61, 34, 36)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Bricks
        ctx.fillStyle = 'rgb(222, 206, 41)'; // Yellow brick

        // Row 1 (Normal)
        ctx.fillRect(1, 1, brickW - 2, brickH - 2);
        ctx.fillRect(brickW + 1, 1, brickW - 2, brickH - 2);

        // Row 2 (Staggered)
        ctx.fillRect(1 - (brickW / 2), brickH + 1, brickW - 2, brickH - 2); // Left overlap
        ctx.fillRect(1 + (brickW / 2), brickH + 1, brickW - 2, brickH - 2); // Middle
        ctx.fillRect(1 + (brickW * 1.5), brickH + 1, brickW - 2, brickH - 2); // Right overlap

        // Create pattern
        const pattern = ctx.createPattern(canvas, 'repeat');
        brickPatternRef.current = pattern;
        return pattern;
    }, []);

    // Pre-render Cloud Sprites ONCE
    const initCloudSprites = useCallback(() => {
        if (cloudSpritesRef.current.length > 0) return cloudSpritesRef.current;

        const sprites = [];
        const theme = THEMES[currentTheme];
        const colors = theme.cloudColors;

        for (let i = 0; i < 5; i++) { // Generate 5 variations
            const size = 150; // Base canvas size
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size * 0.6; // Flatter
            const ctx = canvas.getContext('2d');

            // Draw cloud logic (moved from drawCloud)
            const s = size * 0.5; // Scale down for sprite drawing
            const cx = size / 2;
            const cy = size / 2;

            const puffs = [
                { dx: 0, dy: 0, r: s * 0.4 },
                { dx: s * 0.3, dy: -s * 0.1, r: s * 0.45 },
                { dx: s * 0.6, dy: 0, r: s * 0.4 },
                { dx: s * 0.2, dy: s * 0.15, r: s * 0.35 },
                { dx: s * 0.5, dy: s * 0.1, r: s * 0.38 },
                { dx: -s * 0.15, dy: s * 0.05, r: s * 0.3 }
            ];

            puffs.forEach(p => {
                const grad = ctx.createRadialGradient(
                    cx + p.dx - p.r * 0.3, cy + p.dy - p.r * 0.4, 0,
                    cx + p.dx, cy + p.dy, p.r
                );
                grad.addColorStop(0, colors.highlight);
                grad.addColorStop(0.4, colors.base);
                grad.addColorStop(1, colors.shadow);

                ctx.fillStyle = grad;
                ctx.beginPath();
                ctx.arc(cx + p.dx, cy + p.dy, p.r, 0, Math.PI * 2);
                ctx.fill();
            });

            sprites.push(canvas);
        }
        cloudSpritesRef.current = sprites;
        return sprites;
    }, [currentTheme]);

    // Re-init assets when theme changes
    useEffect(() => {
        cloudSpritesRef.current = []; // Clear old theme clouds
        initCloudSprites();
    }, [currentTheme, initCloudSprites]);

    const initClouds = useCallback((width, height) => {
        // Ensure sprites exist
        initCloudSprites();

        const clouds = [];
        for (let i = 0; i < 8; i++) {
            clouds.push({
                x: Math.random() * width * 1.5,
                y: 50 + Math.random() * height * 0.5,
                size: 70 + Math.random() * 110,
                speed: 0.15 + Math.random() * 0.2,
                opacity: 0.45 + Math.random() * 0.3,
                spriteIndex: Math.floor(Math.random() * 5) // Assign random pre-rendered sprite
            });
        }
        return clouds;
    }, [initCloudSprites]);

    const calculateNextPillar = useCallback((lastX, lastGapY, lastWidth, width, height, currentScrollSpeed) => {
        const config = gameConfigRef.current;
        const state = gameStateRef.current;
        const gravity = config.gravity || 0.22;
        const flapStrength = Math.abs(state.flapStrength || 5.5);
        const currentGap = config.pillarGap || 270;

        // 1. Determine Pillar Type & Width
        let nextWidth = state.pillarWidth || 120;
        let type = 'static';
        let dynamicProps = null;

        // WALLS Logic
        // If Walls enabled, 40% chance of a Wall (width 50-700)
        if (config.enableWalls && Math.random() < 0.4) {
            nextWidth = 50 + Math.random() * 650; // 50 to 700
            type = 'wall';
        }

        // DYNAMIC PILLARS Logic (Oscillating)
        // If Dynamic enabled, 35% chance (can overlap with wall width for "Moving Walls"!)
        if (config.enableDynamicPillars && Math.random() < 0.35) {
            type = 'dynamic';
            const dynamicTypes = ['top', 'bottom', 'both'];
            const dType = dynamicTypes[Math.floor(Math.random() * dynamicTypes.length)];

            dynamicProps = {
                type: dType,
                baseGapY: 0, // Will set after Gap Y calc
                speed: 0.4 + Math.random() * 0.8, // Much Slower Oscillation (0.4 - 1.2)
                offset: Math.random() * Math.PI * 2
            };
        }

        // 2. Determine Y Position (Gap Center)
        // Y position is ALWAYS randomized and validated by physics engine
        // (randomSpacing only affects horizontal spacing)
        let nextGapY;

        // If gap is small, we need more vertical padding from edges
        const safeEdgeBuffer = Math.max(150, 400 - currentGap);
        const minGapY = safeEdgeBuffer;
        const maxGapY = height - safeEdgeBuffer;
        const range = Math.max(50, maxGapY - minGapY);
        nextGapY = minGapY + Math.random() * range;

        if (dynamicProps) {
            dynamicProps.baseGapY = nextGapY;
        }

        // 3. Calculate spacing based on AIR GAP (Physics)
        let airGapWidth;

        // randomSpacing controls HORIZONTAL spacing only
        if (config.randomSpacing) {
            // Physics-based variable spacing when randomSpacing is enabled
            const dy = nextGapY - lastGapY;

            // Calculate frames needed to travel dy
            let neededFrames = 0;

            if (dy < 0) {
                // Going UP
                const avgClimbSpeed = Math.max(0.5, flapStrength * 0.65 - (gravity * 8));
                neededFrames = Math.abs(dy) / avgClimbSpeed;
            } else {
                // Going DOWN
                neededFrames = Math.sqrt(2 * Math.abs(dy) / gravity);
            }

            // Stabilization Time extended for wide walls or dynamic targets
            let stabilizationFrames = 15;
            if (currentGap < 220) stabilizationFrames += 15;
            if (currentGap < 180) stabilizationFrames += 20;
            if (gravity > 0.35) stabilizationFrames += 10;
            if (type === 'dynamic') stabilizationFrames += 20; // Extra time to align with moving target

            const totalTimeFrames = neededFrames + stabilizationFrames;

            // Physical distance needed in the air
            let physicsAirGap = 0;
            const acc = config.acceleration || 0;

            // d = vi*t + 0.5*a*t^2
            // We approximate vi as currentScrollSpeed
            physicsAirGap = (currentScrollSpeed * totalTimeFrames) + (0.5 * acc * Math.pow(totalTimeFrames, 2));

            // Reaction Buffer
            const reactionBuffer = 30 + (currentScrollSpeed * 10);

            const idealAirGap = physicsAirGap + reactionBuffer;

            // Min/Max Air Gaps
            // Enhanced Randomization: 
            // Instead of just + random(80), we'll sometimes add a larger "breather" gap
            // 20% chance of a larger gap
            let randomVariance = Math.random() * 120; // Increased base variance
            if (Math.random() < 0.2) {
                randomVariance += 150; // "Breather" gap
            }

            airGapWidth = Math.max(
                350,
                Math.min(idealAirGap + randomVariance, 1100) // Increased max cap
            );
        } else {
            // randomSpacing DISABLED -> constant horizontal air gap
            airGapWidth = 420;
        }

        // Calculate final X position
        // nextX = (center of last pillar + half width) + air gap + (half width of next pillar) ??
        // Actually our X logic uses left-aligned coordinates.
        // So: nextX = (lastX + lastWidth) + airGapWidth

        const nextX = lastX + lastWidth + airGapWidth;

        return {
            x: nextX,
            gapY: nextGapY,
            width: nextWidth,
            type: type,
            dynamic: dynamicProps
        };
    }, []);

    const initPillars = useCallback((startX, width, height) => {
        const state = gameStateRef.current;
        const pillars = [];

        let currentX = startX;
        let currentGapY = height / 2;

        // Use default pillarWidth for the "previous" pillar reference at start
        let currentWidth = state.pillarWidth || 120;

        // Generate pillars until we fill past the screen
        while (currentX < width + 800) {
            const nextPillar = calculateNextPillar(
                currentX,
                currentGapY,
                currentWidth,
                width,
                height,
                state.scrollSpeed
            );

            pillars.push({
                x: nextPillar.x,
                gapY: nextPillar.gapY,
                width: nextPillar.width,
                type: nextPillar.type,
                dynamic: nextPillar.dynamic,
                color: getRandomPillarColor(),
                passed: false,
                time: 0 // For animation
            });

            currentX = nextPillar.x;
            currentGapY = nextPillar.gapY;
            currentWidth = nextPillar.width;
            currentGapY = nextPillar.gapY;
            currentWidth = nextPillar.width;
        }

        return { pillars, lastX: currentX };
    }, [calculateNextPillar, getRandomPillarColor]);

    const resetGame = useCallback(() => {
        const state = gameStateRef.current;
        const canvas = canvasRef.current;
        const config = gameConfigRef.current; // Use fresh Ref
        if (!canvas) return;

        const size = CHARACTER_SIZES[activeCharacter] || CHARACTER_SIZES.eagle;

        // Reset eagle properties directly on the Ref to avoid linter aliasing confusion
        state.eagle = {
            ...state.eagle, // Preserve other props if any (though we overwrite most)
            x: 200,
            y: canvas.height / 2,
            velocity: 0,
            rotation: 0,
            targetRotation: 0,
            width: size.width,
            height: size.height
        };
        state.score = 0;
        state.highScore = getGameSettings('eagle').highScore || 0; // Load high score on reset
        state.scrollSpeed = config.initialSpeed;
        state.baseScrollSpeed = config.initialSpeed;

        // Apply Physics Settings from Ref (Always Fresh)
        state.gravity = config.gravity;
        state.pillarGap = config.pillarGap;
        // spacing logic handles randomSpacing separately

        // Generate Initial Pillars
        const { pillars, lastX } = initPillars(canvas.width + 200, canvas.width, canvas.height);
        state.pillars = pillars;
        state.lastPillarX = lastX;

        state.clouds = initClouds(canvas.width, canvas.height);
        state.gameOver = false;
        state.gameStarted = false;
        state.hasTriggeredHighScoreCelebration = false; // Reset for next record break celebration
        state.confettiParticles = []; // Clear any remaining confetti
    }, [initPillars, initClouds, activeCharacter]);

    // Update dimensions when character changes
    // Update dimensions when character changes
    useEffect(() => {
        // Access ref directly to avoid "modifying used value" linter error
        const currentEagle = gameStateRef.current.eagle;
        const size = CHARACTER_SIZES[activeCharacter] || CHARACTER_SIZES.eagle;
        if (currentEagle) {
            currentEagle.width = size.width;
            currentEagle.height = size.height;
        }
    }, [activeCharacter]);

    // REDUNDANT SAFETY: Ensure high score is loaded on mount/character switch
    useEffect(() => {
        const savedScore = getGameSettings('eagle').highScore;
        if (typeof savedScore === 'number') {
            console.log('Restored High Score:', savedScore);
            gameStateRef.current.highScore = savedScore;
        }
    }, [activeCharacter]);

    // Draw eagle vs flappy
    const drawEagle = useCallback((ctx, eagle, timestamp, gameOver = false) => {
        if (activeCharacter === 'flappy') {
            const flappy = flappyImageRef.current;
            if (!flappy) return;

            ctx.save();
            ctx.translate(eagle.x, eagle.y);
            ctx.rotate(eagle.rotation);
            // Flappy bird is drawn using configurable dimensions
            ctx.drawImage(flappy, -eagle.width / 2, -eagle.height / 2, eagle.width, eagle.height);
            ctx.restore();
            return;
        }

        // Eagle Animation Logic
        const frames = framesRef.current;
        if (!frames || frames.length === 0) return;

        // Update frame based on time (simple loop) - FREEZE on game over
        if (!gameOver && timestamp - lastFrameTimeRef.current >= frameIntervalRef.current) {
            lastFrameTimeRef.current = timestamp;
            frameIndexRef.current++;
            // Simple loop: restart from beginning when reaching end
            if (frameIndexRef.current >= frames.length) {
                frameIndexRef.current = 0;
            }
        }

        const currentFrame = frames[frameIndexRef.current];
        if (!currentFrame) return;

        ctx.save();
        ctx.translate(eagle.x, eagle.y);
        ctx.rotate(eagle.rotation);

        ctx.drawImage(
            currentFrame,
            -eagle.width / 2,
            -eagle.height / 2,
            eagle.width,
            eagle.height
        );

        ctx.restore();
    }, [activeCharacter]);

    const drawCloud = useCallback((ctx, cloud) => {
        const sprites = cloudSpritesRef.current;
        if (!sprites || sprites.length === 0) return;

        const sprite = sprites[cloud.spriteIndex % sprites.length];

        ctx.save();
        ctx.globalAlpha = cloud.opacity;
        // Draw cached image instead of recalculating gradients
        ctx.drawImage(sprite, cloud.x, cloud.y, cloud.size, cloud.size * 0.6);
        ctx.restore();
    }, []);

    const drawPillar = useCallback((ctx, pillar, canvasHeight, pillarWidth, pillarGap) => {
        // Init pattern if missing (lazy load)
        let pattern = brickPatternRef.current;
        if (!pattern) {
            pattern = initBrickPattern();
        }

        const topH = pillar.gapY - pillarGap / 2;
        const botY = pillar.gapY + pillarGap / 2;

        // Function to draw a brick pipe segment using PATTERN
        const drawBrickPipe = (x, y, w, h, isTop) => {
            // 1. Fill with cached pattern - FAST
            ctx.fillStyle = pattern;

            // Adjust pattern origin so it looks anchored
            ctx.save();
            ctx.translate(x, y); // Anchor pattern to pipe
            ctx.fillRect(0, 0, w, h);
            ctx.restore();

            // 2. Borders/Overlay for pipe look
            ctx.strokeStyle = '#2d1a1b'; // Darker border
            ctx.lineWidth = 2;
            ctx.strokeRect(x, y, w, h);

            // 3. Pipe Cap - THINNER with user color
            const capH = 18;
            const capY = isTop ? y + h - capH : y;
            const capExtension = 6;

            // FLAT color: RGB(138, 125, 43)
            ctx.fillStyle = 'rgb(138, 125, 43)';
            ctx.fillRect(x - capExtension, capY, w + capExtension * 2, capH);

            // Subtle edge lines
            ctx.fillStyle = 'rgba(0,0,0,0.2)';
            ctx.fillRect(x - capExtension, capY + 2, w + capExtension * 2, 1);
            ctx.fillRect(x - capExtension, capY + capH - 3, w + capExtension * 2, 1);
        };

        // Draw Top Pipe
        drawBrickPipe(pillar.x, 0, pillarWidth, topH, true);

        // Draw Bottom Pipe
        drawBrickPipe(pillar.x, botY, pillarWidth, canvasHeight - botY, false);

    }, [initBrickPattern]);

    const drawBackground = useCallback((ctx, width, height) => {
        // Clear canvas to let WebGL background show through
        ctx.clearRect(0, 0, width, height);

        // Celestial Body (Sun/Moon) - DISABLED: WebGL Shader handles this now for better realism
        /*
        const body = theme.celestialBody;
        if (body) {
            const cx = width * body.x;
            const cy = height * body.y;
            
            // Glow
            const glow = ctx.createRadialGradient(cx, cy, body.r * 0.8, cx, cy, body.r * 3);
            glow.addColorStop(0, body.glow);
            glow.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = glow;
            ctx.fillRect(0, 0, width, height); 
    
            // Core
            ctx.beginPath();
            ctx.arc(cx, cy, body.r, 0, Math.PI * 2);
            ctx.fillStyle = body.color;
            ctx.fill();
            
            // Moon craters detail if moonlight
            if (currentTheme === 'moonlight') {
                ctx.fillStyle = 'rgba(0,0,0,0.1)';
                ctx.beginPath(); ctx.arc(cx - 10, cy - 5, 8, 0, Math.PI * 2); ctx.fill();
                ctx.beginPath(); ctx.arc(cx + 12, cy + 8, 6, 0, Math.PI * 2); ctx.fill();
                ctx.beginPath(); ctx.arc(cx - 5, cy + 15, 4, 0, Math.PI * 2); ctx.fill();
            }
        }
        */
    }, []); // Theme handled via ref or passed in, removed dependency

    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.code === 'Space') {
                e.preventDefault();
                const state = gameStateRef.current;

                // If paused, resume instead of any other action
                if (isPausedRef.current) {
                    isPausedRef.current = false;
                    // Resume BGM if game was running
                    if (state.gameStarted && !state.gameOver && bgmRef.current) {
                        bgmRef.current.play().catch(e => console.log('BGM resume error:', e));
                    }
                    reportActivity(true); // Resumed
                    return;
                }

                // Play Jump Sound
                if (jumpRef.current) {
                    jumpRef.current.volume = BASE_VOLUMES.JUMP * gameConfigRef.current.masterVolume;
                    jumpRef.current.currentTime = 0;
                    jumpRef.current.play().catch(e => console.log('Audio play error:', e));
                }

                if (state.gameOver) {
                    // Stop Game Over audio immediately
                    if (gameOverRef.current) {
                        gameOverRef.current.pause();
                        gameOverRef.current.currentTime = 0;
                    }
                    resetGame();
                    state.gameStarted = true;
                    // Restart BGM
                    if (bgmRef.current) {
                        bgmRef.current.volume = BASE_VOLUMES.BGM * gameConfigRef.current.masterVolume;
                        bgmRef.current.currentTime = 0;
                        bgmRef.current.play().catch(e => console.log('BGM play error:', e));
                    }
                    reportActivity(true); // Restarted
                } else if (!state.gameStarted) {
                    state.gameStarted = true;
                    // Start BGM
                    if (bgmRef.current) {
                        bgmRef.current.volume = BASE_VOLUMES.BGM * gameConfigRef.current.masterVolume;
                        bgmRef.current.currentTime = 0;
                        bgmRef.current.play().catch(e => console.log('BGM play error:', e));
                    }
                    // Warm up Game Over sound
                    if (gameOverRef.current) {
                        const originalVol = BASE_VOLUMES.GAME_OVER * gameConfigRef.current.masterVolume;
                        gameOverRef.current.volume = 0;
                        gameOverRef.current.play().then(() => {
                            gameOverRef.current.pause();
                            gameOverRef.current.currentTime = 0;
                            gameOverRef.current.volume = originalVol;
                        }).catch(e => console.log('Warmup error:', e));
                    }
                    reportActivity(true); // Started
                }
                keysRef.current.space = true;
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [resetGame, reportActivity]);

    // Window blur/focus listener - pause on window blur (Electron compatible)
    useEffect(() => {
        const handleBlur = () => {
            console.log('[Game] Window blurred - pausing');
            const state = gameStateRef.current;
            // Only pause if game is actively running
            if (state.gameStarted && !state.gameOver) {
                isPausedRef.current = true;
                // Pause all audio
                if (bgmRef.current) bgmRef.current.pause();
                if (jumpRef.current) jumpRef.current.pause();
                if (gameOverRef.current) gameOverRef.current.pause();
                reportActivity(false); // Paused
            }
        };

        const handleFocus = () => {
            console.log('[Game] Window focused - ready to resume');
            // Don't auto-resume, just log. User needs to press SPACE.
        };

        window.addEventListener('blur', handleBlur);
        window.addEventListener('focus', handleFocus);
        return () => {
            window.removeEventListener('blur', handleBlur);
            window.removeEventListener('focus', handleFocus);
        };
    }, [reportActivity]);

    // Main game loop effect
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const resize = () => {
            // Don't reset game if it's paused - just resize canvas
            if (isPausedRef.current) {
                canvas.width = window.innerWidth;
                canvas.height = window.innerHeight;
                return;
            }
            canvas.width = window.innerWidth;
            canvas.height = window.innerHeight;
            resetGame();
        };
        resize();
        window.addEventListener('resize', resize);

        const gameLoop = (timestamp) => {
            const state = gameStateRef.current;
            const cv = canvasRef.current;
            if (!cv) return;

            const ctx = cv.getContext('2d');
            const dt = state.lastTime ? (timestamp - state.lastTime) / 16.67 : 1;
            state.lastTime = timestamp;

            drawBackground(ctx, cv.width, cv.height);

            // Removed old canvas cloud rendering to allow WebGL clouds to show
            /*
            state.clouds.forEach(c => {
                c.x -= c.speed * dt;
                if (c.x + c.size < 0) {
                    c.x = cv.width + 50;
                    c.y = 50 + Math.random() * cv.height * 0.5;
                }
                drawCloud(ctx, c);
            });
            */

            const eagle = state.eagle;

            // Skip all physics/game updates if paused
            if (state.gameStarted && !state.gameOver && !isPausedRef.current) {
                if (keysRef.current.space) {
                    eagle.velocity = state.flapStrength;
                    keysRef.current.space = false;
                }

                eagle.velocity += state.gravity * dt;
                eagle.y += eagle.velocity * dt;

                const vFactor = eagle.velocity / 8;
                eagle.targetRotation = Math.max(
                    state.maxRiseRotation,
                    Math.min(state.maxFallRotation, vFactor * Math.PI / 3.5)
                );
                eagle.rotation += (eagle.targetRotation - eagle.rotation) * state.rotationEasing * dt;

                // Cap max speed using configurable maxSpeed from settings
                const maxSpeed = gameConfigRef.current.maxSpeed || 12.0;
                if (state.scrollSpeed < maxSpeed) {
                    state.scrollSpeed += gameConfigRef.current.acceleration * dt;
                }
                // Clamp to maxSpeed in case acceleration pushed it over
                if (state.scrollSpeed > maxSpeed) {
                    state.scrollSpeed = maxSpeed;
                }

                state.pillars.forEach(p => {
                    p.x -= state.scrollSpeed * dt;

                    // Dynamic Pillar Animation
                    if (p.type === 'dynamic' && p.dynamic) {
                        p.time += dt * 0.05;

                        // 1. Position Oscillation (Moving Up/Down)
                        const posOscillation = Math.sin(p.time * p.dynamic.speed + p.dynamic.offset) * 50;
                        p.gapY = p.dynamic.baseGapY + posOscillation;

                        // 2. Size Oscillation (Breathing/Compressing)
                        // "Pillar gap limitations should apply" -> Never smaller than setting
                        // We oscillate by ADDING width (opening) then returning to base
                        // Amplitude 80px
                        const sizeOscillation = (Math.sin(p.time * (p.dynamic.speed * 1.3)) + 1) * 40;
                        p.currentGapSize = state.pillarGap + sizeOscillation;
                    } else {
                        // Static pillars match setting
                        p.currentGapSize = state.pillarGap;
                    }

                    // Score increment intersection check (using p.width)
                    if (!p.passed && p.x + p.width < eagle.x) {
                        p.passed = true;
                        // Fairplay Engine: Calculate points based on difficulty
                        const pointsPerObstacle = calculatePointsPerObstacle(
                            activeCharacterRef.current,
                            gameConfigRef.current
                        );
                        state.score += pointsPerObstacle;

                        // Trigger confetti celebration when beating high score for first time (not when highScore is 0)
                        if (state.score > state.highScore && state.highScore > 0 && !state.hasTriggeredHighScoreCelebration) {
                            state.hasTriggeredHighScoreCelebration = true;
                            // Spawn colored circle confetti particles near score area
                            const colors = ['#FF6B9D', '#FFD93D', '#6BCB77', '#4D96FF', '#FF6B6B', '#C56BFF', '#FFB347'];
                            // OPTIMIZATION: Reduced from 15 to 8 particles for better performance
                            for (let i = 0; i < 8; i++) {
                                state.confettiParticles.push({
                                    x: 100 + Math.random() * 80,
                                    y: 40,
                                    vx: (Math.random() - 0.5) * 5,
                                    vy: -2 - Math.random() * 3,
                                    gravity: 0.12,
                                    life: 1.0,
                                    decay: 0.015,
                                    size: 4 + Math.random() * 4,
                                    color: colors[Math.floor(Math.random() * colors.length)]
                                });
                            }
                        }
                    }
                });

                // OPTIMIZATION: Clean up old pillars and limit array size
                state.pillars = state.pillars.filter(p => p.x + p.width > -20);
                // Further optimization: limit max pillars to 10 to prevent memory buildup
                if (state.pillars.length > 10) {
                    state.pillars = state.pillars.slice(-10);
                }

                while (state.lastPillarX < cv.width + 600) {
                    const lastPillar = state.pillars[state.pillars.length - 1];
                    const lastGapY = lastPillar ? lastPillar.gapY : cv.height / 2;
                    const lastWidth = lastPillar ? lastPillar.width : 120; // Pass last width!

                    const nextPillar = calculateNextPillar(
                        state.lastPillarX,
                        lastGapY,
                        lastWidth,
                        cv.width,
                        cv.height,
                        state.scrollSpeed
                    );

                    state.lastPillarX = nextPillar.x;
                    state.pillars.push({
                        x: nextPillar.x,
                        gapY: nextPillar.gapY,
                        width: nextPillar.width,
                        type: nextPillar.type,
                        dynamic: nextPillar.dynamic,
                        color: getRandomPillarColor(),
                        passed: false,
                        time: 0
                    });
                }

                if (state.pillars.length > 0) {
                    state.lastPillarX = Math.max(...state.pillars.map(p => p.x));
                }

                // Hitbox logic with Tolerance
                // Tolerance reduces the effective hitbox size from the edges
                // Tolerance is a percentage 0-1 (mapped from slider)
                // If tolerance is 50%, the hitbox shrinks by 25% on each side
                const reduction = Math.min(20, (gameConfigRef.current.hitTolerance / 100) * 15);

                const hb = {
                    left: eagle.x - 30 + reduction,
                    right: eagle.x + 40 - reduction,
                    top: eagle.y - 20 + reduction,
                    bottom: eagle.y + 20 - reduction
                };

                // Check boundary collision (top/bottom of screen)
                if (eagle.y < -30 || eagle.y > cv.height + 30) {
                    state.gameOver = true;
                    reportActivity(false); // Game Over
                    if (state.score > state.highScore) {
                        state.highScore = state.score;
                        setGameSettings('eagle', { highScore: state.score });
                    }
                    // Stop BGM and Play Game Over
                    if (bgmRef.current) {
                        bgmRef.current.pause();
                        bgmRef.current.currentTime = 0;
                    }
                    if (gameOverRef.current) {
                        gameOverRef.current.volume = BASE_VOLUMES.GAME_OVER * gameConfigRef.current.masterVolume;
                        gameOverRef.current.currentTime = 0;
                        gameOverRef.current.play().catch(e => console.log('Game Over audio error:', e));
                    }
                }

                // Check pillar collision
                state.pillars.forEach(p => {
                    // Use dynamic gap size if set, otherwise global setting
                    const gapSize = p.currentGapSize || state.pillarGap;
                    const gT = p.gapY - gapSize / 2;
                    const gB = p.gapY + gapSize / 2;

                    // Collision check using Variable Width (p.width)
                    if (hb.right > p.x && hb.left < p.x + p.width) {
                        if (hb.top < gT || hb.bottom > gB) {
                            state.gameOver = true;
                            reportActivity(false); // Game Over

                            if (state.score > state.highScore) {
                                state.highScore = state.score;
                                setGameSettings('eagle', { highScore: state.score });
                            }
                            // Stop BGM and Play Game Over
                            if (bgmRef.current) {
                                bgmRef.current.pause();
                                bgmRef.current.currentTime = 0;
                            }
                            if (gameOverRef.current) {
                                gameOverRef.current.volume = BASE_VOLUMES.GAME_OVER * gameConfigRef.current.masterVolume;
                                gameOverRef.current.currentTime = 0;
                                gameOverRef.current.play().catch(e => console.log('Game Over audio error:', e));
                            }
                        }
                    }
                });
                // End collision loop
            } // End of if (state.gameStarted && !state.gameOver)

            state.pillars.forEach(p => {
                // Determine effective width and gap
                const w = p.width || state.pillarWidth || 120;
                const gap = p.currentGapSize || state.pillarGap;
                drawPillar(ctx, p, cv.height, w, gap);
            });

            drawEagle(ctx, eagle, timestamp, state.gameOver);

            ctx.fillStyle = 'rgba(0,0,0,0.55)';
            ctx.fillRect(15, 15, 180, 50);
            ctx.fillStyle = '#FFF';
            ctx.font = 'bold 24px "Segoe UI", Arial';
            ctx.textAlign = 'left';
            ctx.fillText(`${state.score.toFixed(2)}`, 30, 50);
            ctx.font = '12px "Segoe UI", Arial';
            ctx.fillStyle = 'rgba(255,255,255,0.7)';
            ctx.fillText(`Best: ${state.highScore.toFixed(2)}`, 115, 50);

            // Update and render confetti particles
            state.confettiParticles = state.confettiParticles.filter(p => {
                // Update physics
                p.vy += p.gravity;
                p.x += p.vx;
                p.y += p.vy;
                p.life -= p.decay;

                // Render colored circle
                if (p.life > 0) {
                    ctx.globalAlpha = p.life;
                    ctx.fillStyle = p.color;
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.globalAlpha = 1;
                }

                return p.life > 0;
            });

            if (!state.gameStarted) {
                ctx.fillStyle = 'rgba(0,0,0,0.65)';
                ctx.fillRect(cv.width / 2 - 180, cv.height / 2 - 50, 360, 100);
                ctx.fillStyle = '#FFF';
                ctx.font = 'bold 30px "Segoe UI", Arial';
                ctx.textAlign = 'center';
                ctx.fillText('Press SPACE to Start', cv.width / 2, cv.height / 2 + 12);
            }

            if (state.gameOver) {
                ctx.fillStyle = 'rgba(0,0,0,0.7)';
                ctx.fillRect(cv.width / 2 - 180, cv.height / 2 - 80, 360, 160);
                ctx.fillStyle = '#FF6B6B';
                ctx.font = 'bold 42px "Segoe UI", Arial';
                ctx.textAlign = 'center';
                ctx.fillText('GAME OVER', cv.width / 2, cv.height / 2 - 25);
                ctx.fillStyle = '#FFF';
                ctx.font = 'bold 28px "Segoe UI", Arial';
                ctx.fillText(`Score: ${state.score.toFixed(2)}`, cv.width / 2, cv.height / 2 + 18);
                ctx.font = '18px "Segoe UI", Arial';
                ctx.fillStyle = 'rgba(255,255,255,0.8)';
                ctx.fillText('Press SPACE to Restart', cv.width / 2, cv.height / 2 + 55);
            }

            // Pause overlay
            if (isPausedRef.current) {
                ctx.fillStyle = 'rgba(0,0,0,0.75)';
                ctx.fillRect(cv.width / 2 - 200, cv.height / 2 - 60, 400, 120);
                ctx.fillStyle = '#FFD700';
                ctx.font = 'bold 38px "Segoe UI", Arial';
                ctx.textAlign = 'center';
                ctx.fillText('PAUSED', cv.width / 2, cv.height / 2 - 5);
                ctx.fillStyle = '#FFF';
                ctx.font = '20px "Segoe UI", Arial';
                ctx.fillText('Press SPACE to Resume', cv.width / 2, cv.height / 2 + 40);
            }

            animationIdRef.current = requestAnimationFrame(gameLoop);
        };

        animationIdRef.current = requestAnimationFrame(gameLoop);
        const currentAnim = animationIdRef;

        return () => {
            window.removeEventListener('resize', resize);
            if (currentAnim.current) cancelAnimationFrame(currentAnim.current);
        };
    }, [framesReady, resetGame, drawBackground, drawCloud, drawPillar, drawEagle, getRandomPillarColor, calculateNextPillar, reportActivity]);

    const handleClose = useCallback(() => {
        try {
            const { ipcRenderer } = window.require('electron');
            ipcRenderer.send('close-game-window');
        } catch (e) {
            console.error('IPC error', e);
        }
    }, []);

    const handleMinimize = useCallback(() => {
        try {
            const { ipcRenderer } = window.require('electron');
            ipcRenderer.send('minimize-game-window');
        } catch (e) {
            console.error('IPC error', e);
        }
    }, []);

    const isBlocked = isStudySessionActive || initialGameplaySeconds < 1 || gameEnded;

    if (isBlocked) {
        return <GameAccessBlocker isStudySessionActive={isStudySessionActive} gameEnded={gameEnded} />;
    }

    return (
        <div style={{ width: '100vw', height: '100vh', overflow: 'hidden', position: 'relative' }}>
            {/* WebGL Cloud Background - rendered at z-index 0 */}
            <CloudBackground theme={currentTheme} />

            {/* Game Canvas - rendered at z-index 2, must be transparent to show WebGL behind */}
            <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%', position: 'absolute', top: 0, left: 0, zIndex: 2, background: 'transparent' }} />

            {/* Fairplay Info Icon - beside score display */}
            <div className="fixed top-[22px] left-[200px] z-10 group">
                <div className="w-5 h-5 rounded-full bg-black/50 text-white/40 flex items-center justify-center cursor-default hover:bg-black/70 hover:text-white/80 transition-all">
                    <Info size={12} />
                </div>
                {/* Tooltip */}
                <div className="absolute top-0 left-full ml-2 w-48 p-2 bg-black/90 backdrop-blur-md border border-white/10 rounded-lg text-[10px] text-white/70 leading-relaxed opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50">
                    Fairplay isn't Harmed. The Internal Algorithm Rewards More Points Per Obstacle for Harder Setting Value Configurations
                </div>
            </div>

            {/* Auto-Hide Top Bar */}
            <div className="fixed top-0 left-0 w-full h-1 hover:h-10 transition-all duration-300 z-50 group">
                <div className="w-full h-10 bg-zinc-900/50 flex items-center justify-between px-4 -mt-10 group-hover:mt-0 transition-all duration-300 backdrop-blur-md border-b border-white/5 shadow-lg">
                    {/* Timer Display */}
                    <div className="flex items-center gap-2 pl-2">
                        <Clock size={14} className="text-zinc-500" />
                        <GameTimerDisplay remainingSeconds={remainingSeconds} />
                    </div>
                    <div className="flex items-center gap-1">
                        <button
                            onClick={() => setShowSettings(true)}
                            className="p-1.5 hover:bg-white/10 rounded-lg text-zinc-400 hover:text-white transition-colors"
                            title="Settings"
                        >
                            <Settings size={16} />
                        </button>
                        <div className="w-px h-4 bg-white/10 mx-1" /> {/* Divider */}
                        <button
                            onClick={handleMinimize}
                            className="p-1.5 hover:bg-white/10 rounded-lg text-zinc-400 hover:text-white transition-colors"
                            title="Minimize"
                        >
                            <Minus size={16} />
                        </button>
                        <button
                            onClick={handleClose}
                            className="p-1.5 hover:bg-red-500/20 hover:text-red-500 rounded-lg text-zinc-400 transition-colors"
                            title="Close"
                        >
                            <X size={16} />
                        </button>
                    </div>
                </div>
                {/* Hover trigger zone - invisible */}
                <div className="w-full h-1" />
            </div>

            {/* Settings Overlay - UPDATED LAYOUT */}
            {showSettings && (
                <div
                    className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center cursor-pointer"
                    onClick={() => setShowSettings(false)}
                >
                    <div
                        className="bg-zinc-900 border border-white/10 rounded-xl w-[700px] h-[550px] shadow-2xl relative flex flex-col cursor-default"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header */}
                        <div className="flex items-center justify-between p-6 pb-4 border-b border-white/5">
                            <h2 className="text-xl font-bold text-white flex items-center gap-2">
                                <Settings size={20} /> Game Settings
                            </h2>
                            <button
                                onClick={() => setShowSettings(false)}
                                className="text-zinc-400 hover:text-white"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {/* Content (Two Columns - No Scroll) */}
                        <div className="flex-1 overflow-hidden p-6 pt-4">
                            <div className="grid grid-cols-2 gap-8">

                                {/* LEFT COLUMN: Visuals */}
                                <div className="space-y-6">
                                    {/* Character Select */}
                                    <div>
                                        <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-3 block">Character</label>
                                        <div className="grid grid-cols-2 gap-3">
                                            <button
                                                onClick={() => setActiveCharacter('eagle')}
                                                className={`relative p-2 rounded-lg border-2 transition-all ${activeCharacter === 'eagle' ? 'border-blue-500 bg-blue-500/10' : 'border-zinc-700 hover:border-zinc-500'}`}
                                            >
                                                <div className="h-16 w-full bg-black/20 rounded mb-2 flex items-center justify-center overflow-hidden">
                                                    <canvas
                                                        ref={node => {
                                                            if (node && eaglePreviewRef.current) {
                                                                node.width = 60; node.height = 60;
                                                                node.getContext('2d').drawImage(eaglePreviewRef.current, 0, 0, 60, 60);
                                                            }
                                                        }}
                                                        className="w-14 h-14 object-contain"
                                                    />
                                                </div>
                                                <span className={`text-xs font-medium ${activeCharacter === 'eagle' ? 'text-blue-400' : 'text-zinc-400'}`}>Eagle</span>
                                            </button>

                                            <button
                                                onClick={() => setActiveCharacter('flappy')}
                                                className={`relative p-2 rounded-lg border-2 transition-all ${activeCharacter === 'flappy' ? 'border-blue-500 bg-blue-500/10' : 'border-zinc-700 hover:border-zinc-500'}`}
                                            >
                                                <div className="h-16 w-full bg-black/20 rounded mb-2 flex items-center justify-center overflow-hidden">
                                                    <canvas
                                                        ref={node => {
                                                            if (node && flappyImageRef.current) {
                                                                node.width = 60; node.height = 60;
                                                                node.getContext('2d').drawImage(flappyImageRef.current, 0, 0, 60, 60);
                                                            }
                                                        }}
                                                        className="w-14 h-14 object-contain"
                                                    />
                                                </div>
                                                <span className={`text-xs font-medium ${activeCharacter === 'flappy' ? 'text-blue-400' : 'text-zinc-400'}`}>Flappy</span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Theme & Mode Selection - Side by Side */}
                                    <div className="grid grid-cols-2 gap-4">
                                        {/* Theme Column */}
                                        <div>
                                            <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2 block">Theme</label>
                                            <div className="space-y-1">
                                                {Object.keys(THEMES).map(themeKey => (
                                                    <button
                                                        key={themeKey}
                                                        onClick={() => setCurrentTheme(themeKey)}
                                                        className={`w-full text-left px-2 py-1.5 rounded text-xs font-medium transition-all border ${currentTheme === themeKey
                                                            ? 'bg-blue-500/20 border-blue-500 text-blue-400'
                                                            : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-500'
                                                            }`}
                                                    >
                                                        {THEMES[themeKey].name}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        {/* Mode Column */}
                                        <div>
                                            <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-2 block">Mode</label>
                                            <div className="space-y-1">
                                                {['easy', 'medium', 'difficult'].map(mode => {
                                                    const currentMode = getCurrentMode(activeCharacter, gameConfig);
                                                    const isActive = currentMode === mode;
                                                    const colors = {
                                                        easy: isActive ? 'bg-green-500/20 border-green-500 text-green-400' : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-500',
                                                        medium: isActive ? 'bg-yellow-500/20 border-yellow-500 text-yellow-400' : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-500',
                                                        difficult: isActive ? 'bg-red-500/20 border-red-500 text-red-400' : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-500'
                                                    };
                                                    return (
                                                        <button
                                                            key={mode}
                                                            onClick={() => {
                                                                const preset = DIFFICULTY_PRESETS[activeCharacter][mode];
                                                                setGameConfig(prev => ({
                                                                    ...prev,
                                                                    ...preset
                                                                }));
                                                            }}
                                                            className={`w-full text-left px-2 py-1.5 rounded text-xs font-medium transition-all border ${colors[mode]}`}
                                                        >
                                                            {mode.charAt(0).toUpperCase() + mode.slice(1)}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Audio Config */}
                                    <div>
                                        <div className="flex justify-between mb-1">
                                            <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Master Volume</label>
                                            <span className="text-xs text-zinc-500">{(gameConfig.masterVolume * 100).toFixed(0)}%</span>
                                        </div>
                                        <input
                                            type="range" min="0" max="1.0" step="0.05"
                                            value={gameConfig.masterVolume}
                                            onChange={(e) => setGameConfig(prev => ({ ...prev, masterVolume: parseFloat(e.target.value) }))}
                                            className="w-full accent-purple-500 h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
                                        />
                                    </div>

                                    {/* Max Speed */}
                                    <div>
                                        <div className="flex justify-between mb-1">
                                            <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1 group/speed relative">
                                                Max Speed
                                                <Info size={11} className="text-zinc-500/50 group-hover/speed:text-zinc-300 transition-colors cursor-default" />
                                                {/* Tooltip */}
                                                <div className="absolute bottom-full left-0 mb-2 w-48 p-2 bg-zinc-800 border border-zinc-700 rounded-lg text-[10px] text-zinc-300 opacity-0 group-hover/speed:opacity-100 transition-all pointer-events-none z-50 normal-case tracking-normal">
                                                    The Character will Not Exceed the Max. Speed Even if Accelerated
                                                </div>
                                            </label>
                                            <span className="text-xs text-zinc-500">{(gameConfig.maxSpeed || 12).toFixed(1)}</span>
                                        </div>
                                        <input
                                            type="range" min="10" max="40" step="0.5"
                                            value={gameConfig.maxSpeed || 12}
                                            onChange={(e) => setGameConfig(prev => ({ ...prev, maxSpeed: parseFloat(e.target.value) }))}
                                            className="w-full accent-cyan-500 h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
                                        />
                                    </div>
                                </div>

                                {/* RIGHT COLUMN: Gameplay & Physics */}
                                <div className="space-y-5">
                                    <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider border-b border-white/5 pb-1 block">Game Physics</label>

                                    <div>
                                        <div className="flex justify-between mb-1">
                                            <span className="text-xs text-zinc-300">Initial Speed</span>
                                            <span className="text-xs text-zinc-500">{gameConfig.initialSpeed.toFixed(1)}</span>
                                        </div>
                                        <input
                                            type="range" min="2.0" max="6.0" step="0.1"
                                            value={gameConfig.initialSpeed}
                                            onChange={(e) => setGameConfig(prev => ({ ...prev, initialSpeed: parseFloat(e.target.value) }))}
                                            className="w-full accent-blue-500 h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
                                        />
                                    </div>

                                    <div>
                                        <div className="flex justify-between mb-1">
                                            <span className="text-xs text-zinc-300">Acceleration</span>
                                            <span className="text-xs text-zinc-500">{gameConfig.acceleration.toFixed(3)}</span>
                                        </div>
                                        <input
                                            type="range" min="0" max="0.02" step="0.001"
                                            value={gameConfig.acceleration}
                                            onChange={(e) => setGameConfig(prev => ({ ...prev, acceleration: parseFloat(e.target.value) }))}
                                            className="w-full accent-orange-500 h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
                                        />
                                    </div>

                                    <div>
                                        <div className="flex justify-between mb-1">
                                            <span className="text-xs text-zinc-300">Gravity</span>
                                            <span className="text-xs text-zinc-500">{gameConfig.gravity.toFixed(3)}</span>
                                        </div>
                                        <input
                                            type="range" min="0.05" max="0.5" step="0.01"
                                            value={gameConfig.gravity}
                                            onChange={(e) => setGameConfig(prev => ({ ...prev, gravity: parseFloat(e.target.value) }))}
                                            className="w-full accent-green-500 h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
                                        />
                                    </div>

                                    <div className="pt-2 border-t border-white/5 space-y-4">
                                        <div>
                                            <div className="flex justify-between mb-1">
                                                <span className="text-xs text-zinc-300 flex items-center gap-1 group/hit relative">
                                                    Hit Tolerance
                                                    <Info size={11} className="text-zinc-500/50 group-hover/hit:text-zinc-300 transition-colors cursor-default" />
                                                    {/* Tooltip */}
                                                    <div className="absolute bottom-full left-0 mb-2 w-48 p-2 bg-zinc-800 border border-zinc-700 rounded-lg text-[10px] text-zinc-300 opacity-0 group-hover/hit:opacity-100 transition-all pointer-events-none z-50 normal-case tracking-normal">
                                                        A higher value lets you brush against obstacles without crashing
                                                    </div>
                                                </span>
                                                <span className="text-xs text-zinc-500">{gameConfig.hitTolerance}%</span>
                                            </div>
                                            <input
                                                type="range" min="0" max="100" step="5"
                                                value={gameConfig.hitTolerance}
                                                onChange={(e) => setGameConfig(prev => ({ ...prev, hitTolerance: parseInt(e.target.value) }))}
                                                className="w-full accent-red-500 h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
                                            />
                                        </div>

                                        <div>
                                            <div className="flex justify-between mb-1">
                                                <span className="text-xs text-zinc-300">Obstacle Gap</span>
                                                <span className="text-xs text-zinc-500">{gameConfig.pillarGap}px</span>
                                            </div>
                                            <input
                                                type="range" min={activeCharacter === 'eagle' ? "130" : "125"} max="400" step="5"
                                                value={gameConfig.pillarGap}
                                                onChange={(e) => setGameConfig(prev => ({ ...prev, pillarGap: parseInt(e.target.value) }))}
                                                className="w-full accent-yellow-500 h-1 bg-zinc-800 rounded-lg appearance-none cursor-pointer"
                                            />
                                        </div>

                                        <div className="space-y-3 pt-2">
                                            <div className="flex items-center justify-between">
                                                <span className="text-xs text-zinc-400">Random Spacing</span>
                                                <button
                                                    onClick={() => setGameConfig(prev => ({ ...prev, randomSpacing: !prev.randomSpacing }))}
                                                    className={`w-9 h-5 rounded-full relative transition-colors ${gameConfig.randomSpacing ? 'bg-blue-600' : 'bg-zinc-700'}`}
                                                >
                                                    <div className={`absolute top-1 w-3 h-3 rounded-full bg-white transition-all ${gameConfig.randomSpacing ? 'left-5' : 'left-1'}`} />
                                                </button>
                                            </div>

                                            <div className="flex items-center justify-between">
                                                <span className="text-xs text-zinc-400">Enable Walls</span>
                                                <button
                                                    onClick={() => setGameConfig(prev => ({ ...prev, enableWalls: !prev.enableWalls }))}
                                                    className={`w-9 h-5 rounded-full relative transition-colors ${gameConfig.enableWalls ? 'bg-orange-600' : 'bg-zinc-700'}`}
                                                >
                                                    <div className={`absolute top-1 w-3 h-3 rounded-full bg-white transition-all ${gameConfig.enableWalls ? 'left-5' : 'left-1'}`} />
                                                </button>
                                            </div>

                                            <div className="flex items-center justify-between">
                                                <span className="text-xs text-zinc-400">Dynamic Obstacles</span>
                                                <button
                                                    onClick={() => setGameConfig(prev => ({ ...prev, enableDynamicPillars: !prev.enableDynamicPillars }))}
                                                    className={`w-9 h-5 rounded-full relative transition-colors ${gameConfig.enableDynamicPillars ? 'bg-purple-600' : 'bg-zinc-700'}`}
                                                >
                                                    <div className={`absolute top-1 w-3 h-3 rounded-full bg-white transition-all ${gameConfig.enableDynamicPillars ? 'left-5' : 'left-1'}`} />
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
});



EagleGame.displayName = 'EagleGame';
export default EagleGame;
