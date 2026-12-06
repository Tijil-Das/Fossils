const Store = window.require('electron-store');
const path = window.require('path');
const fs = window.require('fs');
const { ipcRenderer } = window.require('electron');
import { DEFAULT_ACCOUNT_CONFIG } from '../data/defaults';

const os = window.require('os');

// ============================================
// STORE CONFIGURATION
// ============================================

// Calculate explicit path: %APPDATA%/Orbit/Data
// This ensures we are ALWAYS in the Roaming folder, regardless of where the app is run from.
const appData = path.join(os.homedir(), 'AppData', 'Roaming');
const orbitDataDir = path.join(appData, 'Orbit', 'Data');

console.log('[Store] Strict Data Path enforced:', orbitDataDir);

// Global Store (App-wide settings)
const globalStore = new Store({
    name: 'global',
    cwd: orbitDataDir,
    schema: {
        currentAccount: { type: 'string' }, // No default 'Default' here, handled in code
        knownAccounts: { type: 'array', default: [] },
        appSettings: { type: 'object', default: { openMode: 'windowed' } },
        blockingMode: { type: 'string', default: 'PAC' }
    }
});

// Helper to get Account Directory
const getAccountDir = (accountName) => {
    // robustly use the orbitDataDir we calculated at the top
    return path.join(orbitDataDir, accountName);
};

// Modular Stores Container
let stores = {
    profile: null,  // userProfile, theme, timer
    syllabus: null, // syllabus, syllabusConfig
    history: null,  // studyHistory, refills
    library: null,  // library (pdf list)
    music: null,    // musicLibrary, playlists, playerState, recentlyPlayed, trackPositions
    notebooks: null, // notebooks (structure)
    games: null,    // game settings/scores
    planner: null,  // tasks, events, goals, weeklyReviews
    analytics: null, // separate study analytics logs
    streak: null    // streak settings and tracking
};

let currentAccountName = 'Account 1'; // Fallback default if nothing in store

// Initialize All Sub-Stores for an Account
export const initAccountStore = (accountName) => {
    try {
        currentAccountName = accountName;
        // FAST FIX: Use the explicit orbitDataDir we calculated at the top
        const cwd = path.join(orbitDataDir, accountName);

        // 1. Profile Store (Settings/Theme)
        stores.profile = new Store({ name: 'profile', cwd });
        if (!stores.profile.get('userProfile')) {
            // Use defaults (including name: 'Aspirant') instead of accountName
            stores.profile.set('userProfile', { ...DEFAULT_ACCOUNT_CONFIG.profile });
            stores.profile.set('theme', DEFAULT_ACCOUNT_CONFIG.theme);
            stores.profile.set('aiTheme', DEFAULT_ACCOUNT_CONFIG.aiTheme);
            stores.profile.set('timerSettings', DEFAULT_ACCOUNT_CONFIG.timer);
        }

        // 1a. Ensure AI Theme exists for older accounts
        if (!stores.profile.get('aiTheme')) {
            stores.profile.set('aiTheme', DEFAULT_ACCOUNT_CONFIG.aiTheme);
        }

        // 2. Syllabus Store
        stores.syllabus = new Store({ name: 'syllabus', cwd });
        if (!stores.syllabus.get('config')) {
            stores.syllabus.set('config', DEFAULT_ACCOUNT_CONFIG.syllabus.config);
            // Also set initial data
            stores.syllabus.set('data', DEFAULT_ACCOUNT_CONFIG.syllabus.data);
        }

        // 3. Focus Settings (Theme & Selector)
        if (!stores.profile.get('focusSessionColor')) {
            stores.profile.set('focusSessionColor', DEFAULT_ACCOUNT_CONFIG.focus.themeColor);
        }
        if (!stores.profile.get('focusSelectorConfig')) {
            stores.profile.set('focusSelectorConfig', DEFAULT_ACCOUNT_CONFIG.focus.selectorConfig);
        }
        if (!stores.profile.get('honestyCheck')) {
            stores.profile.set('honestyCheck', DEFAULT_ACCOUNT_CONFIG.focus.honestyCheck);
        }
        if (stores.profile.get('blockWarningDismissed') === undefined) {
            stores.profile.set('blockWarningDismissed', DEFAULT_ACCOUNT_CONFIG.focus.blockWarningDismissed);
        }

        // 4. History Store
        stores.history = new Store({ name: 'history', cwd });

        // 4. Library Store
        stores.library = new Store({ name: 'library', cwd });

        // 5. Music Store
        stores.music = new Store({ name: 'music', cwd });
        // NOTE: Music defaults are now initialized asynchronously via initMusicDefaults()

        // 6. Notebooks Store (Structure)
        stores.notebooks = new Store({ name: 'notebooks', cwd });

        // 7. Games Store
        stores.games = new Store({ name: 'games', cwd });
        if (!stores.games.get('eagle')) {
            stores.games.set('eagle', DEFAULT_ACCOUNT_CONFIG.games.eagle);
        }

        // 8. Planner Store
        stores.planner = new Store({ name: 'planner', cwd });

        // 9. Analytics Store (New)
        stores.analytics = new Store({ name: 'analytics', cwd });
        // Initialize aggregates for study-game time system
        if (!stores.analytics.get('aggregates')) {
            stores.analytics.set('aggregates', {
                totalStudyMinutes: 0,
                convertedStudyMinutes: 0
            });
        }

        // 10. General Store (App preferences)
        stores.general = new Store({ name: 'general', cwd });
        if (!stores.general.get('navbarMode')) {
            stores.general.set('navbarMode', DEFAULT_ACCOUNT_CONFIG.general.navbarMode);
        }
        if (!stores.general.get('hydration')) {
            stores.general.set('hydration', DEFAULT_ACCOUNT_CONFIG.general.hydration);
        }
        // Initialize Time Rules
        if (!stores.general.get('timeRules')) {
            stores.general.set('timeRules', { gameSecondsPerStudyMinute: 6 });
        }
        // Initialize Gameplay Balance (in games store for co-location with game data)
        if (stores.games.get('gameplayBalanceSeconds') === undefined) {
            stores.games.set('gameplayBalanceSeconds', 0);
        }

        // 11. First Opened Timestamp (Analytics Origin)
        if (!stores.profile.get('firstOpenedAt')) {
            const now = Date.now();
            stores.profile.set('firstOpenedAt', now);
            console.log(`[Store] Initialized firstOpenedAt for ${accountName} to NOW:`, new Date(now).toLocaleString());
        }

        // 12. Streak Store (NEW)
        stores.streak = new Store({ name: 'streak', cwd });
        if (!stores.streak.get('config')) {
            stores.streak.set('config', DEFAULT_ACCOUNT_CONFIG.streak);
        }
        if (!stores.streak.get('data')) {
            stores.streak.set('data', {
                currentStreak: 0,
                lastSuccessfulDate: null,
                lastUpdate: null,
                longestStreak: 0,
                streakRescueBalance: 0,
                dailyExtraMinutesTracked: 0
            });
        }


        // Ensure directories for FS-based data exist
        const accDir = getAccountDir(accountName);
        ensureDir(path.join(accDir, 'annotations'));
        ensureDir(path.join(accDir, 'notes'));
        ensureDir(path.join(accDir, 'library')); // For actual PDFs
        ensureDir(path.join(accDir, 'music'));   // For actual music files

    } catch (error) {
        console.error(`Failed to init stores for ${accountName}`, error);
    }
};

const ensureDir = (dir) => { if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true }); };

// Initialize on Load
// Check for existing accounts, if none, create 'Account 1'
let known = globalStore.get('knownAccounts') || [];

// Migration/Fresh Start Logic
if (known.length === 0) {
    known = ['Account 1'];
    globalStore.set('knownAccounts', known);
    globalStore.set('currentAccount', 'Account 1');
} else if (known.includes('Default') && known.length === 1) {
    // Optional: Migrate legacy 'Default' to 'Account 1'
}

const savedCurrent = globalStore.get('currentAccount') || known[0];
initAccountStore(savedCurrent);


// ============================================
// INTERNAL HELPERS
// ============================================

export const getCurrentAccount = () => currentAccountName;

// Helper to get Data Root for manual FS ops if needed
export const getAccountRootPath = () => getAccountDir(currentAccountName);


// ============================================
// ACCOUNT MANAGEMENT
// ============================================

export const getAccountList = () => globalStore.get('knownAccounts') || [];
export const getAccountCount = () => getAccountList().length;

export const createAccount = (name) => {
    const known = getAccountList();
    if (!known.includes(name)) {
        globalStore.set('knownAccounts', [...known, name]);
    }
    // Note: initAccountStore will be called when user switches to this account,
    // populating it with defaults.
    return { name };
};

export const switchAccount = async (name) => {
    const known = getAccountList();
    if (!known.includes(name)) return;
    globalStore.set('currentAccount', name);

    // AUTO-SAVE SESSION BEFORE RELOAD
    if (activeAnalyticsSessionId) {
        console.log('[Store] Auto-finalizing session before switch:', activeAnalyticsSessionId);
        finalizeAnalyticsSession(activeAnalyticsSessionId);
    }

    try {
        await ipcRenderer.invoke('close-secondary-windows');
    } catch (e) { console.error('Failed to close windows', e); }
    await ipcRenderer.invoke('account-switched', name);
    window.location.reload();
};

export const deleteAccount = async (name) => {
    console.log('[store.js] deleteAccount called for:', name);
    const known = getAccountList();
    // Prevent deleting the LAST remaining account to avoid broken state
    if (known.length <= 1) {
        alert("Cannot delete the only remaining account.");
        return false;
    }

    console.log('[store.js] knownAccounts:', known);
    if (known.includes(name)) {
        // AUTO-SAVE SESSION BEFORE DELETE (If it's the current account active)
        if (activeAnalyticsSessionId && currentAccountName === name) {
            console.log('[Store] Auto-finalizing session before delete:', activeAnalyticsSessionId);
            finalizeAnalyticsSession(activeAnalyticsSessionId);
        }

        console.log('[store.js] Invoking delete-account-folder IPC...');
        await ipcRenderer.invoke('delete-account-folder', name);
        console.log('[store.js] IPC invoked (app should restart)');
        return true;
    }
    console.log('[store.js] Account not found in list');
    return false;
};

export const renameAccount = async (oldName, newName) => {
    console.log('[store.js] renameAccount called:', oldName, '->', newName);
    // Note: We allow renaming Default, unlike deleting it
    const known = getAccountList();
    console.log('[store.js] knownAccounts:', known);
    if (known.includes(oldName) && !known.includes(newName)) {
        console.log('[store.js] Invoking rename-account-folder IPC...');
        await ipcRenderer.invoke('rename-account-folder', oldName, newName);
        console.log('[store.js] IPC invoked (app should restart)');
        return true;
    }
    console.log('[store.js] Rename conditions not met');
    return false;
};


// ============================================
// 1. PROFILE & SETTINGS
// ============================================

const getDefaultTheme = () => DEFAULT_ACCOUNT_CONFIG.theme;
const getDefaultTimer = () => DEFAULT_ACCOUNT_CONFIG.timer;

export const getUserProfile = () => stores.profile?.get('userProfile');
export const setUserProfile = (d) => stores.profile?.set('userProfile', d);

export const getTheme = () => stores.profile?.get('theme') || getDefaultTheme();
export const setTheme = (t) => stores.profile?.set('theme', t);

export const getAiTheme = () => stores.profile?.get('aiTheme') || DEFAULT_ACCOUNT_CONFIG.aiTheme;
export const setAiTheme = (t) => stores.profile?.set('aiTheme', t);

