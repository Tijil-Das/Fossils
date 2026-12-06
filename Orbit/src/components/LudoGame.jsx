import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  createInitialState,
  createFriendState,
  getLogicalPaths,
  getLegalMoves,
  applyMove,
  passTurn,
} from '../ludo/ludoLogic';
import ludoMultiplayer from '../ludo/ludoMultiplayer';
import {
  Bot, User, Users, Cpu, Dices, ArrowLeft, Send,
  MessageSquare, Flag, Signal, Loader2, AlertCircle,
  UserCheck, Wifi, Clock,
} from 'lucide-react';
import { generateMessageId } from '../data_exchange/messageId';
import {
  P2P_CALL_PRESENCE_PROBE,
  P2P_CALL_PRESENCE_REPLY,
} from '../utils/values.js';
import { generateAvatarSVG } from '../utils/avatarUtils';
import { useGameAccess } from '../hooks/useGameAccess';
import { useGameTimer } from '../hooks/useGameTimer';
import GameAccessBlocker from './GameAccessBlocker';
import GameTimerDisplay from './GameTimerDisplay';

// ── Visual constants ───────────────────────────────────────────────────────────

const C_TOKEN = {
  red: '#f38ba8',
  green: '#a6e3a1',
  yellow: '#f9e2af',
  blue: '#89b4fa',
  safe: '#cba6f7',
  border: '#45475a',
};

const HOME_CENTERS = {
  red:    { x: 3,  y: 3  },
  green:  { x: 11, y: 3  },
  yellow: { x: 11, y: 11 },
  blue:   { x: 3,  y: 11 },
};

const SAFE_CELLS = [
  { x: 1, y: 6 }, { x: 2, y: 8 }, { x: 6, y: 2 }, { x: 8, y: 1 },
  { x: 12, y: 6 }, { x: 13, y: 8 }, { x: 6, y: 12 }, { x: 8, y: 13 },
];

// UI theme (dark panel)
const U = {
  bg: '#0D0F14', panel: '#161A22', border: '#1E2530',
  textPri: '#ECF0F1', textSec: '#7F8C8D',
  red: '#f38ba8', green: '#a6e3a1', accent: '#10b981',
};

const SCAN_MS = 20000;

// ── Board drawing ──────────────────────────────────────────────────────────────

function drawBoard(ctx, W, friendMode) {
  const CS = W / 15;
  ctx.clearRect(0, 0, W, W);

  // Corner home zones
  ctx.fillStyle = C_TOKEN.red;   ctx.fillRect(0, 0, CS * 6, CS * 6);
  ctx.fillStyle = C_TOKEN.green; ctx.fillRect(CS * 9, 0, CS * 6, CS * 6);
  if (!friendMode) {
    ctx.fillStyle = C_TOKEN.yellow; ctx.fillRect(CS * 9, CS * 9, CS * 6, CS * 6);
    ctx.fillStyle = C_TOKEN.blue;   ctx.fillRect(0, CS * 9, CS * 6, CS * 6);
  } else {
    // In friend mode, grey out yellow + blue zones
    ctx.fillStyle = '#2a2a35'; ctx.fillRect(CS * 9, CS * 9, CS * 6, CS * 6);
    ctx.fillStyle = '#2a2a35'; ctx.fillRect(0, CS * 9, CS * 6, CS * 6);
  }

  // Inner home squares (white)
  ctx.fillStyle = '#fff';
  [0, 9].forEach(x => [0, 9].forEach(y => {
    ctx.fillRect((x + 1) * CS, (y + 1) * CS, CS * 4, CS * 4);
  }));

  // Grid cells
  ctx.strokeStyle = C_TOKEN.border; ctx.lineWidth = 1;
  for (let x = 0; x < 15; x++) {
    for (let y = 0; y < 15; y++) {
      const isBase = (x < 6 && y < 6) || (x > 8 && y < 6) || (x > 8 && y > 8) || (x < 6 && y > 8);
      if (!isBase) ctx.strokeRect(x * CS, y * CS, CS, CS);
    }
  }

  // Coloured home straights
  for (let i = 1; i <= 5; i++) {
    ctx.fillStyle = C_TOKEN.red;   ctx.fillRect(i * CS, 7 * CS, CS, CS);
    ctx.fillStyle = C_TOKEN.green; ctx.fillRect(7 * CS, i * CS, CS, CS);
    if (!friendMode) {
      ctx.fillStyle = C_TOKEN.yellow; ctx.fillRect((14 - i) * CS, 7 * CS, CS, CS);
      ctx.fillStyle = C_TOKEN.blue;   ctx.fillRect(7 * CS, (14 - i) * CS, CS, CS);
    } else {
      ctx.fillStyle = '#2a2a35'; ctx.fillRect((14 - i) * CS, 7 * CS, CS, CS);
      ctx.fillStyle = '#2a2a35'; ctx.fillRect(7 * CS, (14 - i) * CS, CS, CS);
    }
  }

  // Safe cells
  ctx.fillStyle = C_TOKEN.safe;
  SAFE_CELLS.forEach(c => ctx.fillRect(c.x * CS, c.y * CS, CS, CS));

  // Start arrows
  ctx.fillStyle = C_TOKEN.red;   ctx.fillRect(1 * CS, 6 * CS, CS, CS);
  ctx.fillStyle = C_TOKEN.green; ctx.fillRect(8 * CS, 1 * CS, CS, CS);
  if (!friendMode) {
    ctx.fillStyle = C_TOKEN.yellow; ctx.fillRect(13 * CS, 8 * CS, CS, CS);
    ctx.fillStyle = C_TOKEN.blue;   ctx.fillRect(6 * CS, 13 * CS, CS, CS);
  }

  // Centre star
  ctx.fillStyle = '#11111b';
  ctx.fillRect(6 * CS, 6 * CS, CS * 3, CS * 3);
  ctx.beginPath(); ctx.moveTo(6 * CS, 6 * CS); ctx.lineTo(9 * CS, 6 * CS); ctx.lineTo(7.5 * CS, 7.5 * CS); ctx.fillStyle = C_TOKEN.green;  ctx.fill();
  ctx.beginPath(); ctx.moveTo(9 * CS, 6 * CS); ctx.lineTo(9 * CS, 9 * CS); ctx.lineTo(7.5 * CS, 7.5 * CS); ctx.fillStyle = friendMode ? '#444' : C_TOKEN.yellow; ctx.fill();
  ctx.beginPath(); ctx.moveTo(9 * CS, 9 * CS); ctx.lineTo(6 * CS, 9 * CS); ctx.lineTo(7.5 * CS, 7.5 * CS); ctx.fillStyle = friendMode ? '#444' : C_TOKEN.blue;   ctx.fill();
  ctx.beginPath(); ctx.moveTo(6 * CS, 9 * CS); ctx.lineTo(6 * CS, 6 * CS); ctx.lineTo(7.5 * CS, 7.5 * CS); ctx.fillStyle = C_TOKEN.red;    ctx.fill();
}

