import { useState, useRef, useEffect, useMemo } from 'react';
import { ArrowLeft, Check, User, Clock, Database, Trash2, Save, Download, Upload, AlertTriangle, Palette, Users, Plus, RefreshCw, ChevronDown, ChevronUp, Edit2, X, Cloud, UploadCloud, DownloadCloud, Play, Pause, Shield, Lock, Settings as SettingsIcon, Image as ImageIcon, TrendingUp, Key, CheckCircle2, Eye, EyeOff, Bot, MessageSquare, Globe, Zap, Paperclip, Send, Edit3, ListOrdered, Share2, Brain, Settings2, LayoutTemplate, Loader2, UserPlus, Coffee } from 'lucide-react';
import ProfilePictureCropper from './ProfilePictureCropper';
import PublishButton from './PublishButton';
import UserFinder from './UserFinder';
import FileSharePanel from './FileSharePanel';
import QRCode from 'qrcode';
import { resolveModelPriorities } from '../utils/modelPriority.js';

import { supabaseWithJwt } from '../utils/supabaseWithJwt';
import { CustomAuth } from '../utils/CustomAuth';
import {
    getUserProfile, setUserProfile as saveUserProfile,

    resetAllData,
    getTheme, setTheme,
    getAiTheme, setAiTheme,
    getThemeAutoScroll, setThemeAutoScroll,
    getNavAutoScroll, setNavAutoScroll,
    getCurrentAccount, switchAccount, createAccount, getAccountList, getAccountCount, deleteAccount, renameAccount,
    getNavbarMode, setNavbarMode,
    getTimeRules, setTimeRules,
    getStreakSettings, setStreakSettings,
    getCustomModels, setCustomModels,
    getCustomModelPriority, setCustomModelPriority,
    getModelChangeAction, setModelChangeAction as saveModelChangeAction,
    getHydrationSettings, setHydrationSettings,
    getBlockingMode, setBlockingMode
} from '../utils/store';
import { useUIStore } from '../utils/uiStore';
import { useTransferStore } from '../store/transferStore';
import { generateRandomTestData, clearTestData, getTestDataStats } from '../utils/testDataGenerator';
import { MODEL_PRIORITY } from '../../public/Chatbot_Model_Priority';
import PriorityOrderEditor from './PriorityOrderEditor';
import { connectGoogleDrive } from '../utils/driveAuth';
import TaxonomyPicker from './TaxonomyPicker';
import { useOllamaSetup } from '../hooks/useOllamaSetup.js';
import { useOwnAccountDp } from '../hooks/useOwnAccountDp.js';
import DpEditorPanel from './DpEditorPanel';
import { useOwnName } from '../hooks/useOwnName';
import { syncOwnName } from '../utils/ownNameManager';

import ModelPicker from './ai/ModelPicker';

// Shows Ollama's actual hardware backend — GPU Accelerated or CPU-only.
// The "Restart with GPU" action only appears when Ollama is confirmed running on
// CPU despite a discrete GPU being present (VRAM-constrained edge case).
function OllamaGpuBadge({ ollamaStatus }) {
    const [gpuInfo, setGpuInfo] = useState(null);
    const [restarting, setRestarting] = useState(false);

    const poll = async () => {
        try {
            const info = await window.ollama?.getGpuInfo?.();
            if (info) setGpuInfo(info);
        } catch { /* no model loaded yet */ }
    };

    useEffect(() => {
        if (ollamaStatus === 'checking' || ollamaStatus === 'not-installed') return;
        poll();
        const interval = setInterval(poll, 8000);
        return () => clearInterval(interval);
    }, [ollamaStatus]);

    const handleRestartWithGpu = async () => {
        setRestarting(true);
        try {
            await window.ollama?.restartWithGpu?.();
            await new Promise(r => setTimeout(r, 2500));
            await poll();
        } finally {
            setRestarting(false);
        }
    };

    // Badge only appears once a model has been loaded (gpuInfo populated)
    if (!gpuInfo) return null;

    const isGpu = gpuInfo.gpu;
    const vramMB = gpuInfo.vramUsed ? (gpuInfo.vramUsed / 1024 / 1024).toFixed(0) : null;
    // "unknown" device means /api/ps has no running model yet — don't mislead
    const hasRunningModel = gpuInfo.device !== 'unknown';

    if (!hasRunningModel) return null;

    return (
        <div className="flex items-center gap-2 flex-wrap">
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                isGpu
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-400'
            }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${isGpu ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-500'}`} />
                {isGpu
                    ? `GPU Accelerated${vramMB ? ` · ${vramMB} MB VRAM` : ''}`
                    : 'CPU Inference'
                }
            </span>
            {/* Only show restart option if a discrete GPU might be available.
                On integrated-GPU-only machines this button is never helpful. */}
            {!isGpu && gpuInfo.device !== 'cpu' && (
                <button
                    onClick={handleRestartWithGpu}
                    disabled={restarting}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 transition-colors disabled:opacity-50"
                >
                    {restarting
                        ? <><span className="w-3 h-3 border border-zinc-400 border-t-zinc-200 rounded-full animate-spin" /> Restarting...</>
                        : <>⚡ Retry GPU</>
                    }
                </button>
            )}
        </div>
    );
}