export const getTimerSettings = () => stores.profile?.get('timerSettings') || getDefaultTimer();
export const setTimerSettings = (s) => stores.profile?.set('timerSettings', { ...getTimerSettings(), ...s });

// Focus Session Color (for Focus Window background)
export const getFocusSessionColor = () => stores.profile?.get('focusSessionColor') || DEFAULT_ACCOUNT_CONFIG.focus.themeColor;
export const setFocusSessionColor = (color) => stores.profile?.set('focusSessionColor', color);

// Account Creation Date (for Analytics Graphs)
export const getAccountFirstOpenedAt = () => {
    let date = stores.profile?.get('createdAt');
    if (!date) {
        // Migration for existing accounts: Set to now if missing
        date = new Date().toISOString();
        stores.profile?.set('createdAt', date);
    }
    return date;
};
export const setAccountCreatedAt = (isoDate) => stores.profile?.set('createdAt', isoDate);

// Theme Auto-Scroll Preference
export const getThemeAutoScroll = () => {
    const val = stores.profile?.get('themeAutoScroll');
    return val !== undefined ? val : true;
};
export const setThemeAutoScroll = (enabled) => stores.profile?.set('themeAutoScroll', enabled);

// Navigation Auto-Scroll Preference
export const getNavAutoScroll = () => {
    const val = stores.profile?.get('navAutoScroll');
    return val !== undefined ? val : true;
};
export const setNavAutoScroll = (enabled) => stores.profile?.set('navAutoScroll', enabled);

// Focus Selector Config (Time Tracking)
export const getFocusSelectorConfig = () => stores.profile?.get('focusSelectorConfig') || { enabled: true, session: 'class11', subject: 'math', chapter: 'm11-06', chapterTracking: true };
export const setFocusSelectorConfig = (cfg) => stores.profile?.set('focusSelectorConfig', { ...getFocusSelectorConfig(), ...cfg });

// Honesty Check Config
export const getHonestyCheck = () => stores.profile?.get('honestyCheck') || DEFAULT_ACCOUNT_CONFIG.focus.honestyCheck;
export const setHonestyCheck = (cfg) => stores.profile?.set('honestyCheck', { ...getHonestyCheck(), ...cfg });

// Block Warning Config
export const getBlockWarningDismissed = () => stores.profile?.get('blockWarningDismissed') ?? false;
export const setBlockWarningDismissed = (dismissed) => stores.profile?.set('blockWarningDismissed', dismissed);

// Blocking Mode
export const getBlockingMode = () => 'PAC';
export const setBlockingMode = (mode) => globalStore.set('blockingMode', 'PAC');

// Custom AI Models Config
export const getCustomModels = () => stores.profile?.get('customModels') || {}; // { bytez: [], openrouter: [] }
export const setCustomModels = (models) => stores.profile?.set('customModels', models);

// Custom Model Priority
export const getCustomModelPriority = () => stores.profile?.get('customModelPriority') || null;
export const setCustomModelPriority = (orderArray) => stores.profile?.set('customModelPriority', orderArray);

// Model Change Action (new_chat or keep_context)
export const getModelChangeAction = () => stores.profile?.get('modelChangeAction') || 'new_chat';
export const setModelChangeAction = (action) => stores.profile?.set('modelChangeAction', action);

// Sharing Settings — controls what activity data is shared with friends/groups
// syllabusActivities: bool — whether to track & upload syllabus activity events
// studyPlan:          bool — whether to upload the encoded daily study plan to the network
export const getSharingSettings = () =>
    stores.profile?.get('sharingSettings') || { syllabusActivities: false, studyPlan: false };
export const setSharingSettings = (s) =>
    stores.profile?.set('sharingSettings', { ...getSharingSettings(), ...s });







// ============================================
// 2. SYLLABUS (syllabus.json)
// ============================================

export const getSyllabusConfig = () => stores.syllabus?.get('config') || DEFAULT_ACCOUNT_CONFIG.syllabus.config;
export const setSyllabusConfig = (c) => stores.syllabus?.set('config', c);

// Check if global account changed (e.g. from Main Window) and sync
export const ensureCurrentAccountSync = () => {
    const onDisk = globalStore.get('currentAccount');
    if (onDisk && onDisk !== currentAccountName) {
        console.log(`[Store] Account switch detected: ${currentAccountName} -> ${onDisk}`);
        initAccountStore(onDisk);
        return true;
    }
    return false;
};

export const refreshSyllabusData = () => {
    ensureCurrentAccountSync(); // Auto-check/switch before refreshing
    if (currentAccountName && stores.syllabus) {
        const cwd = `Data/${currentAccountName}`;
        stores.syllabus = new Store({ name: 'syllabus', cwd });
    }
    return getSyllabusConfig();
};

export const getSyllabus = () => {
    const stored = stores.syllabus?.get('data');
    const config = getSyllabusConfig();

    // Use stored data or default data (if store was just created)
    let merged = stored ? JSON.parse(JSON.stringify(stored)) : JSON.parse(JSON.stringify(DEFAULT_ACCOUNT_CONFIG.syllabus.data));

    let needsSave = false;

    // Ensure all classes in config have an entry in data
    config.classes.forEach(cls => {
        if (!merged[cls.id]) {
            merged[cls.id] = {};
            needsSave = true;
        }

        // Ensure all subjects in class have an entry (array)
        const subjects = cls.subjects || [];
        subjects.forEach(subject => {
            if (!merged[cls.id][subject.id]) {
                merged[cls.id][subject.id] = [];
                needsSave = true;
            }

            // Normalize chapters
            const chapters = merged[cls.id][subject.id];
            if (Array.isArray(chapters)) {
                merged[cls.id][subject.id] = chapters.map(ch => {
                    let isLegacy = false;
                    let status = 'untouched';
                    let revisions = ch.revisions || 0;

                    if (ch.status && typeof ch.status === 'object') {
                        isLegacy = true;
                        const theory = !!ch.status.theory;
                        const problems = !!ch.status.problems;
                        const pyqs = !!ch.status.pyqs;
                        if (ch.status.revision && typeof ch.status.revision === 'number') {
                            revisions = Math.max(revisions, ch.status.revision);
                        }
                        if (theory && problems && pyqs) {
                            status = 'done';
                        } else if (theory || problems || pyqs || revisions > 0) {
                            status = 'in-progress';
                        } else {
                            status = 'untouched';
                        }
                    } else if (typeof ch.status === 'string') {
                        status = ch.status;
                    } else {
                        isLegacy = true;
                    }

                    const revisitUrgency = typeof ch.revisitUrgency === 'number' ? ch.revisitUrgency : 1;
                    const confidence = typeof ch.confidence === 'number' ? ch.confidence : 1;
                    
                    const subTopics = Array.isArray(ch.subTopics) ? ch.subTopics.map(st => {
                        let stLegacy = false;
                        const stStatus = typeof st.status === 'string' ? st.status : 'untouched';
                        const stRevisit = typeof st.revisitUrgency === 'number' ? st.revisitUrgency : 1;
                        const stConf = typeof st.confidence === 'number' ? st.confidence : 1;
                        
                        if (stStatus !== st.status || stRevisit !== st.revisitUrgency || stConf !== st.confidence) {
                            stLegacy = true;
                        }
                        
                        if (stLegacy) needsSave = true;

                        return {
                            ...st,
                            status: stStatus,
                            revisitUrgency: stRevisit,
                            confidence: stConf
                        };
                    }) : [];

                    if (
                        isLegacy ||
                        revisitUrgency !== ch.revisitUrgency ||
                        confidence !== ch.confidence ||
                        revisions !== ch.revisions ||
                        !Array.isArray(ch.subTopics)
                    ) {
                        needsSave = true;
                    }

                    return {
                        ...ch,
                        status,
                        revisitUrgency,
                        confidence,
                        revisions,
                        subTopics
                    };
                });
            }
        });
    });

    if (needsSave && stores.syllabus) {
        stores.syllabus.set('data', merged);
    }

    return merged;
};
export const setSyllabus = (d) => stores.syllabus?.set('data', d);

export const updateChapterStatus = (classId, subjectId, chapterId, statusUpdate) => {
    const syllabus = getSyllabus();
    if (syllabus[classId] && syllabus[classId][subjectId]) {
        const chIndex = syllabus[classId][subjectId].findIndex((c) => c.id === chapterId);
        if (chIndex !== -1) {
            if (typeof statusUpdate === 'string') {
                syllabus[classId][subjectId][chIndex].status = statusUpdate;
            } else if (statusUpdate && typeof statusUpdate === 'object') {
                if (typeof statusUpdate.status === 'string') {
                    syllabus[classId][subjectId][chIndex] = {
                        ...syllabus[classId][subjectId][chIndex],
                        ...statusUpdate
                    };
                } else {
                    const currentCh = syllabus[classId][subjectId][chIndex];
                    const theory = statusUpdate.theory !== undefined ? !!statusUpdate.theory : (currentCh.status && typeof currentCh.status === 'object' ? !!currentCh.status.theory : false);
                    const problems = statusUpdate.problems !== undefined ? !!statusUpdate.problems : (currentCh.status && typeof currentCh.status === 'object' ? !!currentCh.status.problems : false);
                    const pyqs = statusUpdate.pyqs !== undefined ? !!statusUpdate.pyqs : (currentCh.status && typeof currentCh.status === 'object' ? !!currentCh.status.pyqs : false);
                    
                    let revisions = currentCh.revisions || 0;
                    if (statusUpdate.revision !== undefined) {
                        revisions = Math.max(revisions, statusUpdate.revision);
                    }
                    
                    let status = 'untouched';
                    if (theory && problems && pyqs) {
                        status = 'done';
                    } else if (theory || problems || pyqs || revisions > 0) {
                        status = 'in-progress';
                    }
                    
                    syllabus[classId][subjectId][chIndex].status = status;
                    syllabus[classId][subjectId][chIndex].revisions = revisions;
                }
            }
            setSyllabus(syllabus);
        }
    }
};
export const clearSyllabus = () => setSyllabus({}); // Clear to empty, let getSyllabus rebuild from config


// ============================================
// 3. HISTORY & REFILLS (history.json)
// ============================================

export const getStudyHistory = () => stores.history?.get('sessions') || [];
export const addStudySession = (s) => {
    const h = getStudyHistory();
    const newS = { id: Date.now(), date: new Date().toISOString(), ...s };
    stores.history?.set('sessions', [...h, newS]);
    return newS;
};


export const getRefills = () => stores.history?.get('refills') || [];
export const setRefills = (d) => stores.history?.set('refills', d);

export const addRefill = (data) => {
    const r = getRefills();
    const now = Date.now();

    // Get start time: specific tracking start prop, or timestamp of last refill, or now (for fresh start)
    let startTime = stores.history?.get('refillTrackingStart');

    // Fallback migration: If no tracking start but we have refills, use the last refill's time
    if (!startTime && r.length > 0) {
        startTime = r[r.length - 1].timestamp;
    }
    // If absolutely no history, start from now (0 duration for first refill if instantaneous, or calc since account creation if we had it)
    // We'll default to 'now' which means the very first refill ever will have 0 time, which is fair as tracking starts THEN.
    if (!startTime) {
        startTime = now;
    }

    // Calculate diff in hours with high precision (accurate to seconds)
    const diffMs = now - startTime;
    // Calculate precise hours (e.g. 1.0000, 1.5000)
    const hours = Math.round((diffMs / (1000 * 60 * 60)) * 10000) / 10000;

    const newR = {
        refillNumber: r.length + 1,
        completionDate: new Date().toLocaleDateString(),
        completionTime: new Date().toLocaleTimeString(),
        timestamp: now,
        timeTaken: hours,
        note: data.note || ''
    };

    stores.history?.set('refills', [...r, newR]);

    // Set start time for the NEXT refill to be NOW
    stores.history?.set('refillTrackingStart', now);

    return newR;
};

