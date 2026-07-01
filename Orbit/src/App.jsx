import { useState, useRef, useEffect, useCallback, Suspense, lazy } from 'react';
import Navbar from './components/Navbar';
import FloatingProfileIcon from './components/FloatingProfileIcon';
import ErrorBoundary from './components/ErrorBoundary';
import NoteLoadingScreen from './components/NoteLoadingScreen';
// import NoteEditor from './components/NoteEditor'; // Replaced with lazy below

// ... (rest of imports are fine, skip to line 94)


import { getTheme, getNavbarMode, initMusicDefaults, updateStreak, getHydrationSettings, getHydrationLastShow, setHydrationLastShow } from './utils/store';
import { MusicProvider } from './contexts/MusicProvider';
import { useMusic } from './contexts/MusicContext';
import { syncOwnName, setCachedOwnName } from './utils/ownNameManager';
import { setResolvedUserId } from './utils/resourceLibrarySession';
import { useTransferStore } from './store/transferStore';
import { getTrueUtcEpoch } from './utils/clockDrift';
import { supabaseWithJwt } from './utils/supabaseWithJwt';
import NotificationManager from './components/NotificationManager';
import FileShareToast from './components/FileShareToast';
import { useFileShareNotifications } from './hooks/useFileShareNotifications';
import { useNostrSignals } from './hooks/useNostrSignals';
import { AgentContext } from './lib/agent/AgentContext';
import { initOrbitAPI } from './lib/agent/OrbitAPI';
import { Droplet, X } from 'lucide-react';
import { CustomAuth } from './utils/CustomAuth';
import {
  LIVE_STUDY_STATE_KEY,
  P2P_LIVE_STUDY_PROBE,
  P2P_LIVE_STUDY_YES,
  P2P_LIVE_STUDY_NO,
  P2P_JOIN_ROOM,
  P2P_MEMBER_PING,
  P2P_MEMBER_PONG,
  P2P_MEMBER_LEAVE,
  P2P_MEMBER_UPDATE,
  P2P_MEMBER_LEAVE_NORMAL,
  P2P_MEMBER_LEAVE_GOAL_ACHIEVED,
  P2P_BREAK_START,
  P2P_BREAK_END,
  P2P_DAY_RESET,
  P2P_CALL_PRESENCE_PROBE,
  P2P_CALL_PRESENCE_REPLY,
  P2P_CHESS_INVITE,
  P2P_LUDO_INVITE,
  P2P_TTT_INVITE,
} from './utils/values.js';
import chessMultiplayer from './chess/chessMultiplayer.js';
import { ChessInviteOverlay } from './components/ChessGame';
import ludoMultiplayer from './ludo/ludoMultiplayer.js';
import { LudoInviteOverlay } from './components/LudoInviteOverlay';
import tttMultiplayer from './ticTacToe/tttMultiplayer.js';
import { TicTacToeInviteOverlay } from './components/TicTacToe';



// Lazy load all view components
const Dashboard = lazy(() => import('./components/Dashboard'));
const Syllabus = lazy(() => import('./components/Syllabus'));
const Planner = lazy(() => import('./components/Planner'));
import PlannerTaskOverlay from './components/Planner/PlannerTaskOverlay';
const FocusTimer = lazy(() => import('./components/FocusTimer'));
const LiveStudyRoom = lazy(() => import('./components/LiveStudyRoom'));
const Library = lazy(() => import('./components/Library'));
const ResourceLibrary = lazy(() => import('./components/ResourceLibrary'));
const Sharing = lazy(() => import('./components/Sharing'));
const PDFReader = lazy(() => import('./components/PDFReader'));
const Analytics = lazy(() => import('./components/Analytics'));
const Settings = lazy(() => import('./components/Settings'));
const MusicLibrary = lazy(() => import('./components/MusicLibrary'));
const MusicPlayer = lazy(() => import('./components/MusicPlayer'));
const MiniPlayer = lazy(() => import('./components/MiniPlayer'));
const Notebooks = lazy(() => import('./components/Notebooks'));
const NoteEditor = lazy(() => import('./components/NoteEditor'));
const NoteEditor_Basic = lazy(() => import('./components/NoteEditor_Basic'));
const FlashcardStudio = lazy(() => import('./features/flashcard-maker/FlashcardStudio'));
const EagleGame = lazy(() => import('./components/EagleGame'));
const GameSection = lazy(() => import('./components/GameSection'));
const TicTacToe = lazy(() => import('./components/TicTacToe'));
const ChessGame = lazy(() => import('./components/ChessGame'));
const GroupResourceViewer = lazy(() => import('./components/GroupResourceViewer'));

const LudoGame = lazy(() => import('./components/LudoGame'));
const YTPlayer = lazy(() => import('./components/YTPlayer'));
const DocumentEditor = lazy(() => import('./components/DocumentEditor/DocumentEditor').then(m => ({ default: m.DocumentEditor })));
import GeminiChat from './components/GeminiChat';
import CallOverlay from './components/CallOverlay';
import callManager from './call/callManager';

import ModelPicker from './components/ai/ModelPicker';
import { useOllamaSetup } from './hooks/useOllamaSetup';
import { DialogProvider } from './contexts/DialogContext';

// --- URL Parameter Parsing ---
const urlParams = new URLSearchParams(window.location.search);
const pdfBookParam = urlParams.get('pdfBook');
const noteDataParam = urlParams.get('noteData');

let initialPdfBook = null;
if (pdfBookParam) {
  try {
    initialPdfBook = JSON.parse(decodeURIComponent(pdfBookParam));
  } catch (e) {
    console.error('Failed to parse PDF book data:', e);
  }
}
const isInitiallyPDFWindow = !!initialPdfBook;

let initialNoteData = null;
if (noteDataParam) {
  try {
    initialNoteData = JSON.parse(decodeURIComponent(noteDataParam));
  } catch (e) {
    console.error('Failed to parse note data (decoded):', e);
    try {
      initialNoteData = JSON.parse(noteDataParam);
    } catch (e2) {
      console.error('Failed to parse note data (raw):', e2);
      document.body.innerHTML = `<div style="color:red; background:white; padding:20px;">
            <h1>Error Parsing Note Data</h1>
            <p>Raw: ${noteDataParam}</p>
        </div>`;
    }
  }
}
const isInitiallyNoteWindow = !!initialNoteData;

// Game window detection
const isGameWindow = urlParams.get('game') === 'true';
// Focus session window detection
const isFocusWindow = urlParams.get('mode') === 'focus';
// Live Study Room window detection
const isLiveStudyWindow = urlParams.get('mode') === 'live-study';
// YT Player window detection
const isYtPlayerWindow = urlParams.get('mode') === 'yt-player';
const ytUrlParam = urlParams.get('url');


// --- Components ---

const LoadingSpinner = () => (
  <div className="flex items-center justify-center h-full w-full min-h-[200px]">
    <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin"></div>
  </div>
);