function drawToken(ctx, color, x, y, radius) {
  ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = C_TOKEN[color]; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = '#11111b'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, radius * 0.6, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.stroke();
}

// ── FriendPicker (same scanning logic as Chess) ────────────────────────────────

function FriendPicker({ onInvite, onBack }) {
  const [phase, setPhase] = useState('idle'); // idle | scanning | done | no_friends
  const [onlineFriends, setOnlineFriends] = useState([]);
  const [elapsed, setElapsed] = useState(0);
  const [inviting, setInviting] = useState(null);
  const unsub = useRef(null);
  const timer = useRef(null);
  const ticker = useRef(null);

  const cleanup = () => {
    clearTimeout(timer.current);
    clearInterval(ticker.current);
    if (unsub.current) { unsub.current(); unsub.current = null; }
  };

  useEffect(() => () => cleanup(), []);

  const startScan = useCallback(async () => {
    if (phase === 'scanning') return;
    setPhase('scanning');
    setOnlineFriends([]);
    setElapsed(0);

    ticker.current = setInterval(() => setElapsed(p => Math.min(p + 100, SCAN_MS)), 100);

    try {
      if (!window.electron) { setPhase('done'); clearInterval(ticker.current); return; }

      let rawFriends = [];
      try { rawFriends = await window.orbit?.friends?.get() || []; } catch {}
      const friends = Array.isArray(rawFriends) ? rawFriends : Object.values(rawFriends || {});

      if (friends.length === 0) {
        setPhase('no_friends'); clearInterval(ticker.current); return;
      }

      const myDeviceId = await window.electron.invoke('get-device-id');
      const probeId = generateMessageId();
      const seen = new Map();

      unsub.current = window.electron.onP2PData(payload => {
        if (
          payload?.data?.code === P2P_CALL_PRESENCE_REPLY &&
          payload.data.messageId === probeId
        ) {
          const did = payload.from;
          if (!seen.has(did)) {
            const matched = friends.find(f => f.id === payload.data.userId);
            seen.set(did, {
              userId: payload.data.userId,
              userName: payload.data.userName || matched?.name || 'Orbit Player',
              deviceId: did,
              friendId: matched?.id || payload.data.userId,
            });
            setOnlineFriends(Array.from(seen.values()));
          }
        }
      });

      for (const friend of friends) {
        try {
          const did = await window.electron.invoke('get-friend-device-id', friend.id);
          if (did) {
            window.electron.sendP2PData({
              target: did,
              data: { code: P2P_CALL_PRESENCE_PROBE, messageId: probeId },
              sender: myDeviceId,
            }).catch(() => {});
          }
        } catch {}
      }

      timer.current = setTimeout(() => {
        cleanup();
        setElapsed(SCAN_MS);
        setPhase('done');
      }, SCAN_MS);
    } catch {
      clearInterval(ticker.current);
      setPhase('done');
    }
  }, [phase]);

  const handleInvite = async (friend) => {
    setInviting(friend.deviceId);
    await ludoMultiplayer.invite(friend.deviceId, friend.userId, friend.userName);
    onInvite({ friend });
  };

  const pct = Math.round((elapsed / SCAN_MS) * 100);

  return (
    <div className="flex flex-col h-full" style={{ color: U.textPri }}>
      {/* Header */}
      <div className="flex items-center gap-3 mb-5">
        <button onClick={onBack} className="p-1.5 rounded-lg hover:bg-white/10 transition-colors">
          <ArrowLeft size={16} color={U.textSec} />
        </button>
        <div className="w-8 h-8 rounded-xl flex items-center justify-center"
          style={{ background: 'rgba(16,185,129,0.15)', border: '1px solid rgba(16,185,129,0.25)' }}>
          <Signal size={15} color={U.accent} />
        </div>
        <div>
          <p className="text-sm font-bold">Challenge a Friend</p>
          <p className="text-xs" style={{ color: U.textSec }}>Scan who's online right now</p>
        </div>
      </div>

      {/* Scan body */}
      <div className="flex-1 overflow-y-auto">
        {phase === 'idle' && (
          <div className="flex flex-col items-center justify-center py-8 gap-3">
            <div className="w-14 h-14 rounded-2xl flex items-center justify-center"
              style={{ background: 'rgba(16,185,129,0.1)', border: `1px solid ${U.border}` }}>
              <Wifi size={26} color={U.accent} />
            </div>
            <p className="text-sm font-medium text-center" style={{ color: U.textSec }}>
              We'll ping all your friends over Hyperswarm<br />and show who responds within 20s.
            </p>
          </div>
        )}

        {phase === 'scanning' && (
          <div className="flex flex-col gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-1.5">
                  <Loader2 size={12} className="animate-spin" color={U.accent} />
                  <span className="text-xs" style={{ color: U.textSec }}>Scanning via Hyperswarm DHT…</span>
                </div>
                <span className="text-xs font-mono" style={{ color: U.textSec }}>{pct}%</span>
              </div>
              <div className="h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.06)' }}>
                <div className="h-full rounded-full transition-all duration-100"
                  style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${U.accent}, #6ee7b7)` }} />
              </div>
            </div>
            {onlineFriends.length === 0
              ? <p className="text-xs text-center py-4" style={{ color: U.textSec }}>Waiting for replies…</p>
              : <FriendList friends={onlineFriends} inviting={inviting} onInvite={handleInvite} />
            }
          </div>
        )}

        {phase === 'done' && (
          <div className="flex flex-col gap-3">
            {onlineFriends.length === 0 ? (
              <div className="flex flex-col items-center py-6 gap-3">
                <AlertCircle size={28} color={U.textSec} />
                <div className="text-center">
                  <p className="text-sm font-medium" style={{ color: U.textSec }}>No friends online</p>
                  <p className="text-xs mt-1" style={{ color: U.textSec }}>None responded within the scan window.</p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 mb-1">
                  <div className="w-2 h-2 rounded-full animate-pulse" style={{ background: '#2ecc71' }} />
                  <span className="text-xs font-medium" style={{ color: U.textSec }}>
                    {onlineFriends.length} friend{onlineFriends.length !== 1 ? 's' : ''} online
                  </span>
                </div>
                <FriendList friends={onlineFriends} inviting={inviting} onInvite={handleInvite} />
              </>
            )}
          </div>
        )}

        {phase === 'no_friends' && (
          <div className="flex flex-col items-center py-6 gap-3">
            <UserCheck size={28} color={U.textSec} />
            <p className="text-sm font-medium text-center" style={{ color: U.textSec }}>
              Your friends list is empty.<br />Add friends first to play.
            </p>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="mt-4 pt-4" style={{ borderTop: `1px solid ${U.border}` }}>
        {(phase === 'idle' || phase === 'done' || phase === 'no_friends') && (
          <button onClick={startScan}
            className="w-full py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all hover:opacity-90"
            style={{ background: U.accent, color: '#fff' }}>
            <Signal size={14} />{phase === 'idle' ? 'Scan for Online Friends' : 'Scan Again'}
          </button>
        )}
        {phase === 'scanning' && (
          <button onClick={() => { cleanup(); setPhase('done'); }}
            className="w-full py-2.5 rounded-xl text-sm font-medium transition-all hover:opacity-80"
            style={{ background: 'rgba(255,255,255,0.06)', color: U.textSec }}>
            Cancel Scan
          </button>
        )}
      </div>
    </div>
  );
}

function FriendList({ friends, inviting, onInvite }) {
  return (
    <div className="flex flex-col gap-2">
      {friends.map(f => (
        <div key={f.deviceId} className="flex items-center gap-3 px-3 py-2.5 rounded-xl"
          style={{ background: 'rgba(255,255,255,0.04)', border: `1px solid ${U.border}` }}>
          <div className="w-9 h-9 rounded-full overflow-hidden flex-shrink-0"
            dangerouslySetInnerHTML={{ __html: generateAvatarSVG(f.userName, 36) }} />
          <div className="flex-1 overflow-hidden">
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-semibold truncate">{f.userName}</span>
              <div className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: '#2ecc71' }} />
            </div>
            <span className="text-xs font-mono truncate block" style={{ color: U.textSec }}>
              {f.userId ? f.userId.slice(0, 14) + '…' : 'Online'}
            </span>
          </div>
          <button onClick={() => onInvite(f)} disabled={!!inviting}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all hover:opacity-90 disabled:opacity-40"
            style={{ background: U.accent, color: '#fff' }}>
            {inviting === f.deviceId ? <Loader2 size={12} className="animate-spin" /> : <Dices size={12} />}
            {inviting === f.deviceId ? 'Inviting…' : 'Challenge'}
          </button>
        </div>
      ))}
    </div>
  );
}