const Settings = ({ 
    authSession, setAuthSession, 
    authProfile, setAuthProfile, 
    authStatus, setAuthStatus 
}) => {
    const [activeTab, setActiveTab] = useState('account');
    const [aiMode, setAiMode] = useState('api'); // 'api' | 'local'
    const [showPhoneConnect, setShowPhoneConnect] = useState(false);
    const [phoneQrSvg, setPhoneQrSvg] = useState('');
    const { status: ollamaStatus, capability, installedModels, refresh: refreshOllama } = useOllamaSetup();
    
    // Puter BYOC Auth State
    const [puterStatus, setPuterStatus] = useState({ isSignedIn: false, username: null });
    const [puterSignInLoading, setPuterSignInLoading] = useState(false);

    // App Updater State
    const [updateStatus, setUpdateStatus] = useState('idle'); // idle, checking, available, not-available, downloading, downloaded, error
    const [updateInfo, setUpdateInfo] = useState(null);
    const [updateProgress, setUpdateProgress] = useState(null);
    const [updateError, setUpdateError] = useState(null);

    useEffect(() => {
        if (!window.updater) return;

        const cleanup1 = window.updater.onChecking(() => {
            setUpdateStatus('checking');
            setUpdateError(null);
        });
        const cleanup2 = window.updater.onUpdateAvailable((info) => {
            setUpdateStatus('available');
            setUpdateInfo(info);
        });
        const cleanup3 = window.updater.onUpToDate((info) => {
            setUpdateStatus('not-available');
            setUpdateInfo(info);
        });
        const cleanup4 = window.updater.onProgress((prog) => {
            setUpdateStatus('downloading');
            setUpdateProgress(prog);
        });
        const cleanup5 = window.updater.onDownloaded((info) => {
            setUpdateStatus('downloaded');
            setUpdateInfo(info);
        });
        const cleanup6 = window.updater.onError((err) => {
            setUpdateStatus('error');
            setUpdateError(err.message || 'Unknown error');
        });

        return () => {
            cleanup1(); cleanup2(); cleanup3(); cleanup4(); cleanup5(); cleanup6();
        };
    }, []);

    const [connectedPhones, setConnectedPhones] = useState([]);
    const [receivedPhoto, setReceivedPhoto] = useState(null); // { filePath, filename }

    const loadPhones = async () => {
        if (!window.electron) return;
        try {
            const res = await window.electron.invoke('get-phones', { accountName: getCurrentAccount() });
            if (res.success) setConnectedPhones(res.phones);
        } catch (err) {
            console.error('Failed to load phones', err);
        }
    };

    useEffect(() => {
        loadPhones();
    }, []);

    useEffect(() => {
        if (!window.electron) return;
        const remove1 = window.electron.on('phone-connected', (data) => {
            setShowPhoneConnect(false);
            if (window.showStatus) {
                window.showStatus(`📱 ${data.phoneName || 'Phone'} connected!`);
            } else {
                alert(`📱 ${data.phoneName || 'Phone'} connected!`);
            }
            loadPhones();
        });
        const remove2 = window.electron.on('phone-server-timeout', () => {
            setShowPhoneConnect(prev => {
                if (prev) {
                    if (window.showStatus) window.showStatus('Connection timed out. Try again.');
                }
                return false;
            });
        });
        const remove3 = window.electron.on('photo-received', (data) => {
            setReceivedPhoto(data);
            const msg = `📷 Photo received: ${data.filename}`;
            if (window.showStatus) window.showStatus(msg);
            else alert(msg);
        });
        return () => {
            remove1();
            remove2();
            remove3();
        };
    }, []);

    const [userProfile, setUserProfile] = useState(() => getUserProfile() || {
        name: 'Student',
        targetExam: 'JEE Advanced 2026',
    });
    // Track original profile to show Save button only when changes exist
    const [savedUserProfile, setSavedUserProfile] = useState(userProfile);
    const hasChanges = JSON.stringify(userProfile) !== JSON.stringify(savedUserProfile);



    const [themeConfig, setThemeConfig] = useState(getTheme);
    const [aiThemeConfig, setAiThemeConfig] = useState(getAiTheme);
    const [activeThemeTab, setActiveThemeTab] = useState('app'); // 'app' or 'ai'

    // Theme auto-save & reload logic
    const [appliedThemeString] = useState(() => JSON.stringify(getTheme()));
    const [appliedAiThemeString] = useState(() => JSON.stringify(getAiTheme()));
    const [autoScrollTheme, setAutoScrollTheme] = useState(() => getThemeAutoScroll());
    const reloadBtnRef = useRef(null);

    const hasThemeChange = JSON.stringify(themeConfig) !== appliedThemeString;
    const hasAiThemeChange = JSON.stringify(aiThemeConfig) !== appliedAiThemeString;
    const needsReload = hasThemeChange || hasAiThemeChange;

    const [authWindow, setAuthWindow] = useState(null);
    const [showUserFinder, setShowUserFinder] = useState(false);
    const [showFriendFinder, setShowFriendFinder] = useState(false);
    const [shareRecipients, setShareRecipients] = useState(null); // null = picker step, array = panel step


    // Orbit Profile Edit State
    const [isEditingOrbitName, setIsEditingOrbitName] = useState(false);
    const [editedOrbitName, setEditedOrbitName] = useState('');
    const [isSavingOrbitName, setIsSavingOrbitName] = useState(false);

    // ── Orbit Account DP (48 px = the w-12 h-12 circle in the account card)
    const ACCOUNT_CARD_DP_SIZE = 48;
    const localAccountName = getCurrentAccount() || 'default';  // local Orbit workspace name
    const orbitAccountName = useOwnName();
    const dpHook = useOwnAccountDp({
        userId:      authSession?.user?.id ?? null,
        userName:    orbitAccountName,
        size:        ACCOUNT_CARD_DP_SIZE,
        accountName: localAccountName,
    });
    const { type: dpType, src: dpSrc, svg: dpSvg, loading: dpLoading, refetch: refetchDp } = dpHook;

    // DP Editor panel
    const [isDpEditorOpen, setIsDpEditorOpen] = useState(false);
    const handleDpChanged = () => {
        // Local cache already updated by the upload — re-read from disk
        refetchDp();
    };

    const handleSaveOrbitName = async () => {
        if (!navigator.onLine) {
            showStatus("Couldn't Save. Make sure you are connected to the Internet");
            return;
        }
        
        const newName = editedOrbitName.trim();
        if (!newName) {
            showStatus("Name cannot be empty");
            return;
        }

        // Capture user ID synchronously from the current session snapshot
        // BEFORE any awaits — avoids stale-closure race where authSession
        // could be null or outdated by the time step 3 runs.
        const userId = authSession?.user?.id;
        if (!userId) {
            showStatus("Not signed in. Please sign in and try again.");
            return;
        }

        // Optimistically exit edit mode & update UI immediately
        setIsEditingOrbitName(false);
        setAuthProfile(prev => prev ? { ...prev, name: newName } : { name: newName });
        
        // Optimistically update the local cache
        import('../utils/ownNameManager').then(m => m.setCachedOwnName(newName));

        setIsSavingOrbitName(true);
        try {
            // Guard: reject expired or missing session before any DB call
            const session = await CustomAuth.getValidSession();
            if (!session || CustomAuth.isExpired()) {
                showStatus("Session expired. Please sign in again.");
                return;
            }
            const db = supabaseWithJwt(session.access_token);

            const { error: profileError } = await db
                .from('users')
                .upsert({ 
                    id: userId, 
                    name: newName,
                    email: authSession.user.email // Ensure email is saved in database
                }, { onConflict: 'id' });
            
            if (profileError) {
                console.error('[Orbit Users Table Update Error]:', profileError.message);
                showStatus("Couldn't save changes. Please try again.");
                return;
            }

            showStatus("Profile name updated!");
        } finally {
            setIsSavingOrbitName(false);
        }
    };



    async function handleGoogleLogin() {
        setAuthStatus('connecting');
        const { data, error } = await CustomAuth.signInWithGoogle();
        if (error) { setAuthStatus('idle'); return; }
    }

    function handleCancel() {
        window.electron.stopAuthServer();
        setAuthStatus('idle');
        // best-effort: can't programmatically close a system browser tab from Electron
        // but reset the state so the user can try again
    }

    useEffect(() => {
        if (!window.electron?.onAuthCallback) return;

        window.electron.onAuthCallback(async (queryString) => {
            console.log('[Settings] Received auth callback URL parameters.');
            setAuthStatus('fetching');

            const params = new URLSearchParams(queryString);
            const accessToken = params.get('access_token');
            const refreshToken = params.get('refresh_token');
            const code = params.get('code');
            const error = params.get('error');

            if (error) {
                console.error("OAuth error:", error);
                setAuthStatus('idle');
                showStatus("Login cancelled or failed.");
                return;
            }

            try {
                let newSession = null;
                if (accessToken && refreshToken) {
                    const { data } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
                    newSession = data?.session;
                } else if (code) {
                    const { data } = await supabase.auth.exchangeCodeForSession(code);
                    newSession = data?.session;
                }
                
                if (newSession) {
                    // Tokens are already in the vault from loginWithGoogle().
                    // App.jsx global onAuthStateChange will handle the conflict check.
                }
                // Removed explicit setAuthStatus('done') here. 
                // App.jsx will automatically detect authSession, set 'fetching', load the profile, and then set 'done'.
            } catch (err) {
                console.error("Error setting session:", err);
                setAuthStatus('idle');
                showStatus("Login failed. Please try again.");
            }
        });

        return () => {
            if (window.electron?.removeAllListeners) {
                window.electron.removeAllListeners('auth-callback');
            }
        };
    }, []);

    useEffect(() => {
        setTheme(themeConfig);
    }, [themeConfig]);

    useEffect(() => {
        setAiTheme(aiThemeConfig);
    }, [aiThemeConfig]);

    useEffect(() => {
        if (needsReload && autoScrollTheme && reloadBtnRef.current) {
            // Check if it's already in view to avoid jarring jumps if they are just quickly clicking colors
            const rect = reloadBtnRef.current.getBoundingClientRect();
            const isInView = (rect.top >= 0 && rect.bottom <= window.innerHeight);
            if (!isInView) {
                reloadBtnRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }
    }, [needsReload, autoScrollTheme]);

    const [navbarMode, setNavbarModeState] = useState(getNavbarMode);
    const [appliedNavbarString] = useState(() => getNavbarMode());
    const [autoScrollNav, setAutoScrollNav] = useState(() => getNavAutoScroll());
    const navReloadBtnRef = useRef(null);

    const hasNavChange = navbarMode !== appliedNavbarString;

    useEffect(() => {
        setNavbarMode(navbarMode);
    }, [navbarMode]);

    useEffect(() => {
        if (hasNavChange && autoScrollNav && navReloadBtnRef.current) {
            const rect = navReloadBtnRef.current.getBoundingClientRect();
            const isInView = (rect.top >= 0 && rect.bottom <= window.innerHeight);
            if (!isInView) {
                navReloadBtnRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        }
    }, [hasNavChange, autoScrollNav]);

    const [streakSettings, setStreakSettingsState] = useState(getStreakSettings);
    const [hydration, setHydrationState] = useState(() => getHydrationSettings());
    const [blockingModeState, setBlockingModeState] = useState(() => getBlockingMode());

    const [modelChangeAction, setModelChangeAction] = useState(() => getModelChangeAction());
    const [probeModels, setProbeModels] = useState(true);
    const [showProbeInfo, setShowProbeInfo] = useState(false);

    // ─ Orbit AI — multi-provider state (one key per provider simultaneously) ───────────
    const [aiProviderList, setAiProviderList] = useState([]);
    // Per-provider key status map
    const [providerHasKey, setProviderHasKey]     = useState({});
    const [providerMasked, setProviderMasked]     = useState({});
    const [providerStatuses, setProviderStatuses]         = useState({}); // 'idle'|'checking'|'connected'|'invalid_key'|'rate_limited'|'no_credits'|'provider_down'|'unreachable'
    const [providerStatusMsgs, setProviderStatusMsgs]     = useState({});
    const [providerInputs, setProviderInputs]     = useState({}); // raw key input per provider
    const [providerShowKey, setProviderShowKey]   = useState({});
    const [expandedProvider, setExpandedProvider] = useState(null); // which card is open
    const [validatingProvider, setValidatingProvider] = useState(null);
    const [customModels, setCustomModelsState] = useState(() => getCustomModels());
    const [showModelManager, setShowModelManager] = useState(null); // provider id when open

    const [availableModelsList, setAvailableModelsList] = useState([]);
    const [customModelPriority, setCustomModelPriorityState] = useState(() => getCustomModelPriority());
    const [isPriorityEditorOpen, setIsPriorityEditorOpen] = useState(false);

    // --- Publish Resource States ---
    const [imgVersion] = useState(() => Date.now());

    const prioritizedModels = useMemo(() => resolveModelPriorities(availableModelsList, customModelPriority), [availableModelsList, customModelPriority]);

    useEffect(() => {
        if (activeTab === 'ai' && window.electron) {
            window.electron.invoke('list-available-models').then(models => setAvailableModelsList(models || []));
            if (window.orbitPuter?.getStatus) {
                window.orbitPuter.getStatus().then(status => setPuterStatus(status || { isSignedIn: false, username: null })).catch(() => {});
            }
        }
    }, [activeTab]);

    // Legacy aliases — preserve cross-account detection logic that references these names
    const selectedProvider = expandedProvider || 'gemini';
    const hasExistingKey   = providerHasKey[selectedProvider] || false;
    const hasProviderKey   = hasExistingKey;
    const isEditingKey     = !!expandedProvider;
    const geminiApiKey     = providerInputs['gemini'] || '';
    const providerApiKey   = providerInputs[selectedProvider] || '';
    const providerKeyMasked = providerMasked[selectedProvider] || '';

    // Key borrow state: track which account the user is attempting to borrow from, and the password they entered
    const [borrowingFrom, setBorrowingFrom] = useState(null); // accountName string or null
    const [borrowPwd, setBorrowPwd] = useState('');
    const [borrowError, setBorrowError] = useState('');
    // Per-provider edit mode: when a connected provider chip is opened, default to view (saved) mode.
    // Only when 'Edit Key' is clicked does this become true.
    const [editingProviders, setEditingProviders] = useState({}); // { [providerId]: boolean }

    const [showProfilesInfo, setShowProfilesInfo] = useState(false);
    // Set status for one provider
    const _setStatus = (id, status, msg = '') => {
        setProviderStatuses(s => ({ ...s, [id]: status }));
        setProviderStatusMsgs(s => ({ ...s, [id]: msg }));
    };


    // Cross-account Google detection (hoisted)
    const [googleDetection, setGoogleDetection] = useState(null);

    const [resetOptions, setResetOptions] = useState({
        accountPassword: true,
        aiApiKeys: true,
        chatsWithAi: true,
        googleAccount: false,
        notebooks: true,
        musicTracks: true,
        analyticsAndRefill: true,
        plannerData: true,
        syllabusAndSessions: true,
        gameConfig: true,
        libraryPDFs: true
    });
    const [showResetConfig, setShowResetConfig] = useState(false);
    const [resetConfigPos, setResetConfigPos] = useState('top');
    const resetConfigRef = useRef(null);

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (resetConfigRef.current && !resetConfigRef.current.contains(event.target)) {
                setShowResetConfig(false);
            }
        };
        if (showResetConfig) document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [showResetConfig]);

    useEffect(() => {
        window.electron?.invoke('get-reset-preferences').then(prefs => {
            if (prefs && Object.keys(prefs).length > 0) {
                setResetOptions(prev => ({ ...prev, ...prefs }));
            }
        }).catch(console.error);
    }, []);

    // Load ALL providers and their key statuses on mount
    useEffect(() => {
        if (window.electron) {
            window.electron.invoke('get-gemini-probe-setting').then(val => {
                if (val !== undefined && val !== null) setProbeModels(val);
            }).catch(() => {});
        }

        if (!window.electron?.aiProvider) return;
        window.electron.aiProvider.list().then(async (list) => {
            if (!list?.length) return;
            setAiProviderList(list);
            // Check each provider's key status in parallel
            await Promise.allSettled(list.map(async (p) => {
                const result = await window.electron.aiProvider.hasKey(p.id).catch(() => ({ hasKey: false }));
                if (result?.hasKey) {
                    setProviderHasKey(s => ({ ...s, [p.id]: true }));
                    const keyRes = await window.electron.aiProvider.getKey(p.id).catch(() => null);
                    const masked = keyRes?.key || null;
                    if (masked) setProviderMasked(s => ({ ...s, [p.id]: masked }));
                    _setStatus(p.id, 'connected', `${p.name} key configured`);
                }
            }));
        });
        // Load cross-account Google detection
        window.electron.invoke('detect-google-accounts').then(list => {
            if (list?.length) setGoogleDetection(list);
        }).catch(() => {});
    }, []);

    // Toggle a provider card open/closed
    const handleToggleProvider = (providerId) => {
        setExpandedProvider(prev => prev === providerId ? null : providerId);
        setProviderShowKey(s => ({ ...s, [providerId]: false }));
    };

    // Validate key + auto-save on success
    const handleValidateKey = async (providerId) => {
        const key = (providerInputs[providerId] || '').trim();
        if (!key) return;
        if (!window.electron?.aiProvider) return;
        setValidatingProvider(providerId);
        _setStatus(providerId, 'checking', 'Checking key…');
        const result = await window.electron.aiProvider.validate(providerId, key).catch(() => ({
            valid: false, status: 'unreachable', friendly: 'Validation failed — check your connection.'
        }));
        setValidatingProvider(null);
        _setStatus(providerId, result.status, result.friendly);
        if (result.valid) {
            // Auto-save when key is confirmed valid
            const saveRes = await window.electron.aiProvider.setKey(providerId, key).catch(() => null);
            if (saveRes?.success) {
                setProviderHasKey(s => ({ ...s, [providerId]: true }));
                setProviderMasked(s => ({ ...s, [providerId]: `${key.slice(0, 8)}••••••••${key.slice(-4)}` }));
                setProviderInputs(s => ({ ...s, [providerId]: '' }));
                setExpandedProvider(null);
                showStatus(`✅ ${aiProviderList.find(p => p.id === providerId)?.name || providerId} key saved!`);
            }
        }
    };

    // Remove a provider's key
    const handleRemoveProviderKey = async (providerId) => {
        if (!window.electron?.aiProvider) return;
        await window.electron.aiProvider.deleteKey(providerId);
        setProviderHasKey(s => ({ ...s, [providerId]: false }));
        setProviderMasked(s => ({ ...s, [providerId]: '' }));
        setProviderInputs(s => ({ ...s, [providerId]: '' }));
        setEditingProviders(s => ({ ...s, [providerId]: false }));
        _setStatus(providerId, 'idle', '');
        setExpandedProvider(null);
        showStatus('API key removed');
    };

    // Legacy: handleSaveProviderKey (called from cross-account borrow flow)
    const handleSaveProviderKey = () => handleValidateKey(selectedProvider);

    // Status message state
    const [, setStatusMsg] = useState('');
    const showStatus = (msg) => {
        setStatusMsg(msg);
        setTimeout(() => setStatusMsg(''), 3000);
    };

    const [accounts, setAccounts] = useState(getAccountList);
    const [currentAccountName, setCurrentAccountName] = useState(getCurrentAccount);

    // Navigation injection from FloatingProfileIcon
    const { settingsNavigation, setSettingsNavigation } = useUIStore();
    const [expandedAccount, setExpandedAccount] = useState(null);

    useEffect(() => {
        if (settingsNavigation) {
            const { tab, expandAccount, activeThemeTab: targetAiThemeTab } = settingsNavigation;
            if (tab) setActiveTab(tab);
            if (expandAccount) setExpandedAccount(expandAccount);
            if (targetAiThemeTab) setActiveThemeTab(targetAiThemeTab);

            // Clear navigation after applying to prevent re-expansion on manual navigation
            setSettingsNavigation(null);
        }
    }, [settingsNavigation, setSettingsNavigation]);

    const [newAccountName, setNewAccountName] = useState('');
    const [isCreatingAccount, setIsCreatingAccount] = useState(false);
    const [showResetConfirm, setShowResetConfirm] = useState(false);
    const [saveStatus, setSaveStatus] = useState(null);
    const [accountToDelete, setAccountToDelete] = useState(null);
    const [deleteNoAsk, setDeleteNoAsk] = useState(false);
    const [editingAccountName, setEditingAccountName] = useState(null);
    const [editedAccountName, setEditedAccountName] = useState('');
    const [resetConfirmText, setResetConfirmText] = useState('');
    const [isResetting, setIsResetting] = useState(false);
    const resetInputRef = useRef(null);

    // Password gate state
    const [pwdModal, setPwdModal] = useState(null); // { purpose, accountName, onVerify, label }
    const [pwdInput, setPwdInput] = useState('');
    const [pwdError, setPwdError] = useState('');
    const [pwdLoading, setPwdLoading] = useState(false);

    // Password management (per-account)
    const [showPwdMgmt, setShowPwdMgmt] = useState(null); // accountName
    const [newPwdInput, setNewPwdInput] = useState('');
    const [curPwdInput, setCurPwdInput] = useState('');
    const [confirmPwdInput, setConfirmPwdInput] = useState('');
    const [pwdMgmtError, setPwdMgmtError] = useState('');
    const [pwdMgmtTab, setPwdMgmtTab] = useState('set'); // 'set' | 'remove'

    // Cross-account API key detection
    const [keyDetection, setKeyDetection] = useState(null); // [{ accountName, sameKey }]

    const [showCropper, setShowCropper] = useState(false);
    const [accountImages, setAccountImages] = useState({});
    const [accountPasswords, setAccountPasswords] = useState({});

    // Load images and lock status for all accounts
    useEffect(() => {
        const loadAccountData = async () => {
            if (!window.electron) return;
            const images = {};
            const pwds = {};
            for (const acc of accounts) {
                const pic = await window.electron.invoke('get-profile-picture', acc);
                if (pic) images[acc] = pic;
                const hasPwd = await window.electron.invoke('account-has-password', { accountName: acc });
                pwds[acc] = hasPwd;
            }
            setAccountImages(images);
            setAccountPasswords(pwds);
        };
        if (accounts.length > 0) loadAccountData();
    }, [accounts]);

    const handleSaveProfilePic = async (base64) => {
        if (!window.electron) return;
        const result = await window.electron.invoke('save-profile-picture', {
            accountName: currentAccountName,
            base64Data: base64
        });
        if (result.success) {
            setAccountImages(prev => ({ ...prev, [currentAccountName]: base64 }));
            showStatus('Profile picture updated');
        }
    };

    // Global Store for Cache (Persistence across tabs)
    const { cacheSize, isClearingCache, cacheStatus, fetchCacheSize, triggerClearCache } = useUIStore();

    useEffect(() => {
        let interval;
        if (activeTab === 'data') {
            fetchCacheSize();
            interval = setInterval(fetchCacheSize, 20000);
        }
        if (activeTab === 'ai' && window.electron && expandedProvider) {
            // Pass the currently selected provider so only accounts with a key for THAT provider appear
            window.electron.invoke('detect-api-key-accounts', { currentKey: '', provider: expandedProvider }).then(result => {
                if (result?.length) setKeyDetection(result);
                else setKeyDetection(null);
            }).catch(() => {});
        } else if (activeTab === 'ai' && !expandedProvider) {
            setKeyDetection(null);
        }
        return () => clearInterval(interval);
    }, [activeTab, fetchCacheSize, expandedProvider]);

    const handleClearCache = async () => {
        triggerClearCache();
    };

    const loadAllData = () => {

        const storedProfile = getUserProfile();
        if (storedProfile) {
            setUserProfile(storedProfile);
            setSavedUserProfile(storedProfile);
        }
        setThemeConfig(getTheme());
        setAccounts(getAccountList());
        setCurrentAccountName(getCurrentAccount());
    };




    const handleSaveProfile = () => {
        saveUserProfile(userProfile);
        setSavedUserProfile(userProfile);
        showStatus('Profile saved successfully!');
    };

    // Live preview of theme changes
    useEffect(() => {
        const root = document.documentElement;
        if (themeConfig.musicBarBg) {
            root.style.setProperty('--music-bar-bg', themeConfig.musicBarBg);
        }
        // We could add others here for full live preview, but focusing on user request

        return () => {
            // Revert to saved theme on unmount or cleanup
            const savedTheme = getTheme();
            root.style.setProperty('--music-bar-bg', savedTheme.musicBarBg || 'rgba(9, 9, 9, 1)');
        };
    }, [themeConfig.musicBarBg]);

    const handleCreateAccount = () => {
        let nameToCreate = newAccountName.trim();

        if (!nameToCreate) {
            // Find the highest existing 'Student x' number
            const studentNumbers = accounts
                .map(name => {
                    const match = name.match(/^Student (\d+)$/);
                    return match ? parseInt(match[1], 10) : null;
                })
                .filter(num => num !== null);

            const nextNum = studentNumbers.length > 0 ? Math.max(...studentNumbers) + 1 : 1;
            nameToCreate = `Student ${nextNum}`;
        }

        if (!accounts.includes(nameToCreate)) {
            createAccount(nameToCreate);
            setAccounts(getAccountList());
            setNewAccountName('');
            setIsCreatingAccount(false);
            showStatus(`Account "${nameToCreate}" created!`);
        } else {
            showStatus(`Account "${nameToCreate}" already exists!`);
        }
    };

    /** Show a password-gate modal; resolves to true/false. */
    const requirePassword = (accountName, label = 'Enter password to continue') =>
        new Promise(resolve => {
            setPwdInput(''); setPwdError('');
            setPwdModal({ accountName, label, onVerify: resolve });
        });

    const handleSwitchAccount = async (name) => {
        const hasPwd = await window.electron.invoke('account-has-password', { accountName: name });
        if (hasPwd) {
            const ok = await requirePassword(name, `Enter password for "${name}"`);
            if (!ok) return;
        }
        if (window.electron) {
            await window.electron.invoke('close-secondary-windows');
            await window.electron.invoke('clear-chat-context'); // clear old session from memory
        }
        switchAccount(name);
        setCurrentAccountName(name);
        loadAllData();
        showStatus(`Switched to "${name}"`);
        setTimeout(() => window.location.reload(), 500);
    };

    const handleDeleteAccount = async (name) => {
        // Password gate first (if the account being deleted has a password)
        const hasPwd = await window.electron.invoke('account-has-password', { accountName: name });
        if (hasPwd) {
            const ok = await requirePassword(name, `Enter password for "${name}" to confirm deletion`);
            if (!ok) { setAccountToDelete(null); return; }
        }
        if (accounts.length > 1) {
            if (window.electron) await window.electron.invoke('close-secondary-windows');
            await deleteAccount(name);
        }
        setAccountToDelete(null);
    };

    const handleRenameAccount = async (oldName, newName) => {
        console.log('[Settings] handleRenameAccount called:', oldName, '->', newName);
        if (!newName.trim() || newName === oldName) {
            setEditingAccountName(null);
            return;
        }

        // Password gate: if the account being renamed has a password, require it first
        const hasPwd = await window.electron.invoke('account-has-password', { accountName: oldName });
        if (hasPwd) {
            const ok = await requirePassword(oldName, `Enter password for "${oldName}" to rename it`);
            if (!ok) {
                setEditingAccountName(null);
                return;
            }
        }

        console.log('[Settings] Calling renameAccount...');
        const success = await renameAccount(oldName, newName);
        console.log('[Settings] renameAccount result:', success);
        if (!success) {
            showStatus('Rename failed (name exists?)');
        }
        // If success, app will restart
        setEditingAccountName(null);
    };



    const handleReset = async () => {
        setIsResetting(true);
        // Quick pause to allow React to paint the "Resetting..." UI before blocking everything
        await new Promise(resolve => setTimeout(resolve, 50));

        try {
            // resetAllData now handles clearing AND re-initializing with defaults
            await resetAllData(resetOptions);

            setShowResetConfirm(false);
            setResetConfirmText('');
            showStatus('Account reset to defaults! Reloading...');

            // Simply reload the page. This will:
            // 1. Clear any transient state
            // 2. Re-initialize the app (defaults to Dashboard)
            setTimeout(() => {
                window.location.reload();
            }, 1000);
        } catch (err) {
            console.error("Reset Error:", err);
            setIsResetting(false);
        }
    };

    return (
        <div className="p-6 max-w-5xl mx-auto mt-4 relative">
            

            <h1 className="text-3xl font-bold mb-8">Settings</h1>

            <div className="flex gap-6">
                {/* Sidebar */}
                <div className="w-48 flex-shrink-0">
                    <div className="bg-surface border border-zinc-800 rounded-xl overflow-hidden">
                        <button
                            onClick={() => setActiveTab('account')}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-left border-l-2 transition-all whitespace-nowrap ${activeTab === 'account' ? 'bg-primary/10 text-primary border-primary' : 'text-zinc-500 border-transparent hover:bg-zinc-800/50 hover:text-zinc-300'}`}
                        >
                            <Users size={18} className="shrink-0" />
                            Accounts
                        </button>
                        <button
                            onClick={() => setActiveTab('ai')}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-left border-l-2 transition-all whitespace-nowrap ${activeTab === 'ai' ? 'bg-primary/10 text-primary border-primary' : 'text-zinc-500 border-transparent hover:bg-zinc-800/50 hover:text-zinc-300'}`}
                        >
                            <div 
                                className="w-5 h-5 shrink-0"
                                style={{
                                    maskImage: 'url(./AI.svg)',
                                    maskRepeat: 'no-repeat',
                                    maskPosition: 'center',
                                    maskSize: 'contain',
                                    WebkitMaskImage: 'url(./AI.svg)',
                                    WebkitMaskRepeat: 'no-repeat',
                                    WebkitMaskPosition: 'center',
                                    WebkitMaskSize: 'contain',
                                    backgroundColor: 'currentColor'
                                }}
                            />
                            AI Centre
                        </button>
                        <button
                            onClick={() => setActiveTab('general')}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-left border-l-2 transition-all whitespace-nowrap ${activeTab === 'general' ? 'bg-primary/10 text-primary border-primary' : 'text-zinc-500 border-transparent hover:bg-zinc-800/50 hover:text-zinc-300'}`}
                        >
                            <SettingsIcon size={18} className="shrink-0" />
                            General
                        </button>
                        <button
                            onClick={() => setActiveTab('theme')}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-left border-l-2 transition-all whitespace-nowrap ${activeTab === 'theme' ? 'bg-primary/10 text-primary border-primary' : 'text-zinc-500 border-transparent hover:bg-zinc-800/50 hover:text-zinc-300'}`}
                        >
                            <Palette size={18} className="shrink-0" />
                            Theme
                        </button>
                        <button
                            onClick={() => setActiveTab('sharing')}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-left border-l-2 transition-all whitespace-nowrap ${activeTab === 'sharing' ? 'bg-primary/10 text-primary border-primary' : 'text-zinc-500 border-transparent hover:bg-zinc-800/50 hover:text-zinc-300'}`}
                        >
                            <div 
                                className="w-5 h-5 shrink-0"
                                style={{
                                    maskImage: 'url(./Sharing.svg)',
                                    maskRepeat: 'no-repeat',
                                    maskPosition: 'center',
                                    maskSize: 'contain',
                                    WebkitMaskImage: 'url(./Sharing.svg)',
                                    WebkitMaskRepeat: 'no-repeat',
                                    WebkitMaskPosition: 'center',
                                    WebkitMaskSize: 'contain',
                                    backgroundColor: 'currentColor'
                                }}
                            />
                            Sharing
                        </button>
                        <button
                            onClick={() => setActiveTab('data')}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-left border-l-2 transition-all whitespace-nowrap ${activeTab === 'data' ? 'bg-primary/10 text-primary border-primary' : 'text-zinc-500 border-transparent hover:bg-zinc-800/50 hover:text-zinc-300'}`}
                        >
                            <Database size={18} className="shrink-0" />
                            Data Controls
                        </button>
                        <button
                            onClick={() => setActiveTab('app')}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-left border-l-2 transition-all whitespace-nowrap ${activeTab === 'app' ? 'bg-primary/10 text-primary border-primary' : 'text-zinc-500 border-transparent hover:bg-zinc-800/50 hover:text-zinc-300'}`}
                        >
                            <DownloadCloud size={18} className="shrink-0" />
                            App
                        </button>
                        {/* DEV TOOLS - SAFELY REMOVABLE */}
                        <button
                            onClick={() => setActiveTab('devtools')}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors whitespace-nowrap ${activeTab === 'devtools' ? 'bg-orange-500/10 text-orange-400 border-l-2 border-orange-500' : 'text-zinc-500 hover:bg-zinc-800'}`}
                        >
                            <AlertTriangle size={18} className="shrink-0" />
                            Dev Tools
                        </button>
                    </div>
                </div>

                {/* Content */}
                <div className="flex-1">
                    {saveStatus && (
                        <div className="mb-4 p-3 bg-green-500/10 border border-green-500/20 text-green-400 rounded-lg flex items-center gap-2">
                            <Save size={16} />
                            {saveStatus}
                        </div>
                    )}

                    {activeTab === 'account' && (
                        <div className="space-y-6">
                            {/* Unified Accounts Section */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <div className="flex items-center justify-between mb-4">
                                    <div className="flex items-center gap-3">
                                        <h2 className="text-xl font-semibold">App Profiles</h2>
                                        <button 
                                            onClick={() => setShowProfilesInfo(!showProfilesInfo)}
                                            className="text-xs text-secondary hover:text-primary transition-colors font-medium"
                                        >
                                            {showProfilesInfo ? 'Hide details' : 'Learn more'}
                                        </button>
                                    </div>
                                    <span className="px-3 py-1 bg-primary/20 text-primary rounded-full text-sm">
                                        {getAccountCount()} profile{getAccountCount() > 1 ? 's' : ''}
                                    </span>
                                </div>

                                {showProfilesInfo && (
                                    <div className="mb-6 p-4 bg-zinc-800/20 border border-zinc-700/30 rounded-xl animate-in fade-in slide-in-from-top-1">
                                        <p className="text-sm text-zinc-400 leading-relaxed italic">
                                            App Profiles allow you to maintain completely separate environments within Orbit. Everything in the App is done under the Current Profile. Each profile has its own data, settings, AI history, and files. This is perfect for separating different subjects, projects, or users on the same device. Switching between profiles is instant and secure.
                                        </p>
                                    </div>
                                )}


                                <div className="space-y-2">
                                    {accounts.map(acc => (
                                        <div key={acc} className={`transition-all ${acc === currentAccountName ? 'bg-zinc-800 border-l-4 border-primary rounded-r-xl' : 'bg-zinc-900 rounded-xl'}`}>
                                            <div className="flex items-center justify-between p-3">
                                                <div className="flex items-center gap-3 flex-1">
                                                    <div className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center overflow-hidden border border-zinc-700">
                                                        {accountImages[acc] ? (
                                                            <img src={accountImages[acc]} alt={acc} className="w-full h-full object-cover" />
                                                        ) : (
                                                            <img src={`./Student.png?v=${imgVersion}`} alt={acc} className="w-full h-full object-cover" />
                                                        )}
                                                    </div>
                                                    {editingAccountName === acc ? (
                                                        <div className="flex items-center gap-2" onClick={e => e.stopPropagation()}>
                                                            <input
                                                                type="text"
                                                                value={editedAccountName}
                                                                onChange={e => setEditedAccountName(e.target.value)}
                                                                onKeyDown={e => {
                                                                    if (e.key === 'Enter') handleRenameAccount(acc, editedAccountName);
                                                                    if (e.key === 'Escape') setEditingAccountName(null);
                                                                }}
                                                                className="px-2 py-1 bg-black border border-zinc-600 rounded text-sm focus:outline-none focus:border-primary"
                                                                autoFocus
                                                            />
                                                            <button onClick={() => handleRenameAccount(acc, editedAccountName)} className="p-1 hover:bg-green-500/20 text-green-400 rounded"><Save size={14} /></button>
                                                            <button onClick={() => setEditingAccountName(null)} className="p-1 hover:bg-zinc-700 rounded"><X size={14} /></button>
                                                        </div>
                                                    ) : (
                                                        <div className="flex items-center gap-2">
                                                            <span className="font-medium">{acc}</span>
                                                            {accountPasswords[acc] && (
                                                                <Lock 
                                                                    size={13} 
                                                                    strokeWidth={2} 
                                                                    className="text-zinc-500 mt-0.5" 
                                                                    title="Password Protected" 
                                                                />
                                                            )}
                                                        </div>
                                                    )}
                                                    {acc === currentAccountName && (
                                                        <span className="flex items-center gap-1 text-[10px] uppercase tracking-wider font-bold text-primary px-2 py-1 bg-primary/10 border border-primary/20 rounded-full select-none">
                                                            <Check size={10} strokeWidth={3} />
                                                            current
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    {acc !== currentAccountName && !editingAccountName && (
                                                        <button onClick={() => handleSwitchAccount(acc)} className="px-3 py-1 bg-blue-500 hover:bg-blue-600 text-white rounded text-sm">Switch</button>
                                                    )}
                                                    {!editingAccountName && (
                                                        <button onClick={() => { setEditingAccountName(acc); setEditedAccountName(acc); }} className="p-1.5 hover:bg-zinc-700 rounded" title="Rename"><Edit2 size={14} /></button>
                                                    )}
                                                    {acc !== currentAccountName && !editingAccountName && (
                                                        <button onClick={() => setAccountToDelete(acc)} className="p-1.5 hover:bg-red-500/20 text-red-400 rounded" title="Delete"><Trash2 size={14} /></button>
                                                    )}
                                                    <button onClick={() => setExpandedAccount(expandedAccount === acc ? null : acc)} className="p-1.5 hover:bg-zinc-700 rounded">
                                                        {expandedAccount === acc ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Expanded account details */}
                                            {expandedAccount === acc && (
                                                <div className="px-4 pb-4 pt-2 border-t border-zinc-700/50 space-y-3">
                                                    {acc === currentAccountName ? (
                                                        <>
                                                            <div className="flex items-start gap-8">
                                                                <div className="flex-[3]">
                                                                    <label className="block text-xs font-medium mb-1 text-secondary">Student Name</label>
                                                                    <input
                                                                        type="text"
                                                                        value={userProfile.name}
                                                                        onChange={(e) => setUserProfile({ ...userProfile, name: e.target.value })}
                                                                        className="w-full px-3 h-12 bg-black border border-zinc-700/50 rounded-lg focus:outline-none focus:border-primary text-sm font-medium text-white placeholder-zinc-500"
                                                                    />
                                                                </div>

                                                                <div className="flex-1 flex flex-col items-center justify-center">
                                                                    <label className="block text-xs font-medium mb-1 text-secondary text-center">Profile Picture</label>
                                                                    <div className="flex items-center gap-4">
                                                                        <div
                                                                            onClick={() => setShowCropper(true)}
                                                                            className="w-12 h-12 rounded-full bg-zinc-800 border-2 border-dashed border-zinc-600 hover:border-primary cursor-pointer flex items-center justify-center overflow-hidden group transition-all"
                                                                        >
                                                                            {accountImages[currentAccountName] ? (
                                                                                <img src={accountImages[currentAccountName]} alt="Profile" className="w-full h-full object-cover group-hover:opacity-80 transition-opacity" />
                                                                            ) : (
                                                                                <img src={`./Student.png?v=${imgVersion}`} alt="Profile" className="w-full h-full object-cover group-hover:opacity-80 transition-opacity" />
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            </div>


                                                            <div>
                                                                <label className="block text-xs font-medium mb-1 text-secondary">Target Exam</label>
                                                                <input
                                                                    type="text"
                                                                    value={userProfile.targetExam}
                                                                    onChange={(e) => setUserProfile({ ...userProfile, targetExam: e.target.value })}
                                                                    className="w-full px-3 py-1.5 bg-black border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-sm"
                                                                />
                                                            </div>
                                                            <div>
                                                                <label className="block text-xs font-medium mb-1 text-secondary">Exam Date</label>
                                                                <input
                                                                    type="date"
                                                                    value={userProfile.examDate || ''}
                                                                    min={new Date().toISOString().split('T')[0]} // Block past dates
                                                                    onChange={(e) => setUserProfile({ ...userProfile, examDate: e.target.value })}
                                                                    className="w-full px-3 py-1.5 bg-black border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-sm"
                                                                />
                                                            </div>
                                                            {hasChanges && (
                                                                <button onClick={handleSaveProfile} className="px-4 py-1.5 bg-primary hover:bg-blue-600 text-white rounded-lg text-sm flex items-center gap-2">
                                                                    <Save size={14} /> Save Changes
                                                                </button>
                                                            )}

                                                            {/* Password management */}
                                                            <div className="mt-1 pt-3 border-t border-zinc-700/40">
                                                                <div className="flex items-center justify-between mb-2">
                                                                    <span className="text-xs font-medium text-secondary flex items-center gap-1.5"><Lock size={11} /> Password Protection</span>
                                                                    {showPwdMgmt !== acc ? (
                                                                        <button onClick={() => { setShowPwdMgmt(acc); setPwdMgmtError(''); setCurPwdInput(''); setNewPwdInput(''); setConfirmPwdInput(''); setPwdMgmtTab('set'); }}
                                                                            className="text-xs px-2 py-1 bg-zinc-700 hover:bg-zinc-600 rounded transition-colors">Manage</button>
                                                                    ) : (
                                                                        <button onClick={() => setShowPwdMgmt(null)} className="text-xs px-2 py-1 bg-zinc-700 hover:bg-zinc-600 rounded transition-colors">Close</button>
                                                                    )}
                                                                </div>
                                                                {showPwdMgmt === acc && (
                                                                    <div className="space-y-3">
                                                                        {/* Tabs */}
                                                                        <div className="flex gap-1 p-1 bg-zinc-800 rounded-lg">
                                                                            <button
                                                                                onClick={() => { setPwdMgmtTab('set'); setPwdMgmtError(''); setCurPwdInput(''); setNewPwdInput(''); setConfirmPwdInput(''); }}
                                                                                className={`flex-1 text-xs py-1.5 rounded-md transition-all font-medium ${
                                                                                    pwdMgmtTab === 'set'
                                                                                        ? 'bg-yellow-400 text-black shadow-sm'
                                                                                        : 'text-zinc-400 hover:text-zinc-200'
                                                                                }`}
                                                                            >
                                                                                {accountPasswords[acc] ? 'Change Password' : 'Set Password'}
                                                                            </button>
                                                                            <button
                                                                                onClick={() => { setPwdMgmtTab('remove'); setPwdMgmtError(''); setCurPwdInput(''); setNewPwdInput(''); setConfirmPwdInput(''); }}
                                                                                className={`flex-1 text-xs py-1.5 rounded-md transition-all font-medium ${
                                                                                    pwdMgmtTab === 'remove'
                                                                                        ? 'bg-orange-400 text-black shadow-sm'
                                                                                        : 'text-zinc-400 hover:text-zinc-200'
                                                                                }`}
                                                                            >
                                                                                Remove Password
                                                                            </button>
                                                                        </div>

                                                                        {/* Set / Change Password Tab */}
                                                                        {pwdMgmtTab === 'set' && (
                                                                            <div className="space-y-2">
                                                                                {/* Only show Current Password field if the account already has one */}
                                                                                {accountPasswords[acc] && (
                                                                                    <input type="password" value={curPwdInput} onChange={e => setCurPwdInput(e.target.value)}
                                                                                        placeholder="Current password" className="w-full px-3 py-1.5 bg-black border border-zinc-800 rounded-lg text-xs text-secondary focus:outline-none focus:border-primary/50" />
                                                                                )}
                                                                                <input type="password" value={newPwdInput} onChange={e => setNewPwdInput(e.target.value)}
                                                                                    placeholder="New password" className="w-full px-3 py-1.5 bg-black border border-zinc-800 rounded-lg text-xs text-secondary focus:outline-none focus:border-primary/50" />
                                                                                <input type="password" value={confirmPwdInput} onChange={e => setConfirmPwdInput(e.target.value)}
                                                                                    placeholder="Confirm new password" className="w-full px-3 py-1.5 bg-black border border-zinc-800 rounded-lg text-xs text-secondary focus:outline-none focus:border-primary/50" />
                                                                                {pwdMgmtError && <p className="text-red-400 text-xs">{pwdMgmtError}</p>}
                                                                                <button onClick={async () => {
                                                                                    setPwdMgmtError('');
                                                                                    if (newPwdInput !== confirmPwdInput) { setPwdMgmtError('Passwords do not match'); return; }
                                                                                    const r = await window.electron.invoke('account-set-password', { accountName: acc, newPassword: newPwdInput, currentPassword: accountPasswords[acc] ? curPwdInput : null });
                                                                                    if (r.success) {
                                                                                        showStatus('Password set!');
                                                                                        setAccountPasswords(prev => ({ ...prev, [acc]: true }));
                                                                                        setShowPwdMgmt(null);
                                                                                    } else {
                                                                                        setPwdMgmtError(r.error || 'Failed');
                                                                                    }
                                                                                }} className="w-full px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-xs font-medium">
                                                                                    {accountPasswords[acc] ? 'Change Password' : 'Set Password'}
                                                                                </button>
                                                                            </div>
                                                                        )}

                                                                        {/* Remove Password Tab */}
                                                                        {pwdMgmtTab === 'remove' && (
                                                                            <div className={`space-y-2 ${!accountPasswords[acc] ? 'opacity-50 pointer-events-none' : ''}`}>
                                                                                {!accountPasswords[acc] ? (
                                                                                    <p className="text-center text-xs text-zinc-500 py-2">Set a Password first to Remove it.</p>
                                                                                ) : (
                                                                                    <>
                                                                                        <p className="text-xs text-zinc-400">Enter your current password to remove it.</p>
                                                                                        <input type="password" value={curPwdInput} onChange={e => setCurPwdInput(e.target.value)}
                                                                                            placeholder="Current password" className="w-full px-3 py-1.5 bg-red-500/10 border border-red-500/20 rounded-lg text-xs text-red-50 focus:outline-none focus:border-red-500/50" />
                                                                                        {pwdMgmtError && <p className="text-red-400 text-xs">{pwdMgmtError}</p>}
                                                                                        <button onClick={async () => {
                                                                                            setPwdMgmtError('');
                                                                                            const r = await window.electron.invoke('account-remove-password', { accountName: acc, password: curPwdInput });
                                                                                            if (r.success) {
                                                                                                showStatus('Password removed');
                                                                                                setAccountPasswords(prev => ({ ...prev, [acc]: false }));
                                                                                                setShowPwdMgmt(null);
                                                                                            } else {
                                                                                                setPwdMgmtError(r.error || 'Failed');
                                                                                            }
                                                                                        }} className="w-full px-3 py-1.5 bg-red-600/80 hover:bg-red-600 text-white rounded text-xs font-medium">
                                                                                            Remove Password
                                                                                        </button>
                                                                                    </>
                                                                                )}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>

                                                        </>
                                                    ) : (
                                                        <div className="text-sm text-secondary">
                                                            <p>Switch to this account to view and edit details.</p>
                                                        </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>

                                {/* Create new account interactive */}
                                <div className="mt-4 pt-4 border-t border-zinc-700 flex flex-col items-center">
                                    {!isCreatingAccount ? (
                                        <button
                                            onClick={() => setIsCreatingAccount(true)}
                                            className="px-6 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded-lg flex items-center justify-center gap-2 text-sm transition-colors"
                                        >
                                            <Plus size={16} /> Create a New Profile
                                        </button>
                                    ) : (
                                        <div className="flex gap-2 items-center animate-in fade-in slide-in-from-top-1 w-full max-w-sm">
                                            <input
                                                type="text"
                                                value={newAccountName}
                                                onChange={(e) => setNewAccountName(e.target.value)}
                                                placeholder="Enter profile name..."
                                                className="flex-1 px-3 py-2 bg-black border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-sm"
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') handleCreateAccount();
                                                    if (e.key === 'Escape') setIsCreatingAccount(false);
                                                }}
                                                autoFocus
                                            />
                                            <button
                                                onClick={handleCreateAccount}
                                                className="p-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors"
                                                title="Create"
                                            >
                                                <Check size={18} />
                                            </button>
                                            <button
                                                onClick={() => { setIsCreatingAccount(false); setNewAccountName(''); }}
                                                className="p-2 bg-zinc-700 hover:bg-zinc-600 text-white rounded-lg transition-colors"
                                                title="Cancel"
                                            >
                                                <X size={18} />
                                            </button>
                                        </div>
                                    )}
                                    <p className="text-xs text-secondary mt-2 text-center">Each Profile has its Separate Configuration and Data</p>
                                </div>
                            </div>
 
                            {/* Orbit Account Section */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <h2 className="text-xl font-semibold mb-2 text-white">Orbit Account</h2>
                                {authSession ? (
                                    <div className="flex items-center justify-between mt-2 p-4 bg-black/40 border border-zinc-700/50 rounded-xl">
                                        <div className="flex items-center gap-4">
                                            <div className="flex flex-col items-center justify-center">
                                                {/* DP circle — clickable to open editor */}
                                                <div
                                                    className="relative w-12 h-12 mb-2 rounded-full overflow-hidden border-2 border-zinc-600 bg-zinc-800 flex items-center justify-center cursor-pointer group"
                                                    onClick={() => authSession && setIsDpEditorOpen(true)}
                                                    title="Change profile picture"
                                                >
                                                    {dpLoading ? (
                                                        <span className="spinner" />
                                                    ) : dpType === 'image' ? (
                                                        <img
                                                            src={dpSrc}
                                                            alt="Profile picture"
                                                            className="w-full h-full object-cover"
                                                        />
                                                    ) : (
                                                        <div
                                                            dangerouslySetInnerHTML={{ __html: dpSvg }}
                                                            className="w-full h-full flex items-center justify-center [&>svg]:w-full [&>svg]:h-full [&>svg]:block pointer-events-none"
                                                        />
                                                    )}
                                                    {/* Hover overlay — Turso-style diagonal scan sweep */}
                                                    <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity rounded-full pointer-events-none overflow-hidden">
                                                        <div 
                                                            className="absolute top-0 left-0 w-[200%] h-[12px] bg-gradient-to-r from-transparent via-indigo-400/90 to-transparent blur-[1px] animate-scan-line" 
                                                            style={{ transformOrigin: 'top left' }}
                                                        />
                                                    </div>
                                                </div>

                                                {/* ── DP Editor modal ─────────────────────────────────────────── */}
                                                <DpEditorPanel
                                                    isOpen={isDpEditorOpen}
                                                    onClose={() => setIsDpEditorOpen(false)}
                                                    authSession={authSession}
                                                    accountName={localAccountName}
                                                    currentDpState={{ type: dpType, src: dpSrc, svg: dpSvg }}
                                                    onDpChanged={handleDpChanged}
                                                />
                                                {isEditingOrbitName && (
                                                    <p className="text-[10px] text-zinc-400 text-center leading-tight animate-in fade-in zoom-in duration-200">
                                                        Click picture<br />to change it
                                                    </p>
                                                )}
                                            </div>
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    {isEditingOrbitName ? (
                                                        <div className="flex items-center gap-2">
                                                            <input
                                                                type="text"
                                                                value={editedOrbitName}
                                                                onChange={(e) => setEditedOrbitName(e.target.value)}
                                                                className="bg-black border border-zinc-600 text-white px-3 py-1.5 rounded-lg text-sm w-48 focus:outline-none focus:border-primary"
                                                                autoFocus
                                                                onKeyDown={(e) => {
                                                                    if (e.key === 'Enter') handleSaveOrbitName();
                                                                    if (e.key === 'Escape') setIsEditingOrbitName(false);
                                                                }}
                                                            />
                                                            {(editedOrbitName.trim() !== orbitAccountName) && (
                                                                <button 
                                                                    onClick={handleSaveOrbitName} 
                                                                    disabled={isSavingOrbitName} 
                                                                    className="px-4 py-1.5 bg-green-500 hover:bg-green-600 text-black font-bold rounded-lg transition-all active:scale-[0.95] text-sm"
                                                                >
                                                                    {isSavingOrbitName ? 'Saving...' : 'Save'}
                                                                </button>
                                                            )}
                                                            <button 
                                                                onClick={() => setIsEditingOrbitName(false)} 
                                                                className="text-zinc-500 hover:text-white transition-colors p-1"
                                                                title="Cancel"
                                                            >
                                                                <X size={18} />
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <>
                                                            <p className="text-white font-medium">
                                                                {authStatus !== 'done' 
                                                                    ? 'Loading...' 
                                                                    : orbitAccountName
                                                                }
                                                            </p>
                                                            {authStatus === 'done' && (
                                                                <button 
                                                                    onClick={() => {
                                                                        setEditedOrbitName(orbitAccountName);
                                                                        setIsEditingOrbitName(true);
                                                                    }} 
                                                                    className="text-zinc-500 hover:text-white transition-colors p-1"
                                                                >
                                                                    <Edit2 size={14} />
                                                                </button>
                                                            )}
                                                        </>
                                                    )}
                                                </div>
                                                {!isEditingOrbitName && (
                                                    <p className="text-zinc-400 text-sm mt-1">
                                                        {authProfile?.email || authSession.user.email}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                        <button 
                                            onClick={async () => {
                                                setAuthProfile(null);
                                                setAuthStatus('idle');
                                                // Clear local DP cache for this user+account (prevents cross-user leaks)
                                                try {
                                                    const uid = authSession?.user?.id;
                                                    if (uid) await window.orbit.dp.clear(uid, localAccountName);
                                                } catch (_) {}
                                                // Clear ghost device from Turso BEFORE signing out
                                                try { await window.electron.invoke('clear-session'); } catch (_) {}
                                                await CustomAuth.signOut();
                                                setAuthSession(null);
                                            }}
                                            className="px-4 py-2 border border-zinc-700 hover:bg-zinc-800 text-white rounded-full transition-colors text-sm font-medium"
                                        >
                                            Sign Out
                                        </button>
                                    </div>
                                ) : (
                                    <>
                                        <p className="text-zinc-400 text-sm mb-6 leading-relaxed">
                                            Make an Orbit User Account & join the community. Sign in to browse the Orbit Resource Library and share study materials privately with friends.
                                        </p>
                                        
                                        <div className="flex flex-col items-center">
                                            {authStatus === 'idle' && (
                                                <button onClick={handleGoogleLogin} className="gsi-material-button" style={{ width: '225px' }}>
                                                    <div className="gsi-material-button-state"></div>
                                                    <div className="gsi-material-button-content-wrapper">
                                                        <div className="gsi-material-button-icon">
                                                            <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" style={{ display: 'block' }}>
                                                                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
                                                                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
                                                                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
                                                                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
                                                                <path fill="none" d="M0 0h48v48H0z"></path>
                                                            </svg>
                                                        </div>
                                                        <span className="gsi-material-button-contents text-white">Continue with Google</span>
                                                        <span style={{ display: 'none' }}>Continue with Google</span>
                                                    </div>
                                                </button>
                                            )}

                                            {authStatus === 'connecting' && (
                                                <div className="flex flex-row items-center justify-center gap-3 w-full">
                                                    <button disabled className="flex justify-center items-center px-6 py-2 bg-black text-white rounded-full border border-zinc-800 transition-opacity cursor-not-allowed text-sm font-medium">
                                                        <span className="spinner"></span> Connecting...
                                                    </button>
                                                    <button onClick={handleCancel} className="px-6 py-2 bg-red-600 hover:bg-red-700 text-white rounded-full transition-colors text-sm font-medium shadow-lg shadow-red-900/20">
                                                        Cancel
                                                    </button>
                                                </div>
                                            )}

                                            {authStatus === 'fetching' && (
                                                <div className="flex flex-col items-center gap-3">
                                                    <button disabled className="flex justify-center items-center px-8 py-2 bg-black text-white rounded-full border border-zinc-800 transition-opacity cursor-not-allowed text-sm font-medium shadow-xl">
                                                        <span className="spinner"></span> Fetching Details...
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* Delete confirmation modal — with don't-show-again */}
                            {accountToDelete && (
                                <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={() => setAccountToDelete(null)}>
                                    <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-6 w-96 shadow-2xl" onClick={e => e.stopPropagation()}>
                                        <h3 className="text-lg font-semibold text-red-400 mb-2">Delete Profile?</h3>
                                        <p className="text-secondary text-sm mb-5">This permanently removes all data for <strong className="text-white">{accountToDelete}</strong> and cannot be undone.</p>
                                        <label className="flex items-center gap-2 text-sm text-zinc-400 mb-5 cursor-pointer select-none">
                                            <input type="checkbox" checked={deleteNoAsk} onChange={e => setDeleteNoAsk(e.target.checked)}
                                                className="w-3.5 h-3.5 accent-red-400" />
                                            Don't ask again
                                        </label>
                                        <div className="flex gap-3 justify-end">
                                            <button onClick={() => setAccountToDelete(null)} className="px-4 py-2 bg-zinc-700 hover:bg-zinc-600 rounded-lg text-sm">Cancel</button>
                                            <button onClick={() => handleDeleteAccount(accountToDelete)} className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg text-sm">Delete</button>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Global password gate modal */}
                            {pwdModal && (
                                <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[60]">
                                    <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-6 w-80 shadow-2xl">
                                        <div className="flex items-center gap-2 mb-4">
                                            <Lock size={16} className="text-blue-400" />
                                            <h3 className="text-base font-semibold">Password Required</h3>
                                        </div>
                                        <p className="text-zinc-400 text-sm mb-3">{pwdModal.label}</p>
                                        <input
                                            type="password" value={pwdInput}
                                            onChange={e => { setPwdInput(e.target.value); setPwdError(''); }}
                                            onKeyDown={async e => {
                                                if (e.key === 'Enter') {
                                                    setPwdLoading(true);
                                                    const ok = await window.electron.invoke('account-verify-password', { accountName: pwdModal.accountName, password: pwdInput });
                                                    setPwdLoading(false);
                                                    if (ok) { pwdModal.onVerify(true); setPwdModal(null); }
                                                    else setPwdError('Incorrect password');
                                                }
                                                if (e.key === 'Escape') { pwdModal.onVerify(false); setPwdModal(null); }
                                            }}
                                            placeholder="Enter password…"
                                            className="w-full px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-lg focus:outline-none focus:border-blue-500 text-sm mb-1"
                                            autoFocus
                                        />
                                        {pwdError && <p className="text-red-400 text-xs mb-2">{pwdError}</p>}
                                        <div className="flex gap-2 justify-end mt-3">
                                            <button onClick={() => { pwdModal.onVerify(false); setPwdModal(null); }} className="px-3 py-1.5 bg-zinc-700 hover:bg-zinc-600 rounded text-sm">Cancel</button>
                                            <button disabled={pwdLoading} onClick={async () => {
                                                setPwdLoading(true);
                                                const ok = await window.electron.invoke('account-verify-password', { accountName: pwdModal.accountName, password: pwdInput });
                                                setPwdLoading(false);
                                                if (ok) { pwdModal.onVerify(true); setPwdModal(null); }
                                                else setPwdError('Incorrect password');
                                            }} className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded text-sm">
                                                {pwdLoading ? '…' : 'Confirm'}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'ai' && (
                        <div className="space-y-6">
                            {/* Mode Toggle */}
                            <div className="flex bg-zinc-800/50 p-1 rounded-xl w-fit">
                                <button 
                                    onClick={() => setAiMode('api')}
                                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${aiMode === 'api' ? 'bg-blue-600 text-white shadow' : 'text-zinc-500 hover:text-zinc-300'}`}
                                >
                                    Cloud API Models
                                </button>
                                <button 
                                    onClick={() => setAiMode('local')}
                                    className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${aiMode === 'local' ? 'bg-blue-600 text-white shadow' : 'text-zinc-500 hover:text-zinc-300'}`}
                                >
                                    Local Models
                                </button>
                            </div>

                            {aiMode === 'api' ? (
                            <>
                            {/* Orbit AI — Multi-Provider API Keys */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <div className="flex items-center justify-between mb-1">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2 bg-blue-500/10 text-blue-400 rounded-lg">
                                            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></svg>
                                        </div>
                                        <h2 className="text-xl font-semibold">AI Providers</h2>
                                    </div>
                                    {Object.values(providerHasKey).some(Boolean) ? (
                                        <div className="flex items-center gap-1.5 px-2.5 py-1 bg-green-500/10 border border-green-500/20 text-green-400 rounded-full text-xs font-medium">
                                            <CheckCircle2 size={12} /> {Object.values(providerHasKey).filter(Boolean).length} provider{Object.values(providerHasKey).filter(Boolean).length !== 1 ? 's' : ''} connected
                                        </div>
                                    ) : (
                                        <div className="flex items-center gap-1.5 px-2.5 py-1 bg-zinc-800 border border-zinc-700 text-zinc-400 rounded-full text-xs font-medium">
                                            Not Configured
                                        </div>
                                    )}
                                </div>
                                <p className="text-secondary text-sm mb-4">Add keys for any providers you want to use — they're all available simultaneously in the AI chat.</p>

                                {/* Connected providers chips + Add Provider panel */}
                                {(() => {
                                    const allProviders = aiProviderList.length > 0 ? aiProviderList : [
                                        { id: 'gemini', name: 'Google AI Studio', icon: 'googleaistudio.png', keyPlaceholder: 'AIza…', keyHint: 'Get your key at aistudio.google.com/apikey', keyHintUrl: 'https://aistudio.google.com/apikey' },
                                        { id: 'groq', name: 'Groq', icon: 'groq.png', keyPlaceholder: 'gsk_…', keyHint: 'Get your key at console.groq.com', keyHintUrl: 'https://console.groq.com/keys' },
                                        { id: 'mistral', name: 'Mistral AI', icon: 'mistralai.png', keyPlaceholder: 'your-key', keyHint: 'Get your key at console.mistral.ai', keyHintUrl: 'https://console.mistral.ai/api-keys/' },
                                        { id: 'openrouter', name: 'OpenRouter', icon: 'openrouter.png', keyPlaceholder: 'sk-or-v1-…', keyHint: 'Get your key at openrouter.ai/keys', keyHintUrl: 'https://openrouter.ai/keys' },
                                    ];
                                    const connectedProviders = allProviders.filter(p => providerHasKey[p.id]);
                                    const activeP = expandedProvider ? allProviders.find(p => p.id === expandedProvider) : null;
                                    const isValidating = activeP ? validatingProvider === activeP.id : false;
                                    const inputVal = activeP ? (providerInputs[activeP.id] || '') : '';
                                    const status = activeP ? (providerStatuses[activeP.id] || (providerHasKey[activeP.id] ? 'connected' : 'idle')) : 'idle';
                                    const statusMsg = activeP ? (providerStatusMsgs[activeP.id] || '') : '';
                                    const dot = status === 'checking' ? '🟡' : status === 'connected' ? '🟢' :
                                                (status === 'rate_limited' || status === 'provider_down') ? '🔵' :
                                                status === 'no_credits' ? '🟠' :
                                                (status !== 'idle') ? '🔴' : '⚪';
                                    return (
                                        <div className="space-y-4">
                                            {/* All providers chips */}
                                            <div className="flex flex-wrap justify-center gap-2">
                                                {allProviders.map(p => {
                                                    const isConnected = providerHasKey[p.id];
                                                    const isExpanded = expandedProvider === p.id;
                                                    return (
                                                        <button key={p.id}
                                                            onClick={() => handleToggleProvider(p.id)}
                                                            className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                                                                isExpanded
                                                                    ? 'bg-blue-600/15 border-blue-500 text-blue-300 shadow-lg shadow-blue-500/10'
                                                                    : isConnected
                                                                        ? 'bg-green-500/5 border-green-500/40 text-green-400 hover:bg-green-500/10 hover:border-green-500/60'
                                                                        : 'bg-zinc-900 border-zinc-700 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 hover:border-zinc-600'
                                                            }`}
                                                        >
                                                            {p.icon && <img src={`/${p.icon}`} alt="" className={`w-5 h-5 object-contain rounded-md shadow-sm ${!isConnected && !isExpanded ? 'opacity-90' : ''}`} />}
                                                            <span>{p.name}</span>
                                                            {isConnected && !isExpanded && <Edit2 size={11} className="ml-1 opacity-60" />}
                                                        </button>
                                                    );
                                                })}
                                            </div>

                                            {/* Provider configuration panel */}
                                            {expandedProvider && activeP && (
                                                <div className="rounded-xl border border-blue-600/30 bg-zinc-900/60 p-4 space-y-4 shadow-lg">
                                                    {/* Panel header */}
                                                    <div className="flex items-center justify-between">
                                                        <div className="flex items-center gap-2">
                                                            {activeP.icon && <img src={`/${activeP.icon}`} alt="" className="w-5 h-5 object-contain rounded-md shadow-sm" />}
                                                            <h3 className="text-white font-medium text-sm">{activeP.name}</h3>
                                                            {providerHasKey[expandedProvider] && !editingProviders[expandedProvider] && (
                                                                <span className="flex items-center gap-1 bg-green-500/10 text-green-400 text-[10px] uppercase font-bold px-1.5 py-0.5 rounded border border-green-500/20">
                                                                    <CheckCircle2 size={10} /> Connected
                                                                </span>
                                                            )}
                                                        </div>
                                                        <button onClick={() => { setExpandedProvider(null); setEditingProviders(s => ({ ...s, [expandedProvider]: false })); }} className="p-1 hover:bg-zinc-700 rounded-lg text-zinc-500 hover:text-zinc-300 transition-colors">
                                                            <X size={16} />
                                                        </button>
                                                    </div>

                                                    {/* SAVED STATE: show green card when key exists and not actively editing */}
                                                     {providerHasKey[expandedProvider] && !editingProviders[expandedProvider] ? (
                                                        <div className="space-y-3">
                                                         <div className="flex items-center justify-between p-4 bg-zinc-900 border border-zinc-800 rounded-xl hover:bg-zinc-800/80 transition-all">
                                                             <div className="flex items-center gap-4">
                                                                 <div className="p-2.5 bg-green-500/10 text-green-400 rounded-lg">
                                                                     <Key size={18} />
                                                                 </div>
                                                                 <div>
                                                                     <h4 className="text-white font-medium text-sm mb-0.5">API Key Configured</h4>
                                                                     <div className="flex items-center gap-2">
                                                                         <p className="text-zinc-400 text-xs font-mono tracking-wider">
                                                                             {providerMasked[expandedProvider] || `${activeP.name} key is set`}
                                                                         </p>
                                                                         <span className="text-[9px] font-bold uppercase tracking-wider text-green-400 bg-green-500/10 px-1.5 py-0.5 rounded-full border border-green-500/20">Active</span>
                                                                     </div>
                                                                 </div>
                                                             </div>
                                                             <div className="flex gap-2">
                                                                 {expandedProvider === 'openrouter' && (
                                                                     <button
                                                                         onClick={() => setShowModelManager(s => s === expandedProvider ? null : expandedProvider)}
                                                                         className={`px-4 py-2 rounded-lg transition-colors border text-xs font-medium ${showModelManager === expandedProvider ? 'bg-blue-600 text-white border-blue-500' : 'hover:bg-zinc-700 text-blue-400 border-zinc-700'}`}
                                                                     >
                                                                         {showModelManager === expandedProvider ? 'Close Models ▲' : `Manage Models (${customModels[expandedProvider]?.length || 0}/40) ▼`}
                                                                     </button>
                                                                 )}
                                                                 <button
                                                                     onClick={async () => {
                                                                         const res = await window.electron?.aiProvider?.getRawKey?.(expandedProvider).catch(() => null);
                                                                         if (res?.key) {
                                                                             setProviderInputs(s => ({ ...s, [expandedProvider]: res.key }));
                                                                         }
                                                                         setEditingProviders(s => ({ ...s, [expandedProvider]: true }));
                                                                     }}
                                                                     className="px-4 py-2 hover:bg-zinc-700 text-zinc-300 rounded-lg transition-colors border border-zinc-700 text-xs font-medium"
                                                                 >
                                                                     Edit Key
                                                                 </button>
                                                             </div>
                                                         </div>

                                                         {/* INLINE MODEL MANAGER PANEL */}
                                                         {showModelManager === expandedProvider && expandedProvider === 'openrouter' && (
                                                             <InlineModelManager
                                                                 provider={expandedProvider}
                                                                 apiKey={providerInputs[expandedProvider] || ''}
                                                                 savedModels={customModels[expandedProvider] || []}
                                                                 onSave={(newModels) => {
                                                                     const updated = { ...customModels, [expandedProvider]: newModels };
                                                                     setCustomModelsState(updated);
                                                                     setCustomModels(updated);
                                                                 }}
                                                             />
                                                         )}
                                                        </div>
                                                     ) : (
                                                        /* EDIT / INPUT STATE */
                                                        <div className="space-y-3">
                                                            {/* Key hint link */}
                                                            {activeP?.keyHintUrl && (
                                                                <p className="text-xs text-zinc-500">
                                                                    <a
                                                                        href={activeP.keyHintUrl}
                                                                        onClick={(e) => { e.preventDefault(); window.electron?.openExternal?.(activeP.keyHintUrl); }}
                                                                        className="text-blue-400 hover:underline flex items-center gap-1 w-fit"
                                                                    >
                                                                        {activeP.keyHint || activeP.keyHintUrl}
                                                                    </a>
                                                                </p>
                                                            )}

                                                            {/* Key input row */}
                                                            <div className="flex flex-col sm:flex-row gap-2">
                                                                <div className="relative flex-1">
                                                                    <Key className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" size={15} />
                                                                    <input
                                                                        type={providerShowKey[expandedProvider] ? 'text' : 'password'}
                                                                        value={inputVal}
                                                                        onChange={e => setProviderInputs(s => ({ ...s, [expandedProvider]: e.target.value }))}
                                                                        placeholder={activeP?.keyPlaceholder || 'Paste your API key here'}
                                                                        className="w-full pl-9 pr-9 py-2.5 bg-black border border-zinc-700 rounded-xl focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-xs font-mono shadow-inner transition-all placeholder:text-zinc-600"
                                                                        onKeyDown={e => e.key === 'Enter' && handleValidateKey(expandedProvider)}
                                                                        autoFocus
                                                                    />
                                                                    <button onClick={() => setProviderShowKey(s => ({ ...s, [expandedProvider]: !s[expandedProvider] }))} className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-zinc-500 hover:text-zinc-300">
                                                                        {providerShowKey[expandedProvider] ? <EyeOff size={14} /> : <Eye size={14} />}
                                                                    </button>
                                                                </div>
                                                                <div className="flex gap-2 flex-shrink-0">
                                                                    {providerHasKey[expandedProvider] && (
                                                                        <>
                                                                            <button onClick={() => handleRemoveProviderKey(expandedProvider)} className="px-3 py-2 rounded-xl text-xs font-medium bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 flex items-center gap-1">
                                                                                <Trash2 size={13} /> Remove
                                                                            </button>
                                                                            <button onClick={() => setEditingProviders(s => ({ ...s, [expandedProvider]: false }))} className="px-3 py-2 rounded-xl text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-700">
                                                                                Cancel
                                                                            </button>
                                                                        </>
                                                                    )}
                                                                    <button
                                                                        onClick={() => handleValidateKey(expandedProvider)}
                                                                        disabled={!inputVal.trim() || isValidating}
                                                                        className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all shadow-md ${
                                                                            inputVal.trim() ? 'bg-blue-600 hover:bg-blue-500 text-white border border-blue-500 shadow-blue-900/20' : 'bg-zinc-800 text-zinc-500 border border-zinc-700 cursor-not-allowed'
                                                                        }`}
                                                                    >
                                                                        {isValidating ? <>Checking…</> : 'Validate & Save'}
                                                                    </button>
                                                                </div>
                                                            </div>

                                                            {/* Validation Status */}
                                                            {status && status !== 'idle' && (
                                                                <div className={`flex items-center gap-2 text-xs rounded-lg px-3 py-2 border ${
                                                                    status === 'checking'    ? 'bg-zinc-900 border-zinc-700 text-zinc-400' :
                                                                    status === 'connected'   ? 'bg-green-900/20 border-green-700/30 text-green-400' :
                                                                    (status === 'rate_limited' || status === 'provider_down') ? 'bg-blue-900/20 border-blue-700/30 text-blue-400' :
                                                                    'bg-red-900/20 border-red-700/30 text-red-400'
                                                                }`}>
                                                                    <span>{dot}</span>
                                                                    <span>{statusMsg || (status === 'connected' ? `${activeP?.name} key is configured.` : '')}</span>
                                                                </div>
                                                            )}

                                                        {/* Cross-account key borrowing */}
                                                        {keyDetection && keyDetection.length > 0 && (
                                                            <div className="flex flex-col items-center pt-1 gap-2">
                                                                <p className="text-xs text-zinc-400 uppercase tracking-wider font-medium text-center">Use Key from another Account:</p>
                                                                <div className="flex flex-wrap justify-center gap-2">
                                                                    {keyDetection.map(d => {
                                                                        const isThisOne = borrowingFrom === d.accountName;
                                                                        return (
                                                                            <div key={d.accountName} className="flex flex-col items-center gap-1.5">
                                                                                <button
                                                                                    onClick={() => {
                                                                                        if (isThisOne) {
                                                                                            setBorrowingFrom(null);
                                                                                            setBorrowPwd('');
                                                                                            setBorrowError('');
                                                                                        } else {
                                                                                            setBorrowingFrom(d.accountName);
                                                                                            setBorrowPwd('');
                                                                                            setBorrowError('');
                                                                                            // If no password needed, immediately apply
                                                                                            if (!d.hasPassword) {
                                                                                                (async () => {
                                                                                                    const res = await window.electron.invoke('get-provider-key-for-account', { accountName: d.accountName, provider: expandedProvider, password: '' });
                                                                                                    if (res?.success) {
                                                                                                        const bk = res.key;
                                                                                                        const sv = await window.electron.aiProvider.setKey(expandedProvider, bk);
                                                                                                        if (sv?.success) {
                                                                                                            setProviderHasKey(s => ({ ...s, [expandedProvider]: true }));
                                                                                                            setProviderMasked(s => ({ ...s, [expandedProvider]: `${bk.slice(0,8)}••••••••${bk.slice(-4)}` }));
                                                                                                            _setStatus(expandedProvider, 'connected', '');
                                                                                                            setExpandedProvider(null);
                                                                                                            setBorrowingFrom(null);
                                                                                                            setKeyDetection(null);
                                                                                                            showStatus(`Key from "${d.accountName}" applied!`);
                                                                                                        }
                                                                                                    } else {
                                                                                                        setBorrowError('Failed to retrieve key.'); 
                                                                                                        setBorrowingFrom(null);
                                                                                                    }
                                                                                                })();
                                                                                            }
                                                                                        }
                                                                                    }}
                                                                                    className={`px-3 py-1.5 rounded-full text-xs font-medium border flex items-center gap-1.5 transition-all ${
                                                                                        isThisOne
                                                                                            ? 'bg-blue-600/20 border-blue-500/50 text-blue-300'
                                                                                            : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200'
                                                                                    }`}
                                                                                >
                                                                                    {d.accountName}
                                                                                    {d.hasPassword && <Lock size={11} className="text-zinc-500" />}
                                                                                    {d.sameKey && <span className="text-[9px] uppercase text-zinc-500 font-bold">(Same)</span>}
                                                                                </button>
                                                                                {/* Inline password prompt for locked accounts */}
                                                                                {isThisOne && d.hasPassword && (
                                                                                    <div className="flex gap-2 items-center">
                                                                                        <input
                                                                                            autoFocus
                                                                                            type="password"
                                                                                            value={borrowPwd}
                                                                                            onChange={e => { setBorrowPwd(e.target.value); setBorrowError(''); }}
                                                                                            placeholder="Enter account password"
                                                                                            className="px-3 py-1.5 bg-black border border-zinc-700 rounded-lg text-xs text-white focus:outline-none focus:border-blue-500 w-44"
                                                                                            onKeyDown={async e => {
                                                                                                if (e.key === 'Enter') {
                                                                                                    const res = await window.electron.invoke('get-provider-key-for-account', { accountName: d.accountName, provider: expandedProvider, password: borrowPwd });
                                                                                                    if (res?.success) {
                                                                                                        const bk = res.key;
                                                                                                        const sv = await window.electron.aiProvider.setKey(expandedProvider, bk);
                                                                                                        if (sv?.success) {
                                                                                                            setProviderHasKey(s => ({ ...s, [expandedProvider]: true }));
                                                                                                            setProviderMasked(s => ({ ...s, [expandedProvider]: `${bk.slice(0,8)}••••••••${bk.slice(-4)}` }));
                                                                                                            _setStatus(expandedProvider, 'connected', '');
                                                                                                            setExpandedProvider(null);
                                                                                                            setBorrowingFrom(null);
                                                                                                            setKeyDetection(null);
                                                                                                            showStatus(`Key from "${d.accountName}" applied!`);
                                                                                                        }
                                                                                                    } else { setBorrowError(res?.error === 'Incorrect password' ? 'Wrong password.' : 'Failed to retrieve key.'); }
                                                                                                }
                                                                                            }}
                                                                                        />
                                                                                        <button
                                                                                            onClick={async () => {
                                                                                                const res = await window.electron.invoke('get-provider-key-for-account', { accountName: d.accountName, provider: expandedProvider, password: borrowPwd });
                                                                                                if (res?.success) {
                                                                                                    const bk = res.key;
                                                                                                    const sv = await window.electron.aiProvider.setKey(expandedProvider, bk);
                                                                                                    if (sv?.success) {
                                                                                                        setProviderHasKey(s => ({ ...s, [expandedProvider]: true }));
                                                                                                        setProviderMasked(s => ({ ...s, [expandedProvider]: `${bk.slice(0,8)}••••••••${bk.slice(-4)}` }));
                                                                                                        _setStatus(expandedProvider, 'connected', '');
                                                                                                        setExpandedProvider(null);
                                                                                                        setBorrowingFrom(null);
                                                                                                        setKeyDetection(null);
                                                                                                        showStatus(`Key from "${d.accountName}" applied!`);
                                                                                                    }
                                                                                                } else { setBorrowError(res?.error === 'Incorrect password' ? 'Wrong password.' : 'Failed to retrieve key.'); }
                                                                                            }}
                                                                                            className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-500 rounded-lg text-xs text-white font-semibold"
                                                                                        >Use</button>
                                                                                    </div>
                                                                                )}
                                                                                {isThisOne && borrowError && <p className="text-xs text-red-400">{borrowError}</p>}
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            </div>
                                                        )}

                                                        <p className="text-[10px] text-zinc-600 text-center pt-2">Keys are encrypted and stored locally — never sent to Orbit servers.</p>
                                                    </div>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })()}
                            </div>{/* end Orbit AI card */}

                            {/* AI Chat Settings Section */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <div className="flex items-center gap-3 mb-6">
                                    <div className="p-2 bg-purple-500/10 text-purple-400 rounded-lg">
                                        <MessageSquare size={18} />
                                    </div>
                                    <h2 className="text-xl font-semibold">AI Chat</h2>
                                </div>
                                
                                <div className="space-y-3">
                                    <label className="block text-sm font-medium text-secondary mb-2">When an AI Model is Changed:</label>
                                    <div className="flex gap-4">
                                        <button
                                            onClick={() => {
                                                setModelChangeAction('new_chat');
                                                saveModelChangeAction('new_chat');
                                            }}
                                            className={`flex-1 p-3 rounded-xl border transition-all ${modelChangeAction === 'new_chat' ? 'border-primary bg-primary/10' : 'border-zinc-700 hover:border-zinc-600'}`}
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className={`w-4 h-4 flex items-center justify-center flex-none rounded-full border-2 ${modelChangeAction === 'new_chat' ? 'border-primary bg-primary' : 'border-zinc-500'}`}>
                                                    {modelChangeAction === 'new_chat' && <Check size={10} strokeWidth={2.5} className="text-white" />}
                                                </div>
                                                <span className="text-sm font-medium text-left">Enter a New Chat</span>
                                            </div>
                                        </button>
                                        <button
                                            onClick={() => {
                                                setModelChangeAction('keep_context');
                                                saveModelChangeAction('keep_context');
                                            }}
                                            className={`flex-1 p-3 rounded-xl border transition-all ${modelChangeAction === 'keep_context' ? 'border-primary bg-primary/10' : 'border-zinc-700 hover:border-zinc-600'}`}
                                        >
                                            <div className="flex items-center gap-3">
                                                <div className={`w-4 h-4 flex items-center justify-center flex-none rounded-full border-2 ${modelChangeAction === 'keep_context' ? 'border-primary bg-primary' : 'border-zinc-500'}`}>
                                                    {modelChangeAction === 'keep_context' && <Check size={10} strokeWidth={2.5} className="text-white" />}
                                                </div>
                                                <span className="text-sm font-medium text-left leading-tight">Stay in the Current Chat and Load all previous messages into Context</span>
                                            </div>
                                        </button>
                                    </div>
                                </div>

                                {providerHasKey['gemini'] && (
                                    <div className="space-y-3 mt-6">
                                        <div className="flex flex-col gap-1 mb-2">
                                            <div className="flex items-center gap-3">
                                                <label className="block text-sm font-medium text-secondary">Gemini Model Probing</label>
                                                <button
                                                    onClick={() => setShowProbeInfo(!showProbeInfo)}
                                                    className="text-[11px] font-medium text-blue-400 hover:text-blue-300 transition-colors pt-0.5"
                                                >
                                                    {showProbeInfo ? '(Hide Info)' : '(Show Info)'}
                                                </button>
                                            </div>
                                            {showProbeInfo && (
                                                <div className="space-y-2 mt-1">
                                                    <p className="text-xs text-zinc-400">AI Models accessed through your Google AI Studio API Key can be Probed. Probing means sending a minimal request to every available model to check which ones actually respond — those that do are added to your models list in the Chat. This ensures you only see models that are accessible to you, so you never pick one that doesn't work.</p>
                                                    <p className="text-xs text-zinc-400">Keep in mind that probing takes a little time and consumes a small number of tokens. It also runs on every app restart, so if you frequently restart Orbit and reopen the AI Chat, you'll be probed each time. However, reopening the AI Chat multiple times without restarting the app won't trigger a re-probe — the list stays cached until you restart or manually refresh it.</p>
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex gap-4">
                                            <button
                                                onClick={() => {
                                                    setProbeModels(true);
                                                    if (window.electron) window.electron.invoke('set-gemini-probe-setting', true);
                                                }}
                                                className={`flex-1 p-3 rounded-xl border transition-all ${probeModels === true ? 'border-primary bg-primary/10' : 'border-zinc-700 hover:border-zinc-600'}`}
                                            >
                                                <div className="flex items-center gap-3">
                                                    <div className={`w-4 h-4 flex items-center justify-center flex-none rounded-full border-2 ${probeModels === true ? 'border-primary bg-primary' : 'border-zinc-500'}`}>
                                                        {probeModels === true && <Check size={10} strokeWidth={2.5} className="text-white" />}
                                                    </div>
                                                    <span className="text-sm font-medium text-left">Probe Models</span>
                                                </div>
                                            </button>
                                            <button
                                                onClick={() => {
                                                    setProbeModels(false);
                                                    if (window.electron) window.electron.invoke('set-gemini-probe-setting', false);
                                                }}
                                                className={`flex-1 p-3 rounded-xl border transition-all ${probeModels === false ? 'border-primary bg-primary/10' : 'border-zinc-700 hover:border-zinc-600'}`}
                                            >
                                                <div className="flex items-center gap-3">
                                                    <div className={`w-4 h-4 flex items-center justify-center flex-none rounded-full border-2 ${probeModels === false ? 'border-primary bg-primary' : 'border-zinc-500'}`}>
                                                        {probeModels === false && <Check size={10} strokeWidth={2.5} className="text-white" />}
                                                    </div>
                                                    <span className="text-sm font-medium text-left">Don't Probe</span>
                                                </div>
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Prioritized Models List */}
                                <div className="mt-8 space-y-3 pt-6 border-t border-zinc-800/50">
                                    <div className="flex items-center justify-between mb-4">
                                        <div>
                                            <h3 className="text-sm font-semibold text-white">Available Model Priority</h3>
                                            <p className="text-xs text-zinc-400 mt-1">
                                                Models are automatically selected based on this priority list. 
                                            </p>
                                        </div>
                                        <div className="flex gap-2">
                                            {customModelPriority && customModelPriority.length > 0 && (
                                                <button
                                                    onClick={() => {
                                                        setCustomModelPriority(null);
                                                        setCustomModelPriorityState(null);
                                                    }}
                                                    className="px-3 py-1 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-lg border border-red-500/20 text-xs font-semibold transition-colors flex items-center gap-1.5"
                                                    title="Reset to default order"
                                                >
                                                    <RefreshCw size={14} />
                                                    Reset
                                                </button>
                                            )}
                                            <button
                                                onClick={() => setIsPriorityEditorOpen(true)}
                                                className="px-3 py-1 bg-primary/20 hover:bg-primary/30 text-primary rounded-lg border border-primary/20 text-xs font-semibold transition-colors flex items-center gap-1.5"
                                            >
                                                <ListOrdered size={14} />
                                                Customize Order
                                            </button>
                                            <div className="px-2.5 py-1 bg-zinc-800 rounded-lg border border-zinc-700 flex flex-col justify-center">
                                                <span className="text-xs font-medium text-zinc-300">{prioritizedModels.length} Models Ready</span>
                                            </div>
                                        </div>
                                    </div>
                                    
                                    {prioritizedModels.length > 0 ? (
                                        <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden max-h-[350px] overflow-y-auto custom-scrollbar">
                                            <table className="w-full text-left border-collapse">
                                                <thead className="bg-zinc-800/50 sticky top-0 z-10 backdrop-blur-sm shadow-sm shadow-black/20">
                                                    <tr>
                                                        <th className="py-2.5 px-4 text-xs font-semibold text-zinc-400 w-16">#</th>
                                                        <th className="py-2.5 px-4 text-xs font-semibold text-zinc-400">Model Name</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-zinc-800/50">
                                                    {prioritizedModels.map((pm, i) => (
                                                        <tr key={pm.id} className="hover:bg-zinc-800/30 transition-colors group">
                                                            <td className="py-2.5 px-4">
                                                                <div className={`w-6 h-6 rounded flex items-center justify-center text-xs font-bold transition-colors ${i === 0 ? 'bg-primary/20 text-primary shadow-sm shadow-primary/20 group-hover:bg-primary/30' : 'bg-zinc-800 text-zinc-400 group-hover:bg-zinc-700'}`}>
                                                                    {i + 1}
                                                                </div>
                                                            </td>
                                                            <td className="py-2.5 px-4 text-xs font-medium text-white">{pm.priorityName}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    ) : (
                                        <div className="p-6 bg-zinc-900/50 border border-zinc-800 rounded-xl text-center">
                                            <p className="text-sm text-zinc-500">No models currently available. Configure an AI provider above.</p>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Bring Your Own Credits (Puter) */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6 mt-6">
                                <div className="flex items-center gap-4 mb-2 relative">
                                    <h2 className="text-xl font-semibold">Free Community Models</h2>
                                    <span className="text-[10px] text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-full uppercase font-bold border border-blue-500/20">Beta</span>
                                </div>
                                <p className="text-secondary text-sm mb-6">Connect to the Puter compute network to use high-tier models like GPT-4o and Claude Sonnet completely free of charge. Your AI requests are securely routed via Puter.</p>

                                {puterStatus.isSignedIn ? (
                                    <div className="flex flex-col sm:flex-row items-center justify-between p-4 bg-zinc-900 border border-zinc-800 rounded-xl gap-4 animate-in fade-in slide-in-from-bottom-2 duration-500 ease-out">
                                        <div className="flex items-center gap-3">
                                            <div className="w-10 h-10 bg-emerald-500/10 rounded-lg flex items-center justify-center border border-emerald-500/20">
                                                <img src="/puter.png" alt="Puter" className="w-5 h-5 rounded-md object-contain" />
                                            </div>
                                            <div>
                                                <h4 className="text-white font-medium text-sm">Puter Network Connected</h4>
                                                <p className="text-emerald-400 text-xs font-medium flex items-center gap-1 mt-0.5">
                                                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />
                                                    {puterStatus.username || 'Signed in'}
                                                </p>
                                            </div>
                                        </div>
                                        <button
                                            onClick={async () => {
                                                if (window.puter?.auth?.isSignedIn()) window.puter.auth.signOut();
                                                await window.orbitPuter?.signOut?.();
                                                setPuterStatus({ isSignedIn: false, username: null });
                                            }}
                                            className="w-full sm:w-auto px-4 py-2 hover:bg-red-500/10 text-red-400 rounded-lg transition-colors border border-red-500/20 text-xs font-semibold"
                                        >
                                            Sign out of Puter
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex flex-col sm:flex-row items-center justify-between p-4 bg-zinc-900/50 border border-zinc-800 rounded-xl gap-4">
                                        <div className="flex items-center gap-3 opacity-80">
                                            <div className="w-10 h-10 bg-zinc-800 rounded-lg flex items-center justify-center border border-zinc-700">
                                                <img src="/puter.png" alt="Puter" className="w-6 h-6 rounded-md object-contain grayscale opacity-50" />
                                            </div>
                                            <div>
                                                <h4 className="text-white font-medium text-sm">Not Connected</h4>
                                                <p className="text-zinc-500 text-xs">Sign in with an active Puter account</p>
                                            </div>
                                        </div>
                                        <button
                                            disabled={puterSignInLoading}
                                            onClick={async () => {
                                                setPuterSignInLoading(true);
                                                try {
                                                    const result = await window.orbitPuter?.signIn?.();
                                                    if (result?.success) setPuterStatus({ isSignedIn: true, username: result.username });
                                                } catch(err) {
                                                    if (err?.message !== 'Sign-in cancelled by user') console.warn('[Puter]', err.message);
                                                } finally {
                                                    setPuterSignInLoading(false);
                                                }
                                            }}
                                            className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs font-semibold bg-zinc-100 hover:bg-white text-zinc-900 transition-all shadow shadow-white/5 flex items-center justify-center gap-2 group"
                                        >
                                            {puterSignInLoading ? (
                                                <><span className="w-3.5 h-3.5 border-2 border-zinc-400 border-t-zinc-900 rounded-full animate-spin" /> Signing in...</>
                                            ) : (
                                                <>
                                                    <img src="/puter.png" alt="Puter" className="w-3.5 h-3.5 rounded object-contain" />
                                                    Connect to Puter
                                                </>
                                            )}
                                        </button>
                                    </div>
                                )}
                            </div>
                            </>
                            ) : (
                                <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                    <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                                        <h2 className="text-xl font-semibold">Local AI Engine (Ollama)</h2>
                                        <OllamaGpuBadge ollamaStatus={ollamaStatus} />
                                    </div>
                                    {ollamaStatus === 'checking' ? (
                                        <div className="flex flex-col items-center justify-center p-8">
                                            <div className="w-8 h-8 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
                                            <p className="text-zinc-400">Checking AI engine...</p>
                                        </div>
                                    ) : (
                                        <ModelPicker capability={capability} installedModels={installedModels} onModelReady={refreshOllama} />
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'general' && (
                        <div className="space-y-6">
                            {/* Website Blocking Mode */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <div className="space-y-4">
                                    <label className="block text-sm font-medium text-secondary mb-3">Website Blocking Engine</label>
                                    <div className="flex gap-4">
                                        <button
                                            onClick={() => {
                                                setBlockingModeState('DNS');
                                                setBlockingMode('DNS');
                                                showStatus('Blocking engine set to DNS');
                                            }}
                                            className={`flex-1 p-4 rounded-xl border-2 transition-all ${blockingModeState === 'DNS'
                                                ? 'border-primary bg-primary/10'
                                                : 'border-zinc-700 hover:border-zinc-600'}`}
                                        >
                                            <div className="flex items-center gap-3 mb-2">
                                                <div className={`w-4 h-4 rounded-full border-2 ${blockingModeState === 'DNS' ? 'border-primary bg-primary' : 'border-zinc-500'}`}>
                                                    {blockingModeState === 'DNS' && <Check size={10} className="text-white m-0.5" />}
                                                </div>
                                                <span className="font-medium">DNS Mode (Recommended)</span>
                                            </div>
                                            <p className="text-sm text-zinc-400 text-left">Blocks websites at the system level. Very strict, but requires Administrator (UAC) privileges every time Focus Mode starts.</p>
                                        </button>
                                        <button
                                            onClick={() => {
                                                setBlockingModeState('PAC');
                                                setBlockingMode('PAC');
                                                showStatus('Blocking engine set to PAC');
                                            }}
                                            className={`flex-1 p-4 rounded-xl border-2 transition-all ${blockingModeState === 'PAC'
                                                ? 'border-primary bg-primary/10'
                                                : 'border-zinc-700 hover:border-zinc-600'}`}
                                        >
                                            <div className="flex items-center gap-3 mb-2">
                                                <div className={`w-4 h-4 rounded-full border-2 ${blockingModeState === 'PAC' ? 'border-primary bg-primary' : 'border-zinc-500'}`}>
                                                    {blockingModeState === 'PAC' && <Check size={10} className="text-white m-0.5" />}
                                                </div>
                                                <span className="font-medium">PAC Mode (No Admin)</span>
                                            </div>
                                            <p className="text-sm text-zinc-400 text-left">Blocks websites seamlessly in standard browsers (Chrome, Edge) without Admin prompts. Fast and reliable.</p>
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* Navbar Mode */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <div className="flex items-center gap-4 mb-6">
                                    <h2 className="text-xl font-semibold">Navigation</h2>
                                    {hasNavChange && (
                                        <div className="flex items-center gap-3 animate-in fade-in slide-in-from-left-2 pl-4 border-l border-zinc-800">
                                            <button
                                                ref={navReloadBtnRef}
                                                onClick={() => window.location.reload()}
                                                className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-500 text-white rounded-lg text-sm font-semibold animate-pulse shadow-lg shadow-green-500/20 transition-all"
                                            >
                                                <RefreshCw size={16} />
                                                Reload to Apply
                                            </button>
                                            <button
                                                onClick={() => {
                                                    const newVal = !autoScrollNav;
                                                    setAutoScrollNav(newVal);
                                                    setNavAutoScroll(newVal);
                                                }}
                                                className={`text-xs px-2 py-1.5 flex items-center gap-1.5 rounded transition-colors border ${!autoScrollNav ? 'bg-zinc-800 border-zinc-700 text-zinc-300 shadow-sm' : 'bg-transparent border-transparent text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/50'}`}
                                            >
                                                {!autoScrollNav ? (
                                                    <><CheckCircle2 size={12} className="text-zinc-400" /> Auto-Scroll Disabled</>
                                                ) : (
                                                    "Don't Auto-Scroll to this"
                                                )}
                                            </button>
                                        </div>
                                    )}
                                </div>
                                <div className="space-y-4">
                                    <label className="block text-sm font-medium text-secondary mb-3">Navbar Mode</label>
                                    <div className="flex gap-4">
                                        <button
                                            onClick={() => {
                                                setNavbarModeState('fixed');
                                            }}
                                            className={`flex-1 p-4 rounded-xl border-2 transition-all ${navbarMode === 'fixed'
                                                ? 'border-primary bg-primary/10'
                                                : 'border-zinc-700 hover:border-zinc-600'}`}
                                        >
                                            <div className="flex items-center gap-3 mb-2">
                                                <div className={`w-4 h-4 rounded-full border-2 ${navbarMode === 'fixed' ? 'border-primary bg-primary' : 'border-zinc-500'}`}>
                                                    {navbarMode === 'fixed' && <Check size={10} className="text-white m-0.5" />}
                                                </div>
                                                <span className="font-medium">Fixed</span>
                                            </div>
                                            <p className="text-sm text-zinc-400 text-left">Always visible thin sidebar with icons. Hover to reveal section names.</p>
                                        </button>
                                        <button
                                            onClick={() => {
                                                setNavbarModeState('auto-hide');
                                            }}
                                            className={`flex-1 p-4 rounded-xl border-2 transition-all ${navbarMode === 'auto-hide'
                                                ? 'border-primary bg-primary/10'
                                                : 'border-zinc-700 hover:border-zinc-600'}`}
                                        >
                                            <div className="flex items-center gap-3 mb-2">
                                                <div className={`w-4 h-4 rounded-full border-2 ${navbarMode === 'auto-hide' ? 'border-primary bg-primary' : 'border-zinc-500'}`}>
                                                    {navbarMode === 'auto-hide' && <Check size={10} className="text-white m-0.5" />}
                                                </div>
                                                <span className="font-medium">Auto-hide</span>
                                            </div>
                                            <p className="text-sm text-zinc-400 text-left">Hidden by default. Appears when you hover near the left edge.</p>
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* Game Rule Section */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <div className="flex items-center gap-4">
                                    <h2 className="text-xl font-semibold whitespace-nowrap">Game Rule</h2>
                                    <div className="flex-1 flex items-center gap-2 flex-wrap py-2 px-4 bg-zinc-900/40 rounded-full border border-zinc-800/50">
                                        <span className="text-sm text-secondary">I can Play Game for</span>
                                        <select
                                            value={getTimeRules().gameSecondsPerStudyMinute}
                                            onChange={(e) => {
                                                setTimeRules({ gameSecondsPerStudyMinute: parseInt(e.target.value) });
                                                showStatus('Game rules saved!');
                                            }}
                                            className="px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded-full focus:outline-none focus:border-primary text-primary font-bold text-sm"
                                        >
                                            {[4, 5, 6, 7, 8, 9, 10].map(val => (
                                                <option key={val} value={val}>{val} seconds</option>
                                            ))}
                                        </select>
                                        <span className="text-sm text-secondary">for Every Minute I Study</span>
                                    </div>
                                </div>
                            </div>

                            {/* Streak Customization Section */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6 relative">
                                <div className="flex items-start gap-4">
                                    <div className="p-3 bg-orange-500/10 rounded-lg">
                                        <TrendingUp className="text-orange-500" size={24} />
                                    </div>
                                    <div className="flex-1">
                                        <h2 className="text-xl font-semibold mb-3">Streak Customization</h2>

                                        <div className="inline-flex items-center gap-2 flex-wrap py-2 px-4 bg-zinc-900/40 rounded-full border border-zinc-800/50">
                                            <span className="text-sm text-secondary">Count a Streak If I Study for at least</span>

                                            <div className="flex items-center gap-1">
                                                <div className="relative w-16 h-7">
                                                    <select
                                                        value={Math.floor((streakSettings.minMinutes || 30) / 60)}
                                                        onChange={(e) => {
                                                            const newHours = parseInt(e.target.value);
                                                            const currentMins = (streakSettings.minMinutes || 30) % 60;
                                                            let newMins = currentMins;
                                                            if (newHours === 0 && currentMins < 45) {
                                                                newMins = 45;
                                                            }
                                                            const total = newHours * 60 + newMins;
                                                            setStreakSettingsState({ minMinutes: total });
                                                            setStreakSettings({ minMinutes: total });
                                                            showStatus('Streak goal updated!');
                                                            e.target.blur();
                                                        }}
                                                        onFocus={(e) => e.target.size = 6}
                                                        onBlur={(e) => e.target.size = 1}
                                                        className="absolute top-0 left-0 w-full px-2 py-0.5 bg-zinc-800 border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-primary font-bold text-sm appearance-none cursor-pointer z-20 text-center"
                                                    >
                                                        {[...Array(16)].map((_, i) => {
                                                            const currentMins = (streakSettings.minMinutes || 30) % 60;
                                                            const disabled = (i === 0 && currentMins < 45);
                                                            return <option key={i} value={i} disabled={disabled}>{i}</option>;
                                                        })}
                                                    </select>
                                                    <ChevronDown size={14} className="absolute right-2 top-1.5 text-zinc-500 pointer-events-none z-30" />
                                                </div>
                                                <span className="text-sm text-secondary font-medium lowercase">hrs</span>
                                            </div>

                                            <div className="flex items-center gap-1">
                                                <div className="relative w-16 h-7">
                                                    <select
                                                        value={(streakSettings.minMinutes || 30) % 60}
                                                        onChange={(e) => {
                                                            const newMins = parseInt(e.target.value);
                                                            const currentHours = Math.floor((streakSettings.minMinutes || 30) / 60);
                                                            const total = currentHours * 60 + newMins;
                                                            setStreakSettingsState({ minMinutes: total });
                                                            setStreakSettings({ minMinutes: total });
                                                            showStatus('Streak goal updated!');
                                                            e.target.blur();
                                                        }}
                                                        onFocus={(e) => e.target.size = 6}
                                                        onBlur={(e) => e.target.size = 1}
                                                        className="absolute top-0 left-0 w-full px-2 py-0.5 bg-zinc-800 border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-primary font-bold text-sm appearance-none cursor-pointer z-20 text-center"
                                                    >
                                                        {[...Array(60)].map((_, i) => {
                                                            const currentHours = Math.floor((streakSettings.minMinutes || 30) / 60);
                                                            const disabled = (currentHours === 0 && i < 45);
                                                            return <option key={i} value={i} disabled={disabled}>{i}</option>;
                                                        })}
                                                    </select>
                                                    <ChevronDown size={14} className="absolute right-2 top-1.5 text-zinc-500 pointer-events-none z-30" />
                                                </div>
                                                <span className="text-sm text-secondary font-medium lowercase">mins</span>
                                            </div>

                                            <span className="text-sm text-secondary">a Day</span>
                                        </div>

                                        <p className="text-xs text-zinc-500 mt-2 ml-1 italic">(Streak resets if daily goal isn't met by 11:59 PM)</p>
                                    </div>
                                </div>
                            </div>

                            {/* Study Hydration Section */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <div className="flex items-center justify-between mb-4">
                                    <div className="flex items-center gap-3">
                                        <div className="p-3 bg-blue-500/10 rounded-lg text-blue-400">
                                            <Coffee size={24} />
                                        </div>
                                        <div>
                                            <h2 className="text-xl font-semibold text-white">Study Hydration</h2>
                                            <p className="text-sm text-secondary">Keep your brain hydrated with regular water reminders.</p>
                                        </div>
                                    </div>
                                    {/* Toggle Switch */}
                                    <button
                                        onClick={async () => {
                                            const newEnabled = !hydration.enabled;
                                            const updated = { ...hydration, enabled: newEnabled };
                                            setHydrationState(updated);
                                            setHydrationSettings(updated);
                                            showStatus(newEnabled ? 'Hydration reminders enabled!' : 'Hydration reminders disabled');
                                            
                                            if (newEnabled) {
                                                if ('Notification' in window) {
                                                    const perm = await Notification.requestPermission();
                                                    if (perm === 'granted') {
                                                        showStatus('Notification permission granted!');
                                                    } else {
                                                        showStatus('Enable notifications to receive system alerts.');
                                                    }
                                                }
                                            }
                                        }}
                                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors focus:outline-none ${hydration.enabled ? 'bg-blue-600' : 'bg-zinc-700'}`}
                                    >
                                        <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${hydration.enabled ? 'translate-x-6' : 'translate-x-1'}`} />
                                    </button>
                                </div>

                                {hydration.enabled && (
                                    <div className="mt-6 pt-6 border-t border-zinc-800 space-y-6 animate-in fade-in slide-in-from-top-2 duration-300 text-left">
                                        {/* Remind Interval */}
                                        <div className="flex items-center justify-between flex-wrap gap-4">
                                            <div>
                                                <h3 className="text-sm font-medium text-white">Reminder Interval</h3>
                                                <p className="text-xs text-secondary mt-0.5">How often you want to be reminded to drink water.</p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="number"
                                                    min="1"
                                                    max="1440"
                                                    value={hydration.interval}
                                                    onChange={(e) => {
                                                        const val = Math.max(1, Math.min(1440, parseInt(e.target.value) || 40));
                                                        const updated = { ...hydration, interval: val };
                                                        setHydrationState(updated);
                                                        setHydrationSettings(updated);
                                                    }}
                                                    className="w-20 px-3 py-1.5 bg-black border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-center text-sm font-bold text-white"
                                                />
                                                <span className="text-sm text-secondary font-medium">Minutes</span>
                                            </div>
                                        </div>

                                        {/* Custom Message */}
                                        <div className="space-y-2">
                                            <div>
                                                <h3 className="text-sm font-medium text-white">Custom Reminder Message</h3>
                                                <p className="text-xs text-secondary mt-0.5">The message shown in the notification box.</p>
                                            </div>
                                            <input
                                                type="text"
                                                value={hydration.message}
                                                maxLength={100}
                                                onChange={(e) => {
                                                    const updated = { ...hydration, message: e.target.value };
                                                    setHydrationState(updated);
                                                    setHydrationSettings(updated);
                                                }}
                                                className="w-full px-4 py-2 bg-black border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-sm text-white"
                                                placeholder="Time for a Sip! Keep your Brain Hydrated"
                                            />
                                        </div>

                                        {/* Pop-up Duration Mode */}
                                        <div className="space-y-3">
                                            <div>
                                                <h3 className="text-sm font-medium text-white">Pop-up Duration Mode</h3>
                                                <p className="text-xs text-secondary mt-0.5">Choose how the reminder is dismissed when shown in-app.</p>
                                            </div>
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                {/* Option 1: Auto-Dismiss */}
                                                <button
                                                    onClick={() => {
                                                        const updated = { ...hydration, durationMode: 1 };
                                                        setHydrationState(updated);
                                                        setHydrationSettings(updated);
                                                    }}
                                                    className={`p-4 rounded-xl border-2 transition-all text-left flex flex-col gap-2 ${hydration.durationMode === 1
                                                        ? 'border-blue-500 bg-blue-500/10'
                                                        : 'border-zinc-800 hover:border-zinc-700 bg-black/20'}`}
                                                >
                                                    <div className="flex items-center gap-2">
                                                        <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${hydration.durationMode === 1 ? 'border-blue-500 bg-blue-500' : 'border-zinc-600'}`}>
                                                            {hydration.durationMode === 1 && <span className="w-1.5 h-1.5 bg-white rounded-full" />}
                                                        </div>
                                                        <span className="text-sm font-semibold text-white">Show and Auto-Dismiss</span>
                                                    </div>
                                                    <p className="text-xs text-zinc-400 pl-6 leading-relaxed">Show the reminder and automatically hide it after a set duration.</p>
                                                    {hydration.durationMode === 1 && (
                                                        <div className="mt-2 pl-6 flex items-center gap-2 animate-in fade-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
                                                            <span className="text-xs text-secondary">Dismiss after:</span>
                                                            <input
                                                                type="number"
                                                                min="1"
                                                                max="300"
                                                                value={hydration.dismissSeconds}
                                                                onChange={(e) => {
                                                                    const val = Math.max(1, Math.min(300, parseInt(e.target.value) || 10));
                                                                    const updated = { ...hydration, dismissSeconds: val };
                                                                    setHydrationState(updated);
                                                                    setHydrationSettings(updated);
                                                                }}
                                                                className="w-16 px-2 py-1 bg-black border border-zinc-700 rounded focus:outline-none focus:border-primary text-center text-xs font-bold text-white"
                                                            />
                                                            <span className="text-xs text-secondary">seconds</span>
                                                        </div>
                                                    )}
                                                </button>

                                                {/* Option 2: Persistent */}
                                                <button
                                                    onClick={() => {
                                                        const updated = { ...hydration, durationMode: 2 };
                                                        setHydrationState(updated);
                                                        setHydrationSettings(updated);
                                                    }}
                                                    className={`p-4 rounded-xl border-2 transition-all text-left flex flex-col gap-2 ${hydration.durationMode === 2
                                                        ? 'border-blue-500 bg-blue-500/10'
                                                        : 'border-zinc-800 hover:border-zinc-700 bg-black/20'}`}
                                                >
                                                    <div className="flex items-center gap-2">
                                                        <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${hydration.durationMode === 2 ? 'border-blue-500 bg-blue-500' : 'border-zinc-600'}`}>
                                                            {hydration.durationMode === 2 && <span className="w-1.5 h-1.5 bg-white rounded-full" />}
                                                        </div>
                                                        <span className="text-sm font-semibold text-white">Show until I Close the Message</span>
                                                    </div>
                                                    <p className="text-xs text-zinc-400 pl-6 leading-relaxed">Stay on-screen until you explicitly close the card or click outside.</p>
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Connect Phone Section */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6 relative">
                                <div className="flex items-start gap-4">
                                    <div className="flex-1">
                                        <h2 className="text-xl font-semibold mb-3">Connect Phone</h2>
                                        <p className="text-sm text-secondary mb-4">Scan a QR code to connect your phone to Orbit.</p>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <button 
                                                onClick={async () => {
                                                    const sessionUuid = crypto.randomUUID();
                                                try {
                                                    const url = await window.electron.invoke('start-phone-server', { 
                                                        accountName: getCurrentAccount(), 
                                                        sessionId: sessionUuid 
                                                    });
                                                    const svg = await QRCode.toString(url, { type: 'svg', width: 256, margin: 1 });
                                                    setPhoneQrSvg(svg);
                                                    setShowPhoneConnect(true);
                                                } catch (err) {
                                                    console.error(err);
                                                    if (err.message && err.message.includes('Port 3727 is in use')) {
                                                        if (window.showStatus) window.showStatus('Port 3727 is in use. Please free it and try again.');
                                                        else alert('Port 3727 is in use. Please free it and try again.');
                                                    }
                                                }
                                                }}
                                                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors text-sm font-medium whitespace-nowrap"
                                            >
                                                Connect Phone
                                            </button>

                                            <button
                                                onClick={async () => {
                                                    try {
                                                        // 1. Start signaling server, get LAN IP + sessionId
                                                        const info = await window.electron.invoke('camera:start-server');
                                                        if (!info.success) throw new Error(info.error || 'Failed to start camera server');

                                                        // 2. Create RTCPeerConnection + DataChannel in the renderer
                                                        const pc = new RTCPeerConnection({
                                                            iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
                                                        });

                                                        // DataChannel for receiving photo from phone
                                                        const dataCh = pc.createDataChannel('photo');
                                                        // Force arraybuffer so we never get a Blob that needs async conversion
                                                        dataCh.binaryType = 'arraybuffer';
                                                        let photoChunks = [];
                                                        let expectedSize = 0;
                                                        const account = getCurrentAccount();

                                                        dataCh.onopen = () => console.log('[OrbitCamera] DataChannel opened on desktop side');
                                                        dataCh.onerror = (e) => console.error('[OrbitCamera] DataChannel error:', e);

                                                        dataCh.onmessage = async (e) => {
                                                            try {
                                                                if (typeof e.data === 'string') {
                                                                    const m = e.data.match(/^size:(\d+)$/);
                                                                    if (m) {
                                                                        expectedSize = parseInt(m[1]);
                                                                        photoChunks = [];
                                                                        console.log('[OrbitCamera] Expecting photo of', expectedSize, 'bytes');
                                                                    }
                                                                } else {
                                                                    // e.data is always ArrayBuffer because we set binaryType = 'arraybuffer'
                                                                    photoChunks.push(e.data);
                                                                    const received = photoChunks.reduce((s, c) => s + c.byteLength, 0);
                                                                    console.log('[OrbitCamera] Received chunk, total so far:', received, '/', expectedSize);
                                                                    if (expectedSize > 0 && received >= expectedSize) {
                                                                        console.log('[OrbitCamera] All chunks received. Sending ACK to phone.');
                                                                        dataCh.send('ok');
                                                                        
                                                                        // Assemble JPEG and save via IPC
                                                                        const combined = new Uint8Array(received);
                                                                        let off = 0;
                                                                        for (const chunk of photoChunks) { combined.set(new Uint8Array(chunk), off); off += chunk.byteLength; }
                                                                        const blob = new Blob([combined], { type: 'image/jpeg' });
                                                                        const reader = new FileReader();
                                                                        reader.onload = async (ev) => {
                                                                            try {
                                                                                const saveRes = await window.electron.invoke('camera:save-photo', { accountName: account, dataUrl: ev.target.result });
                                                                                console.log('[OrbitCamera] Save result:', saveRes);
                                                                                if (!saveRes.success) {
                                                                                    alert('Photo save failed: ' + saveRes.error);
                                                                                }
                                                                            } catch (saveErr) {
                                                                                console.error('[OrbitCamera] save-photo IPC error:', saveErr);
                                                                                alert('Photo save error: ' + saveErr.message);
                                                                            }
                                                                        };
                                                                        reader.readAsDataURL(blob);
                                                                        photoChunks = []; expectedSize = 0;
                                                                    }
                                                                }
                                                            } catch (msgErr) {
                                                                console.error('[OrbitCamera] onmessage error:', msgErr);
                                                            }
                                                        };

                                                        // 3. Generate offer (wait for ICE gathering to complete)
                                                        const iceGatheringDone = new Promise(res => {
                                                            pc.onicecandidate = e => { if (!e.candidate) res(); };
                                                        });
                                                        const offer = await pc.createOffer();
                                                        await pc.setLocalDescription(offer);

                                                        // Timeout ICE gathering after 5 seconds
                                                        await Promise.race([iceGatheringDone, new Promise(r => setTimeout(r, 5000))]);

                                                        // 4. Store offer in main process (signaling server will serve it)
                                                        await window.electron.invoke('camera:store-offer', { offerSdp: pc.localDescription.sdp });

                                                        // 5. Listen for answer from phone (main process emits this when phone POSTs)
                                                        const removeAnswerListener = window.electron.on('camera:answer-received', async (answerData) => {
                                                            removeAnswerListener();
                                                            try {
                                                                await pc.setRemoteDescription({ type: 'answer', sdp: answerData.sdp });
                                                                if (Array.isArray(answerData.candidates)) {
                                                                    for (const c of answerData.candidates) {
                                                                        try { await pc.addIceCandidate(c); } catch (_) {}
                                                                    }
                                                                }
                                                            } catch (e) { console.error('[Camera] setRemoteDescription failed:', e); }
                                                        });

                                                        // 6. Send push notification to phone with the camera page URL
                                                        const cameraUrl = `https://orbit-software-site.pages.dev/camera.html?session=${info.sessionId}&callback=http://${info.localIp}:3728`;
                                                        const notifRes = await window.electron.invoke('send-to-phone', {
                                                            accountName: getCurrentAccount(),
                                                            title: 'Orbit Camera',
                                                            body: 'Tap to send a photo to your PC',
                                                            url: cameraUrl,
                                                        });

                                                        if (notifRes.success) {
                                                            if (window.showStatus) window.showStatus('📷 Camera notification sent! Waiting for photo...');
                                                            else alert('📷 Camera notification sent! Waiting for photo...');
                                                        } else {
                                                            const errMsg = 'Notification Error: ' + (notifRes.error || 'Unknown');
                                                            if (window.showStatus) window.showStatus(errMsg); else alert(errMsg);
                                                        }

                                                    } catch (err) {
                                                        console.error(err);
                                                        const errMsg = '❌ Camera Error: ' + err.message;
                                                        if (window.showStatus) window.showStatus(errMsg); else alert(errMsg);
                                                    }
                                                }}
                                                className="px-4 py-2 bg-purple-600 hover:bg-purple-500 text-white rounded-lg transition-colors text-sm font-medium whitespace-nowrap"
                                            >
                                                📷 Send Camera
                                            </button>
                                            
                                            <div className="flex-1 min-w-[300px] flex gap-2 items-center bg-zinc-900/50 p-1.5 rounded-lg border border-zinc-800">
                                                <input id="testNotifTitle" type="text" placeholder="Title (Orbit)" className="w-28 px-2 py-1 bg-transparent focus:outline-none text-sm text-white placeholder-zinc-500 border-r border-zinc-800" />
                                                <input id="testNotifBody" type="text" placeholder="Body (Tap to open)" className="flex-1 px-2 py-1 bg-transparent focus:outline-none text-sm text-white placeholder-zinc-500" />
                                                <button 
                                                    onClick={async () => {
                                                        try {
                                                            const title = document.getElementById('testNotifTitle')?.value || '';
                                                            const body = document.getElementById('testNotifBody')?.value || '';
                                                            const res = await window.electron.invoke('send-to-phone', { accountName: getCurrentAccount(), title, body });
                                                            if (res.success) {
                                                                if (window.showStatus) window.showStatus('Test notification sent!');
                                                                else alert('Test notification sent!');
                                                            } else {
                                                                if (window.showStatus) window.showStatus('Error: ' + res.error);
                                                                else alert('Error: ' + res.error);
                                                            }
                                                        } catch (err) {
                                                            console.error(err);
                                                        }
                                                    }}
                                                    className="px-4 py-1.5 bg-zinc-700 hover:bg-zinc-600 text-white rounded-md transition-colors text-sm font-medium whitespace-nowrap"
                                                >
                                                    Send to Phone
                                                </button>
                                            </div>
                                        </div>

                                        {/* Received Photo Preview */}
                                        {receivedPhoto && (
                                            <div className="mt-4 p-4 bg-zinc-900/60 rounded-xl border border-purple-500/30 animate-in fade-in slide-in-from-bottom-2 duration-300">
                                                <div className="flex items-center justify-between mb-3">
                                                    <span className="text-sm font-semibold text-purple-400">📷 Photo Received</span>
                                                    <button onClick={() => setReceivedPhoto(null)} className="text-zinc-500 hover:text-zinc-300 text-xs">✕ Dismiss</button>
                                                </div>
                                                <p className="text-xs text-zinc-400 mb-3 truncate">{receivedPhoto.filename}</p>
                                                <button
                                                    onClick={() => window.electron.invoke('open-path', receivedPhoto.filePath)}
                                                    className="text-xs px-3 py-1.5 bg-purple-600/20 hover:bg-purple-600/40 text-purple-300 rounded-lg transition-colors border border-purple-500/20"
                                                >Open in Explorer</button>
                                            </div>
                                        )}
                                        
                                        {connectedPhones.length > 0 && (
                                            <div className="mt-6 pt-6 border-t border-zinc-800">
                                                <h3 className="text-sm font-semibold mb-3">Connected Phones</h3>
                                                <div className="space-y-2">
                                                    {connectedPhones.map((phone, idx) => (
                                                        <div key={idx} className="flex items-center justify-between bg-zinc-900/50 p-3 rounded-lg border border-zinc-800/50">
                                                            <div className="flex flex-col">
                                                                <span className="text-sm font-medium">{phone.phoneName}</span>
                                                                <span className="text-xs text-zinc-500">Connected {new Date(phone.connectedAt).toLocaleDateString()}</span>
                                                            </div>
                                                            <button 
                                                                onClick={async () => {
                                                                    await window.electron.invoke('remove-phone', { accountName: getCurrentAccount(), fcmToken: phone.fcmToken });
                                                                    loadPhones();
                                                                }}
                                                                className="text-xs text-red-400 hover:text-red-300 px-3 py-1.5 rounded-md bg-red-400/10 hover:bg-red-400/20 transition-colors font-medium"
                                                            >
                                                                Disconnect
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {activeTab === 'theme' && (
                        <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                            <h2 className="text-xl font-semibold mb-6">Theme Customization</h2>
                            
                            {/* Segmented Control / Tabs */}
                            <div className="flex items-center gap-4 mb-6">
                                <div className="flex gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-xl w-fit">
                                    <button 
                                        onClick={() => setActiveThemeTab('app')}
                                        className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-all ${activeThemeTab === 'app' ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 transition-colors'}`}
                                    >
                                        App
                                    </button>
                                    <button 
                                        onClick={() => setActiveThemeTab('ai')}
                                        className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-all ${activeThemeTab === 'ai' ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 transition-colors'}`}
                                    >
                                        AI Chat
                                    </button>
                                    <button 
                                        onClick={() => setActiveThemeTab('lib')}
                                        className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-all ${activeThemeTab === 'lib' ? 'bg-gradient-to-r from-blue-600 to-blue-500 text-white shadow-lg' : 'text-zinc-500 hover:text-zinc-300 transition-colors'}`}
                                    >
                                        Resource Library
                                    </button>
                                </div>

                                {needsReload && (
                                    <div className="flex items-center gap-3 animate-in fade-in slide-in-from-left-2 pl-4 border-l border-zinc-800">
                                        <button
                                            ref={reloadBtnRef}
                                            onClick={() => window.location.reload()}
                                            className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-500 text-white rounded-lg text-sm font-semibold animate-pulse shadow-lg shadow-green-500/20 transition-all"
                                        >
                                            <RefreshCw size={16} />
                                            Reload to Apply
                                        </button>
                                        {activeThemeTab === 'app' && (
                                            <button
                                                onClick={() => {
                                                    const newVal = !autoScrollTheme;
                                                    setAutoScrollTheme(newVal);
                                                    setThemeAutoScroll(newVal);
                                                }}
                                                className={`text-xs px-2 py-1.5 flex items-center gap-1.5 rounded transition-colors border ${!autoScrollTheme ? 'bg-zinc-800 border-zinc-700 text-zinc-300 shadow-sm' : 'bg-transparent border-transparent text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/50'}`}
                                            >
                                                {!autoScrollTheme ? (
                                                    <><CheckCircle2 size={12} className="text-zinc-400" /> Auto-Scroll Disabled</>
                                                ) : (
                                                    "Don't Auto-Scroll to this"
                                                )}
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>

                            <div className="space-y-6">
                                {activeThemeTab === 'app' ? (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-left-2 duration-300">
                                        <ColorPickerRow label="Primary Color" color={themeConfig.primary} onChange={(hex) => setThemeConfig({ ...themeConfig, primary: hex })} />
                                        <ColorPickerRow label="Accent Color" color={themeConfig.accent} onChange={(hex) => setThemeConfig({ ...themeConfig, accent: hex })} />
                                        <ColorPickerRow label="Background Color" color={themeConfig.background} onChange={(hex) => setThemeConfig({ ...themeConfig, background: hex })} />
                                        <ColorPickerRow label="Surface Color" color={themeConfig.surface} onChange={(hex) => setThemeConfig({ ...themeConfig, surface: hex })} />
                                        <ColorPickerRow label="Navbar Color" color={themeConfig.navbarBg} onChange={(hex) => setThemeConfig({ ...themeConfig, navbarBg: hex })} />
                                        <ColorPickerRow label="Music Bar Color" color={themeConfig.musicBarBg || 'rgba(9, 9, 9, 1)'} onChange={(hex) => setThemeConfig({ ...themeConfig, musicBarBg: hex })} />
                                        <FontColorPickerRow label="Font Color" color={themeConfig.fontColor || '#ffffff'} onChange={(hex) => setThemeConfig({ ...themeConfig, fontColor: hex })} />
                                        
                                        <button 
                                            onClick={() => {
                                                const defaultAppTheme = {
                                                    primary: '#ffffff',
                                                    accent: '#aaaaaa',
                                                    background: 'rgba(5, 5, 5, 1)',
                                                    surface: 'rgba(9, 9, 9, 1)',
                                                    navbarBg: 'rgba(5, 5, 5, 1)',
                                                    musicBarBg: 'rgba(9, 9, 9, 1)',
                                                    fontColor: '#ffffff',
                                                    libBg: '#1e1e1e',
                                                    libCard: '#2f2f2f',
                                                    libAccent: '#e9f1de',
                                                    libIcon: '#a5c096',
                                                    libText: '#000000'
                                                };
                                                setThemeConfig(defaultAppTheme);
                                                setTheme(defaultAppTheme);
                                                window.location.reload();
                                            }} 
                                            className="mt-8 px-6 py-2 bg-red-600/20 hover:bg-red-600 text-red-500 hover:text-white border border-red-500/20 rounded-lg transition-colors flex items-center gap-2 text-sm font-medium w-full lg:w-fit justify-center"
                                        >
                                            <RefreshCw size={16} />
                                            Reset App Theme to Defaults and Reload
                                        </button>
                                    </div>
                                ) : activeThemeTab === 'lib' ? (
                                    <div className="space-y-6 animate-in fade-in slide-in-from-left-2 duration-300">
                                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                            <div className="space-y-6">
                                                <ColorPickerRow label="Library Background" color={themeConfig.libBg || '#1e1e1e'} onChange={(hex) => setThemeConfig({ ...themeConfig, libBg: hex })} />
                                                <ColorPickerRow label="Card Background" color={themeConfig.libCard || '#2f2f2f'} onChange={(hex) => setThemeConfig({ ...themeConfig, libCard: hex })} />
                                                <ColorPickerRow label="Accent Color (Top/Filter)" color={themeConfig.libAccent || '#e9f1de'} onChange={(hex) => setThemeConfig({ ...themeConfig, libAccent: hex })} />
                                            </div>
                                            <div className="space-y-6">
                                                <FontColorPickerRow label="Icon Color" color={themeConfig.libIcon || '#a5c096'} onChange={(hex) => setThemeConfig({ ...themeConfig, libIcon: hex })} />
                                                <FontColorPickerRow label="Contrast Text color" color={themeConfig.libText || '#000000'} onChange={(hex) => setThemeConfig({ ...themeConfig, libText: hex })} />
                                                
                                                <div className="p-4 bg-zinc-900/50 border border-zinc-800 rounded-xl">
                                                    <p className="text-xs text-zinc-500 italic">
                                                        Note: Contrast text color is used for text overlapping the accent color (e.g., active filter labels).
                                                    </p>
                                                </div>
                                            </div>
                                        </div>

                                        <button 
                                            onClick={() => {
                                                const defaultLibTheme = {
                                                    ...themeConfig,
                                                    libBg: '#1e1e1e',
                                                    libCard: '#2f2f2f',
                                                    libAccent: '#e9f1de',
                                                    libIcon: '#a5c096',
                                                    libText: '#000000'
                                                };
                                                setThemeConfig(defaultLibTheme);
                                                setTheme(defaultLibTheme);
                                                window.location.reload();
                                            }} 
                                            className="mt-8 px-6 py-2 bg-red-600/20 hover:bg-red-600 text-red-500 hover:text-white border border-red-500/20 rounded-lg transition-colors flex items-center gap-2 text-sm font-medium w-full lg:w-fit justify-center"
                                        >
                                            <RefreshCw size={16} />
                                            Reset Resource Library Theme and Reload
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex flex-col lg:flex-row gap-8 animate-in fade-in slide-in-from-right-2 duration-300">
                                        {/* Left - Controls */}
                                        <div className="flex-1 space-y-4 max-w-md flex flex-col">
                                            <div className="p-4 bg-zinc-900/50 border border-zinc-800 rounded-xl space-y-4 flex-1 flex flex-col justify-between h-[500px]">
                                                <div className="space-y-4">
                                                    <AiColorRow label="Top-Bar" themeKey="topBar" value={aiThemeConfig.topBar} onChange={(key, val) => setAiThemeConfig(prev => ({ ...prev, [key]: val }))} />
                                                    <AiColorRow label="User Message" themeKey="userBubble" value={aiThemeConfig.userBubble} onChange={(key, val) => setAiThemeConfig(prev => ({ ...prev, [key]: val }))} />
                                                    <AiColorRow label="Chat Area" themeKey="aiBg" value={aiThemeConfig.aiBg} onChange={(key, val) => setAiThemeConfig(prev => ({ ...prev, [key]: val }))} />
                                                    <AiColorRow label="Input Area" themeKey="inputArea" value={aiThemeConfig.inputArea} onChange={(key, val) => setAiThemeConfig(prev => ({ ...prev, [key]: val }))} />
                                                    <AiColorRow label="Options Pill" themeKey="pillOptions" value={aiThemeConfig.pillOptions} onChange={(key, val) => setAiThemeConfig(prev => ({ ...prev, [key]: val }))} />
                                                    <AiColorRow label="Model Pill" themeKey="modelPill" value={aiThemeConfig.modelPill} onChange={(key, val) => setAiThemeConfig(prev => ({ ...prev, [key]: val }))} />
                                                    <AiColorRow label="Send Button" themeKey="sendButton" value={aiThemeConfig.sendButton} onChange={(key, val) => setAiThemeConfig(prev => ({ ...prev, [key]: val }))} />
                                                </div>
                                                
                                                <div className="pt-4 mt-2 border-t border-zinc-800">
                                                    <button 
                                                        onClick={() => {
                                                            const defaultAiTheme = {
                                                                topBar: "#000000",
                                                                userBubble: "#001a66",
                                                                aiBg: "#111111",
                                                                inputArea: "#000000",
                                                                pillOptions: "#1e1e1e",
                                                                modelPill: "#1e1e1e",
                                                                sendButton: "#038212"
                                                            };
                                                            setAiThemeConfig(defaultAiTheme);
                                                            setAiTheme(defaultAiTheme);
                                                            window.location.reload();
                                                        }}
                                                        className="px-4 py-2 bg-red-600/20 hover:bg-red-600 text-red-500 hover:text-white border border-red-500/20 rounded-lg transition-colors flex items-center gap-3 text-sm font-medium w-full justify-center overflow-visible"
                                                    >
                                                        <RefreshCw size={16} strokeWidth={2.5} className="transform scale-[1.25]" />
                                                        <span className="text-center leading-tight text-[11px]">
                                                            Reset AI Chat Theme<br />to Defaults & Reload
                                                        </span>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Right - Live Preview */}
                                        <div className="flex-1">
                                            <div className="sticky top-0">
                                                <ChatPreview theme={aiThemeConfig} />
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'sharing' && (
                        <div className="space-y-6">
                            {/* Resource Library Section */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <div className="flex items-center justify-between mb-4">
                                    <div className="flex items-center gap-3">
                                        <div className="p-2 bg-blue-600/10 rounded-lg">
                                            <LayoutTemplate className="text-blue-500" size={24} />
                                        </div>
                                        <h2 className="text-xl font-semibold text-white">Orbit Resource Library</h2>
                                    </div>
                                    <PublishButton />
                                </div>
                                <p className="text-zinc-400 text-sm max-w-2xl leading-relaxed">
                                    Contribute to the global student community by publishing your notes, study plans, and custom templates. Your shared resources will appear in the public Resource Library for others to discover.
                                </p>
                            </div>

                            {/* General Sharing Section */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <h2 className="text-xl font-semibold mb-6 text-white">Orbit Social</h2>
                                <div className="flex flex-col items-center justify-center py-16 text-zinc-500 bg-zinc-900/30 border border-zinc-800/80 rounded-2xl border-dashed">
                                    <div className="w-16 h-16 rounded-3xl bg-primary/10 flex items-center justify-center mb-6 ring-1 ring-primary/20">
                                        <Share2 size={32} className="text-primary mb-0.5 opacity-80" />
                                    </div>
                                    <h3 className="text-lg font-medium text-zinc-200 mb-2">Connect and Share</h3>
                                    <p className="max-w-[280px] text-center text-sm text-zinc-500 leading-relaxed mb-6">
                                        Find friends to track study streaks, or share files directly to their devices.
                                    </p>
                                    <div className="flex gap-4">
                                        <button 
                                            onClick={() => setShowFriendFinder(true)}
                                            className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-medium transition-colors shadow-lg flex items-center gap-2"
                                        >
                                            <UserPlus size={18} />
                                            Find Friends
                                        </button>
                                        <button 
                                            onClick={() => setShowUserFinder(true)}
                                            className="px-6 py-2.5 bg-primary hover:bg-primary/90 text-white rounded-xl font-medium transition-colors shadow-lg shadow-primary/20 flex items-center gap-2"
                                        >
                                            <Share2 size={18} />
                                            Share Files
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Friend Finder Modal */}
                    {showFriendFinder && (
                        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
                            <div className="relative w-full max-w-sm">
                                <button 
                                    onClick={() => setShowFriendFinder(false)}
                                    className="absolute -top-12 right-0 p-2 text-white/70 hover:text-white bg-white/10 hover:bg-white/20 rounded-full transition-all"
                                >
                                    <X size={20} />
                                </button>
                                <UserFinder
                                    authProfile={authProfile}
                                />
                            </div>
                        </div>
                    )}
                    {showPhoneConnect && (
                        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[110]" onClick={() => setShowPhoneConnect(false)}>
                            <div className="bg-zinc-900 border border-zinc-700 rounded-xl p-6 w-96 shadow-2xl flex flex-col items-center" onClick={e => e.stopPropagation()}>
                                <h3 className="text-lg font-semibold text-white mb-2">Connect Phone</h3>
                                <p className="text-zinc-400 text-sm mb-6 text-center">Scan with your phone to connect</p>
                                
                                <div className="bg-white p-2 rounded-xl mb-4">
                                    <div dangerouslySetInnerHTML={{ __html: phoneQrSvg }} />
                                </div>
                                
                                <p className="text-sm text-zinc-400 mb-6 text-center">Make sure your phone is on the same WiFi as this computer</p> 
                                <button onClick={() => setShowPhoneConnect(false)} className="px-6 py-2 bg-zinc-700 hover:bg-zinc-600 text-white rounded-lg w-full transition-colors font-medium">
                                    Close
                                </button>
                            </div>
                        </div>
                    )}

                    {/* User Finder / File Share two-step modal */}
                    {showUserFinder && (
                        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
                            {shareRecipients === null ? (
                                /* Step 1: pick recipients */
                                <div className="relative w-full max-w-sm">
                                    <button 
                                        onClick={() => setShowUserFinder(false)}
                                        className="absolute -top-12 right-0 p-2 text-white/70 hover:text-white bg-white/10 hover:bg-white/20 rounded-full transition-all"
                                    >
                                        <X size={20} />
                                    </button>
                                    <UserFinder
                                        authProfile={authProfile}
                                        onRecipientsSelected={(ids) => setShareRecipients(ids)}
                                    />
                                </div>
                            ) : (
                                /* Step 2: pick files + send */
                                <div className="relative w-full max-w-sm">
                                    <FileSharePanel
                                        authProfile={authProfile}
                                        recipientIds={shareRecipients}
                                        onClose={() => {
                                            setShareRecipients(null);
                                            setShowUserFinder(false);
                                        }}
                                    />
                                </div>
                            )}
                        </div>
                    )}

                    {/* Publish Form Modal */}


                    {activeTab === 'app' && (
                        <div className="space-y-6">
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <div className="flex items-center gap-3 mb-6">
                                    <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary border border-primary/20">
                                        <DownloadCloud size={20} />
                                    </div>
                                    <div>
                                        <h2 className="text-xl font-semibold">App Updates</h2>
                                        <p className="text-sm text-zinc-400">Manage Orbit application updates</p>
                                    </div>
                                </div>

                                <div className="space-y-6">
                                    <div className="flex items-center justify-between p-4 bg-zinc-800/30 rounded-xl border border-zinc-700/50">
                                        <div className="space-y-1">
                                            <div className="font-medium">Current Version</div>
                                            <div className="text-sm text-zinc-400">
                                                {window.electron ? `v${process.env.npm_package_version || '1.0.0'}` : 'Unknown'}
                                            </div>
                                        </div>
                                        <div className="text-right">
                                            {updateStatus === 'idle' || updateStatus === 'not-available' || updateStatus === 'error' ? (
                                                <button 
                                                    onClick={() => window.updater?.checkForUpdates()}
                                                    className="px-4 py-2 bg-primary text-black font-medium rounded-lg hover:bg-primary/90 transition-colors flex items-center gap-2"
                                                >
                                                    <RefreshCw size={16} />
                                                    Check for Updates
                                                </button>
                                            ) : updateStatus === 'checking' ? (
                                                <div className="flex items-center gap-2 text-zinc-400 px-4 py-2">
                                                    <Loader2 size={16} className="animate-spin" />
                                                    Checking...
                                                </div>
                                            ) : updateStatus === 'available' ? (
                                                <div className="flex items-center gap-2 text-zinc-400 px-4 py-2">
                                                    <Loader2 size={16} className="animate-spin" />
                                                    Starting download...
                                                </div>
                                            ) : updateStatus === 'downloading' ? (
                                                <div className="flex flex-col items-end gap-1 px-4 py-2 min-w-[200px]">
                                                    <div className="flex items-center gap-2 text-blue-400 text-sm font-medium w-full justify-between">
                                                        <span>Downloading update...</span>
                                                        <span>{Math.round(updateProgress?.percent || 0)}%</span>
                                                    </div>
                                                    <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                                                        <div 
                                                            className="h-full bg-blue-500 transition-all duration-300"
                                                            style={{ width: `${updateProgress?.percent || 0}%` }}
                                                        />
                                                    </div>
                                                </div>
                                            ) : updateStatus === 'downloaded' ? (
                                                <div className="flex items-center gap-2 text-green-400 px-4 py-2 font-medium">
                                                    <CheckCircle2 size={16} />
                                                    Update ready — will apply on next launch
                                                </div>
                                            ) : null}
                                        </div>
                                    </div>

                                    {updateStatus === 'not-available' && (
                                        <div className="p-4 bg-green-500/10 border border-green-500/20 text-green-400 rounded-lg flex items-start gap-3">
                                            <CheckCircle2 size={18} className="mt-0.5 flex-shrink-0" />
                                            <div>
                                                <div className="font-medium">You're up to date!</div>
                                                <div className="text-sm opacity-80 mt-1">Orbit is running the latest version.</div>
                                            </div>
                                        </div>
                                    )}

                                    {updateError && (
                                        <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-400 rounded-lg flex items-start gap-3">
                                            <AlertTriangle size={18} className="mt-0.5 flex-shrink-0" />
                                            <div>
                                                <div className="font-medium">Update Check Failed</div>
                                                <div className="text-sm opacity-80 mt-1">{updateError}</div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {activeTab === 'devtools' && (
                        <div className="space-y-6">
                            <div className="bg-orange-500/10 border border-orange-500/30 rounded-xl p-4">
                                <h3 className="font-semibold text-orange-400 mb-1">Test Data Generator</h3>
                                <p className="text-sm text-zinc-400">
                                    Generates random study sessions. "Backfill" creates past data. "Simulate Future" creates upcoming data.
                                </p>
                            </div>

                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                {/* Stats */}
                                <div className="mb-6 p-4 bg-zinc-900 rounded-lg">
                                    {(() => {
                                        const stats = getTestDataStats();
                                        return (
                                            <div className="flex gap-8 text-sm">
                                                <div>
                                                    <span className="text-zinc-500">Real: </span>
                                                    <span className="font-bold text-green-400">{stats.realSessions}</span>
                                                </div>
                                                <div>
                                                    <span className="text-zinc-500">Test: </span>
                                                    <span className="font-bold text-orange-400">{stats.testSessions}</span>
                                                </div>
                                            </div>
                                        );
                                    })()}
                                </div>

                                {/* Buttons */}
                                <div className="flex flex-col gap-4">
                                    <div className="flex gap-4">
                                        <button
                                            onClick={() => {
                                                const result = generateRandomTestData(60, 'past');
                                                showStatus(`Backfilled ${result.sessionsCreated} sessions over 60 days`);
                                            }}
                                            className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors flex-1"
                                        >
                                            Backfill Past (60 Days)
                                        </button>
                                        <button
                                            onClick={() => {
                                                const result = generateRandomTestData(14, 'future');
                                                showStatus(`Simulated ${result.sessionsCreated} sessions for next 14 days`);
                                            }}
                                            className="px-6 py-3 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-medium transition-colors flex-1"
                                        >
                                            Simulate Future (14 Days)
                                        </button>
                                    </div>
                                    <button
                                        onClick={() => {
                                            const result = clearTestData();
                                            showStatus(`Cleared ${result.removed} test sessions`);
                                        }}
                                        className="px-6 py-3 bg-zinc-700 hover:bg-red-600 text-white rounded-lg font-medium transition-colors flex items-center justify-center gap-2"
                                    >
                                        <Trash2 size={16} />
                                        Clear Test Data
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {activeTab === 'data' && (
                        <div className="space-y-6">


                            {/* Google Drive Backup Section */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <div className="mb-3">
                                    <h2 className="text-xl font-semibold mb-1">Google Drive Backup</h2>
                                    <p className="text-secondary text-sm">Backup your Current Account's Data to your personal Google Drive for safe keeping.</p>

                                </div>

                                <CloudBackupManager 
                                    showStatus={showStatus} 
                                    googleDetection={googleDetection} 
                                    setGoogleDetection={setGoogleDetection} 
                                    requirePassword={requirePassword} 
                                    currentAccountName={currentAccountName} 
                                    accountPasswords={accountPasswords}
                                />
                            </div>




                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <h2 className="text-xl font-semibold mb-4 text-white">Reset Data</h2>
                                <p className="text-secondary mb-6">
                                    This will reset all data for the current account to default values. This action cannot be undone.
                                </p>

                                {!showResetConfirm ? (
                                    <div className="w-fit bg-red-500/10 hover:bg-red-500/20 rounded-full p-1.5 flex items-center gap-1 pl-2 shadow-sm transition-all duration-300 group ring-1 ring-red-500/20">
                                        {/* Cog Button & Dropdown */}
                                        <div className="relative">
                                            <button 
                                                onClick={(e) => { 
                                                    e.stopPropagation(); 
                                                    if (!showResetConfig) {
                                                        const rect = e.currentTarget.getBoundingClientRect();
                                                        const spaceBelow = window.innerHeight - rect.bottom;
                                                        const spaceAbove = rect.top;
                                                        if (spaceAbove < 400 && spaceBelow > spaceAbove) {
                                                            setResetConfigPos('bottom');
                                                        } else {
                                                            setResetConfigPos('top');
                                                        }
                                                    }
                                                    setShowResetConfig(!showResetConfig); 
                                                }}
                                                className={`p-2 rounded-full flex items-center justify-center transition-all active:scale-90 overflow-hidden ${showResetConfig ? 'bg-red-500/20 text-red-500' : 'text-red-500/80 hover:text-red-500'}`}
                                                title="Configure what to Reset"
                                            >
                                                <SettingsIcon size={18} />
                                            </button>
                                            
                                            {showResetConfig && (
                                                <div ref={resetConfigRef} className={`absolute ${resetConfigPos === 'top' ? 'bottom-full mb-2 origin-bottom' : 'top-full mt-2 origin-top'} left-0 w-[340px] bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl z-50 overflow-hidden transform animate-in fade-in zoom-in-95 duration-100`}>
                                                    <div className="p-4 border-b border-zinc-800 bg-zinc-800/20">
                                                        <h3 className="font-semibold text-zinc-100">Configure Reset Data</h3>
                                                        <p className="text-xs text-zinc-400 mt-1">Select data to include when resetting your account.</p>
                                                    </div>
                                                    <div className="max-h-[360px] overflow-y-auto p-2 space-y-0.5 custom-scrollbar">
                                                        {Object.entries({
                                                            accountPassword: "Account Password",
                                                            aiApiKeys: "AI API Keys",
                                                            chatsWithAi: "Chats with AI",
                                                            googleAccount: "Google Account's Connection with Orbit",
                                                            notebooks: "NoteBooks",
                                                            musicTracks: "Music Tracks",
                                                            analyticsAndRefill: "Analytics and Refill Data",
                                                            plannerData: "Planner Data",
                                                            syllabusAndSessions: "Syllabus and Sessions",
                                                            gameConfig: "Game Configuration Data",
                                                            libraryPDFs: "Library PDFs"
                                                        }).map(([key, label]) => {
                                                            const isChecked = resetOptions[key] ?? true;
                                                            return (
                                                                <button 
                                                                    key={key} 
                                                                    onClick={() => {
                                                                        const newOpts = { ...resetOptions, [key]: !isChecked };
                                                                        setResetOptions(newOpts);
                                                                        window.electron?.invoke('set-reset-preferences', newOpts).catch(console.error);
                                                                    }}
                                                                    className={`w-full flex items-center justify-between p-3 hover:bg-zinc-800/80 rounded-lg group transition-colors text-left ${isChecked ? '' : 'opacity-75'}`}
                                                                >
                                                                    <div className="flex items-center gap-3">
                                                                        <div className={`p-1.5 rounded-lg transition-colors ${isChecked ? 'bg-red-500/10 text-red-500' : 'bg-zinc-800 text-zinc-500'}`}>
                                                                            <Settings2 size={16} />
                                                                        </div>
                                                                        <span className="text-sm font-medium text-zinc-200">{label}</span>
                                                                    </div>
                                                                    <div className={`w-5 h-5 rounded-md border flex items-center justify-center transition-all ${isChecked ? 'bg-red-500 border-red-500' : 'border-zinc-700 bg-zinc-900'}`}>
                                                                        {isChecked && <Check size={14} className="text-white" />}
                                                                    </div>
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                    <div className="p-3 bg-zinc-950/30 border-t border-zinc-800 flex justify-end gap-2">
                                                        <button 
                                                            onClick={(e) => { e.stopPropagation(); setShowResetConfig(false); }}
                                                            className="px-4 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-medium transition-all"
                                                        >
                                                            Done
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* Main Action Text Button */}
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setShowResetConfirm(true);
                                                setResetConfirmText('');
                                                setTimeout(() => resetInputRef.current?.focus(), 50);
                                                setShowResetConfig(false);
                                            }}
                                            className="flex items-center text-red-500 group-hover:text-red-400 outline-none pr-4 py-1 transition-colors"
                                        >
                                            <div className="flex items-center gap-2 leading-tight">
                                                <span className="text-[15px] font-medium tracking-wide">Reset Current Account's Data</span>
                                            </div>
                                        </button>
                                    </div>
                                ) : (
                                    <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-lg">
                                        <p className="text-red-400 mb-4">Type "RESET" to confirm:</p>
                                        <div className="flex gap-4 items-center">
                                            <input
                                                ref={resetInputRef}
                                                type="text"
                                                placeholder="Type RESET"
                                                value={resetConfirmText}
                                                onChange={(e) => setResetConfirmText(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter' && resetConfirmText.toLowerCase() === 'reset' && !isResetting) {
                                                        e.preventDefault();
                                                        handleReset();
                                                    }
                                                }}
                                                className="px-4 py-2 bg-black border border-red-500/50 rounded-lg focus:outline-none focus:border-red-400 flex-1"
                                            />
                                            <button
                                                onClick={handleReset}
                                                disabled={resetConfirmText.toLowerCase() !== 'reset' || isResetting}
                                                className={`px-4 py-2 rounded-lg font-medium transition-all flex items-center gap-2 ${resetConfirmText.toLowerCase() === 'reset' && !isResetting
                                                    ? 'bg-red-500 hover:bg-red-600 text-white cursor-pointer'
                                                    : 'bg-zinc-600 text-zinc-400 cursor-not-allowed opacity-50'
                                                    }`}
                                            >
                                                <RefreshCw size={16} className={isResetting ? "animate-spin" : ""} />
                                                {isResetting ? 'Resetting...' : 'Reset'}
                                            </button>
                                            <button onClick={() => { setShowResetConfirm(false); setResetConfirmText(''); }} className="px-4 py-2 bg-zinc-700 hover:bg-zinc-600 rounded-lg">Cancel</button>
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <h2 className="text-xl font-semibold mb-4">Cache Management</h2>
                                <p className="text-secondary mb-4">
                                    Clear temporary web files safely to free up space. This will not affect your Data.
                                </p>
                                <div className="flex items-center gap-6 p-4 bg-zinc-900/50 rounded-lg">
                                    <div className="flex-1">
                                        <div className="text-sm text-secondary mb-1">Web Cache Size</div>
                                        <div className="text-2xl font-mono text-primary">
                                            {cacheSize === null ? (
                                                <span className="text-zinc-500 text-lg animate-pulse">Calculating...</span>
                                            ) : (
                                                `${(cacheSize / (1024 * 1024)).toFixed(2)} MB`
                                            )}
                                        </div>
                                    </div>
                                    <button
                                        onClick={handleClearCache}
                                        disabled={isClearingCache || (cacheSize === 0 && cacheStatus === 'idle')}
                                        className={`px-4 py-2 bg-zinc-700 hover:bg-zinc-600 text-white rounded-lg transition-all duration-300 flex items-center gap-2 
                                            ${isClearingCache ? 'opacity-50 cursor-not-allowed' : ''}
                                            ${cacheStatus === 'success' ? '!bg-green-700 hover:!bg-green-600 scale-105 font-bold' : ''}
                                        `}
                                    >
                                        {isClearingCache ? <RefreshCw size={18} className="animate-spin" /> :
                                            cacheStatus === 'success' ? <Check size={18} /> :
                                                <Trash2 size={18} />}

                                        {isClearingCache ? 'Clearing...' :
                                            cacheStatus === 'success' ? 'Cleared' :
                                                'Clear Web Cache'}
                                    </button>
                                </div>
                            </div>

                            {/* Abandoned Data Scanner */}
                            <div className="bg-surface border border-zinc-800 rounded-xl p-6">
                                <h2 className="text-xl font-semibold mb-4 text-white">Abandoned Data Scanner</h2>
                                <p className="text-secondary mb-4">
                                    Scan for unused files across the App's Database & Delete them.
                                </p>
                                <AbandonedDataScanner showStatus={showStatus} />
                            </div>


            {/* Priority Order Editor overlay */}
            {isPriorityEditorOpen && (
                <PriorityOrderEditor
                    onClose={() => setIsPriorityEditorOpen(false)}
                    defaultItems={MODEL_PRIORITY.map(m => ({ id: m, label: m, category: 'Model' }))}
                    onSave={(newOrderIds) => {
                        setCustomModelPriority(newOrderIds);
                        setCustomModelPriorityState(newOrderIds);
                        // Removed setIsPriorityEditorOpen(false) to allow multiple changes before closing
                    }}
                />
            )}

            {/* Cropper Modal */}
            {showCropper && (
                <ProfilePictureCropper
                    isOpen={showCropper}
                    onClose={() => setShowCropper(false)}
                    onSave={handleSaveProfilePic}
                    themeColor={themeConfig.background || '#000000'}
                    initialImage={accountImages[currentAccountName] || `./Student.png?v=${imgVersion}`}
                />
            )}

            {/* Password Gate Modal — used by requirePassword() */}
            {pwdModal && (
                <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[200] flex items-center justify-center p-4">
                    <div className="bg-zinc-900 border border-zinc-700 rounded-xl w-full max-w-sm p-6 shadow-2xl">
                        <h3 className="text-lg font-semibold mb-1">Password Required</h3>
                        <p className="text-sm text-zinc-400 mb-4">{pwdModal.label}</p>
                        <input
                            type="password"
                            autoFocus
                            placeholder="Enter password"
                            value={pwdInput}
                            onChange={e => { setPwdInput(e.target.value); setPwdError(''); }}
                            onKeyDown={async e => {
                                if (e.key === 'Enter') {
                                    setPwdLoading(true);
                                    const ok = await window.electron.invoke('account-verify-password', { accountName: pwdModal.accountName, password: pwdInput });
                                    setPwdLoading(false);
                                    if (ok) { const cb = pwdModal.onVerify; setPwdModal(null); cb(true); }
                                    else setPwdError('Incorrect password');
                                }
                                if (e.key === 'Escape') { const cb = pwdModal.onVerify; setPwdModal(null); cb(false); }
                            }}
                            className="w-full bg-black border border-zinc-700 rounded-lg px-3 py-2 mb-1 focus:outline-none focus:border-blue-500 text-white"
                        />
                        {pwdError && <p className="text-red-400 text-xs mb-3">{pwdError}</p>}
                        <div className="flex justify-end gap-3 mt-4">
                            <button
                                onClick={() => { const cb = pwdModal.onVerify; setPwdModal(null); cb(false); }}
                                className="px-4 py-2 hover:bg-zinc-700 rounded-lg transition-colors text-sm"
                            >
                                Cancel
                            </button>
                            <button
                                disabled={pwdLoading || !pwdInput}
                                onClick={async () => {
                                    setPwdLoading(true);
                                    const ok = await window.electron.invoke('account-verify-password', { accountName: pwdModal.accountName, password: pwdInput });
                                    setPwdLoading(false);
                                    if (ok) { const cb = pwdModal.onVerify; setPwdModal(null); cb(true); }
                                    else setPwdError('Incorrect password');
                                }}
                                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors text-sm disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {pwdLoading ? 'Verifying…' : 'Confirm'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

// Color Picker Row Component (with opacity)
const ColorPickerRow = ({ label, color, onChange }) => {
    // Parse color string - supports both hex and rgba formats
    const parseColor = (colorStr) => {
        if (!colorStr) return { r: 59, g: 130, b: 246, a: 100 };

        // Try RGBA format first: rgba(r, g, b, a)
        const rgbaMatch = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
        if (rgbaMatch) {
            return {
                r: parseInt(rgbaMatch[1], 10),
                g: parseInt(rgbaMatch[2], 10),
                b: parseInt(rgbaMatch[3], 10),
                a: rgbaMatch[4] !== undefined ? Math.round(parseFloat(rgbaMatch[4]) * 100) : 100
            };
        }

        // Try HEX format: #RRGGBB or #RRGGBBAA
        const hexMatch = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})?$/i.exec(colorStr);
        if (hexMatch) {
            return {
                r: parseInt(hexMatch[1], 16),
                g: parseInt(hexMatch[2], 16),
                b: parseInt(hexMatch[3], 16),
                a: hexMatch[4] ? Math.round((parseInt(hexMatch[4], 16) / 255) * 100) : 100
            };
        }

        return { r: 59, g: 130, b: 246, a: 100 }; // Default fallback
    };

    const rgbToRgba = (r, g, b, a) => {
        return `rgba(${r}, ${g}, ${b}, ${a / 100})`;
    };

    const rgbToHex = (r, g, b) => {
        const toHex = (x) => Math.max(0, Math.min(255, x)).toString(16).padStart(2, '0');
        return '#' + toHex(r) + toHex(g) + toHex(b);
    };

    const rgb = parseColor(color);

    const handleRgbChange = (channel, value) => {
        const numValue = parseInt(value) || 0;
        const clamped = Math.max(0, Math.min(channel === 'a' ? 100 : 255, numValue));
        const newRgb = { ...rgb, [channel]: clamped };
        onChange(rgbToRgba(newRgb.r, newRgb.g, newRgb.b, newRgb.a));
    };

    return (
        <div>
            <label className="block text-sm font-medium mb-2 text-secondary">{label}</label>
            <div className="flex gap-3 items-center">
                <div
                    className="w-16 h-16 rounded-lg border-2 border-zinc-600 cursor-pointer hover:border-zinc-400 transition-colors"
                    style={{ backgroundColor: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${rgb.a / 100})` }}
                    onClick={() => document.getElementById(`color-input-${label.replace(/\s/g, '')}`).click()}
                >
                    <input
                        id={`color-input-${label.replace(/\s/g, '')}`}
                        type="color"
                        value={rgbToHex(rgb.r, rgb.g, rgb.b)}
                        onChange={(e) => {
                            const hex = e.target.value;
                            onChange(rgbToRgba(
                                parseInt(hex.slice(1, 3), 16),
                                parseInt(hex.slice(3, 5), 16),
                                parseInt(hex.slice(5, 7), 16),
                                rgb.a
                            ));
                        }}
                        className="opacity-0 w-0 h-0"
                    />
                </div>
                <div className="flex gap-2 flex-1">
                    <div className="flex-1">
                        <label className="block text-xs text-zinc-500 mb-1">R</label>
                        <input type="number" min="0" max="255" value={rgb.r} onChange={(e) => handleRgbChange('r', e.target.value)} className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-center" />
                    </div>
                    <div className="flex-1">
                        <label className="block text-xs text-zinc-500 mb-1">G</label>
                        <input type="number" min="0" max="255" value={rgb.g} onChange={(e) => handleRgbChange('g', e.target.value)} className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-center" />
                    </div>
                    <div className="flex-1">
                        <label className="block text-xs text-zinc-500 mb-1">B</label>
                        <input type="number" min="0" max="255" value={rgb.b} onChange={(e) => handleRgbChange('b', e.target.value)} className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-center" />
                    </div>
                    <div className="flex-1">
                        <label className="block text-xs text-zinc-500 mb-1">Opacity</label>
                        <input type="number" min="0" max="100" value={rgb.a} onChange={(e) => handleRgbChange('a', e.target.value)} className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-center" />
                    </div>
                </div>
            </div>
        </div>
    );
};

// Font Color Picker (no opacity)
const FontColorPickerRow = ({ label, color, onChange }) => {
    const hexToRgb = (hex) => {
        const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return match ? { r: parseInt(match[1], 16), g: parseInt(match[2], 16), b: parseInt(match[3], 16) } : { r: 255, g: 255, b: 255 };
    };

    const rgbToHex = (r, g, b) => {
        const toHex = (x) => Math.max(0, Math.min(255, x)).toString(16).padStart(2, '0');
        return '#' + toHex(r) + toHex(g) + toHex(b);
    };

    const rgb = hexToRgb(color);

    const handleRgbChange = (channel, value) => {
        const numValue = parseInt(value) || 0;
        const newRgb = { ...rgb, [channel]: numValue };
        onChange(rgbToHex(newRgb.r, newRgb.g, newRgb.b));
    };

    return (
        <div>
            <label className="block text-sm font-medium mb-2 text-secondary">{label}</label>
            <div className="flex gap-3 items-center">
                <input
                    type="color"
                    value={color.substring(0, 7)}
                    onChange={(e) => onChange(e.target.value)}
                    className="w-16 h-16 rounded-lg border-2 border-zinc-600 cursor-pointer hover:border-zinc-400 transition-colors"
                    style={{ padding: 0 }}
                />
                <div className="flex gap-2 flex-1">
                    <div className="flex-1">
                        <label className="block text-xs text-zinc-500 mb-1">R</label>
                        <input type="number" min="0" max="255" value={rgb.r} onChange={(e) => handleRgbChange('r', e.target.value)} className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-center" />
                    </div>
                    <div className="flex-1">
                        <label className="block text-xs text-zinc-500 mb-1">G</label>
                        <input type="number" min="0" max="255" value={rgb.g} onChange={(e) => handleRgbChange('g', e.target.value)} className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-center" />
                    </div>
                    <div className="flex-1">
                        <label className="block text-xs text-zinc-500 mb-1">B</label>
                        <input type="number" min="0" max="255" value={rgb.b} onChange={(e) => handleRgbChange('b', e.target.value)} className="w-full px-3 py-2 bg-zinc-900 border border-zinc-700 rounded-lg focus:outline-none focus:border-primary text-center" />
                    </div>
                </div>
            </div>
        </div>
    );
};

// Cloud Backup Component
// Progress Bar Component
const ProgressBar = ({ progress, status, onCancel, onPauseToggle, isPaused, canPause }) => {
    return (
        <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4 mb-4 shadow-lg text-white animate-in slide-in-from-top-2">
            <div className="flex justify-between items-center mb-2">
                <div className={`flex items-center gap-2 ${isPaused ? 'text-yellow-400' : 'text-blue-400'}`}>
                    <RefreshCw className={`${isPaused ? '' : 'animate-spin'}`} size={16} />
                    <span className="font-medium text-sm">{status}</span>
                </div>
                <div className="flex items-center gap-4">
                    <span className="text-zinc-400 font-mono text-sm">{progress}%</span>
                    <button onClick={onCancel} className="text-zinc-500 hover:text-red-400 transition-colors" title="Cancel Transfer">
                        <X size={18} />
                    </button>
                    {canPause && (
                        <button onClick={onPauseToggle} className="text-zinc-500 hover:text-white transition-colors" title={isPaused ? "Resume" : "Pause"}>
                            {isPaused ? <Play size={18} /> : <Pause size={18} />}
                        </button>
                    )}
                </div>
            </div>
            <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                <div
                    className={`h-full transition-all duration-300 ease-out rounded-full ${isPaused ? 'bg-yellow-500 opacity-50' : 'bg-blue-500'}`}
                    style={{ width: `${progress}%` }}
                />
            </div>
        </div>
    );
};

// Cloud Backup Component
const CloudBackupManager = ({ showStatus, googleDetection, setGoogleDetection, requirePassword, accountPasswords }) => {
    // Lazy import IPC
    const { ipcRenderer } = window.require('electron');

    const [googleConnected, setGoogleConnected] = useState(false);
    const [googleEmail, setGoogleEmail] = useState(null);
    const [isGoogleConnecting, setIsGoogleConnecting] = useState(false);

    const handleGoogleLogin = async () => {
        setIsGoogleConnecting(true);
        try {
            const res = await ipcRenderer.invoke('google-login');
            if (res.success) {
                setGoogleConnected(true);
                const userRes = await ipcRenderer.invoke('get-google-user');
                if (userRes.success && userRes.connected) {
                    setGoogleEmail(userRes.profile?.email || null);
                }
                return { success: true };
            } else {
                showStatus(res.error || "Connection failed", 'error');
                return { success: false, error: res.error };
            }
        } catch (e) {
            const msg = e.message || "Connection failed";
            if (!msg.includes('CANCELLED') && !msg.includes('Timeout waiting')) {
                 showStatus(msg, 'error');
            }
            return { success: false, error: msg };
        } finally {
            setIsGoogleConnecting(false);
        }
    };


    // Global transfer state from Zustand store (persists across navigation)
    const {
        status, progress, progressStatus, isPaused, canPause,
        pausedSessionId, pendingSession,
        setTransferStatus, startTransfer, pauseTransfer, resumeTransfer,
        completeTransfer, cancelTransfer: cancelTransferState,
        setPendingSession, clearPendingSession
    } = useTransferStore();

    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState(null);
    const [backups, setBackups] = useState([]);
    const [showBackupModal, setShowBackupModal] = useState(false);
    const [showRestoreList, setShowRestoreList] = useState(false);
    const [isDeleteMode, setIsDeleteMode] = useState(false);

    // Network connectivity state
    const [isOnline, setIsOnline] = useState(navigator.onLine);

    useEffect(() => {
        const handleOnline = () => setIsOnline(true);
        const handleOffline = () => setIsOnline(false);
        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, []);

    // Data Size State
    const [dataSize, setDataSize] = useState('0 B');

    // Backup Form
    const [backupName, setBackupName] = useState('');
    const [backupDesc, setBackupDesc] = useState('');

    // IPC listeners are now at App.jsx root - no need to set them up here
    useEffect(() => {
        checkConnection();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const checkConnection = async () => {
        try {
            // Fetch Data Size immediately (independent os Drive status)
            const size = await ipcRenderer.invoke('get-data-size');
            setDataSize(size);

            // Check for pending (paused) session first
            const pendingRes = await ipcRenderer.invoke('get-pending-session');
            if (pendingRes.success && pendingRes.session) {
                setPendingSession(pendingRes.session);
            }

            // Check connection FIRST via get-google-user
            const userRes = await ipcRenderer.invoke('get-google-user');
            if (userRes.success && userRes.connected) {
                setGoogleConnected(true);
                setGoogleEmail(userRes.profile?.email || null);
                
                // Fetch Google Drive backups now that we're verified to be connected
                const res = await ipcRenderer.invoke('get-backups');
                if (res.success) {
                    setBackups(res.backups);
                }
            } else {
                setGoogleConnected(false);
                setGoogleEmail(null);
                setBackups([]);
            }
        } catch {
            setGoogleConnected(false);
        } finally {
            setIsLoading(false);
        }
    };

    const handleConnect = async () => {
        setError(null);
        const result = await handleGoogleLogin();
        if (result.success) {
            // Refresh Backup list
            const listRes = await ipcRenderer.invoke('get-backups');
            if (listRes.success) setBackups(listRes.backups);

            // Fetch Data Size
            const size = await ipcRenderer.invoke('get-data-size');
            setDataSize(size);
        } else {
            setError(result.error || "Connection failed");
        }
    };

    const handleStartBackup = () => {
        // Pre-fill default name
        const date = new Date();
        setBackupName(`Backup ${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
        setBackupDesc('');
        setShowBackupModal(true);
    };

    const handleConfirmBackup = async () => {
        setShowBackupModal(false);
        startTransfer('backup');
        setError(null);
        try {
            const result = await ipcRenderer.invoke('create-backup', { name: backupName, description: backupDesc });

            if (result.paused) {
                // Keep progress bar visible but mark as paused
                pauseTransfer(result.sessionId);
                showStatus('Backup paused. You can resume later.', 'info');
                return; // Don't reset status - keep progress bar visible
            }

            if (result.success) {
                completeTransfer();
                showStatus('Backup created successfully!', 'success');
                // Refresh list
                const listRes = await ipcRenderer.invoke('get-backups');
                if (listRes.success) setBackups(listRes.backups);
                // Refresh data size too
                const size = await ipcRenderer.invoke('get-data-size');
                setDataSize(size);
            } else if (result.cancelled) {
                throw new Error('CANCELLED');
            } else {
                throw new Error(result.error || "Backup failed");
            }
        } catch (e) {
            const msg = e.message || '';
            const isGoogleError = msg.includes('Google OAuth Error') || msg.includes('CANCELLED') || msg.includes('Timeout waiting');
            
            if (!isGoogleError) {
                setTransferStatus('error');
                setError(e.message);
                showStatus(e.message, 'error');
            } else {
                completeTransfer();
            }
        }
    };

    const handleRestore = async (fileId) => {
        const confirmed = await ipcRenderer.invoke('show-confirm-dialog', 'WARNING: This will PERMANENTLY DELETE all your current data and replace it with the selected backup. This action cannot be undone. Continue?', 'restore-warning');
        if (!confirmed) return;

        setShowRestoreList(false);
        startTransfer('restore');
        setError(null);
        try {
            const result = await ipcRenderer.invoke('restore-backup', { fileId });

            if (result.paused) {
                // Keep progress bar visible but mark as paused
                pauseTransfer(result.sessionId);
                showStatus('Restore paused. You can resume later.', 'info');
                return; // Don't reset status - keep progress bar visible
            }

            if (result.success) {
                completeTransfer();
                showStatus('Restore complete! Reloading...', 'success');
                // Main process reloads, but just in case
                setTimeout(() => window.location.reload(), 2000);
            } else if (result.cancelled) {
                throw new Error('CANCELLED');
            } else {
                throw new Error(result.error);
            }
        } catch (e) {
            const msg = e.message || '';
            const isGoogleError = msg.includes('Google OAuth Error') || msg.includes('CANCELLED') || msg.includes('Timeout waiting');

            if (!isGoogleError) {
                setTransferStatus('error');
                setError(e.message);
                showStatus("Restore failed: " + e.message, 'error');
            } else {
                completeTransfer();
            }
        }
    };

    const handleCancelTransfer = async () => {
        try {
            await ipcRenderer.invoke('cancel-transfer');
            // Immediately update UI via global store
            cancelTransferState();
            showStatus('Transfer cancelled.', 'normal');
        } catch (e) {
            console.error("Failed to cancel:", e);
        }
    };

    const handlePauseToggle = async () => {
        try {
            if (isPaused && pausedSessionId) {
                // Resume using the session-based system
                resumeTransfer();

                const result = await ipcRenderer.invoke('resume-session', { sessionId: pausedSessionId });

                if (result.paused) {
                    // Paused again
                    pauseTransfer(result.sessionId);
                } else if (result.cancelled) {
                    throw new Error('CANCELLED');
                } else if (result.success) {
                    completeTransfer();
                    showStatus('Transfer completed!', 'success');
                    checkConnection(); // Refresh
                } else {
                    throw new Error(result.error || 'Resume failed');
                }
            } else {
                // Pause - this will trigger the abort and return paused result
                await ipcRenderer.invoke('pause-transfer');
                // The paused state will be set by the callback from create-backup/restore-backup
            }
        } catch (e) {
            console.error("Failed to toggle pause:", e);
            setTransferStatus('error');
            setError(e.message);
            showStatus('Transfer failed: ' + e.message, 'error');
        }
    };


    const handleDeleteBackup = async (fileId, e) => {
        e.stopPropagation();
        const confirmed = await ipcRenderer.invoke('show-confirm-dialog', 'Are you sure you want to permanently delete this backup?', 'delete-backup');
        if (!confirmed) return;

        // Optimistic UI update
        const originalBackups = [...backups];
        setBackups(backups.filter(b => b.id !== fileId));

        try {
            const result = await ipcRenderer.invoke('delete-backup', { fileId });
            if (result.success) {
                showStatus('Backup deleted successfully', 'success');
            } else {
                throw new Error(result.error);
            }
        } catch (err) {
            setBackups(originalBackups); // Revert
            showStatus('Failed to delete backup: ' + err.message, 'error');
        }
    };

    // === PENDING SESSION HANDLERS ===

    const handleResumePending = async () => {
        if (!pendingSession) return;

        // Use store action to start with existing progress
        setTransferStatus(pendingSession.type === 'backup' ? 'backing_up' : 'restoring');
        clearPendingSession();

        try {
            const result = await ipcRenderer.invoke('resume-session', { sessionId: pendingSession.sessionId });

            if (result.paused) {
                showStatus('Transfer paused', 'info');
                completeTransfer();
                checkConnection();
            } else if (result.cancelled) {
                throw new Error('CANCELLED');
            } else if (result.success) {
                showStatus(pendingSession.type === 'backup' ? 'Backup completed!' : 'Restore completed!', 'success');
                completeTransfer();
                checkConnection();
            } else {
                throw new Error(result.error);
            }
        } catch (err) {
            if (err.message === 'CANCELLED') {
                completeTransfer();
                showStatus('Transfer cancelled.', 'normal');
            } else {
                setError(err.message);
                setTransferStatus('error');
                showStatus('Transfer failed: ' + err.message, 'error');
            }
        }
    };

    const handleCancelPending = async () => {
        if (!pendingSession) return;

        const confirmed = await ipcRenderer.invoke('show-confirm-dialog', 'Are you sure you want to cancel this pending transfer? All progress will be lost.', 'cancel-pending');
        if (!confirmed) return;

        try {
            await ipcRenderer.invoke('force-cancel-session', { sessionId: pendingSession.sessionId });
            clearPendingSession();
            showStatus('Pending transfer cancelled', 'info');
        } catch (err) {
            showStatus('Failed to cancel: ' + err.message, 'error');
        }
    };

    if (isLoading) {
        return (
            <div className="flex flex-col items-center justify-center p-8 bg-zinc-900/20 rounded-lg border border-zinc-800">
                <RefreshCw size={24} className="animate-spin text-zinc-500 mb-3" />
                <p className="text-zinc-500 text-sm">Loading...</p>
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {/* Connection Status */}
            {!googleConnected ? (
                <div className={`flex flex-col ${isGoogleConnecting ? 'items-start pt-2' : 'items-center justify-center p-8 rounded-xl border border-zinc-700/50 bg-zinc-900/50'}`}>
                    {!isGoogleConnecting && (
                        <p className="text-zinc-400 text-sm mb-5 text-center">
                            {!isOnline ? "Internet access not available" : 
                            (error === "Error: Can't Complete the Process!" ? "Error: Can't Complete the Process!" : 
                            error === "Internet access not available" ? "Internet access not available" : 
                            "Connect your Google Drive Account to Enable Cloud Backups & Restores")}
                        </p>
                    )}

                    {/* Primary CTA */}
                    <div className={`flex flex-row gap-3 ${isGoogleConnecting ? 'w-full max-w-sm' : 'w-fit'}`}>
                        {isGoogleConnecting ? (
                            <div className="flex gap-2 w-full">
                                <button
                                    disabled
                                    className="flex-1 px-6 py-2.5 bg-zinc-800 text-zinc-400 font-semibold rounded-full flex items-center justify-center gap-2 transition-colors cursor-default"
                                >
                                    <RefreshCw className="animate-spin" size={18} />
                                    Connecting...
                                </button>
                                <button
                                    onClick={() => {
                                        if(setIsGoogleConnecting) setIsGoogleConnecting(false);
                                        if (window.electron && window.electron.invoke) {
                                            window.electron.invoke('google-login-cancel').catch(() => { });
                                        } else {
                                            window.require('electron').ipcRenderer.invoke('google-login-cancel').catch(() => { });
                                        }
                                    }}
                                    className="px-6 py-2.5 bg-red-600/10 hover:bg-red-600/20 text-red-500 text-sm font-semibold rounded-full flex items-center justify-center gap-2 transition-colors"
                                >
                                    <X size={16} />
                                    Cancel
                                </button>
                            </div>
                        ) : (
                            <button
                                onClick={handleConnect}
                                className="px-6 py-2.5 bg-black hover:bg-zinc-900 border border-zinc-700/50 text-white font-medium rounded-full flex items-center justify-center gap-2 transition-colors flex-none"
                            >
                                <img src="./Google_Drive.svg" alt="Google Drive" className="w-5 h-5 object-contain" />
                                Connect to Google Drive
                            </button>
                        )}
                    </div>

                    {error && <p className="text-red-400 text-sm mt-3">{error}</p>}

                    {/* Use Same Google Account as — shown when not connected */}
                    {!isGoogleConnecting && googleDetection && googleDetection.length > 0 && (
                        <div className="mt-6 flex flex-col items-center">
                            <p className="text-xs text-zinc-400 mb-2 text-center">Use Same Google Account as:</p>
                            <div className="flex flex-wrap justify-center gap-2">
                                {googleDetection.map(d => (
                                    <button key={d.accountName} onClick={async () => {
                                        // Gate on the SOURCE account's password (the one we're copying Google auth FROM)
                                        const hasPwd = await window.electron.invoke('account-has-password', { accountName: d.accountName });
                                        if (hasPwd) {
                                            const ok = await requirePassword(d.accountName, `Enter password for "${d.accountName}" to continue`);
                                            if (!ok) return;
                                        }
                                        const res = await window.electron.invoke('copy-google-auth-to-current', { fromAccount: d.accountName, password: '' });
                                        if (res.success) {
                                            setGoogleDetection(null);
                                            // Refresh connection status
                                            const userRes = await ipcRenderer.invoke('get-google-user');
                                            if (userRes.success && userRes.connected) {
                                                setGoogleConnected(true);
                                                setGoogleEmail(userRes.profile?.email || null);
                                                const listRes = await ipcRenderer.invoke('get-backups');
                                                if (listRes.success) setBackups(listRes.backups);
                                            } else {
                                                setGoogleConnected(false);
                                            }
                                            showStatus('Google account linked!');
                                        } else {
                                            showStatus('Failed to link Google account.');
                                        }
                                    }} className="px-5 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-full text-sm transition-colors flex items-center justify-center gap-2 border border-zinc-700 shadow-sm">
                                        <span>
                                            <span className="flex items-center gap-1.5 inline-flex">
                                                <strong className="text-white">{d.accountName}</strong>
                                                {accountPasswords[d.accountName] && <Lock size={12} className="text-zinc-500" title="Password protected" />}
                                            </span>
                                            {d.email && <span className="text-zinc-400 ml-1">({d.email.substring(0, 2) + '*'.repeat(d.email.indexOf('@') - 4) + d.email.substring(d.email.indexOf('@') - 2)})</span>}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            ) : (
                <div>
                    {/* Pending Session Resume Prompt */}
                    {pendingSession && (
                        <div className="mb-4 p-4 bg-amber-500/10 border border-amber-500/30 rounded-lg">
                            <div className="flex items-center gap-3 mb-3">
                                <RefreshCw size={20} className="text-amber-400" />
                                <div>
                                    <p className="text-amber-300 font-medium">
                                        Pending {pendingSession.type === 'backup' ? 'Backup' : 'Restore'} Found
                                    </p>
                                    <p className="text-amber-400/70 text-sm">
                                        {pendingSession.progressPercent}% complete •
                                        {pendingSession.type === 'backup' ? ` "${pendingSession.backupName}"` : ' Download paused'}
                                    </p>
                                </div>
                            </div>
                            <div className="flex gap-2">
                                <button
                                    onClick={handleResumePending}
                                    className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black font-medium rounded-lg flex items-center gap-2 transition-colors"
                                >
                                    {pendingSession.type === 'backup' ? <Upload size={16} /> : <Download size={16} />}
                                    Resume
                                </button>
                                <button
                                    onClick={handleCancelPending}
                                    className="px-4 py-2 bg-zinc-700 hover:bg-zinc-600 text-white rounded-lg flex items-center gap-2 transition-colors"
                                >
                                    <X size={16} />
                                    Cancel & Delete
                                </button>
                            </div>
                        </div>
                    )}
                    <div className="flex items-center justify-between bg-green-500/10 border border-green-500/20 p-3 rounded-lg mb-4">
                        <div className="flex items-center gap-2 text-green-400">
                            <Check size={16} />
                            <span className="text-sm font-medium">
                                Connected to Google Drive{googleEmail && ` : ${googleEmail}`}
                            </span>
                        </div>
                        <button onClick={async () => {
                            await ipcRenderer.invoke('google-logout');
                            setGoogleConnected(false);
                            setGoogleEmail(null);
                            setBackups([]);
                            setDataSize('0 B');
                            if (setGoogleDetection) {
                                // Re-fetch google detection after logout
                                window.electron.invoke('detect-google-accounts').then(list => {
                                    if (list?.length) setGoogleDetection(list);
                                }).catch(() => { });
                            }
                        }} className="text-xs text-zinc-500 hover:text-zinc-300">Disconnect</button>
                    </div>

                    {/* Progress Bar / Active Transfer UI */}
                    {(status === 'backing_up' || status === 'restoring') && (
                        <ProgressBar
                            progress={progress}
                            status={progressStatus}
                            onCancel={handleCancelTransfer}
                            onPauseToggle={handlePauseToggle}
                            isPaused={isPaused}
                            canPause={canPause}
                        />
                    )}

                    <div className="relative">
                        {pendingSession && (
                            <div className="absolute inset-0 z-10 flex items-center justify-center bg-zinc-900/60 backdrop-blur-[2px] rounded-xl border border-amber-500/20">
                                <div className="text-amber-400 font-medium bg-amber-500/10 px-4 py-2 rounded-lg border border-amber-500/20 shadow-lg flex items-center gap-2">
                                    <AlertTriangle size={16} /> Choose suitable action with the pending backup to proceed.
                                </div>
                            </div>
                        )}
                        <div className={`grid grid-cols-3 gap-4 max-w-[680px] ${pendingSession ? 'opacity-50 pointer-events-none' : ''}`}>
                            <button
                                onClick={handleStartBackup}
                                disabled={status !== 'idle' || !!pendingSession}
                                className="p-4 bg-zinc-800 hover:bg-zinc-700 rounded-xl transition-all text-left group border border-zinc-700 hover:border-blue-500/50 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <div className="flex items-center justify-between mb-2">
                                    <span className="p-2 bg-blue-500/10 text-blue-400 rounded-lg group-hover:bg-blue-500 group-hover:text-white transition-colors">
                                        <UploadCloud size={20} />
                                    </span>
                                </div>
                                <div className="font-medium flex items-center whitespace-nowrap">
                                    Backup Now
                                    <span className="ml-2 text-xs text-blue-400 font-mono bg-blue-500/10 px-1.5 py-0.5 rounded flex items-baseline gap-0.5">
                                        {dataSize.split(' ')[0]}
                                        <span className="text-[10px] opacity-80">{dataSize.split(' ')[1]}</span>
                                    </span>
                                </div>
                                <div className="text-xs text-secondary mt-1">Export current data to Drive</div>
                            </button>

                            <button
                                onClick={() => setShowRestoreList(true)}
                                disabled={status !== 'idle' || backups.length === 0 || !!pendingSession}
                                className="p-4 bg-zinc-800 hover:bg-zinc-700 rounded-xl transition-all text-left group border border-zinc-700 hover:border-purple-500/50 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <div className="flex items-center justify-between mb-2">
                                    <span className="p-2 bg-purple-500/10 text-purple-400 rounded-lg group-hover:bg-purple-500 group-hover:text-white transition-colors">
                                        <DownloadCloud size={20} />
                                    </span>
                                    <span className="text-xs font-mono bg-zinc-900 px-2 py-1 rounded text-zinc-500">
                                        {backups.length} available
                                    </span>
                                </div>
                                <div className="font-medium">Restore Backup</div>
                                <div className="text-xs text-secondary mt-1">Import data from Drive</div>
                            </button>

                            <button
                                onClick={() => { setShowRestoreList(true); setIsDeleteMode(true); }}
                                disabled={status !== 'idle' || backups.length === 0 || !!pendingSession}
                                className="p-4 bg-zinc-800 hover:bg-zinc-700 rounded-xl transition-all text-left group border border-zinc-700 hover:border-red-500/50 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <div className="flex items-center justify-between mb-2">
                                    <span className="p-2 bg-red-500/10 text-red-400 rounded-lg group-hover:bg-red-500 group-hover:text-white transition-colors">
                                        <Trash2 size={20} />
                                    </span>
                                </div>
                                <div className="font-medium">Delete Backup</div>
                                <div className="text-xs text-secondary mt-1">Remove old backups</div>
                            </button>
                        </div>
                    </div>

                    {error && (
                        <div className="mt-4 flex items-center gap-2 text-red-400 bg-red-500/10 p-3 rounded-lg">
                            <AlertTriangle size={16} />
                            <span className="text-sm">{error}</span>
                        </div>
                    )}
                </div>
            )
            }

            {/* Backup Modal */}
            {
                showBackupModal && (
                    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                        <div className="bg-surface border border-zinc-700 rounded-xl w-full max-w-md p-6 shadow-2xl">
                            <h3 className="text-xl font-bold mb-4">New Backup</h3>

                            <div className="space-y-4">
                                <div>
                                    <label className="block text-sm font-medium text-secondary mb-1">Backup Name</label>
                                    <input
                                        type="text"
                                        value={backupName}
                                        onChange={(e) => setBackupName(e.target.value)}
                                        className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500"
                                        placeholder="e.g. Before Exam"
                                        autoFocus
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-secondary mb-1">Description (Optional)</label>
                                    <textarea
                                        value={backupDesc}
                                        onChange={(e) => setBackupDesc(e.target.value)}
                                        className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 focus:outline-none focus:border-blue-500 h-20 resize-none"
                                        placeholder="Notes about this backup..."
                                    />
                                </div>
                            </div>

                            <div className="flex justify-end gap-3 mt-6">
                                <button
                                    onClick={() => setShowBackupModal(false)}
                                    className="px-4 py-2 hover:bg-zinc-700 rounded-lg transition-colors"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={handleConfirmBackup}
                                    disabled={!backupName.trim()}
                                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    Start Backup
                                </button>
                            </div>
                        </div>
                    </div>
                )
            }

            {/* Restore/Delete List Modal */}
            {
                showRestoreList && (
                    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                        <div className="bg-surface border border-zinc-700 rounded-xl w-full max-w-2xl p-6 shadow-2xl max-h-[80vh] flex flex-col">
                            <div className="flex justify-between items-center mb-4">
                                <h3 className="text-xl font-bold">{isDeleteMode ? 'Delete Backups' : 'Select Backup to Restore'}</h3>
                                <button onClick={() => { setShowRestoreList(false); setIsDeleteMode(false); }} className="text-zinc-500 hover:text-white"><X size={20} /></button>
                            </div>

                            <div className="flex-1 overflow-y-auto space-y-2 pr-2 custom-scrollbar">
                                {backups.length === 0 ? (
                                    <div className="text-center py-12 text-zinc-500">
                                        No backups found.
                                    </div>
                                ) : (
                                    backups.map((b) => (
                                        <div key={b.id} className={`p-4 bg-zinc-900 border border-zinc-800 rounded-lg transition-colors flex items-center justify-between group ${isDeleteMode ? 'hover:border-red-500/50' : 'hover:border-purple-500/50'}`}>
                                            <div>
                                                <div className="font-medium text-white mb-1">{b.name || 'Untitled Backup'}</div>
                                                <div className="text-sm text-secondary flex items-center gap-4">
                                                    <span>{new Date(b.timestamp || b.createdTime).toLocaleString()}</span>
                                                    {b.sizeBytes && <span>{(b.sizeBytes / 1024 / 1024).toFixed(2)} MB</span>}
                                                    {b.sourceAccount && (
                                                        <span className="flex items-center gap-1 text-xs bg-zinc-800 border border-zinc-700 px-2 py-0.5 rounded">
                                                            <svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
                                                            {b.sourceAccount}
                                                        </span>
                                                    )}
                                                </div>
                                                {b.description && (
                                                    <div className="text-xs text-zinc-500 mt-2 italic">{b.description}</div>
                                                )}
                                            </div>

                                            {isDeleteMode ? (
                                                <button
                                                    onClick={(e) => handleDeleteBackup(b.id, e)}
                                                    className="px-3 py-1.5 bg-zinc-800 hover:bg-red-600 hover:text-white text-red-400 rounded text-sm transition-colors border border-zinc-700 group-hover:border-red-500/50 flex items-center gap-2"
                                                >
                                                    <Trash2 size={14} /> Delete
                                                </button>
                                            ) : (
                                                <button
                                                    onClick={() => handleRestore(b.id)}
                                                    className="px-3 py-1.5 bg-zinc-800 hover:bg-purple-600 hover:text-white rounded text-sm transition-colors border border-zinc-700 group-hover:border-purple-500/50"
                                                >
                                                    Restore
                                                </button>
                                            )}
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    </div>
                )
            }

        </div >
    );
};

// Abandoned Data Scanner Component
const AbandonedDataScanner = ({ showStatus }) => {
    const { ipcRenderer } = window.require('electron');
    const [isScanning, setIsScanning] = useState(false);
    const [scanResults, setScanResults] = useState(null);
    const formatSize = (bytes) => {
        if (!bytes || bytes === 0) return '0 B';
        const k = 1024;
        const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(i < 2 ? 1 : 2)) + ' ' + sizes[i];
    };


    const handleScan = async () => {
        setIsScanning(true);
        try {
            const results = await ipcRenderer.invoke('scan-abandoned-data');
            setScanResults(results);
            if (results.items.length === 0) {
                showStatus('No abandoned data found.', 'success');
            }
        } catch (error) {
            console.error(error);
            showStatus('Scan failed: ' + error.message, 'error');
        } finally {
            setIsScanning(false);
        }
    };

    const handleClearAll = async () => {
        if (!scanResults || scanResults.items.length === 0) return;

        setIsScanning(true);
        try {
            const res = await ipcRenderer.invoke('clear-abandoned-data', scanResults.items);
            if (res.success) {
                showStatus(`Cleared ${res.deletedCount} items (${formatSize(res.freedSpace)} freed)`, 'success');
                setScanResults(null);
            } else {
                showStatus('Failed to clear data: ' + res.error, 'error');
            }
        } catch (error) {
            showStatus('Error: ' + error.message, 'error');
        } finally {
            setIsScanning(false);
        }
    };

    return (
        <div className="space-y-4">
            {!scanResults ? (
                <div className="flex justify-center">
                    <button
                        onClick={handleScan}
                        disabled={isScanning}
                        className="px-6 py-3 bg-orange-600 hover:bg-orange-700 text-white rounded-lg flex items-center gap-2 transition-colors disabled:opacity-50"
                    >
                        {isScanning ? <RefreshCw className="animate-spin" size={20} /> : <Database size={20} />}
                        {isScanning ? 'Scanning...' : 'Scan for Abandoned Data'}
                    </button>
                </div>
            ) : (
                <div className="animate-in fade-in slide-in-from-top-2">
                    <div className="flex items-center justify-between mb-4 bg-zinc-900/50 p-4 rounded-lg border border-zinc-800">
                        <div>
                            <div className="text-lg font-bold text-white mb-1">
                                {scanResults.items.length} Items Found
                            </div>
                            <div className="text-sm text-zinc-400">
                                Total Size: <span className="text-orange-400 font-mono">{formatSize(scanResults.totalSize)}</span>
                            </div>
                        </div>
                        <div className="flex gap-3">
                            <button
                                onClick={() => setScanResults(null)}
                                className="px-4 py-2 hover:bg-zinc-700 rounded-lg text-sm"
                            >
                                Cancel
                            </button>
                            {scanResults.items.length > 0 && (
                                <button
                                    onClick={handleClearAll}
                                    disabled={isScanning}
                                    className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium flex items-center gap-2"
                                >
                                    <Trash2 size={16} />
                                    Clear All
                                </button>
                            )}
                        </div>
                    </div>

                    {scanResults.items.length > 0 && (
                        <div className="max-h-60 overflow-y-auto bg-zinc-900 border border-zinc-800 rounded-lg custom-scrollbar">
                            {scanResults.items.map((item, idx) => (
                                <div key={idx} className="flex items-center justify-between p-3 border-b border-zinc-800 last:border-0 text-sm hover:bg-zinc-800/50">
                                    <div className="flex items-center gap-3 overflow-hidden">
                                        <div className={`p-1.5 rounded ${item.type.includes('Music') ? 'bg-purple-500/20 text-purple-400' : 'bg-blue-500/20 text-blue-400'}`}>
                                            {item.type.includes('Music') ? <Play size={14} /> : <Database size={14} />}
                                        </div>
                                        <div className="truncate">
                                            <div className="text-zinc-300 truncate">{item.name}</div>
                                        </div>
                                    </div>
                                    <div className="text-zinc-500 font-mono text-xs whitespace-nowrap ml-4">
                                        {(item.size / 1024).toFixed(1)} KB
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

function InlineModelManager({ provider, apiKey, savedModels, onSave }) {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);
    const [selected, setSelected] = useState(savedModels);
    const [error, setError] = useState('');
    const [saved, setSaved] = useState(false);
    const [filter, setFilter] = useState('all'); // 'all' | 'free' | 'paid'

    const isOpenRouter = provider === 'openrouter';

    // Fetch the actual live key from keytar in case providerInputs is stale
    const [liveKey, setLiveKey] = useState(apiKey || '');
    useEffect(() => {
        if (window.electron?.aiProvider?.getRawKey) {
            window.electron.aiProvider.getRawKey(provider).then(r => {
                if (r?.key) setLiveKey(r.key);
            }).catch(() => {});
        }
    }, [provider]);
    const effectiveKey = liveKey || apiKey;

    // For OpenRouter: fetch full model list once on mount, then filter client-side
    const [orCache, setOrCache] = useState([]);
    useEffect(() => {
        if (!isOpenRouter) return;
        setLoading(true);
        fetch('https://openrouter.ai/api/v1/models')
            .then(r => r.json())
            .then(d => {
                const maps = (d.data || []).map(m => {
                    const desc = m.description || '';
                    const descLower = desc.toLowerCase();
                    const idLower = m.id.toLowerCase();
                    const arch = m.architecture || {};
                    const pricing = m.pricing || {};
                    const topProvider = m.top_provider || {};
                    const supportedParams = m.supported_parameters || [];
                    
                    const inMods = arch.input_modalities || [];
                    const outMods = arch.output_modalities || [];
                    const modalityStr = (arch.modality || '').toLowerCase();
                    
                    const mediaImageIn = inMods.includes('image') || modalityStr.includes('image') || modalityStr.includes('vision') || idLower.includes('vision') || descLower.includes('vision');
                    const mediaImageOut = outMods.includes('image');
                    
                    // Audio/Video logic
                    const otherIn = [];
                    if (inMods.includes('audio') || modalityStr.includes('audio')) otherIn.push('Audio');
                    if (inMods.includes('video') || modalityStr.includes('video')) otherIn.push('Video');
                    
                    const otherOut = [];
                    if (outMods.includes('audio') || modalityStr.includes('audio')) otherOut.push('Audio');
                    if (outMods.includes('video') || modalityStr.includes('video')) otherOut.push('Video');
                    
                    const isFocusOnVision = mediaImageIn || mediaImageOut || otherIn.includes('Video');
                    
                    // Web search logic: either explicitly supported in parameters, explicitly priced, or in the name/description
                    const hasWebCost = pricing.web_search && pricing.web_search !== "0";
                    const hasTools = supportedParams.includes('tools');
                    const isFocusOnWeb = hasWebCost || hasTools || idLower.includes(':online') || descLower.includes('internet search') || descLower.includes('web search');

                    const promptPrice = parseFloat(pricing.prompt ?? '1');
                    const completionPrice = parseFloat(pricing.completion ?? '1');
                    const isFreeModel = promptPrice === 0 && completionPrice === 0;
                    
                    // Format price as "$X.XX/1M" for display (price is per-token, multiply by 1M)
                    const fmtPrice = (p) => {
                        if (p === 0) return '$0';
                        const per1M = p * 1_000_000;
                        if (per1M < 0.01) return `<$0.01/1M`;
                        return `$${per1M % 1 === 0 ? per1M.toFixed(0) : per1M.toPrecision(3)}/1M`;
                    };
                    const pricingLabel = isFreeModel ? 'FREE' : `${fmtPrice(promptPrice)} in · ${fmtPrice(completionPrice)} out`;
                    
                    return { 
                        id: m.id, 
                        displayName: m.name || m.id,
                        inputTokenLimit: m.context_length || topProvider.context_length || null,
                        outputTokenLimit: topProvider.max_completion_tokens || null,
                        supportsVision: isFocusOnVision,
                        mediaImageIn: mediaImageIn,
                        mediaImageOut: mediaImageOut,
                        mediaOtherIn: otherIn.length > 0 ? otherIn.join(', ') : false,
                        mediaOtherOut: otherOut.length > 0 ? otherOut.join(', ') : false,
                        webSearch: Boolean(isFocusOnWeb),
                        description: desc || 'N/A',
                        isFree: isFreeModel,
                        pricingLabel,
                    };
                })
                // Free models pinned first in default view
                .sort((a, b) => (b.isFree ? 1 : 0) - (a.isFree ? 1 : 0));
                setOrCache(maps);
                setResults(maps);
            })
            .catch(() => setError('Failed to load OpenRouter models. Check your internet.'))
            .finally(() => setLoading(false));
    }, [isOpenRouter]);

    // For OpenRouter: client-side filter as user types + pricing filter
    useEffect(() => {
        if (!isOpenRouter) return;
        let pool = orCache;
        if (query.trim()) {
            const q = query.toLowerCase();
            pool = pool.filter(m => m.id.toLowerCase().includes(q) || m.displayName.toLowerCase().includes(q));
        }
        if (filter === 'free') pool = pool.filter(m => m.isFree);
        else if (filter === 'paid') pool = pool.filter(m => !m.isFree);
        setResults(pool);
    }, [query, orCache, isOpenRouter, filter]);

    const toggle = (m) => {
        setSelected(prev => {
            const already = prev.some(x => x.id === m.id);
            if (already) return prev.filter(x => x.id !== m.id);
            if (prev.length >= 40) return prev;
            return [...prev, m];
        });
        setSaved(false);
    };

    const handleSave = () => {
        onSave(selected);
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
    };

    return (
        <div className="rounded-xl border border-blue-500/20 bg-zinc-950 overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
                <div>
                    <span className="text-sm font-semibold text-white">OpenRouter Model Library</span>
                    <span className="ml-2 text-xs text-zinc-500">All publicly available OpenRouter models</span>
                </div>
                <div className="flex items-center gap-2">
                    {/* Pricing filter pills — OpenRouter only */}
                    {isOpenRouter && (
                        <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-full p-0.5">
                            {[['all', 'All'], ['free', '🟢 Free'], ['paid', '💰 Paid']].map(([val, label]) => (
                                <button
                                    key={val}
                                    onClick={() => setFilter(val)}
                                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-all ${
                                        filter === val
                                            ? 'bg-blue-600 text-white shadow-sm'
                                            : 'text-zinc-400 hover:text-white'
                                    }`}
                                >{label}</button>
                            ))}
                        </div>
                    )}
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full border ${
                        selected.length >= 40 ? 'bg-orange-500/10 border-orange-500/30 text-orange-400' : 'bg-blue-500/10 border-blue-500/30 text-blue-400'
                    }`}>{selected.length}/40</span>
                </div>
            </div>

            {/* Search */}
            <div className="p-3 border-b border-zinc-800">
                <div className="relative">
                    <input
                        type="text"
                        autoFocus
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        placeholder="Filter OpenRouter models..."
                        className="w-full bg-black border border-zinc-700 rounded-lg px-4 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500 transition-colors placeholder:text-zinc-600 pr-10"
                    />
                    {loading && <div className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />}
                </div>
                {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
            </div>

            {/* Results list */}
            <div className="overflow-y-auto" style={{ maxHeight: '260px' }}>
                {results.length === 0 && !loading && (
                    <div className="p-6 text-center text-zinc-500 text-sm">
                        {!query ? 'Loading models…' : 'No results.'}
                    </div>
                )}
                {results.map(m => {
                    const isSelected = selected.some(x => x.id === m.id);
                    return (
                        <button
                            key={m.id}
                            onClick={() => toggle(m)}
                            className={`w-full flex items-center justify-between px-4 py-2.5 text-left transition-colors border-b border-zinc-800/50 last:border-0 ${
                                isSelected ? 'bg-blue-600/10' : 'hover:bg-zinc-900'
                            }`}
                        >
                            <div className="overflow-hidden flex-1 min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                    <span className={`text-sm font-medium truncate ${isSelected ? 'text-blue-300' : 'text-zinc-300'}`}>{m.displayName}</span>
                                    {/* FREE / PAID badge — OpenRouter only */}
                                    {isOpenRouter && m.pricingLabel && (
                                        m.isFree ? (
                                            <span className="flex-shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-green-500/15 text-green-400 border border-green-500/25">FREE</span>
                                        ) : (
                                            <span className="flex-shrink-0 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-amber-500/10 text-amber-400/80 border border-amber-500/20">{m.pricingLabel}</span>
                                        )
                                    )}
                                </div>
                                {m.displayName !== m.id && <div className="text-[10px] text-zinc-600 truncate mt-0.5">{m.id}</div>}
                            </div>
                            <div className={`ml-3 flex-shrink-0 w-5 h-5 rounded-md flex items-center justify-center ${
                                isSelected ? 'bg-blue-500/20 text-blue-400' : 'bg-zinc-800 text-zinc-500'
                            }`}>
                                {isSelected ? <Check size={12} /> : <Plus size={12} />}
                            </div>
                        </button>
                    );
                })}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between px-4 py-3 border-t border-zinc-800 bg-zinc-900/50">
                <div className="text-xs text-zinc-500">
                    {selected.length > 0
                        ? `${selected.length} model${selected.length !== 1 ? 's' : ''} selected`
                        : 'No models selected'}
                </div>
                <button
                    onClick={handleSave}
                    className={`px-5 py-1.5 text-sm font-semibold rounded-lg transition-all ${
                        saved
                            ? 'bg-green-600/20 text-green-400 border border-green-500/30'
                            : 'bg-blue-600 hover:bg-blue-500 text-white shadow-sm shadow-blue-900/30'
                    }`}
                >
                    {saved ? '✓ Saved!' : 'Save Models'}
                </button>
            </div>
        </div>
    );
}
// ─── SVG icons (inline, no external deps) for AI Chat Preview ─────────────────
const IconPaperclip = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66L9.41 17.41a2 2 0 0 1-2.83-2.83l8.49-8.48" />
  </svg>
);
const IconGlobe = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" />
    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
  </svg>
);
const IconZap = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
);
const IconChevronUpSVG = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="18 15 12 9 6 15" />
  </svg>
);
const IconSendSVG = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="19" x2="12" y2="5" /><polyline points="5 12 12 5 19 12" />
  </svg>
);
const IconSettingsSVG = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);
const IconEditSVG = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);
const IconPlusSVG = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
  </svg>
);

const AiColorRow = ({ label, themeKey, value, onChange }) => (
  <div style={aiChatPreviewStyles.colorRow}>
    <style>{`
      .ai-color-input {
        -webkit-appearance: none;
        border: none;
        padding: 0;
        overflow: hidden;
      }
      .ai-color-input::-webkit-color-swatch-wrapper {
        padding: 0;
      }
      .ai-color-input::-webkit-color-swatch {
        border: none;
        border-radius: 50%;
      }
    `}</style>
    <label style={aiChatPreviewStyles.colorLabel}>{label}</label>
    <div style={aiChatPreviewStyles.colorInputWrap}>
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(themeKey, e.target.value)}
        style={aiChatPreviewStyles.colorSwatch}
        className="ai-color-input"
      />
    </div>
  </div>
);

const ChatPreview = ({ theme }) => {
  return (
    <div style={{ ...aiChatPreviewStyles.chatWindow, background: theme.aiBg }}>
      {/* Top bar */}
      <div style={{ ...aiChatPreviewStyles.topBar, background: theme.topBar }}>
        <div style={aiChatPreviewStyles.topBarLeft}>
          <img src="./AI Logo.png" alt="Orbit" width={28} height={28} style={{ borderRadius: "6px", objectFit: "contain" }} />
          <div>
            <div style={aiChatPreviewStyles.topBarTitle}>New Chat</div>
            <div style={aiChatPreviewStyles.topBarSub}>Orbit AI Assistant</div>
          </div>
        </div>
        <div style={aiChatPreviewStyles.topBarActions}>
          <button style={aiChatPreviewStyles.iconBtn}><IconSettingsSVG /></button>
          <button style={aiChatPreviewStyles.iconBtn}><IconEditSVG /></button>
          <button style={aiChatPreviewStyles.iconBtn}><IconPlusSVG /></button>
        </div>
      </div>

      {/* Messages */}
      <div style={aiChatPreviewStyles.messages}>
        {/* User bubble */}
        <div style={aiChatPreviewStyles.userRow}>
          <div style={{ ...aiChatPreviewStyles.userBubble, background: theme.userBubble }}>
            do apps really listen to us
          </div>
        </div>

        {/* AI response */}
        <div style={aiChatPreviewStyles.aiRow}>
          <span style={aiChatPreviewStyles.aiText}>no</span>
        </div>

        {/* User bubble 2 */}
        <div style={aiChatPreviewStyles.userRow}>
          <div style={{ ...aiChatPreviewStyles.userBubble, background: theme.userBubble }}>
            then why do ads show things i just talked about
          </div>
        </div>

        {/* AI response 2 */}
        <div style={aiChatPreviewStyles.aiRow}>
          <span style={aiChatPreviewStyles.aiText}>coincidence</span>
        </div>
      </div>

      {/* Bottom input area */}
      <div style={{ ...aiChatPreviewStyles.inputArea, background: theme.inputArea }}>
        <div style={aiChatPreviewStyles.inputField}>
          <span style={aiChatPreviewStyles.inputTyped}>hey why is my microphone icon glowing!!!</span>
        </div>
        <div style={aiChatPreviewStyles.inputControls}>
          {/* Left side: icon trio pill + model pill */}
          <div style={aiChatPreviewStyles.leftControls}>
            <div style={{ ...aiChatPreviewStyles.iconTrioPill, background: theme.pillOptions }}>
              <span style={aiChatPreviewStyles.pillLabel}>Options</span>
            </div>
            <div style={{ ...aiChatPreviewStyles.iconTrioPill, background: theme.modelPill }}>
              <span style={aiChatPreviewStyles.pillLabel}>Model</span>
            </div>
          </div>
          {/* Send button — uses sendButton color from theme */}
          <button style={{ ...aiChatPreviewStyles.sendBtn, background: theme.sendButton, color: "#ffffff" }}>
            <IconSendSVG />
          </button>
        </div>
      </div>
    </div>
  );
}

const aiChatPreviewStyles = {
  colorRow: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "12px",
  },
  colorLabel: {
    fontSize: "14px",
    color: "#aaa",
    maxWidth: "200px",
    lineHeight: 1.35,
  },
  colorInputWrap: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
  },
  colorSwatch: {
    width: "36px",
    height: "36px",
    border: "1px solid rgba(255,255,255,0.8)",
    borderRadius: "50%",
    cursor: "pointer",
    padding: 0,
    background: "none",
  },
  colorHex: {
    fontSize: "12px",
    color: "#555",
    fontFamily: "monospace",
    width: "60px",
  },
  chatWindow: {
    borderRadius: "16px",
    overflow: "hidden",
    display: "flex",
    flexDirection: "column",
    border: "1px solid #222",
    width: "420px",
    height: "500px",
    boxShadow: "0 20px 50px rgba(0,0,0,0.3)",
  },
  topBar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "12px 16px",
    borderBottom: "1px solid #1e1e1e",
  },
  topBarLeft: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  topBarTitle: {
    fontSize: "14px",
    fontWeight: 600,
    color: "#e8e8e8",
    lineHeight: 1.2,
  },
  topBarSub: {
    fontSize: "11px",
    color: "#555",
    lineHeight: 1.2,
  },
  topBarActions: {
    display: "flex",
    gap: "4px",
  },
  iconBtn: {
    background: "none",
    border: "none",
    color: "#555",
    cursor: "pointer",
    padding: "6px",
    borderRadius: "6px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  messages: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    gap: "20px",
    padding: "20px 16px",
    overflowY: "auto",
  },
  userRow: {
    display: "flex",
    justifyContent: "flex-end",
  },
  userBubble: {
    borderRadius: "14px",
    padding: "9px 14px",
    fontSize: "14px",
    color: "#fff",
    maxWidth: "75%",
    lineHeight: 1.4,
  },
  aiRow: {
    display: "flex",
    justifyContent: "flex-start",
    paddingLeft: "2px",
  },
  aiText: {
    fontSize: "14px",
    color: "#c8c8c8",
    lineHeight: 1.55,
    maxWidth: "88%",
  },
  inputArea: {
    padding: "6px 12px 8px",
    borderTop: "1px solid #1e1e1e",
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  inputField: {
    padding: "4px 4px 2px",
  },
  inputTyped: {
    fontSize: "13px",
    color: "#d0d0d0",
  },
  inputControls: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  },
  leftControls: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
  },
  iconTrioPill: {
    display: "flex",
    alignItems: "center",
    borderRadius: "999px",
    padding: "1px 20px",
    gap: "2px",
  },
  pillLabel: {
    fontSize: "12px",
    color: "#aaa",
    padding: "2px 6px",
    userSelect: "none",
  },
  sendBtn: {
    border: "none",
    borderRadius: "999px",
    width: "34px",
    height: "34px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    color: "#888",
    flexShrink: 0,
    transition: "opacity 0.15s",
  },
};

export default Settings;