const PDFLoadingScreen = () => (
  <div className="h-screen w-screen bg-zinc-900 flex items-center justify-center">
    <div className="text-center">
      <div className="w-12 h-12 border-3 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
      <p className="text-zinc-400 text-sm">Loading...</p>
    </div>
  </div>
);

// Hook to apply theme
const useThemeEffect = () => {
  const [theme] = useState(getTheme());
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--primary', theme.primary);
    root.style.setProperty('--accent', theme.accent);
    root.style.setProperty('--background', theme.background);
    root.style.setProperty('--surface', theme.surface);
    root.style.setProperty('--navbar-bg', theme.navbarBg || '#1e1b4b');
    root.style.setProperty('--font-color', theme.fontColor || '#ffffff');
    root.style.setProperty('color', theme.fontColor || '#ffffff');
    root.style.setProperty('--music-bar-bg', theme.musicBarBg || 'rgba(9, 9, 9, 1)');

    // Sync native title bar overlay colors
    const { ipcRenderer } = window.require('electron');
    ipcRenderer.send('update-title-bar-overlay', {
      color: theme.background || '#000000',
      symbolColor: theme.fontColor || '#ffffff'
    });
  }, [theme]);
  return theme;
};

// Content for Standalone Windows (PDF / Notes) - No Music Context
function WindowContent() {
  const theme = useThemeEffect();

  if (isInitiallyNoteWindow) {
    return (
      <div className="h-screen w-screen bg-black overflow-hidden relative" style={{ color: theme.fontColor || '#ffffff' }}>
        <Suspense fallback={<NoteLoadingScreen />}>
          {initialNoteData ? (
            <ErrorBoundary>
              {initialNoteData.type === 'basic' ? (
                <NoteEditor_Basic noteData={initialNoteData} onClose={() => { }} />
              ) : (
                <NoteEditor noteData={initialNoteData} onClose={() => { }} />
              )}
            </ErrorBoundary>
          ) : (
            <div className="p-4 text-red-500">Error: Note Data Missing</div>
          )}
        </Suspense>
        <HydrationWatcher />
        <PlannerTaskOverlay />
      </div>
    );
  }

  if (isInitiallyPDFWindow) {
    const handleCloseBook = () => {
      const { ipcRenderer } = window.require('electron');
      ipcRenderer.send('close-pdf-window');
    };
    return (
      <div className="h-screen w-screen bg-zinc-900 overflow-hidden relative" style={{ color: theme.fontColor || '#ffffff' }}>
        <Suspense fallback={<PDFLoadingScreen />}>
          <PDFReader book={initialPdfBook} onClose={handleCloseBook} isPDFWindow={true} />
        </Suspense>
        <HydrationWatcher />
        <PlannerTaskOverlay />
      </div>
    );
  }

  if (isGameWindow) {
    return (
      <div className="h-screen w-screen bg-black overflow-hidden relative">
        <Suspense fallback={<LoadingSpinner />}>
          <EagleGame />
        </Suspense>
        <HydrationWatcher />
        <PlannerTaskOverlay />
      </div>
    );
  }

  if (isFocusWindow) {
    return (
      <div className="h-screen w-screen bg-black overflow-hidden relative">
        {/* Draggable Title Bar Area for Focus Window */}
        <div className="absolute top-0 left-0 w-full h-8 z-[60]" style={{ WebkitAppRegion: 'drag' }} />
        <Suspense fallback={<LoadingSpinner />}>
          <FocusTimer />
        </Suspense>
        <HydrationWatcher />
        <PlannerTaskOverlay />
      </div>
    );
  }

  if (isLiveStudyWindow) {
    return (
      <div className="h-screen w-screen bg-black overflow-hidden relative">
        {/* Draggable Title Bar Area for Live Study Window */}
        <div className="absolute top-0 left-0 w-full h-8 z-[60]" style={{ WebkitAppRegion: 'drag' }} />
        <Suspense fallback={<LoadingSpinner />}>
          <LiveStudyRoom />
        </Suspense>
        <HydrationWatcher />
        <PlannerTaskOverlay />
      </div>
    );
  }

  if (isYtPlayerWindow) {
    return (
      <Suspense fallback={<LoadingSpinner />}>
        <YTPlayer url={decodeURIComponent(ytUrlParam || '')} />
      </Suspense>
    );
  }

  return null;
}