export const rollbackToRefill = (targetRefillNumber) => {
    const r = getRefills();
    if (targetRefillNumber <= 1) {
        setRefills([]);
        stores.history?.delete('refillTrackingStart');
    } else {
        const newRefills = r.filter(x => x.refillNumber < targetRefillNumber);
        setRefills(newRefills);
        stores.history?.delete('refillTrackingStart');
    }
};

export const getRefillAverageTime = () => {
    const r = getRefills();
    // Return raw average with reasonable precision (4 decimal places) to avoid 0h display for small values
    return r.length ? Math.round((r.reduce((a, b) => a + b.timeTaken, 0) / r.length) * 10000) / 10000 : 0;
};
export const getRefillPerformance = (num) => {
    const r = getRefills();
    const cur = r.find(x => x.refillNumber === num);
    if (!cur || r.length === 0) return 0;

    // Get all refills BEFORE the current one (excluding current)
    const refillsBefore = r.filter(x => x.refillNumber < num);

    // If this is the first refill, no previous data to compare
    if (refillsBefore.length === 0) return 0;

    // Average of all refills before this one
    const avg = refillsBefore.reduce((a, b) => a + b.timeTaken, 0) / refillsBefore.length;

    // Formula: (Average - Current) / Average * 100
    // Shorter time = Positive Performance (Good)
    if (avg === 0) return 0;

    return Math.round(((avg - cur.timeTaken) / avg) * 100);
};

export const getRefillPreviousPerformance = (num) => {
    const r = getRefills();
    const cur = r.find(x => x.refillNumber === num);
    if (!cur || r.length === 0) return 0;

    // Previous refill is explicitly num - 1
    const prev = r.find(x => x.refillNumber === num - 1);
    if (!prev) return 0;

    const prevTime = prev.timeTaken;
    if (prevTime === 0) return 0;

    return Math.round(((prevTime - cur.timeTaken) / prevTime) * 100);
};
// Helper to check if tracking has started (for UI)
export const getRefillTrackingStart = () => stores.history?.get('refillTrackingStart');

export const startRefillTracking = () => {
    if (!getRefillTrackingStart()) {
        stores.history?.set('refillTrackingStart', Date.now());
    }
};

// Refill Target Configuration
export const getRefillTargetConfig = () => stores.history?.get('refillTargetConfig') || { base: 'previous', decreasePercent: 8, minDuration: 84 };
export const setRefillTargetConfig = (cfg) => stores.history?.set('refillTargetConfig', cfg);

export const getNextRefillTarget = (overrideBaseTime = null) => {
    const config = getRefillTargetConfig();
    const average = getRefillAverageTime() || 20;

    // Get Previous Refill Time (Default to most recent)
    const refills = getRefills();
    const lastRefill = refills.length > 0 ? refills[refills.length - 1] : null;
    const previous = lastRefill ? lastRefill.timeTaken : average;

    // Use override (for specific reports) or default base
    let baseValue = overrideBaseTime !== null ? overrideBaseTime : (config.base === 'previous' ? previous : average);

    // Apply Percentage (User formula: (100-x)% of t)
    const factor = (100 - (config.decreasePercent || 0)) / 100;
    let targetHours = baseValue * factor;

    // Apply Min Duration Limit
    const minLimit = config.minDuration || 84;
    let finalTarget;

    if (baseValue <= minLimit) {
        // If already at or below limit, keep same pace (0% decrease)
        finalTarget = baseValue;
    } else {
        // Otherwise, decrease but floor at minLimit
        finalTarget = Math.max(targetHours, minLimit);
    }

    return { hours: finalTarget, targetDate: 'Soon' };
};

// ============================================
// MOCK TESTS (history.json)
// ============================================

export const getMockTests = () => stores.history?.get('mockTests') || [];
export const setMockTests = (d) => stores.history?.set('mockTests', d);

export const addMockTest = (data) => {
    const tests = getMockTests();
    const newTest = {
        id: Date.now(),
        date: new Date().toLocaleDateString(), // reliable display date
        timestamp: Date.now(), // sortable timestamp
        ...data
    };
    setMockTests([...tests, newTest]);
    return newTest;
};

export const deleteMockTest = (id) => setMockTests(getMockTests().filter(t => t.id !== id));

// ============================================
// 3b. ANALYTICS LOGGING (history.json)
// ============================================

export const getAnalyticsLogs = () => stores.history?.get('analyticsLogs') || {};
export const setAnalyticsLogs = (logs) => stores.history?.set('analyticsLogs', logs);

/**
 * Returns the total offline study seconds accumulated today (UTC date).
 * Uses the same UTC-date convention as the streak system.
 * Only counts finalized sessions (activeMinutes is set by finalizeAnalyticsSession).
 * Partial ongoing session minutes are included via activeMinutes which is updated
 * every minute by updateActiveSessionMinute.
 */
export const getTodayOfflineStudySeconds = () => {
    const logs = getAnalyticsLogs();
    const todayStr = new Date().toISOString().split('T')[0]; // e.g. "2026-06-01" (UTC)
    let totalSeconds = 0;
    Object.values(logs).forEach(session => {
        if (session.startTime?.startsWith(todayStr)) {
            totalSeconds += Math.floor((session.activeMinutes || 0) * 60);
        }
    });
    return totalSeconds;
};

// TRACKER FOR ACTIVE SESSION (For Auto-Close Handling)
let activeAnalyticsSessionId = null;

/**
 * Starts a new analytics session.
 * @param {Object} context - { session, subject, chapter }
 * @returns {String} sessionId
 */
export const startAnalyticsSession = (context) => {
    const logs = getAnalyticsLogs();
    const sessionId = Date.now().toString();

    logs[sessionId] = {
        sessionId,
        startTime: new Date().toISOString(),
        initialContext: context,
        events: [
            { t: 0, type: 'START', timestamp: Date.now() }
        ]
    };

    setAnalyticsLogs(logs);
    activeAnalyticsSessionId = sessionId; // Track globally
    return sessionId;
};

/**
 * Logs an event to an existing session.
 * @param {String} sessionId 
 * @param {String} type - PAUSE, RESUME, STOP, COMPLETE, CONTEXT_CHANGE
 * @param {Object} payload - Optional data (e.g., new context)
 */
export const logAnalyticsEvent = (sessionId, type, payload = {}) => {
    if (!sessionId) return;
    const logs = getAnalyticsLogs();

    if (logs[sessionId]) {
        // Calculate relative time from start (t) if needed, or just store absolute timestamp
        // Storing "t" is useful for playback/graphs
        const start = new Date(logs[sessionId].startTime).getTime();
        const now = Date.now();

        logs[sessionId].events.push({
            t: now - start,
            type,
            timestamp: now,
            ...payload
        });

        setAnalyticsLogs(logs);
    }
};

/**
 * Increments the active study minute for a session.
 * Called every minute while the session is active (not paused).
 */
export const updateActiveSessionMinute = (sessionId) => {
    if (!sessionId) return;
    const logs = getAnalyticsLogs();

    if (logs[sessionId]) {
        // Initialize activeMinutes if not present
        if (!logs[sessionId].activeMinutes) {
            logs[sessionId].activeMinutes = 0;
        }
        logs[sessionId].activeMinutes += 1;

        // Also update aggregates
        const aggregates = stores.analytics?.get('aggregates') || { totalStudyMinutes: 0, convertedStudyMinutes: 0 };
        aggregates.totalStudyMinutes += 1;
        stores.analytics?.set('aggregates', aggregates);

        setAnalyticsLogs(logs);
    }
};

/**
 * Calculates subject/chapter breakdown for a session (active or finished)
 * @param {Object} session - The log object
 * @param {Number} penaltyRatio - Optional penalty to apply to all values
 * @returns {Object} contextBreakdown
 */
export const calculateSessionBreakdown = (session, penaltyRatio = 0) => {
    // If sessions is already summarized, use that
    if (session.summary?.contextBreakdown) {
        return session.summary.contextBreakdown;
    }

    const contextBreakdown = {};
    let currentContext = session.initialContext;
    let lastContextChangeTime = 0;

    // session.activeMinutes is updated every minute by updateActiveSessionMinute
    const finalActiveMinutes = session.activeMinutes || 0;

    session.events.forEach(event => {
        if (event.type === 'CONTEXT_CHANGE') {
            // Calculate time spent in previous context
            // t is relative time from start in ms
            let timeInContext = Math.floor((event.t - lastContextChangeTime) / 60000);

            if (penaltyRatio > 0) {
                timeInContext *= (1 - penaltyRatio);
            }

            if (timeInContext > 0 && currentContext) {
                const { session: sessId, subject, chapter } = currentContext;
                if (!contextBreakdown[sessId]) contextBreakdown[sessId] = {};
                if (!contextBreakdown[sessId][subject]) contextBreakdown[sessId][subject] = {};
                if (!contextBreakdown[sessId][subject][chapter]) contextBreakdown[sessId][subject][chapter] = 0;
                contextBreakdown[sessId][subject][chapter] += timeInContext;
            }
            currentContext = event.newContext;
            lastContextChangeTime = event.t;
        }
    });

    // Add remaining time to last context
    if (currentContext && finalActiveMinutes > 0) {
        const { session: sessId, subject, chapter } = currentContext;

        // Calculate sum of what we've already categorized
        const categorizedSum = Object.values(contextBreakdown).reduce((acc, subj) =>
            acc + Object.values(subj).reduce((acc2, chap) =>
                acc2 + Object.values(chap).reduce((a, b) => a + b, 0), 0), 0);

        const remainingMinutes = Math.max(0, finalActiveMinutes - categorizedSum);

        if (remainingMinutes > 0) {
            if (!contextBreakdown[sessId]) contextBreakdown[sessId] = {};
            if (!contextBreakdown[sessId][subject]) contextBreakdown[sessId][subject] = {};
            if (!contextBreakdown[sessId][subject][chapter]) contextBreakdown[sessId][subject][chapter] = 0;
            contextBreakdown[sessId][subject][chapter] += remainingMinutes;
        }
    }

    return contextBreakdown;
};

/**
 * Finalizes a study session with summary statistics.
 * Called when session ends (stop/complete).
 */