function WaitingForAccept({ friend, onCancel }) {
  return (
    <div className="flex flex-col items-center justify-center h-full gap-6 px-4">
      <div className="w-16 h-16 rounded-2xl flex items-center justify-center"
        style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)' }}>
        <Loader2 size={28} color={U.accent} className="animate-spin" />
      </div>
      <div className="text-center">
        <p className="text-base font-bold mb-1">Waiting for {friend?.userName || 'friend'}…</p>
        <p className="text-sm" style={{ color: U.textSec }}>
          They've been asked if they want to play Ludo.<br />
          You'll play as <strong style={{ color: C_TOKEN.red }}>🔴 Red</strong>.
        </p>
      </div>
      <div className="flex items-center gap-1.5">
        {[0, 1, 2].map(i => (
          <div key={i} className="w-2 h-2 rounded-full animate-bounce"
            style={{ background: U.accent, animationDelay: `${i * 150}ms` }} />
        ))}
      </div>
      <button onClick={onCancel}
        className="px-6 py-2.5 rounded-xl text-sm font-medium transition-all hover:opacity-80"
        style={{ background: 'rgba(255,255,255,0.06)', color: U.textSec, border: `1px solid ${U.border}` }}>
        Cancel Invite
      </button>
    </div>
  );
}

// ── Dice face SVGs ──────────────────────────────────────────────────────────────
const DICE_DOTS = {
  1: [[50, 50]],
  2: [[25, 25], [75, 75]],
  3: [[25, 25], [50, 50], [75, 75]],
  4: [[25, 25], [75, 25], [25, 75], [75, 75]],
  5: [[25, 25], [75, 25], [50, 50], [25, 75], [75, 75]],
  6: [[25, 20], [75, 20], [25, 50], [75, 50], [25, 80], [75, 80]],
};

function DiceFace({ value, size = 48 }) {
  if (!value) return (
    <div style={{ width: size, height: size }} className="rounded-lg bg-zinc-800 flex items-center justify-center">
      <span className="text-zinc-500 text-lg font-bold">?</span>
    </div>
  );
  const dots = DICE_DOTS[value] || [];
  return (
    <svg width={size} height={size} viewBox="0 0 100 100">
      <rect x="2" y="2" width="96" height="96" rx="16" fill="#27293D" stroke="#4a4c6a" strokeWidth="3" />
      {dots.map(([cx, cy], i) => (
        <circle key={i} cx={cx} cy={cy} r="9" fill="#ECF0F1" />
      ))}
    </svg>
  );
}

