// Default Syllabus Data (Hardcoded as per user request to be self-contained)
const defaultSyllabusData = {
    class11: {
        physics: [
            { id: 'p11-01', name: 'Physical World & Measurement', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p11-02', name: 'Kinematics', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p11-03', name: 'Laws of Motion', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p11-04', name: 'Work, Energy & Power', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p11-05', name: 'Rotational Motion', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p11-06', name: 'Gravitation', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p11-07', name: 'Properties of Solids & Fluids', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p11-08', name: 'Thermodynamics', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p11-09', name: 'Kinetic Theory of Gases', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p11-10', name: 'Oscillations & Waves', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
        ],
        chemistry: [
            { id: 'c11-01', name: 'Some Basic Concepts of Chemistry', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-02', name: 'Structure of Atom', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-03', name: 'Periodic Classification', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-04', name: 'Chemical Bonding', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-05', name: 'States of Matter', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-06', name: 'Thermodynamics', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-07', name: 'Equilibrium', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-08', name: 'Redox Reactions', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-09', name: 'Hydrogen', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-10', name: 's-Block Elements', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-11', name: 'p-Block Elements (Group 13, 14)', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-12', name: 'Organic Chemistry - Basic Principles', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-13', name: 'Hydrocarbons', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c11-14', name: 'Environmental Chemistry', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
        ],
        math: [
            { id: 'm11-01', name: 'Sets, Relations & Functions', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-02', name: 'Trigonometric Functions', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-03', name: 'Principle of Mathematical Induction', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-04', name: 'Complex Numbers & Quadratic Equations', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-05', name: 'Linear Inequalities', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-06', name: 'Permutations & Combinations', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-07', name: 'Binomial Theorem', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-08', name: 'Sequence & Series', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-09', name: 'Straight Lines', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-10', name: 'Conic Sections', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-11', name: 'Introduction to 3D Geometry', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-12', name: 'Limits & Derivatives', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-13', name: 'Mathematical Reasoning', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-14', name: 'Statistics', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm11-15', name: 'Probability', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
        ]
    },
    class12: {
        physics: [
            { id: 'p12-01', name: 'Electrostatics', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p12-02', name: 'Current Electricity', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p12-03', name: 'Magnetic Effects of Current', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p12-04', name: 'Magnetism & Matter', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p12-05', name: 'Electromagnetic Induction', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p12-06', name: 'Alternating Current', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p12-07', name: 'Electromagnetic Waves', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p12-08', name: 'Ray Optics', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p12-09', name: 'Wave Optics', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p12-10', name: 'Dual Nature of Radiation', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p12-11', name: 'Atoms & Nuclei', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'p12-12', name: 'Semiconductors', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
        ],
        chemistry: [
            { id: 'c12-01', name: 'Solid State', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-02', name: 'Solutions', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-03', name: 'Electrochemistry', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-04', name: 'Chemical Kinetics', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-05', name: 'Surface Chemistry', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-06', name: 'General Principles of Isolation', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-07', name: 'p-Block Elements (Group 15-18)', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-08', name: 'd and f Block Elements', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-09', name: 'Coordination Compounds', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-10', name: 'Haloalkanes & Haloarenes', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-11', name: 'Alcohols, Phenols & Ethers', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-12', name: 'Aldehydes, Ketones & Carboxylic Acids', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-13', name: 'Amines', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-14', name: 'Biomolecules', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-15', name: 'Polymers', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'c12-16', name: 'Chemistry in Everyday Life', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
        ],
        math: [
            { id: 'm12-01', name: 'Relations & Functions', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm12-02', name: 'Inverse Trigonometric Functions', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm12-03', name: 'Matrices', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm12-04', name: 'Determinants', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm12-05', name: 'Continuity & Differentiability', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm12-06', name: 'Application of Derivatives', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm12-07', name: 'Integrals', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm12-08', name: 'Application of Integrals', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm12-09', name: 'Differential Equations', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm12-10', name: 'Vector Algebra', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm12-11', name: 'Three Dimensional Geometry', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm12-12', name: 'Linear Programming', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
            { id: 'm12-13', name: 'Probability', status: { theory: false, problems: false, pyqs: false, revision: 0 }, confidence: 0 },
        ]
    },
};

export const DEFAULT_ACCOUNT_CONFIG = {
    profile: {
        name: 'Aspirant',
        targetExam: 'JEE Advanced 2027',
        examDate: '2027-05-27',
        picture: "./Student.png"
    },
    theme: {
        primary: 'rgba(20, 134, 255, 1)',
        accent: 'rgba(131, 12, 12, 0.1)',
        background: 'rgba(0, 0, 0, 1)',
        surface: 'rgba(83, 0, 138, 0.25)',
        navbarBg: 'rgba(138, 0, 0, 1)',
        fontColor: '#ffffff',
        musicBarBg: 'rgba(9, 9, 9, 1)',
        libBg: '#1e1e1e',
        libCard: '#2f2f2f',
        libAccent: '#e9f1de',
        libIcon: '#a5c096',
        libText: '#000000'
    },
    aiTheme: {
        topBar: "#000000",
        userBubble: "#001a66",
        aiBg: "#111111",
        inputArea: "#000000",
        pillOptions: "#1e1e1e",
        modelPill: "#1e1e1e",
        sendButton: "#038212",
    },
    timer: {
        workDuration: 25,
        breakDuration: 5,
        longBreakDuration: 15,
        sessionsUntilLongBreak: 4
    },
    syllabus: {
        config: {
            classes: [
                {
                    id: 'class11',
                    name: 'Class 11',
                    subjects: [
                        { id: 'physics', name: 'Physics', color: 'blue', icon: '⚛️' },
                        { id: 'chemistry', name: 'Chemistry', color: 'green', icon: '🧪' },
                        { id: 'math', name: 'Mathematics', color: 'purple', icon: '📐' }
                    ]
                },
                {
                    id: 'class12',
                    name: 'Class 12',
                    subjects: [
                        { id: 'physics', name: 'Physics', color: 'blue', icon: '⚛️' },
                        { id: 'chemistry', name: 'Chemistry', color: 'green', icon: '🧪' },
                        { id: 'math', name: 'Mathematics', color: 'purple', icon: '📐' }
                    ]
                }
            ]
        },
        data: defaultSyllabusData
    },
    games: {
        eagle: {
            activeCharacter: 'flappy',
            theme: 'moonlight',
            highScore: 0,
            configs: {
                flappy: {
                    initialSpeed: 3.0, // Easy mode
                    acceleration: 0.005, // Easy mode
                    hitTolerance: 100, // Easy mode
                    gravity: 0.200, // Easy mode
                    pillarGap: 260, // Easy mode
                    randomSpacing: true, // Easy mode
                    enableWalls: false, // Easy mode
                    enableDynamicPillars: false, // Easy mode
                    masterVolume: 0.45, // 45%
                    maxSpeed: 24.0
                },
                eagle: { // Keeping standard defaults for Eagle just in case
                    initialSpeed: 3.5,
                    acceleration: 0.005,
                    hitTolerance: 0,
                    gravity: 0.22,
                    pillarGap: 270,
                    randomSpacing: false,
                    enableWalls: false,
                    enableDynamicPillars: false,
                    masterVolume: 0.45,
                    maxSpeed: 12.0
                }
            }
        }
    },
    music: {
        // Blueprint for default tracks (to be imported async)
        defaults: [
            {
                id: 'track-neuro-2',
                sourcePath: './Rain.mp3',
                metadata: { title: 'Rain', artist: 'Nature', album: 'Ambience', description: 'Sleep, Soothing, Cozy' },
                isHidden: true
            },
            {
                id: 'track-neuro-3',
                sourcePath: './River.mp3',
                metadata: { title: 'River', artist: 'Nature', album: 'Ambience', description: 'Flow, Momentum, Clarity' },
                isHidden: true
            },
            {
                id: 'track-nature-4',
                sourcePath: './Forest.mp3',
                metadata: { title: 'Forest', artist: 'Nature', album: 'Ambience', description: 'Nature, Breathe, Restore' },
                isHidden: true
            },
            {
                id: 'track-noise-1',
                sourcePath: './Green Noise.mp3',
                metadata: { title: 'Green Noise', artist: 'Orbit', album: 'Noises', description: 'Balanced, Natural, Clear' },
                isHidden: true
            },
            {
                id: 'track-noise-2',
                sourcePath: './Brown Noise.mp3',
                metadata: { title: 'Brown Noise', artist: 'Orbit', album: 'Noises', description: 'Dense, Warm' },
                isHidden: true
            },
            {
                id: 'track-noise-3',
                sourcePath: './Binaural Beats.mp3',
                metadata: { title: 'Binaural Beats', artist: 'Orbit', album: 'Noises', description: 'Brain Sync, Intensity' },
                isHidden: true
            },
            {
                id: 'track-noise-4',
                sourcePath: './Space.mp3',
                metadata: { title: 'Space', artist: 'Orbit', album: 'Noises', description: 'Calm, Sleep' },
                isHidden: true
            }
        ],
        // Default playlists referencing the blueprint IDs
        playlists: [
            {
                id: 'playlist-water',
                name: 'Nature',
                tracks: ['track-neuro-2', 'track-neuro-3', 'track-nature-4'],
                dateCreated: new Date().toISOString()
            },
            {
                id: 'playlist-colored',
                name: 'Neural Flow',
                tracks: ['track-noise-1', 'track-noise-2', 'track-noise-3', 'track-noise-4'],
                dateCreated: new Date().toISOString()
            }
        ]
    },
    general: {
        navbarMode: 'fixed', // 'fixed' or 'auto-hide'
        hydration: {
            enabled: false,
            interval: 40,
            message: "Time for a Sip! Keep your Brain Hydrated",
            durationMode: 1, // 1: Auto-Dismiss, 2: Until Closed
            dismissSeconds: 10
        }
    },
    focus: {
        themeColor: '#eb6e46', // R:235, G:110, B:70
        selectorConfig: {
            enabled: true,
            session: 'class11',
            subject: 'math',
            chapter: 'm11-06',
            chapterTracking: true
        },
        honestyCheck: {
            enabled: false,
            penaltyPercentage: 30
        },
        blockWarningDismissed: false
    },
    streak: {
        minMinutes: 30 // Default daily goal
    }
};