// Content for Main Application - Has Music Context
function MainAppContent() {
  const theme = useThemeEffect();
  const [currentView, setCurrentView] = useState('dashboard');
  const [navbarMode] = useState(getNavbarMode);
  const [isGeminiOpen, setIsGeminiOpen] = useState(false);
  const { showFullPlayer, setShowFullPlayer, showMiniPlayer, isMiniPlayerCollapsed, playTrack, togglePlayPause, stop } = useMusic();
  const { status, capability, installedModels, refresh } = useOllamaSetup();

  // --- Global Auth State ---
  const [authSession, setAuthSession] = useState(null);
  const [authProfile, setAuthProfile] = useState(null);
  const [authStatus, setAuthStatus] = useState('idle');
  const [forceLogoutReason, setForceLogoutReason] = useState(null);
  const realtimeChannelRef = useRef(null);

  // --- Resource Viewer Global Overlay State ---
  const [globalViewingResource, setGlobalViewingResource] = useState(null);

  useEffect(() => {
    const handleOpen = (e) => setGlobalViewingResource(e.detail);
    const handleClose = () => setGlobalViewingResource(null);
    window.addEventListener('orbit-open-resource-viewer', handleOpen);
    window.addEventListener('orbit-close-resource-viewer', handleClose);
    return () => {
      window.removeEventListener('orbit-open-resource-viewer', handleOpen);
      window.removeEventListener('orbit-close-resource-viewer', handleClose);
    };
  }, []);


  // --- Device Conflict State (managed globally to intercept any auth path) ---
  const [pendingSession, setPendingSession] = useState(null);
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [resolvingConflict, setResolvingConflict] = useState(false);

  // --- Token Fetch Status ---
  const [tokenStatus, setTokenStatus] = useState({ status: 'ready', error: null });

  useEffect(() => {
    const { ipcRenderer } = window.require('electron');
    const handleStatus = (e, payload) => setTokenStatus(payload);
    ipcRenderer.on('token-status', handleStatus);
    return () => ipcRenderer.removeListener('token-status', handleStatus);
  }, []);

  const handleRetryMinting = async () => {
    // No-op: tokens now come directly from the auth CF Worker vault.
    // This button is kept for UX continuity but does nothing.
    setTokenStatus({ status: 'ready', error: null });
  };

  // Refs — never cause re-renders, safe to read in callbacks/effects
  const currentEmailRef = useRef(null);           // live email for force-logout check
  const conflictResolvingRef = useRef(false);     // true while user is resolving a conflict
  const sessionCheckInFlightRef = useRef(false);  // deduplicate concurrent acceptSession calls
  const pendingConflictDeviceIdRef = useRef(null); // device_id of the old device from Turso

  // --- Incoming Chess Invite ---
  const [chessInvite, setChessInvite] = useState(null); // { remoteName, myColor }

  // Subscribe to chessMultiplayer invite events once on mount
  useEffect(() => {
    const unsub = chessMultiplayer.onInvite((snap) => {
      setChessInvite({ remoteName: snap.remoteName, myColor: snap.myColor });
    });
    return () => unsub();
  }, []);

  const handleChessInviteAccept = useCallback(async () => {
    setChessInvite(null);
    await chessMultiplayer.accept();
    setCurrentView('chess');
  }, []);

  const handleChessInviteReject = useCallback(async () => {
    setChessInvite(null);
    await chessMultiplayer.reject();
  }, []);

  // --- Incoming Ludo Invite ---
  const [ludoInvite, setLudoInvite] = useState(null); // { remoteName }

  // Subscribe to ludoMultiplayer invite events once on mount
  useEffect(() => {
    const unsub = ludoMultiplayer.onInvite((snap) => {
      setLudoInvite({ remoteName: snap.remoteName });
    });
    return () => unsub();
  }, []);

  const handleLudoInviteAccept = useCallback(async () => {
    setLudoInvite(null);
    // accept() immediately sets phase to 'active' and fires retry sends in background.
    await ludoMultiplayer.accept();
    // Navigate after state is active so LudoGame mounts with the right phase.
    setCurrentView('ludo');
  }, []);

  const handleLudoInviteReject = useCallback(async () => {
    setLudoInvite(null);
    await ludoMultiplayer.reject();
  }, []);

  // --- Incoming Tic-Tac-Toe Invite ---
  const [tttInvite, setTttInvite] = useState(null); // { remoteName, boardSize }

  useEffect(() => {
    const unsub = tttMultiplayer.onInvite((snap) => {
      setTttInvite({ remoteName: snap.remoteName, boardSize: snap.boardSize || 3 });
    });
    return () => unsub();
  }, []);

  const handleTttInviteAccept = useCallback(async () => {
    setTttInvite(null);
    await tttMultiplayer.accept();
    setCurrentView('tictactoe');
  }, []);

  const handleTttInviteReject = useCallback(async () => {
    setTttInvite(null);
    await tttMultiplayer.reject();
  }, [])

  // --- Incoming file-share banners ---
  const [incomingShares, setIncomingShares] = useState([]);
  const handleIncomingShares = useCallback((shares) => setIncomingShares(shares), []);
  const dismissShare = useCallback((docId) => {
    setIncomingShares(prev => prev.filter(s => s.id !== docId));
  }, []);

  // Register FCM token + listen for incoming shares whenever profile is ready
  useFileShareNotifications(authProfile, handleIncomingShares);
  
  // Start global background listener for Nostr Read Receipts
  useNostrSignals(authProfile);

  const [isConnectingDrive, setIsConnectingDrive] = useState(false);

  // Global listener for Drive OAuth Spinner
  useEffect(() => {
    const handleStart = () => setIsConnectingDrive(true);
    const handleFinish = () => setIsConnectingDrive(false);
    
    window.addEventListener('orbit-drive-auth-started', handleStart);
    window.addEventListener('orbit-drive-auth-finished', handleFinish);
    
    return () => {
      window.removeEventListener('orbit-drive-auth-started', handleStart);
      window.removeEventListener('orbit-drive-auth-finished', handleFinish);
    };
  }, []);

  // Helper: gate a fresh session through the conflict check before accepting it.
  // Uses refs to prevent duplicate concurrent calls and to skip checks mid-resolution.
  const acceptSession = useCallback(async (session) => {
    if (!session) return;
    // If another check is already running, bail out (deduplicates getSession + SIGNED_IN)
    if (sessionCheckInFlightRef.current) return;
    sessionCheckInFlightRef.current = true;

    try {
      const userId = session.user?.id;
      if (userId && !conflictResolvingRef.current) {
        const conflictCheck = await window.electron.invoke('check-device-conflict', userId);
        if (conflictCheck.hasConflict) {
          console.warn('[App] Device conflict detected — holding session for user confirmation.');
          // Store the old device_id from Turso so we can target it precisely
          pendingConflictDeviceIdRef.current = conflictCheck.conflictingDeviceId;
          setPendingSession(session);
          setShowConflictModal(true);
          setAuthStatus('idle');
          return; // Do NOT accept session yet
        }
        // No conflict: register this device in Turso
        window.require('electron').ipcRenderer.send('set-current-user', userId);
      }
      // Accept the session into React state
      if (session?.user) setResolvedUserId(session.user);
      setAuthSession(session);
      currentEmailRef.current = session.user?.email ?? null;
    } catch (err) {
      console.error('[App] Device conflict check failed, proceeding anyway:', err);
      if (session?.user) setResolvedUserId(session.user);
      setAuthSession(session);
      currentEmailRef.current = session.user?.email ?? null;
    } finally {
      sessionCheckInFlightRef.current = false;
    }
  }, []);

  // 1. Session state tracker — runs ONCE on mount.
  //    Empty deps array is intentional: refs keep live values, no stale closures.
  useEffect(() => {
    let mounted = true;

    // Initial fetch: pick up an existing stored session on app start
    CustomAuth.getSession().then(({ data: { session } }) => {
      if (mounted && session) acceptSession(session);
    });

    // Supabase auth watcher: catches ALL sign-in paths (OAuth, magic link, etc.)
    const { data: { subscription } } = CustomAuth.onAuthStateChange(async (event, session) => {
      if (!mounted) return;
      if (session) {
        if (event === 'SIGNED_IN') {
          // Run through the conflict gate for real sign-in events
          await acceptSession(session);
        } else {
          // TOKEN_REFRESHED etc — device already registered, just sync silently
          if (session?.user) setResolvedUserId(session.user);
          setAuthSession(session);
          currentEmailRef.current = session.user?.email ?? null;
        }
      } else {
        // SIGNED_OUT
        setAuthSession(null);
        setAuthProfile(null);
        setAuthStatus('idle');
        currentEmailRef.current = null;
      }
    });

    // Force-logout signal — only this device's unique key can decrypt this, so no email check needed.
    // But we still verify email as a secondary safety check.
    const onForceLogout = async (e) => {
      const data = e.detail;
      if (currentEmailRef.current && data.email === currentEmailRef.current) {
        console.warn('[App] Received FORCE_LOGOUT signal. Terminating session.');
        setForceLogoutReason('You have been logged out because this account signed in on another device.');
        try { await window.electron.invoke('clear-session'); } catch (_) {}
        await CustomAuth.signOut();
      }
    };
    window.addEventListener('nostr-force-logout', onForceLogout);

    // Main process session-expired signal — vault was cleared due to 401 or token expiry.
    // Clear local session state immediately so the login screen shows.
    const { ipcRenderer: _ipc } = window.require('electron');
    const onSessionExpired = async () => {
      console.warn('[App] orbit:session-expired received — clearing local session.');
      await CustomAuth.signOut(); // fires SIGNED_OUT → auth state resets → login screen shows
    };
    _ipc.on('orbit:session-expired', onSessionExpired);

    return () => {
      mounted = false;
      subscription.unsubscribe();
      window.removeEventListener('nostr-force-logout', onForceLogout);
      _ipc.removeListener('orbit:session-expired', onSessionExpired);
    };
  }, []); // intentionally empty — refs handle all live values

  // 2. Profile fetcher and Realtime watcher
  useEffect(() => {
    let isSubscribed = true;

    if (authSession?.user?.id) {
      setAuthStatus('fetching');

      // Fetch profile ONLY ONCE per auth session id
      const fetchProfile = async () => {
        // Guard: reject expired or missing session before any DB call
        const session = await CustomAuth.getValidSession();
        if (!session || CustomAuth.isExpired()) {
          // getValidSession() already fired SIGNED_OUT — app will show login screen
          setAuthStatus('idle');
          return;
        }
        const db = supabaseWithJwt(session.access_token);

        const { data: profile, error } = await db
          .from('users')
          .select('*')
          .eq('id', authSession.user.id)
          .single();

        if (error && error.code === 'PGRST116') {
          // PGRST116 means zero rows returned from .single()
          // Automatically create a default profile for existing users
          const newProfile = {
            id: authSession.user.id,
            name: authSession.user.user_metadata?.full_name || authSession.user.email?.split('@')[0] || 'Orbit User',
            email: authSession.user.email
          };

          const { data: createdProfile } = await db
            .from('users')
            .upsert(newProfile)
            .select()
            .single();

          if (isSubscribed) {
            setAuthProfile(createdProfile || null);
            setAuthStatus('done');
          }
        } else if (isSubscribed) {
          setAuthProfile(profile || null);
          if (profile?.name) setCachedOwnName(profile.name);
          setAuthStatus('done');
        }

        // Keep local own name cache fresh (respects 72hr rule internally)
        syncOwnName(authSession.user.id, session, 'periodic').catch(console.error);
      };
      fetchProfile();

      // Setup realtime subscription
      const db = supabaseWithJwt(authSession.access_token);
      if (realtimeChannelRef.current) {
        db.removeChannel(realtimeChannelRef.current);
      }
      
      const channel = db
        .channel('profile-changes')
        .on('postgres_changes', {
          event: '*',
          schema: 'public',
          table: 'users',
          filter: `id=eq.${authSession.user.id}`
        }, (payload) => {
          setAuthProfile(prev => ({ ...prev, ...payload.new }));
          if (payload.new?.name) setCachedOwnName(payload.new.name);
        })
        .subscribe();
      
      realtimeChannelRef.current = channel;
    }

    return () => {
      isSubscribed = false;
      if (realtimeChannelRef.current) {
        const db = authSession?.access_token ? supabaseWithJwt(authSession.access_token) : null;
        if (db) db.removeChannel(realtimeChannelRef.current);
        realtimeChannelRef.current = null;
      }
    };
  }, [authSession?.user?.id]);

  // Global IPC listeners for transfer progress - persists across navigation
  useEffect(() => {
    const { ipcRenderer } = window.require('electron');
    const { updateProgress, setPendingSession, syncWithActiveSession } = useTransferStore.getState();

    // Initialize music defaults for new accounts (async, runs once)
    initMusicDefaults().catch(err => console.warn('[App] initMusicDefaults failed:', err));

    // Progress listeners
    const onBackupProgress = (_event, { status, progress, canPause }) => {
      updateProgress(status, progress, canPause);
    };

    const onRestoreProgress = (_event, { status, progress, canPause }) => {
      updateProgress(status, progress, canPause);
    };

    ipcRenderer.on('backup-progress', onBackupProgress);
    ipcRenderer.on('restore-progress', onRestoreProgress);

    // Check for pending session on mount
    ipcRenderer.invoke('get-pending-session').then((res) => {
      if (res.success && res.session) {
        if (res.session.status === 'paused') {
          setPendingSession(res.session);
        } else if (res.session.status === 'active') {
          // Reconnect to active session
          syncWithActiveSession(res.session);
        }
      }
    });

    return () => {
      ipcRenderer.removeListener('backup-progress', onBackupProgress);
      ipcRenderer.removeListener('restore-progress', onRestoreProgress);
    };
  }, []);

  // Navigation listener from main process (Legacy)
  useEffect(() => {
    const { ipcRenderer } = window.require('electron');
    const handler = (_event, view) => {
      console.log('[App] Navigating to:', view);
      setCurrentView(view);
    };

    ipcRenderer.on('navigate-to-view', handler);
    return () => ipcRenderer.removeListener('navigate-to-view', handler);
  }, []);

  // Set Agent Context for current view
  useEffect(() => {
    AgentContext.set("app", { currentView, theme: theme.mode || "default" });
    return () => AgentContext.clear("app");
  }, [currentView, theme]);

  // Wire window.__orbit API — gives the agent access to everything
  useEffect(() => {
    initOrbitAPI({
      navigate: setCurrentView,
      playTrack,
      togglePlayPause,
      stop,
      getAgentContext: () => AgentContext.getSnapshot(),
    });
  }, [playTrack, togglePlayPause, stop]);

  // Background Streak Checker (Every 5 minutes)
  useEffect(() => {
    // Initial check on mount
    updateStreak();

    // Periodic check
    const interval = setInterval(() => {
      console.log('[App] Performing background streak check');
      updateStreak();
    }, 5 * 60 * 1000); // 5 minutes

    return () => clearInterval(interval);
  }, []);

  // --- P2P Live Study Discovery Auto-Responder ---
  useEffect(() => {
    let activeDeviceId = null;
    let isInitialized = false;
    let cleanupP2PData = null;

    const initP2P = async () => {
      try {
        if (!window.electron) return;
        const deviceId = await window.electron.invoke('get-device-id');
        if (!deviceId) return;
        
        activeDeviceId = deviceId;
        isInitialized = true;
        console.log('[P2P] Live Study discovery IPC receiver started on:', deviceId);

        // Initialize call manager so incoming calls work from startup
        callManager.init(deviceId);
        // Initialize chess multiplayer P2P listener
        chessMultiplayer.init(deviceId);
        // Initialize ludo multiplayer P2P listener (must match chess pattern)
        ludoMultiplayer.init(deviceId);
        // Initialize ttt multiplayer P2P listener
        tttMultiplayer.init(deviceId);

        // Global handler for discovery probes
        cleanupP2PData = window.electron.onP2PData((payload) => {
          if (!payload || !payload.data) return;
          
          if (payload.data.code === P2P_LIVE_STUDY_PROBE) {
            console.log(`[P2P] Received LIVE_STUDY_PROBE (1290) from ${payload.from}`);
            const messageId = payload.data.messageId;

            try {
              const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
              if (stateStr) {
                const state = JSON.parse(stateStr);
                if (state.isActive) {
                  // Currently in a live study room -> send 1291 YES
                  console.log(`[P2P] Answering YES (1291) to ${payload.from}`);
                  window.electron.sendP2PData({
                    target: payload.from,
                    data: {
                      code: P2P_LIVE_STUDY_YES,
                      messageId: messageId,
                      roomId: state.roomId,
                      roomName: state.roomName,
                      userName: state.userName,
                      userId: state.userId
                    },
                    sender: activeDeviceId
                  }).catch(e => console.warn('[P2P] Failed to send 1291:', e));
                  return;
                }
              }
            } catch (e) {
              console.error('[P2P] Error reading live study state:', e);
            }
            
            // Not in a room -> send 1292 NO
            console.log(`[P2P] Answering NO (1292) to ${payload.from}`);
            window.electron.sendP2PData({
              target: payload.from,
              data: { code: P2P_LIVE_STUDY_NO, messageId: messageId },
              sender: activeDeviceId
            }).catch(e => console.warn('[P2P] Failed to send 1292:', e));
          } else if (payload.data.code === P2P_JOIN_ROOM) {
            console.log(`[P2P] Received JOIN_ROOM (1293) from ${payload.from}`);
            try {
              const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
              if (stateStr) {
                const state = JSON.parse(stateStr);
                if (state.isActive && state.roomId === payload.data.roomId) {
                  const userId = payload.data.userId;
                  const userName = payload.data.userName || 'Someone';
                  const deviceId = payload.data.deviceId || payload.from;
                  const goal = payload.data.goal || null;
                  const studyTillUtc = payload.data.studyTillUtc || null;

                  // Enrich JOIN relay with all presence fields
                  if (window.electron) {
                    window.electron.send('relay-live-study-join', {
                      userId, userName, deviceId, goal, studyTillUtc,
                      dataVersion: payload.data.dataVersion || 0,
                      presenceTimeline: payload.data.presenceTimeline || [],
                      offlineStudySecondsToday: payload.data.offlineStudySecondsToday || 0,
                      earlierLiveRoomSecondsToday: payload.data.earlierLiveRoomSecondsToday || 0,
                      todayUtcDate: payload.data.todayUtcDate || new Date().toISOString().split('T')[0],
                      joinedRoomAtUtc: payload.data.joinedRoomAtUtc || getTrueUtcEpoch(),
                    });
                  }

                }
              }
            } catch (e) {
              console.error('[P2P] Error handling 1293 JOIN_ROOM:', e);
            }
          } else if (payload.data.code === P2P_MEMBER_PING) {
            // MEMBER_PING: A peer is asking who is present in their room
            try {
              const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
              if (stateStr) {
                const state = JSON.parse(stateStr);
                if (state.isActive && state.roomId === payload.data.roomId) {
                  // Pong back with full gossip snapshot including presence fields
                  const peerData = state.memberData ? Object.values(state.memberData) : [];
                  window.electron.sendP2PData({
                    target: payload.from,
                    data: {
                      code: P2P_MEMBER_PONG,
                      messageId: payload.data.messageId,
                      roomId: state.roomId,
                      userId: state.userId,
                      deviceId: state.deviceId || activeDeviceId,
                      userName: state.userName,
                      goal: state.goal || null,
                      studyTillUtc: state.studyTillUtc || null,
                      dataVersion: state.dataVersion || 0,
                      memberIds: state.memberIds || [],
                      peerData,
                      // Presence fields (self-sovereign data)
                      isOnBreak: state.isOnBreak ?? false,
                      presenceTimeline: state.presenceTimeline || [],
                      offlineStudySecondsToday: state.offlineStudySecondsToday || 0,
                      earlierLiveRoomSecondsToday: state.earlierLiveRoomSecondsToday || 0,
                      todayUtcDate: state.todayUtcDate || new Date().toISOString().split('T')[0],
                      joinedRoomAtUtc: state.joinedRoomAtUtc || null,
                    },
                    sender: activeDeviceId
                  }).catch(e => console.warn('[P2P] Failed to send 1295 PONG:', e));
                }
              }
            } catch (e) {
              console.error('[P2P] Error handling 1294 MEMBER_PING:', e);
            }
          } else if (payload.data.code === P2P_MEMBER_LEAVE) {
            // MEMBER_LEAVE: A peer has left the room
            try {
              const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
              if (stateStr) {
                const state = JSON.parse(stateStr);
                if (state.isActive && state.roomId === payload.data.roomId) {
                  if (window.electron) {
                    window.electron.send('relay-live-study-leave', { userId: payload.data.userId });
                  }
                }
              }
            } catch (e) {
              console.error('[P2P] Error handling 1296 MEMBER_LEAVE:', e);
            }
          } else if (payload.data.code === P2P_MEMBER_PONG) {
            // MEMBER_PONG: A peer replied to my ping — relay to live study window
            if (window.electron) {
              window.electron.send('relay-live-study-pong', payload.data);
            }
          } else if (payload.data.code === P2P_MEMBER_UPDATE) {
            // MEMBER_UPDATE: A peer changed their goal or study-till time.
            // Also update our local memberData cache so future pong responses
            // gossip this fresher version to other peers.
            try {
              const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
              if (stateStr) {
                const state = JSON.parse(stateStr);
                if (state.isActive && state.roomId === payload.data.roomId) {
                  // Update gossip cache with the newer version
                  const incomingVersion = payload.data.dataVersion || 0;
                  const uid = payload.data.userId;
                  const existingEntry = state.memberData?.[uid];
                  if (!existingEntry || incomingVersion > (existingEntry.dataVersion || 0)) {
                    if (!state.memberData) state.memberData = {};
                    state.memberData[uid] = {
                      userId: uid,
                      userName: payload.data.userName,
                      goal: payload.data.goal,
                      studyTillUtc: payload.data.studyTillUtc,
                      dataVersion: incomingVersion
                    };
                    localStorage.setItem(LIVE_STUDY_STATE_KEY, JSON.stringify(state));
                  }
                  if (window.electron) {
                    window.electron.send('relay-live-study-member-update', {
                      userId: uid,
                      deviceId: payload.data.deviceId || payload.from,
                      userName: payload.data.userName,
                      goal: payload.data.goal,
                      studyTillUtc: payload.data.studyTillUtc,
                      dataVersion: incomingVersion
                    });
                  }
                }
              }
            } catch (e) {
              console.error('[P2P] Error handling 1297 MEMBER_UPDATE:', e);
            }
          } else if (payload.data.code === P2P_MEMBER_LEAVE_NORMAL) {
            // MEMBER_LEAVE_NORMAL (1298): user left intentionally (no goal achieved)
            try {
              const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
              if (stateStr) {
                const state = JSON.parse(stateStr);
                if (state.isActive && state.roomId === payload.data.roomId) {
                  if (window.electron) {
                    window.electron.send('relay-live-study-leave-1298', {
                      userId: payload.data.userId,
                      userName: payload.data.userName,
                    });
                  }
                }
              }
            } catch (e) {
              console.error('[P2P] Error handling 1298 MEMBER_LEAVE_NORMAL:', e);
            }
          } else if (payload.data.code === P2P_MEMBER_LEAVE_GOAL_ACHIEVED) {
            // MEMBER_LEAVE_GOAL_ACHIEVED (1299): user left after achieving their goal
            try {
              const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
              if (stateStr) {
                const state = JSON.parse(stateStr);
                if (state.isActive && state.roomId === payload.data.roomId) {
                  if (window.electron) {
                    window.electron.send('relay-live-study-leave-1299', {
                      userId: payload.data.userId,
                      userName: payload.data.userName,
                    });
                  }
                }
              }
            } catch (e) {
              console.error('[P2P] Error handling 1299 MEMBER_LEAVE_GOAL_ACHIEVED:', e);
            }
          } else if (payload.data.code === P2P_BREAK_START) {
            // BREAK_START: peer is taking a break
            try {
              const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
              if (stateStr) {
                const state = JSON.parse(stateStr);
                if (state.isActive && state.roomId === payload.data.roomId) {
                  if (window.electron) {
                    window.electron.send('relay-live-study-break-start', {
                      userId: payload.data.userId,
                      userName: payload.data.userName,
                      breakStartUtc: payload.data.breakStartUtc,
                    });
                  }
                }
              }
            } catch (e) {
              console.error('[P2P] Error handling 1300 BREAK_START:', e);
            }
          } else if (payload.data.code === P2P_BREAK_END) {
            // BREAK_END: peer resumed studying
            try {
              const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
              if (stateStr) {
                const state = JSON.parse(stateStr);
                if (state.isActive && state.roomId === payload.data.roomId) {
                  if (window.electron) {
                    window.electron.send('relay-live-study-break-end', {
                      userId: payload.data.userId,
                      userName: payload.data.userName,
                      breakEndUtc: payload.data.breakEndUtc,
                    });
                  }
                }
              }
            } catch (e) {
              console.error('[P2P] Error handling 1301 BREAK_END:', e);
            }
          } else if (payload.data.code === P2P_DAY_RESET) {
            // DAY_RESET: UTC day rolled over
            try {
              const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
              if (stateStr) {
                const state = JSON.parse(stateStr);
                if (state.isActive && state.roomId === payload.data.roomId) {
                  if (window.electron) {
                    window.electron.send('relay-live-study-day-reset', {
                      userId: payload.data.userId,
                      newUtcDate: payload.data.newUtcDate,
                    });
                  }
                }
              }
            } catch (e) {
              console.error('[P2P] Error handling 1302 DAY_RESET:', e);
            }
          } else if (payload.data.code === P2P_CALL_PRESENCE_PROBE) {
            // CALL_PRESENCE_PROBE (1303): A friend is scanning to see who is online for a call.
            // Always reply immediately — being able to receive this message means we are online.
            // Use .then() because the outer onP2PData callback is synchronous (not async).
            const probeFrom = payload.from;
            const probeMessageId = payload.data.messageId;
            CustomAuth.getValidSession().then((session) => {
              const userId = session?.user?.id || null;
              const userName = session?.user?.user_metadata?.full_name ||
                               session?.user?.user_metadata?.name ||
                               session?.user?.email?.split('@')[0] ||
                               'Orbit User';
              window.electron.sendP2PData({
                target: probeFrom,
                data: {
                  code: P2P_CALL_PRESENCE_REPLY,
                  messageId: probeMessageId,
                  userId,
                  userName,
                },
                sender: activeDeviceId
              }).catch(e => console.warn('[P2P] Failed to send 1304 CALL_PRESENCE_REPLY:', e));
            }).catch(e => console.warn('[P2P] Could not get session for presence reply:', e));
          } else if (payload.data.code === P2P_CHESS_INVITE) {
            // CHESS_INVITE (3000): handled entirely by chessMultiplayer singleton.
          } else if (payload.data.code === P2P_TTT_INVITE) {
            // TTT_INVITE (5000): handled entirely by tttMultiplayer singleton.
            // setTttInvite() fires via the onInvite subscription.
          }
        });

      } catch (err) {
        console.error('[P2P] Failed to initialize P2P receiver:', err);
      }
    };

    initP2P();

    // Clean up the P2P listener when component unmounts (prevents duplicate bindings in React Strict Mode)
    return () => {
      if (cleanupP2PData) cleanupP2PData();
    };
  }, []);

  const handleOpenBook = (book) => {
    const { ipcRenderer } = window.require('electron');
    ipcRenderer.invoke('open-pdf-window', book);
  };

  if (showFullPlayer) {
    return (
      <div className="h-screen w-screen bg-background overflow-hidden flex flex-col" style={{ backgroundColor: theme.background, color: theme.fontColor || '#ffffff' }}>
        <div className="flex-1 overflow-hidden">
          <Suspense fallback={<LoadingSpinner />}>
            <MusicPlayer onClose={() => setShowFullPlayer(false)} />
          </Suspense>
        </div>
      </div>
    );
  }

  if (isConnectingDrive) {
    return (
      <div className="h-screen w-screen bg-black overflow-hidden flex flex-col items-center justify-center text-white" style={{ backgroundColor: theme.background }}>
         <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4 shadow-lg shadow-blue-500/20"></div>
         <h2 className="text-xl font-bold tracking-tight">Connecting Google Drive...</h2>
         <p className="text-zinc-400 mt-2 text-sm">Securely storing your authorization.</p>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen bg-background overflow-hidden flex flex-col" style={{ backgroundColor: theme.background, color: theme.fontColor || '#ffffff' }}>
      <div className="flex-1 flex overflow-hidden relative">
        <NotificationManager />
        <HydrationWatcher />
        <CallOverlay />
        <FileShareToast
          shares={incomingShares}
          userId={authProfile?.id}
          onDismiss={dismissShare}
        />
        {/* Floating Profile Icon - positioned from window edge */}
        <FloatingProfileIcon 
          setCurrentView={setCurrentView} 
        />
        <PlannerTaskOverlay navigate={setCurrentView} />


        <Navbar
          currentView={currentView}
          setCurrentView={setCurrentView}
          mode={navbarMode}
          onToggleGemini={() => setIsGeminiOpen(prev => !prev)}
        />

        <div className={`flex-1 overflow-y-auto relative ${navbarMode === 'fixed' && currentView !== 'music' ? 'ml-14' : ''} ${showFullPlayer ? '' : (showMiniPlayer && !isMiniPlayerCollapsed ? 'pb-[68px]' : '')}`}>
          {/* Draggable Area at Top */}
          <div className="absolute top-0 left-0 right-0 h-8 z-40" style={{ WebkitAppRegion: 'drag' }} />
          <Suspense fallback={<LoadingSpinner />}>
            {currentView === 'dashboard' && <Dashboard onNavigate={setCurrentView} />}
            {currentView === 'syllabus' && <Syllabus />}
            {currentView === 'planner' && <Planner />}
            {currentView === 'library' && <Library onOpenBook={handleOpenBook} />}
            {currentView === 'resource-library' && <ResourceLibrary />}
            {currentView === 'sharing' && <Sharing authProfile={authProfile} />}
            {currentView === 'notebook' && <Notebooks />}
            {currentView === 'flashcards' && <FlashcardStudio />}
            {/* Unwind Section Split into Game and Music */}
            {currentView === 'game' && <GameSection onNavigate={setCurrentView} />}
            {currentView === 'tictactoe' && <TicTacToe onNavigate={setCurrentView} />}
            {currentView === 'chess' && <ChessGame onNavigate={setCurrentView} />}
            {currentView === 'ludo' && <LudoGame onNavigate={setCurrentView} />}
            {currentView === 'music' && <MusicLibrary />}
            {currentView === 'study' && <FocusTimer />}
            {currentView === 'analytics' && <Analytics />}
            {currentView === 'doc-editor' && <DocumentEditor />}
            {currentView === 'settings' && (
              <Settings 
                authSession={authSession} 
                setAuthSession={setAuthSession}
                authProfile={authProfile}
                setAuthProfile={setAuthProfile}
                authStatus={authStatus}
                setAuthStatus={setAuthStatus}
              />
            )}
          </Suspense>
        </div>

        <Suspense fallback={null}>
          {isGeminiOpen && (
            status === 'checking' ? (
              <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/80 backdrop-blur-sm text-white">
                <div className="flex flex-col items-center">
                  <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
                  <p>Checking AI engine...</p>
                </div>
              </div>
            ) : (status === 'not_installed' || status === 'no_models') ? (
              <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/80 backdrop-blur-sm">
                 <div className="relative w-full max-w-7xl max-h-[90vh] overflow-y-auto bg-zinc-950/90 rounded-3xl border border-white/10 shadow-2xl p-4">
                    <button onClick={() => setIsGeminiOpen(false)} className="absolute top-6 right-6 text-white/50 hover:text-white z-50">X</button>
                    <ModelPicker capability={capability} installedModels={installedModels} onModelReady={refresh} />
                 </div>
              </div>
            ) : (
              <GeminiChat 
                isOpen={isGeminiOpen} 
                onClose={() => setIsGeminiOpen(false)} 
                setCurrentView={setCurrentView}
              />
            )
          )}
        </Suspense>

        <Suspense fallback={null}>
          <MiniPlayer onExpand={() => setShowFullPlayer(true)} />
        </Suspense>

        {/* Chess Invite Overlay — shown globally whenever a friend challenges us */}
        <ChessInviteOverlay
          invite={chessInvite}
          onAccept={handleChessInviteAccept}
          onReject={handleChessInviteReject}
        />

        {/* Ludo Invite Overlay */}
        <LudoInviteOverlay
          invite={ludoInvite}
          onAccept={handleLudoInviteAccept}
          onReject={handleLudoInviteReject}
        />

        {/* Tic-Tac-Toe Invite Overlay */}
        <TicTacToeInviteOverlay
          invite={tttInvite}
          onAccept={handleTttInviteAccept}
          onReject={handleTttInviteReject}
        />

        {/* Token Status Overlay */}
        {tokenStatus.status !== 'ready' && (
          <div className="fixed bottom-6 right-6 z-[9998] max-w-sm w-full bg-[#18181b] border border-zinc-800 rounded-2xl p-4 shadow-2xl flex flex-col gap-3">
            <div className="flex items-center gap-3">
              {tokenStatus.status === 'refreshing' ? (
                <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin shrink-0"></div>
              ) : (
                <div className="w-5 h-5 text-red-500 shrink-0">
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                </div>
              )}
              <div className="flex-1">
                <p className="text-sm font-medium text-white">
                  {tokenStatus.status === 'refreshing' ? 'Synchronizing Secure Keys...' : 'Security Synchronization Failed'}
                </p>
                {tokenStatus.status === 'failed' && (
                  <p className="text-xs text-zinc-400 mt-1">{tokenStatus.error || 'Failed to securely mint database tokens.'}</p>
                )}
              </div>
            </div>
            {tokenStatus.status === 'failed' && authSession?.access_token && (
              <button 
                onClick={handleRetryMinting}
                className="w-full py-2 bg-white text-black text-sm font-medium rounded-lg hover:bg-zinc-200 transition-colors"
              >
                Retry Authentication
              </button>
            )}
          </div>
        )}

        {/* React-level: Force Logout Overlay (shown on the OLD device) */}
        {forceLogoutReason && (
            <div className="fixed inset-0 z-[9999] bg-black/80 backdrop-blur-md flex items-center justify-center p-6">
                <div className="bg-[#18181b] border border-zinc-800 rounded-2xl p-8 max-w-md w-full text-center shadow-2xl">
                    <div className="w-16 h-16 bg-red-500/10 text-red-500 rounded-full flex items-center justify-center mx-auto mb-6">
                        <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>
                    </div>
                    <h2 className="text-2xl font-bold text-white mb-3">Session Terminated</h2>
                    <p className="text-zinc-400 mb-8">{forceLogoutReason}</p>
                    <button
                        onClick={() => { setForceLogoutReason(null); setCurrentView('settings'); }}
                        className="w-full bg-white text-black font-semibold py-3 rounded-xl hover:bg-zinc-200 transition-colors"
                    >
                        Log In Again
                    </button>
                </div>
            </div>
        )}

        {/* React-level: Device Conflict Modal (shown on the NEW device trying to log in) */}
        {showConflictModal && (
            <div className="fixed inset-0 z-[9999] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="bg-[#18181b] border border-zinc-800 rounded-2xl p-6 max-w-md w-full shadow-2xl">
                    <div className="flex items-center gap-3 text-amber-500 mb-4">
                        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                        <h2 className="text-xl font-bold text-white">Login Conflict Detected</h2>
                    </div>
                    <p className="text-zinc-300 mb-6">
                        You are already logged into this account on another device. Orbit only supports one active device at a time for security.
                    </p>
                    <div className="flex flex-col gap-3">
                        <button
                            onClick={async () => {
                                setResolvingConflict(true);
                                conflictResolvingRef.current = true;
                                try {
                                    // 1. Send force-logout ONLY to the specific old device (by its device_id from Turso)
                                    if (pendingSession?.user?.email && pendingConflictDeviceIdRef.current) {
                                        const { publishForceLogout } = await import('./lib/nostr/nostrSignaling.js');
                                        await publishForceLogout(
                                            pendingSession.user.id,
                                            pendingSession.user.email,
                                            pendingConflictDeviceIdRef.current // exact old device_id
                                        );
                                    }
                                    // 2. Overwrite Turso: remove old device, register this one
                                    await window.electron.invoke('resolve-device-conflict', pendingSession.user.id);
                                    // 3. Register in main process local state
                                    window.require('electron').ipcRenderer.send('set-current-user', pendingSession.user.id);
                                    // 4. Accept session
                                    currentEmailRef.current = pendingSession.user?.email ?? null;
                                    if (pendingSession?.user) setResolvedUserId(pendingSession.user);
                                    setAuthSession(pendingSession);
                                    setShowConflictModal(false);
                                    setPendingSession(null);
                                    pendingConflictDeviceIdRef.current = null;
                                } catch (err) {
                                    console.error('[App] Failed to resolve conflict:', err);
                                } finally {
                                    setResolvingConflict(false);
                                    conflictResolvingRef.current = false;
                                }
                            }}
                            disabled={resolvingConflict}
                            className="w-full flex items-center justify-center py-2.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 font-semibold transition-colors border border-amber-500/20 disabled:opacity-50"
                        >
                            {resolvingConflict ? (
                                <svg className="animate-spin mr-2" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                            ) : null}
                            Logout from other device and Login here
                        </button>
                        <button
                            onClick={async () => {
                                await CustomAuth.signOut();
                                setShowConflictModal(false);
                                setPendingSession(null);
                                setAuthStatus('idle');
                            }}
                            disabled={resolvingConflict}
                            className="w-full py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-medium transition-colors"
                        >
                            Don't Login
                        </button>
                    </div>
                </div>
            </div>
        )}
      </div>

      {/* Global Resource Viewer Overlay */}
      {globalViewingResource && (
        <div className="fixed inset-0 z-[99999] bg-black/80 backdrop-blur-md flex items-center justify-center animate-in fade-in zoom-in-95 duration-200">
          <div className="w-[95%] h-[95%] max-w-7xl relative bg-[#111113] rounded-2xl shadow-2xl border border-white/10 overflow-hidden flex flex-col">
            <Suspense fallback={<LoadingSpinner />}>
              <GroupResourceViewer
                res={globalViewingResource}
                onClose={() => setGlobalViewingResource(null)}
              />
            </Suspense>
          </div>
        </div>
      )}
    </div>
  );
}

function HydrationWatcher() {
  const [settings, setSettings] = useState(null);
  const [showAlert, setShowAlert] = useState(false);
  const popupRef = useRef(null);

  // 1. Initial boot setup and checking loop
  useEffect(() => {
    const initWatcher = async () => {
      try {
        const appStartTime = await window.electron.invoke('get-app-start-time');
        const lastShow = getHydrationLastShow();
        if (lastShow < appStartTime) {
          setHydrationLastShow(Date.now());
        }
      } catch (err) {
        console.error('Failed to align app start time for hydration:', err);
      }
    };

    initWatcher();

    // 2. Active Focus heartbeat (every 1 second)
    const heartbeatInterval = setInterval(() => {
      if (document.hasFocus()) {
        localStorage.setItem('orbit_last_focus_heartbeat', Date.now().toString());
      }
    }, 1000);

    // 3. Hydration interval check (every 2 seconds)
    const checkInterval = setInterval(() => {
      const currentSettings = getHydrationSettings();
      if (!currentSettings || !currentSettings.enabled) return;

      setSettings(currentSettings);

      const now = Date.now();
      const lastShow = getHydrationLastShow();
      const intervalMs = currentSettings.interval * 60 * 1000;

      if (now - lastShow >= intervalMs) {
        if (document.hasFocus()) {
          setHydrationLastShow(now);
          setShowAlert(true);
        } else {
          const lastFocusHeartbeat = parseInt(localStorage.getItem('orbit_last_focus_heartbeat') || '0');
          if (now - lastFocusHeartbeat > 2500) {
            const lockKey = `orbit_hydration_lock_${Math.floor(lastShow / 1000)}`;
            if (!localStorage.getItem(lockKey)) {
              localStorage.setItem(lockKey, 'locked');
              setHydrationLastShow(now);
              if (window.electron && window.electron.showNotification) {
                window.electron.showNotification('Orbit', currentSettings.message);
              }
            }
          }
        }
      }
    }, 2000);

    return () => {
      clearInterval(heartbeatInterval);
      clearInterval(checkInterval);
    };
  }, []);

  // 4. Click outside closing logic
  useEffect(() => {
    if (!showAlert) return;

    const handleOutsideClick = (e) => {
      if (popupRef.current && !popupRef.current.contains(e.target)) {
        setShowAlert(false);
      }
    };

    const clickTimer = setTimeout(() => {
      document.addEventListener('click', handleOutsideClick);
    }, 100);

    return () => {
      clearTimeout(clickTimer);
      document.removeEventListener('click', handleOutsideClick);
    };
  }, [showAlert]);

  // 5. Option 1 Auto-Dismiss timer
  useEffect(() => {
    if (!showAlert || !settings) return;
    if (settings.durationMode !== 1) return;

    const autoDismissTimer = setTimeout(() => {
      setShowAlert(false);
    }, (settings.dismissSeconds || 10) * 1000);

    return () => clearTimeout(autoDismissTimer);
  }, [showAlert, settings]);

  if (!showAlert || !settings) return null;

  return (
    <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[99999] w-full max-w-sm px-4 animate-in fade-in slide-in-from-top-4 duration-300">
      <div 
        ref={popupRef}
        className="bg-zinc-950/80 backdrop-blur-xl border border-blue-500/30 shadow-[0_0_20px_rgba(59,130,246,0.15)] rounded-2xl p-4 flex items-center gap-4 transition-all"
      >
        <div className="relative shrink-0 w-12 h-12 flex items-center justify-center bg-blue-500/10 rounded-xl border border-blue-500/20 overflow-hidden">
          <Droplet className="text-blue-400 animate-bounce relative z-10" size={24} />
          <span className="absolute inset-0 bg-blue-500/5 animate-pulse" />
          <span className="absolute bottom-0 left-0 right-0 h-3 bg-blue-500/20 rounded-b-xl animate-pulse" style={{ animationDuration: '3s' }} />
        </div>

        <div className="flex-1 min-w-0">
          <h4 className="text-xs font-bold uppercase tracking-wider text-blue-400">Study Hydration</h4>
          <p className="text-sm font-medium text-white mt-0.5 leading-snug truncate-2-lines">
            {settings.message}
          </p>
        </div>

        <button 
          onClick={() => setShowAlert(false)}
          className="shrink-0 p-1.5 hover:bg-white/10 rounded-xl text-zinc-400 hover:text-white transition-colors"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}

// Root App Component
function App() {
  // If standalone window, render specific content without MusicProvider
  if (isInitiallyPDFWindow || isInitiallyNoteWindow || isGameWindow || isFocusWindow || isLiveStudyWindow || isYtPlayerWindow) {
    return (
      <DialogProvider>
        <WindowContent />
      </DialogProvider>
    );
  }

  // Otherwise, render full app with MusicProvider
  return (
    <ErrorBoundary>
      <DialogProvider>
        <MusicProvider>
          <MainAppContent />
        </MusicProvider>
      </DialogProvider>
    </ErrorBoundary>
  );
}

export default App;