export const finalizeAnalyticsSession = (sessionId, remainingSeconds = 0, penaltyRatio = 0) => {
    if (!sessionId) return;
    const logs = getAnalyticsLogs();

    if (logs[sessionId]) {
        const session = logs[sessionId];

        // prevent double-finalization via race conditions
        if (session.endTime) {
            console.warn('[Analytics] Session already finalized:', sessionId);
            activeAnalyticsSessionId = null;
            return;
        }

        // Ensure an explicit STOP event exists for analytics algorithms (like Best Study Time)
        const lastEvent = session.events[session.events.length - 1];
        if (lastEvent && !['STOP', 'PAUSE', 'COMPLETE'].includes(lastEvent.type)) {
            logAnalyticsEvent(sessionId, 'STOP');
        }

        session.endTime = new Date().toISOString();

        // Add remaining accumulated time (fractional minute)
        if (remainingSeconds > 0) {
            const extraMinutes = remainingSeconds / 60;
            session.activeMinutes = (session.activeMinutes || 0) + extraMinutes;
        }

        // Apply Honesty Penalty (if any)
        // We apply this DESTRUCTIVELY to the credits, but the events log remains factual.
        if (penaltyRatio > 0 && penaltyRatio <= 1) {
            const multiplier = 1 - penaltyRatio;
            session.activeMinutes = (session.activeMinutes || 0) * multiplier;
        }

        const finalActiveMinutes = session.activeMinutes || 0;

        // Update global aggregates with the FINAL (potentially penalized) amount
        const aggregates = stores.analytics?.get('aggregates') || { totalStudyMinutes: 0, convertedStudyMinutes: 0 };
        // Note: We might have already added partial minutes in updateActiveSessionMinute?
        // updateActiveSessionMinute adds +1 minute...
        // Wait, updateActiveSessionMinute logic increments the aggregate continuously.
        // If we penalize at the end, we need to SUBTRACT the penalized amount from the aggregate!
        // Because the aggregate has already "counted" the full minutes.
        // Actually, updateActiveSessionMinute adds +1.
        // So at the end, TOTAL_ADDED = Initial_Active_Mins.
        // If we penalize, we need to correct the aggregate:
        // Correction = Active_Mins_Before_Penalty - Active_Mins_After_Penalty.
        // BUT wait, remainingSeconds adds NEW minutes.
        // Let's refine:
        // 1. Calculate Unpenalized Total from session.
        // 2. Calculate Penalized Total.
        // 3. Difference = Unpenalized - Penalized.
        // 4. Subtract Difference from Aggregates.

        // However, remainingSeconds adds NEW minutes that haven't been added to aggregate yet.
        // Let's rely on a simpler approach: 
        // We shouldn't rely on `updateActiveSessionMinute` for accuracy if we have post-processing.
        // BUT `updateActiveSessionMinute` is used for real-time display? No, mostly for "live" aggregate updates.
        // Safe correction:

        // 1. Add remainingSeconds to Aggregates (it's new time).
        if (remainingSeconds > 0) {
            const extra = remainingSeconds / 60;
            aggregates.totalStudyMinutes += extra;
        }

        // 2. Apply Penalty adjustment to Aggregates
        // The aggregate currently holds (Active_Mins_Pre_Penalty).
        // Check difference:
        if (penaltyRatio > 0) {

            // Better: We saved the updated session.activeMinutes.
            // Let's just calculate how much we removed.
            // Removed = Total_Pre * PenaltyRatio.
            // Total_Post = Total_Pre * (1 - PenaltyRatio)
            // Total_Pre = Total_Post / (1 - PenaltyRatio)
            // Removed = (Total_Post / (1 - PenaltyRatio)) * PenaltyRatio
            const removedAmount = (finalActiveMinutes / (1 - penaltyRatio)) * penaltyRatio;
            aggregates.totalStudyMinutes -= removedAmount;
        }

        stores.analytics?.set('aggregates', aggregates);

        // Calculate pause statistics from events
        let pauseCount = 0;
        const pauseDurations = [];

        // Build context breakdown using helper
        const contextBreakdown = calculateSessionBreakdown(session, penaltyRatio);

        console.log('[Analytics] Final breakdown:', JSON.stringify(contextBreakdown, null, 2));

        session.summary = {
            totalActiveMinutes: finalActiveMinutes,
            pauseCount,
            pauseDurations,
            contextBreakdown
        };

        setAnalyticsLogs(logs);
        activeAnalyticsSessionId = null; // Clear active tracker
    }
};

// ============================================
// 3c. TIME RULES & GAMEPLAY BALANCE
// ============================================

export const getTimeRules = () => stores.general?.get('timeRules') || { gameSecondsPerStudyMinute: 6 };
export const setTimeRules = (rules) => stores.general?.set('timeRules', { ...getTimeRules(), ...rules });

export const getAnalyticsAggregates = () => stores.analytics?.get('aggregates') || { totalStudyMinutes: 0, convertedStudyMinutes: 0 };
export const setAnalyticsAggregates = (agg) => stores.analytics?.set('aggregates', agg);

/**
 * Gets unconverted study minutes available for gameplay conversion.
 */
export const getUnconvertedStudyMinutes = () => {
    const agg = getAnalyticsAggregates();
    return Math.max(0, agg.totalStudyMinutes - agg.convertedStudyMinutes);
};

/**
 * Marks study minutes as converted to gameplay time.
 */
export const markStudyMinutesAsConverted = (minutes) => {
    const agg = getAnalyticsAggregates();
    agg.convertedStudyMinutes += minutes;
    setAnalyticsAggregates(agg);
};

/**
 * Deletes analytics data associated with a specific context (Subject/Chapter).
 * @param {String} type - 'subject' or 'chapter'
 * @param {String} id - The name/ID of the subject or chapter
 */
export const analyticsDeleteContext = (type, id) => {
    const logs = getAnalyticsLogs();
    let updated = false;

    Object.keys(logs).forEach(sessionId => {
        const session = logs[sessionId];
        if (!session.summary || !session.summary.contextBreakdown) return;

        // Iterate through breakdowns and remove specific subject/chapter
        Object.keys(session.summary.contextBreakdown).forEach(sessId => {
            const sessData = session.summary.contextBreakdown[sessId];
            if (!sessData) return;

            if (type === 'subject') {
                if (sessData[id]) {
                    delete sessData[id];
                    updated = true;
                }
            } else if (type === 'chapter') {
                // Check all subjects for this chapter
                Object.keys(sessData).forEach(subj => {
                    if (sessData[subj] && sessData[subj][id] !== undefined) {
                        delete sessData[subj][id];
                        updated = true;
                    }
                });
            }
        });
    });

    if (updated) {
        setAnalyticsLogs(logs);
    }
};

/**
 * Gets gameplay balance in seconds.
 */
export const getGameplayBalance = () => stores.games?.get('gameplayBalanceSeconds') || 0;

/**
 * Sets gameplay balance in seconds.
 */
export const setGameplayBalance = (seconds) => stores.games?.set('gameplayBalanceSeconds', Math.max(0, seconds));

// ============================================
// 4. STREAK SYSTEM
// ============================================

export const getStreakSettings = () => stores.streak?.get('config') || DEFAULT_ACCOUNT_CONFIG.streak;
export const setStreakSettings = (cfg) => stores.streak?.set('config', { ...getStreakSettings(), ...cfg });

export const getStreakData = () => stores.streak?.get('data') || {
    currentStreak: 0,
    lastSuccessfulDate: null,
    lastUpdate: null,
    longestStreak: 0,
    streakRescueBalance: 0,
    dailyExtraMinutesTracked: 0
};
export const setStreakData = (d) => stores.streak?.set('data', d);

/**
 * Core Streak Update Logic
 * Called periodically or after session end.
 */