// ── Main LudoGame component ────────────────────────────────────────────────────

export default function LudoGame({ onNavigate }) {
  // ── Game access & timer ────────────────────────────────────────────────────
  const { initialGameplaySeconds, isStudySessionActive } = useGameAccess();
  // ── Mode selection ──────────────────────────────────────────────────────────
  const [gameMode, setGameMode] = useState(() => {
    const s = ludoMultiplayer.state;
    if (s.phase === 'active') return 'friend';
    return null;
  });
  const [friendStep, setFriendStep] = useState(() => {
    const s = ludoMultiplayer.state;
    if (s.phase === 'active') return 'playing';
    return 'pick';
  });
  const [pendingInvite, setPendingInvite] = useState(null); // { friend }

  // ── Game state ──────────────────────────────────────────────────────────────
  const [gameState, setGameState] = useState(() => createInitialState());
  const [gameResult, setGameResult] = useState(null);
  const canvasRef = useRef(null);
  const pathsRef = useRef(getLogicalPaths());
  const [boardSize] = useState(580);
  const isHandlingAI = useRef(false);

  // ── Friend-mode state ───────────────────────────────────────────────────────
  const [mpState, setMpState] = useState(ludoMultiplayer.state);
  const [chatInput, setChatInput] = useState('');
  const [showChat, setShowChat] = useState(false);
  const chatBottomRef = useRef(null);

  // Use refs so event-handler closures always see the latest value without re-subscribing
  const myColorRef        = useRef(ludoMultiplayer.state.myColor || 'red');
  const friendStepRef     = useRef(friendStep);
  const pendingPassTimerRef = useRef(null);  // tracks remote-noMoves passTurn timeout
  const lastTurnStartRef  = useRef(0);       // timestamp when it last became my turn to roll

  // myColor derived from the state
  const myColor = mpState.myColor || 'red';
  const remoteColor = myColor === 'red' ? 'green' : 'red';

  // Keep refs in sync with state
  useEffect(() => { myColorRef.current = myColor; }, [myColor]);
  useEffect(() => { friendStepRef.current = friendStep; }, [friendStep]);

  // ── On mount: bootstrap if already active (accepted from overlay) ───────────
  useEffect(() => {
    const s = ludoMultiplayer.state;
    if (s.phase === 'active' && gameMode === 'friend') {
      startFriendGame();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Multiplayer state sync ──────────────────────────────────────────────────
  useEffect(() => {
    if (gameMode !== 'friend') return;

    const unsub = ludoMultiplayer.onStateChange(snap => {
      setMpState({ ...snap, chatMessages: [...(snap.chatMessages || [])] });

      if (snap._rejected) {
        setGameResult(`${snap.remoteName || 'Friend'} declined the challenge.`);
        setGameMode(null);
      }
      if (snap._inviteTimedOut) {
        setGameResult('Invite expired — no response.');
        setGameMode(null);
      }
      if (snap._remoteResigned) {
        setGameResult(`${snap.remoteName || 'Opponent'} resigned. You win! 🏆`);
      }
      if (snap._abandonReason) {
        setGameResult(snap._abandonReason);
      }

      // Game accepted (challenger side) — use ref to avoid stale closure
      if (snap.phase === 'active' && friendStepRef.current === 'waiting') {
        myColorRef.current = snap.myColor || 'red';
        setFriendStep('playing');
        setGameState(createFriendState());
        setGameResult(null);
      }

      // Remote dice roll received
      if (snap._remoteDice !== undefined) {
        const rColor = myColorRef.current === 'red' ? 'green' : 'red';
        if (snap._remoteDiceNoMoves) {
          // Show the dice roll briefly, then advance the turn after the SAME
          // delay as the sender's auto-pass (700 ms). This keeps both sides in
          // sync: neither can roll before the other's state has also advanced.
          const rColorCap = rColor;
          const diceVal   = snap._remoteDice;
          setGameState(prev => {
            if (prev.turn !== rColorCap || prev.phase !== 'roll') return prev;
            return {
              ...prev,
              dice: diceVal,
              phase: 'move',
              message: `${rColorCap.toUpperCase()} rolled ${diceVal} — no moves, passing!`,
            };
          });
          clearTimeout(pendingPassTimerRef.current);
          pendingPassTimerRef.current = setTimeout(() => {
            setGameState(prev => {
              if (prev.turn !== rColorCap || prev.phase !== 'move') return prev;
              return passTurn(prev);
            });
          }, 700);
        } else {
          setGameState(prev => {
            if (prev.turn !== rColor || prev.phase !== 'roll') return prev;
            return {
              ...prev,
              dice: snap._remoteDice,
              phase: 'move',
              message: `${rColor.toUpperCase()} rolled a ${snap._remoteDice}. Selecting token…`,
            };
          });
        }
      }

      // Remote move received
      if (snap._remoteMove) {
        const { tokenId, action, nextPos } = snap._remoteMove;
        const rColor = myColorRef.current === 'red' ? 'green' : 'red';
        setGameState(prev => {
          if (prev.turn !== rColor) return prev;
          const moveObj = getLegalMoves(prev, prev.dice).find(m => m.id === tokenId);
          if (moveObj) return applyMove(prev, moveObj);
          try { return applyMove(prev, { id: tokenId, action, nextPos }); } catch { return prev; }
        });
      }

      // Remote player had no legal moves — pass their turn on our side too
      // (kept as safety-net in case noMoves wasn't set in the DICE packet)
      if (snap._remotePass) {
        const rColor = myColorRef.current === 'red' ? 'green' : 'red';
        setGameState(prev => {
          if (prev.turn !== rColor) return prev;
          return passTurn(prev);
        });
      }
    });

    return () => { unsub(); clearTimeout(pendingPassTimerRef.current); };
    // Only re-subscribe when gameMode changes; refs handle the rest
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameMode]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [mpState.chatMessages]);

  // ── Track when it becomes MY turn (for roll cooldown) ───────────────────────
  useEffect(() => {
    if (gameMode !== 'friend') return;
    const isMyTurn = gameState.turn === myColor;
    if (isMyTurn && gameState.phase === 'roll') {
      lastTurnStartRef.current = Date.now();
    }
  }, [gameState.turn, gameState.phase, myColor, gameMode]);

  // ── Canvas draw ─────────────────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width;
    const CS = W / 15;
    const TOKEN_RAD = CS * 0.35;
    const isFriendMode = gameMode === 'friend';

    drawBoard(ctx, W, isFriendMode);

    const cellCounts = {};
    const paths = pathsRef.current;

    // In friend mode only draw red + green
    const colorsToRender = isFriendMode ? ['red', 'green'] : ['red', 'green', 'yellow', 'blue'];

    colorsToRender.forEach(color => {
      (gameState.tokens[color] || []).forEach((t, i) => {
        let px, py;
        if (t.state === 'base') {
          const h = HOME_CENTERS[color];
          const ox = (i % 2 === 0) ? -1 : 1;
          const oy = (i < 2) ? -1 : 1;
          px = (h.x + ox) * CS + CS / 2;
          py = (h.y + oy) * CS + CS / 2;
        } else {
          const coord = paths[color][t.pos];
          if (!coord) return;
          const cellKey = `${coord[0]},${coord[1]}`;
          const count = cellCounts[cellKey] || 0;
          px = coord[0] * CS + CS / 2;
          py = coord[1] * CS + CS / 2;
          if (count === 1) { px -= 10; py -= 10; }
          else if (count === 2) { px += 10; py += 10; }
          else if (count === 3) { px -= 10; py += 10; }
          else if (count === 4) { px += 10; py -= 10; }
          cellCounts[cellKey] = count + 1;
        }
        t._px = px; t._py = py; t._rad = TOKEN_RAD;
        drawToken(ctx, color, px, py, TOKEN_RAD);
      });
    });
  }, [gameState, gameMode]);

  // ── Friend mode helpers ─────────────────────────────────────────────────────

  const startFriendGame = useCallback(() => {
    // createFriendState() creates a 2-player state with activeColors: ['red','green']
    // This ensures applyMove/passTurn cycle only between red and green.
    const fresh = createFriendState();
    // Set the correct myColor from the ref (set during invite/accept handshake)
    fresh.message = `${fresh.turn.charAt(0).toUpperCase() + fresh.turn.slice(1)} to roll.`;
    setGameState(fresh);
    setGameResult(null);
  }, []);

  // ── AI game loop (only active in AI mode) ───────────────────────────────────
  useEffect(() => {
    if (gameMode !== 'ai') return;
    if (gameState.phase === 'end' || gameState.turn === 'red' || isHandlingAI.current) return;

    const handleAITurn = async () => {
      isHandlingAI.current = true;
      try {
        if (gameState.phase === 'roll') {
          await new Promise(r => setTimeout(r, 600));
          const roll = Math.floor(Math.random() * 6) + 1;
          setGameState(prev => ({
            ...prev,
            dice: roll,
            phase: 'move',
            message: `${prev.turn.toUpperCase()} rolled a ${roll}. Thinking...`,
          }));
        } else if (gameState.phase === 'move') {
          const legalMoves = getLegalMoves(gameState, gameState.dice);
          if (legalMoves.length === 0) {
            await new Promise(r => setTimeout(r, 600));
            setGameState(prev => passTurn(prev));
          } else if (legalMoves.length === 1) {
            await new Promise(r => setTimeout(r, 800));
            setGameState(prev => applyMove(prev, legalMoves[0]));
          } else {
            const { ipcRenderer } = window.require('electron');
            const formattedMoves = legalMoves.map(m => ({
              tokenId: m.id,
              action: m.action,
              currentPos: gameState.tokens[gameState.turn].find(t => t.id === m.id).pos,
              nextPos: m.nextPos,
            }));
            const aiResponse = await ipcRenderer.invoke('ludo:ai-move', {
              gameState: gameState.tokens,
              color: gameState.turn,
              diceRoll: gameState.dice,
              legalMoves: formattedMoves,
            });
            if (aiResponse.success) {
              const moveObj = legalMoves.find(m => m.id === aiResponse.token_id);
              setGameState(prev => applyMove(prev, moveObj || legalMoves[0]));
            } else {
              console.error('Ludo AI Error:', aiResponse.error);
              setGameState(prev => applyMove(prev, legalMoves[0]));
            }
          }
        }
      } finally {
        isHandlingAI.current = false;
      }
    };

    handleAITurn();
  }, [gameState, gameMode]);

  // Auto-pass if local player has no legal moves after rolling (both modes)
  useEffect(() => {
    if (gameState.phase !== 'move') return;
    const isMyTurn = gameMode === 'friend' ? gameState.turn === myColor : gameState.turn === 'red';
    if (!isMyTurn) return;
    const legalMoves = getLegalMoves(gameState, gameState.dice);
    if (legalMoves.length === 0) {
      // Use 700 ms in friend mode — mirrors the 700 ms shown on the receiver side
      // so both sides advance their turns at the same moment, preventing the
      // "roll too fast" desync where the remote rolls before local state advanced.
      const delay = gameMode === 'friend' ? 700 : 1000;
      setTimeout(() => setGameState(prev => passTurn(prev)), delay);
    }
  }, [gameState, gameMode, myColor]);

  // ── Human roll ──────────────────────────────────────────────────────────────
  const handleRoll = async () => {
    const isMyTurn = gameMode === 'friend' ? gameState.turn === myColor : gameState.turn === 'red';
    if (!isMyTurn || gameState.phase !== 'roll') return;

    // Roll cooldown: prevent rolling for 900 ms after the turn starts.
    // This ensures both sides have advanced their state before accepting a new
    // DICE packet — eliminates the "fast roll" hang where the opponent rolls
    // while the local state is still mid-transition.
    if (gameMode === 'friend' && Date.now() - lastTurnStartRef.current < 900) return;

    const roll = Math.floor(Math.random() * 6) + 1;

    if (gameMode === 'friend') {
      // Compute noMoves BEFORE updating state so the remote knows immediately
      // — no separate PASS packet needed (eliminates ordering race conditions).
      const noMoves = getLegalMoves({ ...gameState, dice: roll }, roll).length === 0;
      await ludoMultiplayer.sendDice(roll, noMoves);
    }

    setGameState(prev => ({
      ...prev,
      dice: roll,
      phase: 'move',
      message: `You rolled a ${roll}. ${gameMode === 'friend' ? 'Select a token.' : 'Select a token to move.'}`,
    }));
  };

  // ── Human token click ────────────────────────────────────────────────────────
  const handleCanvasClick = async (e) => {
    const isMyTurn = gameMode === 'friend' ? gameState.turn === myColor : gameState.turn === 'red';
    if (!isMyTurn || gameState.phase !== 'move') return;

    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const cx = (e.clientX - rect.left) * scaleX;
    const cy = (e.clientY - rect.top) * scaleY;

    const myColorKey = gameMode === 'friend' ? myColor : 'red';
    const tokens = gameState.tokens[myColorKey];
    const legalMoves = getLegalMoves(gameState, gameState.dice);

    for (const t of tokens) {
      if (t._px && t._py) {
        const dist = Math.hypot(t._px - cx, t._py - cy);
        if (dist <= t._rad) {
          const moveObj = legalMoves.find(m => m.id === t.id);
          if (moveObj) {
            if (gameMode === 'friend') {
              await ludoMultiplayer.sendMove(moveObj.id, moveObj.action, moveObj.nextPos ?? -1);
            }
            setGameState(prev => applyMove(prev, moveObj));
          }
          break;
        }
      }
    }
  };

  // ── Invite sent ─────────────────────────────────────────────────────────────
  const handleInviteSent = ({ friend }) => {
    setPendingInvite({ friend });
    setFriendStep('waiting');
  };

  const handleCancelInvite = async () => {
    await ludoMultiplayer.abandon();
    setFriendStep('pick');
    setPendingInvite(null);
  };

  // ── Win detection ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (gameState.winner && !gameResult) {
      const isMe = gameState.winner === (gameMode === 'friend' ? myColor : 'red');
      setGameResult(isMe ? 'You Win! 🎉' : `${gameState.winner.toUpperCase()} wins!`);
    }
  }, [gameState.winner, gameMode, myColor, gameResult]);

  // ── isMyTurn helper for UI ──────────────────────────────────────────────────
  const isMyTurn = gameMode === 'friend'
    ? gameState.turn === myColor
    : gameState.turn === 'red';

  const isFriendGame = gameMode === 'friend';
  const waitingForOpponent = isFriendGame && !isMyTurn && gameState.phase !== 'end';

  // ── Active colors for sidebar legend ───────────────────────────────────────
  const activeColors = isFriendGame ? ['red', 'green'] : ['red', 'green', 'yellow', 'blue'];

  // ── Ludo game timer ────────────────────────────────────────────────────
  const ludoGameActive = gameMode !== null &&
    (gameMode !== 'friend' || friendStep === 'playing') &&
    gameState.phase !== 'end' && !gameResult;
  const { remainingSeconds, gameEnded } = useGameTimer(initialGameplaySeconds, true, ludoGameActive);

  // ── Blocked state ────────────────────────────────────────────────────
  const isBlocked = isStudySessionActive || initialGameplaySeconds < 1 || gameEnded;
  if (isBlocked) {
    return <GameAccessBlocker isStudySessionActive={isStudySessionActive} gameEnded={gameEnded} onBack={() => onNavigate?.('game')} />;
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // RENDER — MODE SELECTION
  // ══════════════════════════════════════════════════════════════════════════════

  if (!gameMode) {
    return (
      <div className="h-full w-full flex items-center justify-center relative overflow-hidden bg-zinc-950">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-indigo-900/10 via-zinc-950 to-zinc-950"></div>
        <div className="max-w-xl w-full mx-4 relative z-10">
          <div className="text-center mb-10">
            <div className="inline-flex p-4 rounded-3xl bg-white/5 border border-white/10 mb-6 shadow-2xl shadow-indigo-900/20">
              <Dices size={42} color={U.accent} />
            </div>
            <h1 className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white to-white/60 mb-2 tracking-tight">Ludo Classic</h1>
            <p className="text-sm text-zinc-400 font-medium">Select your preferred game mode</p>
          </div>

          {gameResult && (
            <div className="mb-8 px-5 py-4 rounded-2xl text-center text-sm font-medium animate-in slide-in-from-bottom-4"
              style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.2)', color: U.accent }}>
              {gameResult}
            </div>
          )}

          <div className="flex gap-4 mb-6">
            {/* vs AI */}
            <button
              onClick={() => { setGameResult(null); setGameState(createInitialState()); setGameMode('ai'); }}
              className="flex-1 group relative rounded-3xl p-8 text-center transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] border border-white/5 bg-white/5 hover:bg-white/10">
              <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-5 transition-all group-hover:scale-110 shadow-lg shadow-blue-500/20"
                style={{ background: 'linear-gradient(135deg, rgba(52,152,219,0.2), rgba(41,128,185,0.2))', border: '1px solid rgba(52,152,219,0.3)' }}>
                <Cpu size={32} color="#3498DB" />
              </div>
              <h3 className="font-bold text-lg text-white mb-2">vs AI</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">4-player free-for-all<br/>3 Agentic AI opponents</p>
            </button>

            {/* vs Friend */}
            <button
              onClick={() => { setGameResult(null); setGameMode('friend'); setFriendStep('pick'); }}
              className="flex-1 group relative rounded-3xl p-8 text-center transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] border border-white/5 bg-white/5 hover:bg-white/10">
              <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-5 transition-all group-hover:scale-110 shadow-lg shadow-emerald-500/20"
                style={{ background: 'linear-gradient(135deg, rgba(16,185,129,0.2), rgba(39,174,96,0.2))', border: '1px solid rgba(16,185,129,0.3)' }}>
                <Users size={32} color={U.accent} />
              </div>
              <h3 className="font-bold text-lg text-white mb-2">Play a Friend</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">Pro Live 1v1 Multiplayer<br/>via Hyperswarm P2P</p>
            </button>
          </div>

          <button onClick={() => onNavigate('game')}
            className="w-full mt-4 py-3 rounded-2xl text-sm font-medium transition-all hover:bg-white/5 text-zinc-500 hover:text-zinc-300">
            ← Back to App Gallery
          </button>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // RENDER — FRIEND FLOW (pick / waiting)
  // ══════════════════════════════════════════════════════════════════════════════

  if (gameMode === 'friend' && friendStep !== 'playing') {
    return (
      <div className="h-full w-full flex" style={{ background: U.bg }}>
        <div className="m-auto w-full max-w-md h-full max-h-[620px] rounded-2xl p-6 flex flex-col"
          style={{ background: U.panel, border: `1px solid ${U.border}`, color: U.textPri, margin: 'auto' }}>
          {friendStep === 'pick' && (
            <FriendPicker onInvite={handleInviteSent} onBack={() => setGameMode(null)} />
          )}
          {friendStep === 'waiting' && (
            <WaitingForAccept friend={pendingInvite?.friend} onCancel={handleCancelInvite} />
          )}
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════════
  // RENDER — ACTIVE GAME (AI or Friend)
  // ══════════════════════════════════════════════════════════════════════════════

  return (
    <div className="h-full w-full flex overflow-hidden bg-zinc-950 font-sans text-white relative">

      {/* ── Sidebar ── */}
      <div className="w-[320px] shrink-0 flex flex-col bg-zinc-950/50 backdrop-blur-md border-r border-white/5 z-20 relative shadow-2xl">

        {/* Back + title */}
        <div className="p-5 border-b border-white/5 bg-white/[0.02]">
          <button onClick={() => {
            if (isFriendGame && mpState.phase === 'active') ludoMultiplayer.abandon();
            setGameMode(null);
          }} className="flex items-center gap-1.5 text-xs font-semibold mb-4 hover:text-white transition-colors text-zinc-400 w-fit px-2 py-1 rounded-md hover:bg-white/5 -ml-2">
            <ArrowLeft size={14} /> Leave Game
          </button>
          <div className="flex items-center justify-between">
            <div>
              <p className="font-black text-lg tracking-tight">
                {isFriendGame ? `vs ${mpState.remoteName || 'Friend'}` : 'vs Agentic AI'}
              </p>
              <p className="text-xs font-medium text-zinc-500">
                {isFriendGame ? '1v1 · Hyperswarm P2P' : '4-player Free-for-all'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {/* Game Timer Badge */}
              {ludoGameActive && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/5 border border-white/10">
                  <Clock size={12} className="text-zinc-400" />
                  <GameTimerDisplay remainingSeconds={remainingSeconds} />
                </div>
              )}
              {isFriendGame && (
                <div className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/5 border border-white/5">
                  <div className={`w-2 h-2 rounded-full animate-pulse ${mpState.phase === 'active' ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]' : 'bg-amber-500'}`} />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    {mpState.phase === 'active' ? 'Live' : 'Connect'}
                  </span>
                </div>
              )}
            </div>

          </div>
        </div>

        {/* Turn status */}
        <div className="p-5 border-b border-white/5 relative overflow-hidden">
          <div className={`absolute top-0 right-0 w-32 h-32 blur-3xl rounded-full ${
            gameState.turn === 'red' ? 'bg-red-500/20' :
            gameState.turn === 'green' ? 'bg-green-500/20' :
            gameState.turn === 'yellow' ? 'bg-yellow-500/20' : 'bg-blue-500/20'
          }`}></div>
          <div className="relative">
            <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-1">Current Turn</p>
            <div className={`text-2xl font-black uppercase mb-1 tracking-tight flex items-center gap-2 ${
              gameState.turn === 'red' ? 'text-red-400' :
              gameState.turn === 'green' ? 'text-green-400' :
              gameState.turn === 'yellow' ? 'text-yellow-400' : 'text-blue-400'
            }`}>
              {gameState.turn}
              {isMyTurn && <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-white/10 text-white ml-1">YOU</span>}
            </div>
            <p className="text-sm font-medium text-zinc-400 leading-snug">{gameState.message}</p>
          </div>
        </div>

        {/* Dice & Roll */}
        <div className="p-5 flex flex-col gap-4 border-b border-white/5 bg-white/[0.01]">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-widest text-zinc-500">Dice Status</span>
            <DiceFace value={gameState.dice} size={52} />
          </div>
          <button
            onClick={handleRoll}
            disabled={!isMyTurn || gameState.phase !== 'roll' || !!gameResult}
            className="w-full py-4 rounded-2xl font-black text-sm uppercase tracking-wide disabled:opacity-50 disabled:cursor-not-allowed transition-all hover:scale-[1.02] active:scale-95 shadow-xl shadow-indigo-500/10"
            style={{ background: isMyTurn && gameState.phase === 'roll' && !gameResult ? `linear-gradient(135deg, ${U.accent}, #059669)` : 'rgba(255,255,255,0.05)', color: isMyTurn && gameState.phase === 'roll' && !gameResult ? '#fff' : U.textSec }}>
            {!isMyTurn && isFriendGame ? "Opponent's turn" : 'Roll Dice 🎲'}
          </button>
        </div>

        {/* Players legend */}
        <div className="p-5 flex flex-col gap-3 border-b border-white/5">
          <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-1">Players</p>
          {activeColors.map(c => {
            const isMe = isFriendGame ? c === myColor : c === 'red';
            const isRemote = isFriendGame && c === remoteColor;
            return (
              <div key={c} className={`flex items-center gap-3 px-3 py-2 rounded-xl border transition-colors ${gameState.turn === c ? 'bg-white/10 border-white/10' : 'bg-white/5 border-transparent'}`}>
                <div className="w-3.5 h-3.5 rounded-full shrink-0 shadow-inner" style={{ backgroundColor: C_TOKEN[c] }} />
                <span className="capitalize flex-1 font-bold text-sm text-zinc-200">
                  {c}
                  {isMe && <span className="opacity-50 font-normal ml-1">(You)</span>}
                  {isRemote && <span className="opacity-50 font-normal ml-1">({mpState.remoteName || 'Friend'})</span>}
                  {!isFriendGame && c !== 'red' && <span className="opacity-50 font-normal ml-1">(AI)</span>}
                </span>
                {isMe && <User size={14} className="text-zinc-500" />}
                {isRemote && <Users size={14} className="text-zinc-500" />}
                {!isFriendGame && c !== 'red' && <Bot size={14} className="text-zinc-500" />}
              </div>
            );
          })}
        </div>

        {/* Friend-mode chat / resign */}
        {isFriendGame && (
          <div className="flex-1 flex flex-col min-h-0 bg-zinc-950">
            <div className="px-4 py-3 flex gap-2 border-b border-white/5 shrink-0">
              <button onClick={() => setShowChat(c => !c)}
                className={`flex-1 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all hover:scale-[1.02] active:scale-95 ${showChat ? 'bg-emerald-500 text-white' : 'bg-white/5 text-zinc-400'} border border-white/5`}>
                <MessageSquare size={14} />Chat
              </button>
              <button onClick={async () => { await ludoMultiplayer.resign(); setGameResult('You resigned.'); }}
                className="flex-1 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all hover:scale-[1.02] active:scale-95 bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/20">
                <Flag size={14} />Resign
              </button>
            </div>

            {showChat ? (
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-2">
                  {(mpState.chatMessages || []).length === 0 && (
                    <p className="text-xs font-medium text-center py-6 text-zinc-500">Say hello!</p>
                  )}
                  {(mpState.chatMessages || []).map((m, i) => (
                    <div key={i} className={`flex ${m.from === 'You' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-sm shadow-md ${m.from === 'You' ? 'bg-emerald-500 text-white rounded-br-sm' : 'bg-white/10 text-zinc-200 rounded-bl-sm border border-white/5'}`}>
                        <span className="text-[10px] font-bold uppercase opacity-60 block mb-0.5">{m.from}</span>
                        {m.text}
                      </div>
                    </div>
                  ))}
                  <div ref={chatBottomRef} />
                </div>
                <div className="p-3 shrink-0 border-t border-white/5">
                  <div className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-xl p-1 shadow-inner focus-within:border-emerald-500/50 focus-within:bg-white/10 transition-colors">
                    <input
                      value={chatInput}
                      onChange={e => setChatInput(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && chatInput.trim()) { ludoMultiplayer.sendChat(chatInput); setChatInput(''); } }}
                      placeholder="Type a message…"
                      className="flex-1 px-3 py-1.5 text-sm bg-transparent outline-none text-white placeholder-zinc-500"
                    />
                    <button onClick={() => { if (chatInput.trim()) { ludoMultiplayer.sendChat(chatInput); setChatInput(''); } }}
                      className="p-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white transition-colors shadow-lg shadow-emerald-500/20">
                      <Send size={16} />
                    </button>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* ── Board area ── */}
      <div className="flex-1 flex items-center justify-center relative p-8">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-white/5 to-transparent"></div>
        {/* Waiting overlay */}
        {waitingForOpponent && (
          <div className="absolute inset-0 z-10 flex items-center justify-center"
            style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)' }}>
            <div className="flex flex-col items-center gap-4 bg-zinc-900/80 p-8 rounded-3xl border border-white/10 shadow-2xl">
              <Loader2 size={36} color={U.accent} className="animate-spin" />
              <p className="text-base font-bold text-white tracking-wide">
                Waiting for {mpState.remoteName || 'opponent'}…
              </p>
            </div>
          </div>
        )}

        <div className={`relative bg-[#fcfcfa] p-4 rounded-[2rem] shadow-2xl transition-all duration-500 shadow-black/50 ${
          gameState.turn === 'red' ? 'shadow-red-500/30 ring-4 ring-red-500/20' :
          gameState.turn === 'green' ? 'shadow-green-500/30 ring-4 ring-green-500/20' :
          gameState.turn === 'yellow' ? 'shadow-yellow-500/30 ring-4 ring-yellow-500/20' : 'shadow-blue-500/30 ring-4 ring-blue-500/20'
        }`}>
          <canvas
            ref={canvasRef}
            width={boardSize}
            height={boardSize}
            onClick={handleCanvasClick}
            className={`rounded-2xl block ${isMyTurn && gameState.phase === 'move' && !gameResult ? 'cursor-pointer hover:shadow-lg transition-shadow' : 'cursor-default'}`}
          />
        </div>
      </div>

      {/* ── Game result overlay ── */}
      {gameResult && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(12px)' }}>
          <div className="max-w-sm w-full mx-auto rounded-3xl p-10 text-center shadow-2xl animate-in fade-in zoom-in-95 duration-300"
            style={{ background: 'rgba(22, 26, 34, 0.9)', backdropFilter: 'blur(20px)', border: `1px solid rgba(255,255,255,0.1)` }}>
            <div className="text-6xl mb-6 drop-shadow-[0_0_15px_rgba(255,255,255,0.2)]">
              {gameResult.includes('Win') || gameResult.includes('win') ? '🏆'
                : gameResult.includes('resigned') ? '🏳️' : '🎲'}
            </div>
            <h2 className="text-3xl font-black text-white tracking-tight mb-8">{gameResult}</h2>
            <div className="flex gap-4">
              <button onClick={() => { setGameResult(null); setGameMode(null); }}
                className="flex-1 py-4 rounded-2xl font-bold text-sm transition-all hover:scale-[1.02] active:scale-95 shadow-lg shadow-indigo-500/20"
                style={{ background: `linear-gradient(135deg, ${U.accent}, #059669)`, color: '#fff' }}>Play Again</button>
              <button onClick={() => onNavigate('game')}
                className="flex-1 py-4 rounded-2xl font-bold text-sm transition-all hover:bg-white/10 active:scale-95 bg-white/5 text-zinc-300 border border-white/10">
                Exit Game
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
