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
  UserCheck, Wifi,
} from 'lucide-react';
import { generateMessageId } from '../data_exchange/messageId';
import {
  P2P_CALL_PRESENCE_PROBE,
  P2P_CALL_PRESENCE_REPLY,
} from '../utils/values.js';
import { generateAvatarSVG } from '../utils/avatarUtils';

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

const SCAN_MS = 6000;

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
              We'll ping all your friends over Hyperswarm<br />and show who responds within 6s.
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
  const myColorRef   = useRef(ludoMultiplayer.state.myColor || 'red');
  const friendStepRef = useRef(friendStep);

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

      // Remote dice roll received — read remoteColor from ref
      if (snap._remoteDice !== undefined) {
        const rColor = myColorRef.current === 'red' ? 'green' : 'red';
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
    });

    return () => unsub();
    // Only re-subscribe when gameMode changes; refs handle the rest
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameMode]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [mpState.chatMessages]);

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

  // Auto-pass if human has no legal moves (both modes)
  useEffect(() => {
    if (gameState.phase !== 'move') return;
    const isMyTurn = gameMode === 'friend' ? gameState.turn === myColor : gameState.turn === 'red';
    if (!isMyTurn) return;
    const legalMoves = getLegalMoves(gameState, gameState.dice);
    if (legalMoves.length === 0) {
      setTimeout(() => setGameState(prev => passTurn(prev)), 1500);
    }
  }, [gameState, gameMode, myColor]);

  // ── Human roll ──────────────────────────────────────────────────────────────
  const handleRoll = async () => {
    const isMyTurn = gameMode === 'friend' ? gameState.turn === myColor : gameState.turn === 'red';
    if (!isMyTurn || gameState.phase !== 'roll') return;

    const roll = Math.floor(Math.random() * 6) + 1;

    if (gameMode === 'friend') {
      await ludoMultiplayer.sendDice(roll);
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

  // ══════════════════════════════════════════════════════════════════════════════
  // RENDER — MODE SELECTION
  // ══════════════════════════════════════════════════════════════════════════════

  if (!gameMode) {
    return (
      <div className="h-full w-full flex items-center justify-center" style={{ background: U.bg }}>
        <div className="max-w-lg w-full mx-4" style={{ color: U.textPri }}>
          <div className="text-center mb-8">
            <Dices size={36} color={U.accent} className="mx-auto mb-3" />
            <h1 className="text-3xl font-bold mb-1">Ludo</h1>
            <p className="text-sm" style={{ color: U.textSec }}>Choose your mode to start playing</p>
          </div>

          {gameResult && (
            <div className="mb-6 px-4 py-3 rounded-xl text-center text-sm"
              style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)', color: U.accent }}>
              {gameResult}
            </div>
          )}

          <div className="flex gap-4 mb-4">
            {/* vs AI */}
            <button
              onClick={() => { setGameResult(null); setGameState(createInitialState()); setGameMode('ai'); }}
              className="flex-1 group relative rounded-2xl p-6 text-center transition-all duration-300 hover:scale-105 hover:shadow-2xl"
              style={{ background: U.panel, border: `1px solid ${U.border}` }}>
              <div className="w-14 h-14 rounded-xl flex items-center justify-center mx-auto mb-4 transition-colors"
                style={{ background: 'rgba(52,152,219,0.1)', border: '1px solid rgba(52,152,219,0.25)' }}>
                <Cpu size={28} color="#3498DB" />
              </div>
              <h3 className="font-bold text-base mb-1">vs AI</h3>
              <p className="text-xs" style={{ color: U.textSec }}>4-player · 3 Agentic opponents</p>
            </button>

            {/* vs Friend */}
            <button
              onClick={() => { setGameResult(null); setGameMode('friend'); setFriendStep('pick'); }}
              className="flex-1 group relative rounded-2xl p-6 text-center transition-all duration-300 hover:scale-105 hover:shadow-2xl"
              style={{ background: U.panel, border: `1px solid ${U.border}` }}>
              <div className="absolute inset-0 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                style={{ background: 'rgba(16,185,129,0.03)' }} />
              <div className="w-14 h-14 rounded-xl flex items-center justify-center mx-auto mb-4 transition-colors"
                style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.25)' }}>
                <Users size={28} color={U.accent} />
              </div>
              <h3 className="font-bold text-base mb-1">vs Friend</h3>
              <p className="text-xs" style={{ color: U.textSec }}>Live 1v1 via Hyperswarm P2P</p>
            </button>
          </div>

          <button onClick={() => onNavigate('game')}
            className="w-full mt-3 py-2 rounded-xl text-sm transition-all hover:opacity-70"
            style={{ color: U.textSec }}>
            ← Back to Games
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
    <div className="h-full w-full flex overflow-hidden" style={{ background: U.bg, color: U.textPri, fontFamily: 'Inter, system-ui, sans-serif' }}>

      {/* ── Sidebar ── */}
      <div className="w-72 shrink-0 flex flex-col border-r" style={{ background: U.panel, borderColor: U.border }}>

        {/* Back + title */}
        <div className="p-4 flex flex-col gap-1" style={{ borderBottom: `1px solid ${U.border}` }}>
          <button onClick={() => {
            if (isFriendGame && mpState.phase === 'active') ludoMultiplayer.abandon();
            setGameMode(null);
          }} className="flex items-center gap-2 text-xs mb-2 hover:opacity-80 transition-opacity"
            style={{ color: U.textSec }}>
            <ArrowLeft size={13} /> Back
          </button>
          <div className="flex items-center justify-between">
            <div>
              <p className="font-bold text-sm">
                {isFriendGame ? `vs ${mpState.remoteName || 'Friend'}` : 'Ludo vs AI'}
              </p>
              <p className="text-xs" style={{ color: U.textSec }}>
                {isFriendGame ? '1v1 · Hyperswarm P2P' : '4-player · Agentic AI'}
              </p>
            </div>
            {isFriendGame && (
              <div className="flex items-center gap-1.5">
                <div className="w-2 h-2 rounded-full animate-pulse"
                  style={{ background: mpState.phase === 'active' ? '#2ecc71' : '#f39c12' }} />
                <span className="text-xs" style={{ color: U.textSec }}>
                  {mpState.phase === 'active' ? 'Live' : 'Connecting…'}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Turn status */}
        <div className="p-4" style={{ borderBottom: `1px solid ${U.border}` }}>
          <div className={`text-lg font-bold uppercase mb-1 ${
            gameState.turn === 'red' ? 'text-red-400' :
            gameState.turn === 'green' ? 'text-green-400' :
            gameState.turn === 'yellow' ? 'text-yellow-400' : 'text-blue-400'
          }`}>
            {gameState.turn}'s Turn
            {isMyTurn && <span className="text-xs font-normal ml-2 opacity-70">(You)</span>}
          </div>
          <p className="text-xs" style={{ color: U.textSec }}>{gameState.message}</p>
        </div>

        {/* Dice */}
        <div className="p-4 flex items-center justify-between" style={{ borderBottom: `1px solid ${U.border}` }}>
          <span className="text-sm font-semibold" style={{ color: U.textSec }}>Dice Roll</span>
          <DiceFace value={gameState.dice} size={44} />
        </div>

        {/* Roll button */}
        <div className="p-4" style={{ borderBottom: `1px solid ${U.border}` }}>
          <button
            onClick={handleRoll}
            disabled={!isMyTurn || gameState.phase !== 'roll' || !!gameResult}
            className="w-full py-3 rounded-xl font-bold text-sm disabled:opacity-40 disabled:cursor-not-allowed transition-all hover:opacity-90"
            style={{ background: `${U.accent}22`, color: U.accent, border: `1px solid ${U.accent}44` }}>
            {!isMyTurn && isFriendGame ? "Opponent's turn…" : 'Roll Dice 🎲'}
          </button>
        </div>

        {/* Players legend */}
        <div className="p-4 flex flex-col gap-2" style={{ borderBottom: `1px solid ${U.border}` }}>
          {activeColors.map(c => {
            const isMe = isFriendGame ? c === myColor : c === 'red';
            const isRemote = isFriendGame && c === remoteColor;
            return (
              <div key={c} className="flex items-center gap-3 text-xs">
                <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: C_TOKEN[c] }} />
                <span className="capitalize flex-1" style={{ color: U.textPri }}>
                  {c}
                  {isMe && ' (You)'}
                  {isRemote && ` (${mpState.remoteName || 'Friend'})`}
                  {!isFriendGame && c !== 'red' && ' (AI)'}
                </span>
                {isMe && <User size={14} style={{ color: U.textSec }} />}
                {isRemote && <Users size={14} style={{ color: U.textSec }} />}
                {!isFriendGame && c !== 'red' && <Bot size={14} style={{ color: U.textSec }} />}
              </div>
            );
          })}
        </div>

        {/* Friend-mode chat / resign */}
        {isFriendGame && (
          <>
            <div className="px-4 py-2 flex gap-2" style={{ borderBottom: `1px solid ${U.border}` }}>
              <button onClick={() => setShowChat(c => !c)}
                className="flex-1 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1 transition-all hover:opacity-80"
                style={{ background: showChat ? `${U.accent}22` : 'rgba(255,255,255,0.04)', color: U.textSec, border: `1px solid ${U.border}` }}>
                <MessageSquare size={12} />Chat
              </button>
              <button onClick={async () => { await ludoMultiplayer.resign(); setGameResult('You resigned.'); }}
                className="flex-1 py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1 transition-all hover:opacity-80"
                style={{ background: 'rgba(231,76,60,0.08)', color: '#e74c3c', border: '1px solid rgba(231,76,60,0.2)' }}>
                <Flag size={12} />Resign
              </button>
            </div>

            {showChat ? (
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="flex-1 overflow-y-auto px-3 py-2 flex flex-col gap-1.5">
                  {(mpState.chatMessages || []).length === 0 && (
                    <p className="text-xs text-center py-4" style={{ color: U.textSec }}>No messages yet.</p>
                  )}
                  {(mpState.chatMessages || []).map((m, i) => (
                    <div key={i} className={`flex ${m.from === 'You' ? 'justify-end' : 'justify-start'}`}>
                      <div className="max-w-[85%] px-2.5 py-1.5 rounded-xl text-xs"
                        style={{
                          background: m.from === 'You' ? U.accent : 'rgba(255,255,255,0.07)',
                          color: '#fff',
                        }}>
                        <span className="text-xs opacity-70 mr-1">{m.from}:</span>{m.text}
                      </div>
                    </div>
                  ))}
                  <div ref={chatBottomRef} />
                </div>
                <div className="px-3 pb-3 shrink-0 flex gap-2" style={{ borderTop: `1px solid ${U.border}` }}>
                  <input
                    value={chatInput}
                    onChange={e => setChatInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && chatInput.trim()) { ludoMultiplayer.sendChat(chatInput); setChatInput(''); } }}
                    placeholder="Message…"
                    className="flex-1 px-3 py-2 rounded-lg text-xs outline-none"
                    style={{ background: 'rgba(255,255,255,0.06)', color: U.textPri, border: `1px solid ${U.border}` }}
                  />
                  <button onClick={() => { if (chatInput.trim()) { ludoMultiplayer.sendChat(chatInput); setChatInput(''); } }}
                    className="p-2 rounded-lg transition-all hover:opacity-80"
                    style={{ background: U.accent }}>
                    <Send size={13} color="#fff" />
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>

      {/* ── Board area ── */}
      <div className="flex-1 flex items-center justify-center relative">
        {/* Waiting overlay */}
        {waitingForOpponent && (
          <div className="absolute inset-0 z-10 flex items-center justify-center"
            style={{ background: 'rgba(13,15,20,0.55)', backdropFilter: 'blur(2px)' }}>
            <div className="flex flex-col items-center gap-3">
              <Loader2 size={28} color={U.accent} className="animate-spin" />
              <p className="text-sm font-medium" style={{ color: U.textSec }}>
                Waiting for {mpState.remoteName || 'opponent'}…
              </p>
            </div>
          </div>
        )}

        <div className="bg-[#fcfcfa] p-3 rounded-3xl shadow-2xl">
          <canvas
            ref={canvasRef}
            width={boardSize}
            height={boardSize}
            onClick={handleCanvasClick}
            className={`rounded-xl ${isMyTurn && gameState.phase === 'move' && !gameResult ? 'cursor-pointer' : 'cursor-default'}`}
          />
        </div>
      </div>

      {/* ── Game result overlay ── */}
      {gameResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.82)' }}>
          <div className="max-w-xs w-full mx-4 rounded-2xl p-8 text-center"
            style={{ background: U.panel, border: `1px solid ${U.border}` }}>
            <div className="text-4xl mb-4">
              {gameResult.includes('Win') || gameResult.includes('win') ? '🏆'
                : gameResult.includes('resigned') ? '🏳️' : '🎲'}
            </div>
            <h2 className="text-xl font-bold mb-2">{gameResult}</h2>
            <div className="flex gap-3 mt-6">
              <button onClick={() => { setGameResult(null); setGameMode(null); }}
                className="flex-1 py-3 rounded-xl font-semibold text-sm transition-all hover:opacity-90"
                style={{ background: U.accent, color: '#fff' }}>
                Play Again
              </button>
              <button onClick={() => onNavigate('game')}
                className="flex-1 py-3 rounded-xl text-sm transition-all hover:opacity-80"
                style={{ background: 'rgba(255,255,255,0.06)', color: U.textSec, border: `1px solid ${U.border}` }}>
                Exit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