export const updateStreak = () => {
    // 1. Calculate Today's Total Study Time
    const logs = getAnalyticsLogs();
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];

    // Calculate yesterday's date string safely
    const yObj = new Date(now);
    yObj.setDate(yObj.getDate() - 1);
    const yesterdayStr = yObj.toISOString().split('T')[0];

    // Check logs for time studied specifically TODAY
    let todayMinutes = 0;

    Object.values(logs).forEach(session => {
        // We only care about active minutes accumulated TODAY
        // For simplicity, we assume session.startTime determines the "day" of the session
        // A more complex logic for midnight-crossing sessions could be added but might be overkill.
        // Let's use session.startTime.
        if (session.startTime.startsWith(todayStr)) {
            // Use finalize/updated activeMinutes
            todayMinutes += (session.activeMinutes || 0);
        }
    });

    const settings = getStreakSettings();
    const streakData = getStreakData();
    const targetMinutes = settings.minMinutes || 30;
    const isGoalMet = todayMinutes >= targetMinutes;

    let { currentStreak, lastSuccessfulDate, longestStreak = 0, streakRescueBalance = 0, dailyExtraMinutesTracked = 0 } = streakData;
    let didRescue = false;

    // --- 1. Streak Rescue Banking Logic ---
    // Rule: Every X mins extra studies gives X/4 rescue mins. No double-dipping.
    if (isGoalMet) {
        const extraMinutes = Math.max(0, todayMinutes - targetMinutes);
        // "make sure no time extra is re-utilized" -> We track what we've already accounted for today.
        // If dailyExtraMinutesTracked resets daily, then we only bank the *new* difference.
        // BUT if user changes target? We handled that in thought process: just track current extra vs tracked.
        const newBankable = Math.max(0, extraMinutes - dailyExtraMinutesTracked);

        if (newBankable > 0) {
            streakRescueBalance += (newBankable / 4);
            dailyExtraMinutesTracked += newBankable;
        }
    }

    // Check for Day Change to reset tracking
    // If lastUpdate was yesterday (or older), reset dailyExtraMinutesTracked
    // Using lastUpdate if available, otherwise checking lastSuccessfulDate isn't enough because we might run this when goal NOT met yet.
    // Let's use a simple date check.
    const todayStrDebug = streakData.lastUpdateDateStr || ''; // We need to store which day we last tracked extra for
    if (todayStrDebug !== todayStr) {
        // New day! Reset daily tracker
        dailyExtraMinutesTracked = 0;
        // Re-run banking logic for fresh start? No, todayMinutes accumulates from 0.
        // So effectively dailyExtraMinutesTracked starts at 0.
    }

    // --- 2. Streak Update Logic ---
    if (lastSuccessfulDate === todayStr) {
        // Case A: Already counted for today.
        if (!isGoalMet) {
            // Revoke? User might have raised the bar.
            // Revoke today's contribution
            const newStreak = Math.max(0, currentStreak - 1);
            const revertedDate = (currentStreak > 1) ? yesterdayStr : null;

            setStreakData({
                ...streakData,
                currentStreak: newStreak,
                lastSuccessfulDate: revertedDate,
                streakRescueBalance,
                dailyExtraMinutesTracked,
                lastUpdateDateStr: todayStr
            });
            // Update local vars for return
            currentStreak = newStreak;
        } else {
            // Just update persisted banking data
            setStreakData({
                ...streakData,
                streakRescueBalance,
                dailyExtraMinutesTracked,
                lastUpdateDateStr: todayStr,
                // Update Longest Streak just in case
                longestStreak: Math.max(longestStreak, currentStreak)
            });
        }
    } else if (lastSuccessfulDate === yesterdayStr) {
        // Case B: Pending from yesterday.
        if (isGoalMet) {
            // Goal met! Increment.
            const newStreak = currentStreak + 1;
            setStreakData({
                ...streakData,
                currentStreak: newStreak,
                lastSuccessfulDate: todayStr,
                longestStreak: Math.max(longestStreak, newStreak),
                streakRescueBalance,
                dailyExtraMinutesTracked,
                lastUpdateDateStr: todayStr
            });
            currentStreak = newStreak;
        } else {
            // Not met yet. Just save banking/tracking state.
            setStreakData({
                ...streakData,
                streakRescueBalance,
                dailyExtraMinutesTracked,
                lastUpdateDateStr: todayStr
            });
        }
    } else {
        // Case C: Broken Streak (Last success < Yesterday)
        // CHECK RESCUE!
        // Rescue only applies if we missed YESTERDAY. 
        // If we missed 2 days ago, it's too late? User said "You Have Missed Today's Streak... Streak will Reset".

        // We need to calculate if we CAN rescue Yesterday.
        // We are at Today. LastSuccess = Yesterday-1 (or older).

        // Logic:
        // 1. Calculate deficit for Yesterday? We don't have yesterday's logs easily here (logs are bulk).
        //    Actually, we do have logs. calculated above. But wait, `todayMinutes` is for TODAY.
        //    We need `yesterdayMinutes`.

        // Let's compute Yesterday's minutes.
        let yesterdayMinutes = 0;
        Object.values(logs).forEach(session => {
            if (session.startTime.startsWith(yesterdayStr)) {
                yesterdayMinutes += (session.activeMinutes || 0);
            }
        });

        const neededForYesterday = Math.max(0, targetMinutes - yesterdayMinutes);

        // Can we rescue?
        // Check if LastSuccess WAS Yesterday-1 (i.e. we only missed one day).
        // Date diff check:
        let isRescuePossible = false;

        if (lastSuccessfulDate) {
            const lastDate = new Date(lastSuccessfulDate);
            const yestDate = new Date(yesterdayStr);
            // Diff in days should be 1. (LastSuccess = T-2. Yesterday = T-1. Diff = 1 day between T-2 and T-1?)
            // Wait. T-1 is Yesterday. T-2 is DayBefore.
            // If LastSuccess was T-2, then we missed T-1. We can rescue T-1.
            // (T-1) - (T-2) = 1 day (ms).
            const diffTime = Math.abs(yestDate - lastDate);
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

            if (diffDays === 1) { // Gap is exactly yesterday
                isRescuePossible = true;
            }
        }

        if (isRescuePossible && streakRescueBalance >= neededForYesterday) {
            // RESCUE!
            // 1. Consume balance
            streakRescueBalance -= neededForYesterday;
            // 2. "Backfill" the streak for yesterday
            // Streak was N. We pretend we did yesterday. Streak becomes N+1.
            const rescuedStreak = currentStreak + 1;

            // Now we are at Today (T).
            // Check if Today is met?
            if (isGoalMet) {
                // We met today too! Streak = N+2.
                // Logically: Start today with N+1 (LastSuccess=Yesterday).
                // Then applies Case B logic immediately.

                const finalStreak = rescuedStreak + 1;

                setStreakData({
                    ...streakData,
                    currentStreak: finalStreak,
                    lastSuccessfulDate: todayStr, // Today is done
                    longestStreak: Math.max(longestStreak, finalStreak),
                    streakRescueBalance,
                    dailyExtraMinutesTracked,
                    lastUpdateDateStr: todayStr
                });
                currentStreak = finalStreak;
                didRescue = true;

            } else {
                // Today not met yet. But Yesterday is Saved.
                // So we set LastSuccess = Yesterday. Streak = N+1.
                setStreakData({
                    ...streakData,
                    currentStreak: rescuedStreak,
                    lastSuccessfulDate: yesterdayStr,
                    longestStreak: Math.max(longestStreak, rescuedStreak),
                    streakRescueBalance,
                    dailyExtraMinutesTracked,
                    lastUpdateDateStr: todayStr
                });
                currentStreak = rescuedStreak;
                didRescue = true;
            }
        } else {
            // CANNOT RESCUE OR TOO LATE
            if (isGoalMet) {
                // New streak starts today!
                setStreakData({
                    currentStreak: 1,
                    lastSuccessfulDate: todayStr,
                    longestStreak: Math.max(longestStreak, 1),
                    streakRescueBalance,
                    dailyExtraMinutesTracked,
                    lastUpdateDateStr: todayStr
                });
                currentStreak = 1;
            } else {
                // Streak broken.
                if (currentStreak > 0) {
                    setStreakData({
                        ...streakData,
                        currentStreak: 0,
                        lastSuccessfulDate: lastSuccessfulDate, // Keep old date?
                        streakRescueBalance,
                        dailyExtraMinutesTracked,
                        lastUpdateDateStr: todayStr
                    });
                    currentStreak = 0;
                } else {
                    // Update metadata
                    setStreakData({
                        ...streakData,
                        streakRescueBalance,
                        dailyExtraMinutesTracked,
                        lastUpdateDateStr: todayStr
                    });
                }
            }
        }
    }

    // Determine Status for UI
    let status = 'broken';
    if (isGoalMet) status = 'completed';
    else if (lastSuccessfulDate === yesterdayStr) status = 'pending';
    else if (lastSuccessfulDate === todayStr) status = 'completed'; // Covers revoke case if needed? No, isGoalMet covers it.

    // Rescue status check for UI (Prediction):
    // If pending (missed today so far), can we be rescued tomorrow?
    // Not really relevant for *today's* status message, but good for "Safe" indicator.

    return {
        currentStreak,
        longestStreak: Math.max(longestStreak, currentStreak), // Dynamic max
        todayMinutes: Math.round(todayMinutes),
        targetMinutes,
        isGoalMet,
        streakRescueBalance: Math.floor(streakRescueBalance * 10) / 10, // Round for UI
        status,
        didRescue
    };
};


/**
 * Adds remaining gameplay time (when user exits game early).
 */
export const addRemainingGameplayTime = (seconds) => {
    const current = getGameplayBalance();
    setGameplayBalance(current + seconds);
};

/**
 * Calculates and returns available gameplay time, converting study minutes.
 * This is the main function called when entering a game.
 * @returns {number} Total available gameplay seconds
 */
export const calculateAndConvertGameplayTime = () => {
    const unconverted = getUnconvertedStudyMinutes();
    const ratio = getTimeRules().gameSecondsPerStudyMinute;

    // Convert unconverted study minutes to gameplay seconds
    const newGameplaySeconds = unconverted * ratio;

    // Mark as converted
    if (unconverted > 0) {
        markStudyMinutesAsConverted(unconverted);
    }

    // Add to existing balance
    const totalGameplaySeconds = (getGameplayBalance() || 0) + (newGameplaySeconds || 0);
    const safeTotal = Number.isFinite(totalGameplaySeconds) ? totalGameplaySeconds : 0;

    // Update balance (will be decremented during gameplay)
    setGameplayBalance(safeTotal);

    return safeTotal;
};

/**
 * Deducts gameplay time as it's used.
 */
export const deductGameplayTime = (seconds) => {
    const current = getGameplayBalance();
    setGameplayBalance(current - seconds);
};


// ============================================
// 4. LIBRARY (library.json) & ANNOTATIONS (FS)
// ============================================

export const getLibrary = () => stores.library?.get('books') || [];
export const setLibrary = (d) => stores.library?.set('books', d);

export const addBook = (b) => {
    const l = getLibrary();
    const newB = { ...b, id: Date.now(), dateAdded: new Date().toISOString() };
    setLibrary([...l, newB]);
    return newB;
};
export const removeBook = async (id) => {
    const library = getLibrary();
    const book = library.find(b => b.id === id);
    if (book) {
        try {
            await ipcRenderer.invoke('delete-library-item', { path: book.path, bookId: book.id });
        } catch (err) {
            console.error('[Store] Failed to physically delete book:', err);
        }
    }
    setLibrary(library.filter(b => b.id !== id));
};

export const updateBookProgress = (id, page) => {
    const l = getLibrary();
    const i = l.findIndex(b => b.id === id);
    if (i !== -1) { l[i].lastReadPage = page; l[i].lastReadDate = new Date().toISOString(); setLibrary(l); }
};
export const updateBook = (id, u) => {
    const l = getLibrary();
    const i = l.findIndex(b => b.id === id);
    if (i !== -1) { l[i] = { ...l[i], ...u }; setLibrary(l); }
};

// Toggle pin status for a book
export const togglePinBook = (id) => {
    const l = getLibrary();
    const i = l.findIndex(b => b.id === id);
    if (i !== -1) {
        l[i].isPinned = !l[i].isPinned;
        setLibrary(l);
    }
};

// Bulk remove books
export const removeBooksBulk = async (ids) => {
    const library = getLibrary();
    const booksToDelete = library.filter(b => ids.includes(b.id));

    for (const book of booksToDelete) {
        try {
            await ipcRenderer.invoke('delete-library-item', { path: book.path, bookId: book.id });
        } catch (err) {
            console.error('[Store] Failed to physically delete book in bulk:', err);
        }
    }

    setLibrary(library.filter(b => !ids.includes(b.id)));
};


// Folder Management
export const getFolders = () => stores.library?.get('folders') || [];
export const setFolders = (d) => stores.library?.set('folders', d);

export const createFolder = (name, parentFolderId = null) => {
    const folders = getFolders();
    const newFolder = {
        id: Date.now().toString(),
        name: name || 'New Folder',
        parentFolderId: parentFolderId,
        dateCreated: new Date().toISOString()
    };
    setFolders([...folders, newFolder]);
    return newFolder;
};

export const renameFolder = (id, newName) => {
    const folders = getFolders();
    const i = folders.findIndex(f => f.id === id);
    if (i !== -1) {
        folders[i].name = newName;
        setFolders(folders);
    }
};

export const updateFolder = (id, updates) => {
    const folders = getFolders();
    const i = folders.findIndex(f => f.id === id);
    if (i !== -1) {
        folders[i] = { ...folders[i], ...updates };
        setFolders(folders);
    }
};

export const deleteFolder = async (id) => {
    const folders = getFolders();
    // Find all descendant folder IDs (recursive)
    const getAllDescendantIds = (folderId) => {
        const children = folders.filter(f => f.parentFolderId === folderId);
        let ids = [folderId];
        children.forEach(child => {
            ids = ids.concat(getAllDescendantIds(child.id));
        });
        return ids;
    };
    const idsToDelete = getAllDescendantIds(id);

    // Remove all folders in the tree
    setFolders(folders.filter(f => !idsToDelete.includes(f.id)));

    // Physically delete all books that were in these folders
    const library = getLibrary();
    const booksToDelete = library.filter(b => idsToDelete.includes(b.folderId));

    for (const book of booksToDelete) {
        try {
            await ipcRenderer.invoke('delete-library-item', { path: book.path, bookId: book.id });
        } catch (err) {
            console.error('[Store] Failed to physically delete book during folder deletion:', err);
        }
    }

    // Remove those books from the store
    const updated = library.filter(b => !idsToDelete.includes(b.folderId));
    setLibrary(updated);
};


// Move book(s) to a folder
export const moveBooksToFolder = (bookIds, folderId) => {
    const library = getLibrary();
    const updated = library.map(b =>
        bookIds.includes(b.id) ? { ...b, folderId: folderId } : b
    );
    setLibrary(updated);
};

// Library Settings (sort, display preferences)
export const getLibrarySettings = () => stores.library?.get('settings') || {
    sortBy: 'dateAdded',
    showRecents: true
};
export const setLibrarySettings = (settings) => stores.library?.set('settings', settings);

// Annotations - FS Based (Data/<Account>/annotations/<bookId>.json)
const getAnnotationsPath = (bookId) => path.join(getAccountDir(currentAccountName), 'annotations', `${bookId}.json`);

export const getAnnotations = (bookId) => {
    try {
        const p = getAnnotationsPath(bookId);
        if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf-8'));
    } catch (e) { console.error("Error reading annotations", e); }
    return {};
};
export const getAnnotationsFresh = getAnnotations; // Same logic with FS

export const saveAnnotations = (bookId, data) => {
    try {
        const p = getAnnotationsPath(bookId);
        fs.writeFileSync(p, JSON.stringify(data));
    } catch (e) { console.error("Error saving annotations", e); }
};


// ============================================
// 5. MUSIC (music.json)
// ============================================

export const getMusicLibrary = () => stores.music?.get('library') || [];
export const setMusicLibrary = (d) => stores.music?.set('library', d);

// Find a track by its content hash (SHA-256). Used for content-based duplicate detection.
export const findTrackByHash = (hash) => {
    if (!hash) return null;
    return getMusicLibrary().find(t => t.contentHash === hash) || null;
};

export const addMusic = (t) => {
    const l = getMusicLibrary();
    // Allow duplicate paths (linked files) - separate metadata
    // contentHash (if provided) is preserved from `t` for future duplicate detection
    const n = { ...t, id: Date.now() + Math.random().toString(36).substr(2, 9), dateAdded: new Date().toISOString() };
    setMusicLibrary([...l, n]);
    return { success: true, track: n };
};
export const removeMusic = (id) => {
    setMusicLibrary(getMusicLibrary().filter(x => x.id !== id));
    // Also remove from all playlists
    const playlists = stores.music?.get('playlists') || [];
    const updatedPlaylists = playlists.map(p => ({
        ...p,
        tracks: p.tracks.filter(tid => tid !== id)
    }));
    setPlaylists(updatedPlaylists);
};
export const removeMusicBulk = (ids) => {
    setMusicLibrary(getMusicLibrary().filter(x => !ids.includes(x.id)));
    // Remove from playlists
    const playlists = stores.music?.get('playlists') || [];
    const updatedPlaylists = playlists.map(p => ({
        ...p,
        tracks: p.tracks.filter(tid => !ids.includes(tid))
    }));
    setPlaylists(updatedPlaylists);
};
export const updateMusic = (id, u) => {
    const l = getMusicLibrary();
    const i = l.findIndex(x => x.id === id);
    if (i !== -1) { l[i] = { ...l[i], ...u }; setMusicLibrary(l); }
};

export const getPlaylists = () => {
    const rawPlaylists = stores.music?.get('playlists') || [];
    const library = getMusicLibrary();

    // Hydrate playlists: Convert list of IDs back to full track objects for the UI
    return rawPlaylists.map(p => ({
        ...p,
        tracks: p.tracks
            .map(id => library.find(t => t.id === id))
            .filter(Boolean) // Remove nulls if track was deleted properties
    }));
};
export const setPlaylists = (d) => {
    // When saving, we might receive hydrated objects or raw IDs. 
    // We must ensure we store only IDs. 
    const dehydrated = d.map(p => ({
        ...p,
        tracks: p.tracks.map(t => (typeof t === 'object' ? t.id : t))
    }));
    stores.music?.set('playlists', dehydrated);
};

export const createPlaylist = (name) => {
    // Use internal get to avoid hydration overhead if just appending
    const p = stores.music?.get('playlists') || [];
    const n = { id: Date.now().toString(), name, tracks: [], dateCreated: new Date().toISOString() };
    stores.music?.set('playlists', [...p, n]);
    return n; // Return raw is fine for creation
};
export const updatePlaylist = (id, u) => {
    const p = stores.music?.get('playlists') || [];
    const i = p.findIndex(x => x.id === id);
    if (i !== -1) {
        p[i] = { ...p[i], ...u };
        // If u.tracks was passed as objects, dehydrate it
        if (u.tracks && typeof u.tracks[0] === 'object') {
            p[i].tracks = u.tracks.map(t => t.id);
        }
        stores.music?.set('playlists', p);
    }
};
export const deletePlaylist = (id) => stores.music?.set('playlists', (stores.music?.get('playlists') || []).filter(p => p.id !== id));

export const addToPlaylist = (pid, tids) => {
    const p = stores.music?.get('playlists') || [];
    const i = p.findIndex(x => x.id === pid);
    if (i !== -1) {
        const currentTracks = new Set(p[i].tracks);
        const newTracks = tids.filter(id => !currentTracks.has(id));

        if (newTracks.length === 0) {
            return { success: false, reason: 'no_new_tracks' }; // All were duplicates
        }

        p[i].tracks = [...p[i].tracks, ...newTracks];
        stores.music?.set('playlists', p);
        return { success: true, addedCount: newTracks.length };
    }
    return { success: false, reason: 'playlist_not_found' };
};
export const removeFromPlaylist = (pid, tid) => {
    const p = stores.music?.get('playlists') || [];
    const i = p.findIndex(x => x.id === pid);
    if (i !== -1) {
        p[i].tracks = p[i].tracks.filter(x => x !== tid);
        stores.music?.set('playlists', p);
    }
};

export const getMusicPlayerState = () => stores.music?.get('playerState') || { volume: 0.7, repeatMode: 'off', shuffle: false, speed: 1, currentTrackId: null, currentPosition: 0, queue: [], crossfadeEnabled: false, crossfadeDuration: 3, isMiniPlayerCollapsed: false };
export const setMusicPlayerState = (s) => stores.music?.set('playerState', { ...getMusicPlayerState(), ...s });

export const getRecentlyPlayed = () => stores.music?.get('recentlyPlayed') || [];
export const addToRecentlyPlayed = (tid) => {
    let r = getRecentlyPlayed().filter(x => x !== tid);
    r.unshift(tid);
    if (r.length > 50) r = r.slice(0, 50);
    stores.music?.set('recentlyPlayed', r);
};


export const getTrackPositions = () => stores.music?.get('trackPositions') || {};
export const saveTrackPosition = (id, p) => stores.music?.set('trackPositions', { ...getTrackPositions(), [id]: p });
export const getTrackPosition = (id) => getTrackPositions()[id] || 0;

let isMusicInitializing = false;

export const initMusicDefaults = async () => {
    if (isMusicInitializing) {
        console.log('[Store] Music already initializing...');
        return;
    }

    const library = getMusicLibrary();
    if (library.length > 0) {
        console.log('[Store] Music library already has tracks, skipping defaults.');
        return;
    }

    if (!DEFAULT_ACCOUNT_CONFIG.music || !DEFAULT_ACCOUNT_CONFIG.music.defaults) return;

    isMusicInitializing = true;
    console.log('[Store] Initializing music defaults for:', currentAccountName);

    try {
        const defaults = DEFAULT_ACCOUNT_CONFIG.music.defaults;
        const addedTracks = [];

        // Use specific IDs from blueprint so playlists map correctly
        for (const def of defaults) {
            try {
                // Resolve path: Check absolute first, then relative to public/resources
                let sourcePath = def.sourcePath;
                if (!path.isAbsolute(sourcePath)) {
                    // Assuming dev/build structure where public/ is accessible or copied
                    const publicDir = path.join(window.process.cwd(), 'public');
                    sourcePath = path.resolve(publicDir, def.sourcePath);
                }

                if (fs.existsSync(sourcePath)) {
                    // Link file and Extract Thumbnail (No Copy)
                    const result = await ipcRenderer.invoke('extract-music-thumbnail', sourcePath);

                    if (result.success) {
                        // Read Duration and Metadata
                        let duration = 0;
                        try {
                            const meta = await ipcRenderer.invoke('read-music-metadata', sourcePath);
                            if (meta.success) duration = meta.metadata.duration;
                        } catch (e) { console.warn('Metadata read failed', e); }

                        const newTrack = {
                            id: def.id,
                            title: def.metadata.title,
                            artist: def.metadata.artist,
                            album: def.metadata.album,
                            description: def.metadata.description,
                            duration,
                            path: sourcePath, // Link to resolved source
                            thumbnailPath: result.thumbnailPath,
                            dateAdded: new Date().toISOString(),
                            isHidden: def.isHidden || false
                        };

                        addedTracks.push(newTrack);
                    }
                } else {
                    console.warn('[Store] Default music file missing at:', sourcePath);
                }
            } catch (e) {
                console.error('[Store] Failed to import default track:', def.sourcePath, e);
            }
        }

        if (addedTracks.length > 0) {
            // RE-CHECK: Ensure no tracks were added by another process while we were working
            if (getMusicLibrary().length === 0) {
                setMusicLibrary(addedTracks);
                // Set playlists if we added tracks
                if (DEFAULT_ACCOUNT_CONFIG.music.playlists) {
                    setPlaylists(DEFAULT_ACCOUNT_CONFIG.music.playlists);
                }
                console.log('[Store] Music defaults initialized successfully.');
            }
        }
    } finally {
        isMusicInitializing = false;
    }
};


// ============================================
// 6. NOTEBOOKS & NOTES (notebooks.json + FS)
// ============================================

const generateId = () => Date.now().toString(36) + Math.random().toString(36).substr(2, 9);
export const getNoteDir = (nid, noteId) => path.join(getAccountDir(currentAccountName), 'notes', nid, noteId);

export const getNotebooks = () => {
    const notebooks = stores.notebooks?.get('structure') || [];
    return sortItems(notebooks);
};
const setNotebooks = (d) => stores.notebooks?.set('structure', d); // Internal helper

export const addNotebook = (name) => {
    const n = stores.notebooks?.get('structure') || []; // Access raw for adding
    const newN = {
        id: generateId(),
        name,
        color: 'blue',
        pinnedAt: null,
        createdAt: new Date().toISOString(),
        modifiedAt: new Date().toISOString(),
        notes: []
    };
    setNotebooks([...n, newN]);
    return newN;
};
export const updateNotebook = (id, u) => {
    const n = stores.notebooks?.get('structure') || [];
    const i = n.findIndex(x => x.id === id);
    if (i !== -1) {
        n[i] = { ...n[i], ...u, modifiedAt: new Date().toISOString() };
        setNotebooks(n);
        return n[i];
    }
    return null;
};
export const deleteNotebook = (id) => {
    const n = stores.notebooks?.get('structure') || [];
    setNotebooks(n.filter(x => x.id !== id));
    try {
        const notebookDir = path.join(getAccountDir(currentAccountName), 'notes', id);
        if (fs.existsSync(notebookDir)) fs.rmSync(notebookDir, { recursive: true, force: true });
    } catch (e) { console.error(e); }
};

// Sorting Helper
const sortItems = (items) => {
    if (!items) return [];
    return [...items].sort((a, b) => {
        // 1. Sort by Pinned (Pinned First)
        if (a.pinnedAt && !b.pinnedAt) return -1;
        if (!a.pinnedAt && b.pinnedAt) return 1;

        // 2. Sort Logic
        if (a.pinnedAt && b.pinnedAt) {
            // Both pinned: Latest pinned first (descending)
            return new Date(b.pinnedAt) - new Date(a.pinnedAt);
        } else {
            // Neither pinned: Original order (Date Created/Modified usually implicit in array order, or we validly assume array order is "creation" or "custom")
            // For now, preserving array position implies creation order if we append.
            return 0; // Use stable sort
        }
    });
};

export const getNotes = (nid) => {
    const n = stores.notebooks?.get('structure') || [];
    const notes = n.find(x => x.id === nid)?.notes || [];
    return sortItems(notes);
};

export const addNote = (nid, title, type = 'advanced') => {
    const n = stores.notebooks?.get('structure') || [];
    const ni = n.findIndex(x => x.id === nid);
    if (ni !== -1) {
        const newNote = {
            id: generateId(),
            title,
            type,
            color: type === 'basic' ? 'blue' : 'green',
            pinnedAt: null,
            createdAt: new Date().toISOString(),
            modifiedAt: new Date().toISOString()
        };
        n[ni].notes.push(newNote);
        n[ni].modifiedAt = new Date().toISOString();
        setNotebooks(n);

        // FS
        const content = {
            id: newNote.id,
            title,
            backgroundColor: '#000000',
            fontSize: 18,
            fontColor: '#ffffff',
            lineHeight: 1.6,
            content: { typedText: '', objects: [] }
        };
        saveNoteContent(nid, newNote.id, content);
        return newNote;
    }
    return null;
};
export const updateNote = (nid, nId, u) => {
    const n = stores.notebooks?.get('structure') || [];
    const ni = n.findIndex(x => x.id === nid);
    if (ni !== -1) {
        const idx = n[ni].notes.findIndex(x => x.id === nId);
        if (idx !== -1) {
            n[ni].notes[idx] = { ...n[ni].notes[idx], ...u, modifiedAt: new Date().toISOString() };

            n[ni].modifiedAt = new Date().toISOString();

            setNotebooks(n);
            return n[ni].notes[idx];
        }
    }
    return null;
};
export const deleteNote = (nid, nId) => {
    const n = stores.notebooks?.get('structure') || [];
    const ni = n.findIndex(x => x.id === nid);
    if (ni !== -1) {
        n[ni].notes = n[ni].notes.filter(x => x.id !== nId);
        n[ni].modifiedAt = new Date().toISOString();
        setNotebooks(n);
        try {
            const noteDir = getNoteDir(nid, nId);
            if (fs.existsSync(noteDir)) fs.rmSync(noteDir, { recursive: true, force: true });
        } catch (e) { console.error(e); }
    }
};

export const getNoteContent = (nid, noteId) => {
    try {
        const noteDir = getNoteDir(nid, noteId);
        const filePath = path.join(noteDir, 'content.json');
        if (fs.existsSync(filePath)) {
            const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
            const snapshots = getNoteSnapshots(nid, noteId);
            return { ...data, snapshots };
        }
    } catch (e) { console.error(e); }
    return null;
};

export const saveNoteContent = (nid, noteId, content, snapshots = null) => {
    try {
        const noteDir = getNoteDir(nid, noteId);
        if (!fs.existsSync(noteDir)) fs.mkdirSync(noteDir, { recursive: true });

        const filePath = path.join(noteDir, 'content.json');
        const { snapshots: _, ...contentToSave } = content;
        contentToSave.modifiedAt = new Date().toISOString();

        fs.writeFileSync(filePath, JSON.stringify(contentToSave, null, 2));
        if (snapshots) saveNoteSnapshots(nid, noteId, snapshots);

        updateNote(nid, noteId, {});
    } catch (e) { console.error(e); }
};

export const saveNoteContentAsync = async (nid, noteId, content, snapshots = null) => {
    try {
        if (!nid || !noteId) return;
        const noteDir = getNoteDir(nid, noteId);
        await fs.promises.mkdir(noteDir, { recursive: true });

        const filePath = path.join(noteDir, 'content.json');
        const { snapshots: _, ...contentToSave } = content;
        contentToSave.modifiedAt = new Date().toISOString();

        await fs.promises.writeFile(filePath, JSON.stringify(contentToSave, null, 2), 'utf-8');

        if (snapshots) saveNoteSnapshots(nid, noteId, snapshots);

        updateNote(nid, noteId, {}); 
    } catch (e) { console.error('[Store] Async Save Failed:', e); }
};

export const getNoteSnapshots = (nid, noteId) => {
    try {
        const snapsDir = path.join(getNoteDir(nid, noteId), 'snapshots');
        if (!fs.existsSync(snapsDir)) return [];
        return fs.readdirSync(snapsDir)
            .filter(f => f.endsWith('.json'))
            .map(f => {
                try { return JSON.parse(fs.readFileSync(path.join(snapsDir, f), 'utf-8')); } catch { return null; }
            })
            .filter(Boolean)
            .sort((a, b) => b.timestamp - a.timestamp);
    } catch { return []; }
};

export const saveNoteSnapshots = (nid, noteId, snapshotsArr) => {
    try {
        const snapsDir = path.join(getNoteDir(nid, noteId), 'snapshots');
        if (!fs.existsSync(snapsDir)) fs.mkdirSync(snapsDir, { recursive: true });
        const validIds = new Set();
        snapshotsArr.forEach(snap => {
            validIds.add(snap.id);
            fs.writeFileSync(path.join(snapsDir, `snapshot_${snap.id}.json`), JSON.stringify(snap, null, 2));
        });
        fs.readdirSync(snapsDir).forEach(f => {
            if (f.startsWith('snapshot_') && f.endsWith('.json')) {
                const id = f.replace('snapshot_', '').replace('.json', '');
                if (!validIds.has(id) && !validIds.has(parseInt(id))) fs.unlinkSync(path.join(snapsDir, f));
            }
        });
    } catch (e) { console.error(e); }
};

// Cleanup orphaned assets
export const cleanupOrphanedAssets = async (nid, noteId, usedAssets) => {
    try {
        const noteDir = getNoteDir(nid, noteId);
        const result = await ipcRenderer.invoke('cleanup-orphaned-assets', {
            noteDir,
            usedAssets
        });
        return result;
    } catch (e) {
        console.error(e);
        return { success: false, error: e.message };
    }
};

// ============================================
// EXPORT/IMPORT
// ============================================

export const flushSave = () => { };
export const invalidateCache = () => initAccountStore(currentAccountName);
export const exportAllData = () => ({}); // Placeholder, using FS Copy is preferred
export const importData = () => { };     // Placeholder
export const resetAllData = async (options = {}) => {
    const isFullReset = Object.keys(options).length === 0;
    const shouldReset = (key) => isFullReset || options[key] !== false;

    // AUTO-SAVE SESSION BEFORE RESET
    if (activeAnalyticsSessionId) {
        console.log('[Store] Auto-finalizing session before reset:', activeAnalyticsSessionId);
        finalizeAnalyticsSession(activeAnalyticsSessionId);
    }

    // 1. Clear specific in-memory stores based on options
    if (shouldReset('notebooks')) stores.notebooks?.clear();
    if (shouldReset('musicTracks')) stores.music?.clear();
    if (shouldReset('plannerData')) stores.planner?.clear();
    if (shouldReset('gameConfig')) stores.games?.clear();
    if (shouldReset('libraryPDFs')) stores.library?.clear();

    const resetAnalytics = shouldReset('analyticsAndRefill');
    const resetSyllabus = shouldReset('syllabusAndSessions');

    if (resetAnalytics && resetSyllabus) {
        stores.history?.clear();
    } else {
        if (resetAnalytics) {
            stores.history?.delete('refills');
            stores.history?.delete('analyticsLogs');
            stores.history?.delete('refillTrackingStart');
        }
        if (resetSyllabus) {
            stores.history?.delete('sessions');
            stores.history?.delete('mockTests');
        }
    }

    if (resetAnalytics) stores.analytics?.clear();
    if (resetSyllabus) stores.syllabus?.clear();

    // Core settings are always reset
    stores.profile?.clear();
    stores.general?.clear();
    stores.streak?.clear();

    // 2. Clear all localStorage preferences (e.g. UI state)
    localStorage.clear();

    // 3. Instruct backend to delete files from disk based on options
    console.log('[store.js] Invoking hard-reset-account for:', currentAccountName, 'with options:', options);
    try {
        await ipcRenderer.invoke('close-secondary-windows'); // Close secondary windows (Game, Timer, etc.)
        await ipcRenderer.invoke('hard-reset-account', currentAccountName, options);
    } catch (e) { console.error('Reset error', e); }

    // 4. Re-initialize stores with default values (will recreate empty json files)
    if (stores.profile) {
        stores.profile.set('userProfile', { ...DEFAULT_ACCOUNT_CONFIG.profile });
        stores.profile.set('theme', { ...DEFAULT_ACCOUNT_CONFIG.theme });
        stores.profile.set('timerSettings', { ...DEFAULT_ACCOUNT_CONFIG.timer });
        // Restore Focus Settings
        stores.profile.set('focusSessionColor', DEFAULT_ACCOUNT_CONFIG.focus.themeColor);
        stores.profile.set('focusSelectorConfig', DEFAULT_ACCOUNT_CONFIG.focus.selectorConfig);
        stores.profile.set('honestyCheck', DEFAULT_ACCOUNT_CONFIG.focus.honestyCheck);

        // RESET firstOpenedAt to NOW
        const now = Date.now();
        stores.profile.set('firstOpenedAt', now);
        console.log('[Store] Reset firstOpenedAt to:', new Date(now).toLocaleString());
    }
    if (stores.syllabus) {
        stores.syllabus.set('config', DEFAULT_ACCOUNT_CONFIG.syllabus.config);
        stores.syllabus.set('data', DEFAULT_ACCOUNT_CONFIG.syllabus.data);
    }
    if (stores.games) {
        stores.games.set('eagle', JSON.parse(JSON.stringify(DEFAULT_ACCOUNT_CONFIG.games.eagle)));
        stores.games.set('gameplayBalanceSeconds', 0); // Reset balance
    }
    if (stores.general) {
        stores.general.set('navbarMode', DEFAULT_ACCOUNT_CONFIG.general.navbarMode);
        stores.general.set('timeRules', { gameSecondsPerStudyMinute: 6 }); // Reset Time Rules
    }
    if (stores.analytics) {
        stores.analytics.set('aggregates', { totalStudyMinutes: 0, convertedStudyMinutes: 0 }); // Reset sums
    }

    // Async init music defaults
    await initMusicDefaults();
};

// ============================================
// 7. GAMES (games.json)
// ============================================

export const getGameSettings = (gameId) => {
    if (!stores.games) return {};
    const settings = stores.games.get(gameId);
    if (!settings && DEFAULT_ACCOUNT_CONFIG.games[gameId]) {
        return JSON.parse(JSON.stringify(DEFAULT_ACCOUNT_CONFIG.games[gameId]));
    }
    return settings || {};
};
export const setGameSettings = (gameId, settings) => {
    const current = getGameSettings(gameId);
    stores.games?.set(gameId, { ...current, ...settings });
};

// ============================================
// 8. PLANNER (planner.json)
// ============================================

// --- TIMELINE / DAILY PLAN ---
export const getDailyPlanToken = () => stores.planner?.get('dailyPlanToken') || null;
export const setDailyPlanToken = (token) => stores.planner?.set('dailyPlanToken', token);

// Last uploaded plan info — used to track sync status between local plan and Turso upload
// Shape: { token: string, uploadedAt: string (UTC ISO) } | null
export const getLastPlanUploadInfo = () => stores.planner?.get('lastPlanUploadInfo') || null;
export const setLastPlanUploadInfo = (info) => stores.planner?.set('lastPlanUploadInfo', info);

// --- TASKS ---
export const getPlannerTasks = () => stores.planner?.get('tasks') || [];
export const setPlannerTasks = (tasks) => stores.planner?.set('tasks', tasks);

export const addPlannerTask = (task) => {
    const tasks = getPlannerTasks();
    const newTask = {
        id: Date.now().toString(36) + Math.random().toString(36).substr(2, 9),
        title: task.title || 'Untitled Task',
        description: task.description || '',
        subject: task.subject || null,
        type: task.type || 'study', // study, practice, revision, test, assignment, other
        priority: task.priority || 'medium', // high, medium, low
        status: 'pending', // pending, in-progress, completed, missed
        dueDate: task.dueDate || null,
        scheduledDate: task.scheduledDate || null,
        scheduledTime: task.scheduledTime || null, // { start: '10:00', end: '12:00' }
        estimatedMinutes: task.estimatedMinutes || 60,
        actualMinutes: null,
        subtasks: task.subtasks || [], // [{ id, title, completed }]
        recurring: task.recurring || null, // { frequency: 'daily'|'weekly', days: [], until: date }
        reminders: task.reminders || [], // [{ type: 'notification', triggerBefore: 30 }]
        createdAt: new Date().toISOString(),
        completedAt: null
    };
    stores.planner?.set('tasks', [...tasks, newTask]);
    return newTask;
};

export const updatePlannerTask = (taskId, updates) => {
    const tasks = getPlannerTasks();
    const index = tasks.findIndex(t => t.id === taskId);
    if (index !== -1) {
        tasks[index] = { ...tasks[index], ...updates };
        setPlannerTasks(tasks);
        return tasks[index];
    }
    return null;
};

export const deletePlannerTask = (taskId) => {
    const tasks = getPlannerTasks();
    setPlannerTasks(tasks.filter(t => t.id !== taskId));
};

export const completePlannerTask = (taskId, actualMinutes = null) => {
    const tasks = getPlannerTasks();
    const task = tasks.find(t => t.id === taskId);

    // Handle Recurring Tasks (Daily)
    if (task && task.recurring?.frequency === 'daily') {
        const nextDate = new Date();
        nextDate.setDate(nextDate.getDate() + 1); // Tomorrow
        // Keep same time if present
        if (task.scheduledDate) {
            const oldDate = new Date(task.scheduledDate);
            nextDate.setHours(oldDate.getHours(), oldDate.getMinutes());
        }

        const nextTask = {
            ...task,
            id: Date.now().toString(36) + Math.random().toString(36).substr(2, 9),
            title: task.title, // Keep title
            status: 'pending',
            completedAt: null,
            actualMinutes: null,
            subtasks: task.subtasks?.map(s => ({ ...s, completed: false })) || [], // Reset subtasks
            scheduledDate: nextDate.toISOString(),
            dueDate: nextDate.toISOString(), // Simplify: Due date moves to tomorrow too
            createdAt: new Date().toISOString()
        };

        // Add next task immediately
        setPlannerTasks([...getPlannerTasks(), nextTask]);
    }

    return updatePlannerTask(taskId, {
        status: 'completed',
        completedAt: new Date().toISOString(),
        actualMinutes
    });
};

export const getTasksForDate = (dateStr) => {
    // dateStr format: 'YYYY-MM-DD'
    const tasks = getPlannerTasks();
    return tasks.filter(t => {
        const scheduled = t.scheduledDate?.split('T')[0];
        const due = t.dueDate?.split('T')[0];
        return scheduled === dateStr || due === dateStr;
    });
};

export const getTasksForWeek = (startDate) => {
    // startDate is a Date object for the start of the week
    const tasks = getPlannerTasks();
    const start = new Date(startDate);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);

    return tasks.filter(t => {
        const scheduled = t.scheduledDate ? new Date(t.scheduledDate) : null;
        const due = t.dueDate ? new Date(t.dueDate) : null;
        return (scheduled && scheduled >= start && scheduled < end) ||
            (due && due >= start && due < end);
    });
};

export const getUpcomingDeadlines = (days = 7) => {
    const tasks = getPlannerTasks();
    const now = new Date();
    const limit = new Date();
    limit.setDate(limit.getDate() + days);

    return tasks
        .filter(t => t.status !== 'completed' && t.dueDate)
        .filter(t => {
            const due = new Date(t.dueDate);
            return due >= now && due <= limit;
        })
        .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
};

export const getOverdueTasks = () => {
    const tasks = getPlannerTasks();
    const now = new Date();

    return tasks
        .filter(t => t.status !== 'completed' && t.dueDate)
        .filter(t => new Date(t.dueDate) < now)
        .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
};

// --- SUBTASKS ---
export const addSubtask = (taskId, subtaskTitle) => {
    const tasks = getPlannerTasks();
    const index = tasks.findIndex(t => t.id === taskId);
    if (index !== -1) {
        const subtask = {
            id: Date.now().toString(36),
            title: subtaskTitle,
            completed: false
        };
        tasks[index].subtasks = [...(tasks[index].subtasks || []), subtask];
        setPlannerTasks(tasks);
        return subtask;
    }
    return null;
};

export const toggleSubtask = (taskId, subtaskId) => {
    const tasks = getPlannerTasks();
    const taskIndex = tasks.findIndex(t => t.id === taskId);
    if (taskIndex !== -1) {
        const subtasks = tasks[taskIndex].subtasks || [];
        const subIndex = subtasks.findIndex(s => s.id === subtaskId);
        if (subIndex !== -1) {
            subtasks[subIndex].completed = !subtasks[subIndex].completed;
            tasks[taskIndex].subtasks = subtasks;
            setPlannerTasks(tasks);
            return subtasks[subIndex];
        }
    }
    return null;
};

export const deleteSubtask = (taskId, subtaskId) => {
    const tasks = getPlannerTasks();
    const index = tasks.findIndex(t => t.id === taskId);
    if (index !== -1) {
        tasks[index].subtasks = (tasks[index].subtasks || []).filter(s => s.id !== subtaskId);
        setPlannerTasks(tasks);
    }
};

// --- EVENTS (Classes, fixed time blocks) ---
export const getPlannerEvents = () => stores.planner?.get('events') || [];
export const setPlannerEvents = (events) => stores.planner?.set('events', events);

export const addPlannerEvent = (event) => {
    const events = getPlannerEvents();
    const newEvent = {
        id: Date.now().toString(36) + Math.random().toString(36).substr(2, 9),
        title: event.title || 'Untitled Event',
        type: event.type || 'event', // class, exam, deadline, event
        subject: event.subject || null,
        date: event.date, // ISO string for one-time events
        time: event.time || null, // { start: '09:00', end: '10:00' }
        recurring: event.recurring || null, // { frequency: 'weekly', days: ['Mon', 'Wed', 'Fri'] }
        color: event.color || 'blue',
        reminders: event.reminders || [],
        createdAt: new Date().toISOString()
    };
    stores.planner?.set('events', [...events, newEvent]);
    return newEvent;
};

export const updatePlannerEvent = (eventId, updates) => {
    const events = getPlannerEvents();
    const index = events.findIndex(e => e.id === eventId);
    if (index !== -1) {
        events[index] = { ...events[index], ...updates };
        setPlannerEvents(events);
        return events[index];
    }
    return null;
};

export const deletePlannerEvent = (eventId) => {
    const events = getPlannerEvents();
    setPlannerEvents(events.filter(e => e.id !== eventId));
};

export const getEventsForDate = (dateStr) => {
    const events = getPlannerEvents();
    const targetDate = new Date(dateStr);
    const dayName = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][targetDate.getDay()];

    return events.filter(e => {
        // One-time event
        if (e.date && e.date.split('T')[0] === dateStr) return true;
        // Recurring event
        if (e.recurring?.days?.includes(dayName)) return true;
        return false;
    });
};

// --- GOALS ---
export const getPlannerGoals = () => stores.planner?.get('goals') || [];
export const setPlannerGoals = (goals) => stores.planner?.set('goals', goals);

export const addPlannerGoal = (goal) => {
    const goals = getPlannerGoals();
    const newGoal = {
        id: Date.now().toString(36) + Math.random().toString(36).substr(2, 9),
        title: goal.title || 'Untitled Goal',
        type: goal.type || 'weekly', // weekly, daily, custom
        target: goal.target || { type: 'tasks', value: 10 }, // { type: 'hours'|'tasks'|'chapters', value: number }
        progress: 0,
        startDate: goal.startDate || new Date().toISOString(),
        endDate: goal.endDate || null,
        completed: false,
        createdAt: new Date().toISOString()
    };
    stores.planner?.set('goals', [...goals, newGoal]);
    return newGoal;
};

export const updatePlannerGoal = (goalId, updates) => {
    const goals = getPlannerGoals();
    const index = goals.findIndex(g => g.id === goalId);
    if (index !== -1) {
        goals[index] = { ...goals[index], ...updates };
        setPlannerGoals(goals);
        return goals[index];
    }
    return null;
};

export const deletePlannerGoal = (goalId) => {
    const goals = getPlannerGoals();
    setPlannerGoals(goals.filter(g => g.id !== goalId));
};

export const updateGoalProgress = (goalId, progress) => {
    const goals = getPlannerGoals();
    const index = goals.findIndex(g => g.id === goalId);
    if (index !== -1) {
        goals[index].progress = progress;
        if (progress >= goals[index].target.value) {
            goals[index].completed = true;
        }
        setPlannerGoals(goals);
        return goals[index];
    }
    return null;
};

export const getActiveGoals = () => {
    const goals = getPlannerGoals();
    const now = new Date();
    return goals.filter(g => {
        if (g.completed) return false;
        if (g.endDate && new Date(g.endDate) < now) return false;
        return true;
    });
};

// --- WEEKLY REVIEWS ---
export const getWeeklyReviews = () => stores.planner?.get('weeklyReviews') || [];
export const setWeeklyReviews = (reviews) => stores.planner?.set('weeklyReviews', reviews);

export const saveWeeklyReview = (review) => {
    const reviews = getWeeklyReviews();
    const newReview = {
        id: Date.now().toString(36),
        weekStart: review.weekStart, // ISO string of week start date
        weekEnd: review.weekEnd,
        tasksCompleted: review.tasksCompleted || 0,
        tasksPlanned: review.tasksPlanned || 0,
        studyHours: review.studyHours || 0,
        whatWentWell: review.whatWentWell || '',
        whatToImprove: review.whatToImprove || '',
        nextWeekGoals: review.nextWeekGoals || [],
        score: review.score || null, // Percentage
        createdAt: new Date().toISOString()
    };
    stores.planner?.set('weeklyReviews', [...reviews, newReview]);
    return newReview;
};

export const getWeeklyReview = (weekStart) => {
    const reviews = getWeeklyReviews();
    return reviews.find(r => r.weekStart === weekStart) || null;
};

// --- PLANNER STATS ---
export const getPlannerStats = () => {
    const tasks = getPlannerTasks();
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];

    const completed = tasks.filter(t => t.status === 'completed');
    const pending = tasks.filter(t => t.status !== 'completed');
    const overdue = getOverdueTasks();
    const todayTasks = getTasksForDate(todayStr);

    return {
        totalTasks: tasks.length,
        completedTasks: completed.length,
        pendingTasks: pending.length,
        overdueTasks: overdue.length,
        todayTasks: todayTasks.length,
        todayCompleted: todayTasks.filter(t => t.status === 'completed').length,
        completionRate: tasks.length > 0 ? Math.round((completed.length / tasks.length) * 100) : 0
    };
};

// ============================================
// 8. APP CACHE (IPC)
// ============================================

export const getCacheSize = async () => {
    try {
        return await ipcRenderer.invoke('get-cache-size');
    } catch (e) {
        console.error("Cache size check failed", e);
        return 0;
    }
};

export const clearCache = async () => {
    try {
        return await ipcRenderer.invoke('clear-cache');
    } catch (e) {
        console.error("Cache clear failed", e);
        return { success: false, error: e.message };
    }
};

// ============================================
// 9. GENERAL SETTINGS
// ============================================

export const getNavbarMode = () => 'fixed';
export const setNavbarMode = (mode) => stores.general?.set('navbarMode', 'fixed');

export const getHydrationSettings = () => {
    const current = stores.general?.get('hydration');
    return { ...DEFAULT_ACCOUNT_CONFIG.general.hydration, ...current };
};
export const setHydrationSettings = (settings) => stores.general?.set('hydration', settings);

export const getHydrationLastShow = () => stores.general?.get('hydrationLastShow') || 0;
export const setHydrationLastShow = (timestamp) => stores.general?.set('hydrationLastShow', timestamp);

