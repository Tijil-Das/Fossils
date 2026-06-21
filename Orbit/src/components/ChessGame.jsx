import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Chess } from 'chess.js';
import {
  ArrowLeft, RotateCcw, Settings, Crown, Cpu, Users,
  Signal, Loader2, AlertCircle, UserCheck, Send,
  MessageSquare, Flag, Handshake, X, ChevronRight, Wifi, Clock
} from 'lucide-react';
import { generateMessageId } from '../data_exchange/messageId';
import {
  P2P_CALL_PRESENCE_PROBE, P2P_CALL_PRESENCE_REPLY,
} from '../utils/values.js';
import chessMultiplayer from '../chess/chessMultiplayer.js';
import { generateAvatarSVG } from '../utils/avatarUtils';
import { useGameAccess } from '../hooks/useGameAccess';
import { useGameTimer } from '../hooks/useGameTimer';
import GameAccessBlocker from './GameAccessBlocker';
import GameTimerDisplay from './GameTimerDisplay';

// ── Piece SVGs ────────────────────────────────────────────────────────────────
const PIECE_SVGS = {
  wK: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V17s.5-5.5-5.5-5.5S9 17 9 17v6.5c-2.5 7 4 10.5 2.5 13.5"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0"/></g></svg>`,
  bK: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#000" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke="#fff"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V17s.5-5.5-5.5-5.5S9 17 9 17v6.5c-2.5 7 4 10.5 2.5 13.5"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0" stroke="#fff"/></g></svg>`,
  wQ: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><circle cx="6" cy="12" r="2.75"/><circle cx="14" cy="9" r="2.75"/><circle cx="22.5" cy="8" r="2.75"/><circle cx="31" cy="9" r="2.75"/><circle cx="39" cy="12" r="2.75"/><path d="M9 26c8.5-8.5 15.5-8.5 27 0l2.5-12.5L31 25l-.3-14.1-8.2 13.4-8.2-13.4L14 25 6.5 13.5z"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11.5 30c3.5-1 18.5-1 22 0"/><path d="M12 33.5c4-1.5 17-1.5 21 0"/></g></svg>`,
  bQ: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#000" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><circle cx="6" cy="12" r="2.75"/><circle cx="14" cy="9" r="2.75"/><circle cx="22.5" cy="8" r="2.75"/><circle cx="31" cy="9" r="2.75"/><circle cx="39" cy="12" r="2.75"/><path d="M9 26c8.5-8.5 15.5-8.5 27 0l2.5-12.5L31 25l-.3-14.1-8.2 13.4-8.2-13.4L14 25 6.5 13.5z"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11.5 30c3.5-1 18.5-1 22 0" stroke="#fff"/><path d="M12 33.5c4-1.5 17-1.5 21 0" stroke="#fff"/></g></svg>`,
  wR: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zm3.5-7 1.5-2.5h17l1.5 2.5h-20zm-.5 4v-4h21v4H12z"/><path d="M14 29.5v-13h17v13H14zm0-13-3-8h23l-3 8H14z"/><path d="M11 14H9v-5h4V7h5V4h7v3h5v2h4v5h-2"/></g></svg>`,
  bR: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#000" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zm3.5-7 1.5-2.5h17l1.5 2.5h-20zm-.5 4v-4h21v4H12z"/><path d="M14 29.5v-13h17v13H14zm0-13-3-8h23l-3 8H14z"/><path d="M11 14H9v-5h4V7h5V4h7v3h5v2h4v5h-2" stroke="#fff"/></g></svg>`,
  wB: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.46 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke="#000" stroke-linejoin="miter"/></g></svg>`,
  bB: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#000" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.46 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke="#fff" stroke-linejoin="miter"/></g></svg>`,
  wN: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path d="M24 18c.38 5.12-5.4 6.6-6 4-1.54-3 2.36-6.2 3-5"/><path d="M9.5 25.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z" transform="translate(15.5 -1.5)"/><path d="M14.5 37c0 2 1.5 2 2.5 4h10c1-2 2.5-2 2.5-4H14.5z"/></g></svg>`,
  bN: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#000" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path d="M24 18c.38 5.12-5.4 6.6-6 4-1.54-3 2.36-6.2 3-5"/><path d="M9.5 25.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z" transform="translate(15.5 -1.5)"/><path d="M14.5 37c0 2 1.5 2 2.5 4h10c1-2 2.5-2 2.5-4H14.5z" stroke="#fff"/></g></svg>`,
  wP: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38-1.95 1.12-3.28 3.21-3.28 5.62 0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#fff" stroke="#000" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  bP: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38-1.95 1.12-3.28 3.21-3.28 5.62 0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#000" stroke="#000" stroke-width="1.5" stroke-linecap="round"/></svg>`,
};

const SQ = 68; // square size px
const FILES = ['a','b','c','d','e','f','g','h'];

const C = {
  bg: '#0D0F14', panel: '#161A22', dark: '#2C3E50', light: '#BDC3C7',
  hilite: 'rgba(243,156,18,0.6)', check: 'rgba(231,76,60,0.8)',
  legal: 'rgba(52,152,219,0.5)', sel: 'rgba(52,152,219,0.55)',
  accent: '#3498DB', textPri: '#ECF0F1', textSec: '#7F8C8D', border: '#1E2530',
  green: '#2ecc71', amber: '#f39c12', red: '#e74c3c',
};

// ── Piece image cache ──────────────────────────────────────────────────────────
const imgCache = {};
function pieceImg(key) {
  if (imgCache[key]) return imgCache[key];
  const img = new Image();
  img.src = URL.createObjectURL(new Blob([PIECE_SVGS[key]], { type: 'image/svg+xml' }));
  imgCache[key] = img;
  return img;
}
Object.keys(PIECE_SVGS).forEach(k => pieceImg(k));

// ── FEN → board map ───────────────────────────────────────────────────────────
function fenToBoard(fen) {
  const board = {};
  fen.split(' ')[0].split('/').forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += +ch; }
      else {
        board[FILES[f] + (8 - r)] = { color: ch === ch.toUpperCase() ? 'w' : 'b', type: ch.toUpperCase() };
        f++;
      }
    }
  });
  return board;
}

function fmt(s) {
  return `${String(Math.floor(s / 60)).padStart(2,'0')}:${String(s % 60).padStart(2,'0')}`;
}

// ═══════════════════════════════════════════════════════════════════════════════
// FRIEND PICKER — Scan for online friends & invite one to a chess game
// ═══════════════════════════════════════════════════════════════════════════════

const SCAN_MS = 20000;

function FriendPicker({ onInvite, onBack }) {
  const [phase, setPhase] = useState('idle'); // idle | scanning | done | no_friends
  const [onlineFriends, setOnlineFriends] = useState([]);
  const [elapsed, setElapsed] = useState(0);
  const [myColor, setMyColor] = useState('w');
  const [inviting, setInviting] = useState(null); // deviceId being invited
  const unsub = useRef(null);
  const timer = useRef(null);
  const ticker = useRef(null);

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
        if (payload?.data?.code === P2P_CALL_PRESENCE_REPLY && payload.data.messageId === probeId) {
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
        if (unsub.current) { unsub.current(); unsub.current = null; }
        clearInterval(ticker.current);
        setElapsed(SCAN_MS);
        setPhase('done');
      }, SCAN_MS);
    } catch {
      clearInterval(ticker.current);
      setPhase('done');
    }
  }, [phase]);

  const cleanup = () => {
    clearTimeout(timer.current);
    clearInterval(ticker.current);
    if (unsub.current) { unsub.current(); unsub.current = null; }
  };

  useEffect(() => () => cleanup(), []);

  const handleInvite = async (friend) => {
    setInviting(friend.deviceId);
    await chessMultiplayer.invite(friend.deviceId, friend.userId, friend.userName, myColor);
    onInvite({ friend, myColor });
  };

  const pct = Math.round((elapsed / SCAN_MS) * 100);

  return (
    <div className="flex flex-col h-full" style={{ color: C.textPri }}>
      {/* Header */}
      <div className="flex items-center gap-3 mb-5">
        <button onClick={onBack} className="p-1.5 rounded-lg hover:bg-white/10 transition-colors">
          <ArrowLeft size={16} color={C.textSec} />
        </button>
        <div className="w-8 h-8 rounded-xl flex items-center justify-center"
          style={{ background: 'rgba(52,152,219,0.15)', border: '1px solid rgba(52,152,219,0.25)' }}>
          <Signal size={15} color={C.accent} />
        </div>
        <div>
          <p className="text-sm font-bold">Challenge a Friend</p>
          <p className="text-xs" style={{ color: C.textSec }}>Scan who's online right now</p>
        </div>
      </div>

      {/* Color choice */}
      <div className="mb-4">
        <p className="text-xs font-semibold uppercase mb-2" style={{ color: C.textSec }}>Your pieces</p>
        <div className="flex gap-2">
          {(['w','b']).map(c => (
            <button key={c} onClick={() => setMyColor(c)}
              className="flex-1 py-2.5 rounded-xl text-sm font-semibold transition-all"
              style={{
                background: myColor === c ? (c === 'w' ? '#BDC3C7' : '#2C3E50') : 'rgba(255,255,255,0.04)',
                color: myColor === c ? (c === 'w' ? '#1a1a2e' : '#fff') : C.textSec,
                border: `2px solid ${myColor === c ? C.accent : C.border}`,
              }}>
              {c === 'w' ? '♔ White' : '♚ Black'}
            </button>
          ))}
        </div>
      </div>

      {/* Scan body */}
      <div className="flex-1 overflow-y-auto">
        {phase === 'idle' && (
          <div className="flex flex-col items-center justify-center py-10 gap-4">
            <div className="w-16 h-16 rounded-3xl flex items-center justify-center shadow-lg shadow-blue-500/20"
              style={{ background: 'linear-gradient(135deg, rgba(52,152,219,0.2), rgba(155,89,182,0.2))', border: `1px solid rgba(255,255,255,0.1)` }}>
              <Wifi size={28} color={C.accent} className="animate-pulse" />
            </div>
            <div className="text-center">
              <p className="text-base font-semibold" style={{ color: C.textPri }}>Searching for Friends</p>
              <p className="text-sm mt-1" style={{ color: C.textSec }}>
                We'll ping the Hyperswarm network<br/>and show who responds within 20s.
              </p>
            </div>
          </div>
        )}

        {phase === 'scanning' && (
          <div className="flex flex-col gap-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div className="relative flex items-center justify-center w-5 h-5">
                     <div className="absolute inset-0 rounded-full border-2 border-blue-500/30 animate-ping"></div>
                     <div className="w-2 h-2 bg-blue-500 rounded-full"></div>
                  </div>
                  <span className="text-xs font-medium" style={{ color: C.textSec }}>Scanning network…</span>
                </div>
                <span className="text-xs font-mono font-bold" style={{ color: C.textPri }}>{pct}%</span>
              </div>
              <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.05)' }}>
                <div className="h-full rounded-full transition-all duration-100 ease-out"
                  style={{ width: `${pct}%`, background: `linear-gradient(90deg, #3498DB, #9b59b6)` }} />
              </div>
            </div>
            {onlineFriends.length === 0 ? (
              <p className="text-xs text-center py-4" style={{ color: C.textSec }}>Waiting for replies…</p>
            ) : (
              <FriendResultList friends={onlineFriends} inviting={inviting} onInvite={handleInvite} />
            )}
          </div>
        )}

        {phase === 'done' && (
          <div className="flex flex-col gap-3">
            {onlineFriends.length === 0 ? (
              <div className="flex flex-col items-center py-6 gap-3">
                <AlertCircle size={28} color={C.textSec} />
                <div className="text-center">
                  <p className="text-sm font-medium" style={{ color: C.textSec }}>No friends online</p>
                  <p className="text-xs mt-1" style={{ color: C.textSec }}>None responded within the scan window.</p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 mb-1">
                  <div className="w-2 h-2 rounded-full animate-pulse" style={{ background: C.green }} />
                  <span className="text-xs font-medium" style={{ color: C.textSec }}>
                    {onlineFriends.length} friend{onlineFriends.length !== 1 ? 's' : ''} online
                  </span>
                </div>
                <FriendResultList friends={onlineFriends} inviting={inviting} onInvite={handleInvite} />
              </>
            )}
          </div>
        )}

        {phase === 'no_friends' && (
          <div className="flex flex-col items-center py-6 gap-3">
            <UserCheck size={28} color={C.textSec} />
            <p className="text-sm font-medium text-center" style={{ color: C.textSec }}>
              Your friends list is empty.<br/>Add friends first to play.
            </p>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="mt-4 pt-4" style={{ borderTop: `1px solid ${C.border}` }}>
        {(phase === 'idle' || phase === 'done' || phase === 'no_friends') && (
          <button onClick={startScan}
            className="w-full py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all hover:opacity-90"
            style={{ background: C.accent, color: '#fff' }}>
            <Signal size={14} />{phase === 'idle' ? 'Scan for Online Friends' : 'Scan Again'}
          </button>
        )}
        {phase === 'scanning' && (
          <button onClick={() => { cleanup(); setPhase('done'); }}
            className="w-full py-2.5 rounded-xl text-sm font-medium transition-all hover:opacity-80"
            style={{ background: 'rgba(255,255,255,0.06)', color: C.textSec }}>
            Cancel Scan
          </button>
        )}
      </div>
    </div>
  );
}

function FriendResultList({ friends, inviting, onInvite }) {
  return (
    <div className="flex flex-col gap-2.5">
      {friends.map(f => (
        <div key={f.deviceId} className="flex items-center gap-3 px-4 py-3 rounded-2xl group transition-all"
          style={{ background: 'rgba(255,255,255,0.03)', border: `1px solid rgba(255,255,255,0.05)` }}>
          <div className="relative">
            <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0 shadow-inner"
              dangerouslySetInnerHTML={{ __html: generateAvatarSVG(f.userName, 40) }} />
            <div className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#161A22]" style={{ background: C.green }} />
          </div>
          <div className="flex-1 overflow-hidden">
            <div className="text-sm font-bold truncate text-white">{f.userName}</div>
            <span className="text-xs font-mono truncate block" style={{ color: C.textSec }}>
              {f.userId ? f.userId.slice(0, 14) + '…' : 'Online'}
            </span>
          </div>
          <button
            onClick={() => onInvite(f)}
            disabled={!!inviting}
            className="px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all hover:scale-105 active:scale-95 disabled:opacity-50 disabled:scale-100 shadow-lg shadow-blue-500/20"
            style={{ background: `linear-gradient(135deg, ${C.accent}, #2980b9)`, color: '#fff' }}>
            {inviting === f.deviceId ? <Loader2 size={14} className="animate-spin" /> : <Crown size={14} />}
            {inviting === f.deviceId ? 'Inviting…' : 'Challenge'}
          </button>
        </div>
      ))}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// WAITING FOR OPPONENT TO ACCEPT
// ═══════════════════════════════════════════════════════════════════════════════

function WaitingForAccept({ friend, myColor, onCancel }) {
  return (
    <div className="flex flex-col items-center justify-center h-full gap-6 px-4">
      <div className="w-16 h-16 rounded-2xl flex items-center justify-center"
        style={{ background: 'rgba(52,152,219,0.1)', border: `1px solid rgba(52,152,219,0.3)` }}>
        <Loader2 size={28} color={C.accent} className="animate-spin" />
      </div>
      <div className="text-center">
        <p className="text-base font-bold mb-1">Waiting for {friend?.userName || 'friend'}…</p>
        <p className="text-sm" style={{ color: C.textSec }}>
          They've been asked if they want to play chess.<br/>
          You'll play as <strong>{myColor === 'w' ? 'White ♔' : 'Black ♚'}</strong>.
        </p>
      </div>
      <div className="flex items-center gap-1.5">
        {[0,1,2].map(i => (
          <div key={i} className="w-2 h-2 rounded-full animate-bounce"
            style={{ background: C.accent, animationDelay: `${i * 150}ms` }} />
        ))}
      </div>
      <button onClick={onCancel}
        className="px-6 py-2.5 rounded-xl text-sm font-medium transition-all hover:opacity-80"
        style={{ background: 'rgba(255,255,255,0.06)', color: C.textSec, border: `1px solid ${C.border}` }}>
        Cancel Invite
      </button>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// INCOMING CHESS INVITE MODAL (overlay)
// ═══════════════════════════════════════════════════════════════════════════════

export function ChessInviteOverlay({ invite, onAccept, onReject }) {
  if (!invite) return null;
  return (
    <div className="fixed inset-0 z-[9997] flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(12px)' }}>
      <div className="max-w-sm w-full mx-auto rounded-3xl p-8 text-center animate-in fade-in zoom-in duration-300"
        style={{ background: 'rgba(22, 26, 34, 0.85)', backdropFilter: 'blur(20px)', border: `1px solid rgba(255,255,255,0.1)`, boxShadow: '0 25px 50px -12px rgba(0,0,0,0.7)' }}>
        <div className="relative w-20 h-20 mx-auto mb-6">
          <div className="absolute inset-0 rounded-full animate-ping opacity-20" style={{ background: C.amber }}></div>
          <div className="relative w-full h-full rounded-2xl flex items-center justify-center shadow-lg shadow-amber-500/20"
            style={{ background: 'linear-gradient(135deg, rgba(243,156,18,0.2), rgba(211,84,0,0.2))', border: '1px solid rgba(243,156,18,0.3)' }}>
            <Crown size={36} color={C.amber} />
          </div>
        </div>
        <h3 className="text-2xl font-black text-white tracking-tight mb-2">Chess Invite</h3>
        <p className="text-sm mb-8" style={{ color: C.textSec }}>
          <strong className="text-white text-base">{invite.remoteName}</strong> is challenging you to a game!<br />
          You will play as <span className="inline-block px-2 py-0.5 mt-2 rounded bg-white/10 text-white font-medium">{invite.myColor === 'w' ? 'White ♔' : 'Black ♚'}</span>
        </p>
        <div className="flex gap-3">
          <button onClick={onAccept}
            className="flex-1 py-3.5 rounded-xl font-bold text-sm transition-all hover:scale-[1.02] active:scale-95 shadow-lg shadow-emerald-500/20"
            style={{ background: `linear-gradient(135deg, ${C.green}, #27ae60)`, color: '#fff' }}>
            Accept Game
          </button>
          <button onClick={onReject}
            className="flex-1 py-3.5 rounded-xl font-semibold text-sm transition-all hover:bg-white/10 active:scale-95"
            style={{ background: 'rgba(255,255,255,0.04)', color: C.textSec, border: `1px solid rgba(255,255,255,0.05)` }}>
            Decline
          </button>
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// CHESS BOARD (shared between AI & Friend modes)
// ═══════════════════════════════════════════════════════════════════════════════

function ChessBoard({
  fen, playerColor, selected, legalSquares, lastMove, isFlipped, dragState,
  onSquareClick, onMouseDown, onMouseMove, onMouseUp,
}) {
  const canvasRef = useRef(null);
  const board = useMemo(() => fenToBoard(fen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'), [fen]);

  // Find check king
  const g = useMemo(() => { try { const g = new Chess(fen); return g; } catch { return null; } }, [fen]);
  const checkKingSq = useMemo(() => {
    if (!g?.isCheck()) return null;
    const turn = g.turn();
    for (const sq in board) {
      if (board[sq].type === 'K' && board[sq].color === turn) return sq;
    }
    return null;
  }, [g, board]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, SQ * 8, SQ * 8);

    for (let rank = 7; rank >= 0; rank--) {
      for (let file = 0; file < 8; file++) {
        const sq = FILES[file] + (rank + 1);
        const df = isFlipped ? 7 - file : file;
        const dr = isFlipped ? rank : 7 - rank;
        const x = df * SQ, y = dr * SQ;
        const isLight = (rank + file) % 2 === 1;
        let fill = isLight ? C.light : C.dark;
        if (lastMove && (sq === lastMove.from || sq === lastMove.to)) fill = C.hilite;
        if (sq === checkKingSq) fill = C.check;
        if (sq === selected) fill = C.sel;
        ctx.fillStyle = fill;
        ctx.fillRect(x, y, SQ, SQ);

        if (legalSquares?.includes(sq)) {
          if (board[sq]) {
            ctx.strokeStyle = C.legal; ctx.lineWidth = 5;
            ctx.beginPath(); ctx.arc(x + SQ/2, y + SQ/2, SQ/2 - 3, 0, Math.PI*2); ctx.stroke();
          } else {
            ctx.fillStyle = C.legal;
            ctx.beginPath(); ctx.arc(x + SQ/2, y + SQ/2, 11, 0, Math.PI*2); ctx.fill();
          }
        }

        const piece = board[sq];
        if (piece && !(dragState?.from === sq)) {
          const img = pieceImg(piece.color + piece.type);
          if (img.complete) ctx.drawImage(img, x+4, y+4, SQ-8, SQ-8);
          else img.onload = () => ctx.drawImage(img, x+4, y+4, SQ-8, SQ-8);
        }
      }
    }

    // Coordinates
    ctx.font = 'bold 10px monospace'; ctx.fillStyle = C.textSec;
    for (let i = 0; i < 8; i++) {
      const f = isFlipped ? FILES[7-i] : FILES[i];
      const r = isFlipped ? i+1 : 8-i;
      ctx.fillText(f, i*SQ+3, SQ*8-3);
      ctx.fillText(r, 2, i*SQ+13);
    }

    // Dragged piece
    if (dragState?.piece) {
      const img = pieceImg(dragState.piece.color + dragState.piece.type);
      if (img.complete) ctx.drawImage(img, dragState.x-SQ/2, dragState.y-SQ/2, SQ, SQ);
    }
  }, [fen, selected, legalSquares, lastMove, isFlipped, dragState, checkKingSq, board]);

  const sqFromXY = useCallback((x, y) => {
    const f = Math.floor(x / SQ), r = Math.floor(y / SQ);
    if (f < 0 || f > 7 || r < 0 || r > 7) return null;
    return (isFlipped ? FILES[7-f] : FILES[f]) + (isFlipped ? r+1 : 8-r);
  }, [isFlipped]);

  return (
    <canvas ref={canvasRef} width={SQ*8} height={SQ*8}
      style={{ display: 'block', borderRadius: 4, boxShadow: '0 20px 60px rgba(0,0,0,0.6)', cursor: dragState ? 'grabbing' : 'default' }}
      onClick={e => { const rect = e.currentTarget.getBoundingClientRect(); onSquareClick?.(sqFromXY(e.clientX-rect.left, e.clientY-rect.top)); }}
      onMouseDown={e => { const rect = e.currentTarget.getBoundingClientRect(); onMouseDown?.(e, sqFromXY(e.clientX-rect.left, e.clientY-rect.top)); e.preventDefault(); }}
      onMouseMove={e => { const rect = e.currentTarget.getBoundingClientRect(); onMouseMove?.(e, sqFromXY(e.clientX-rect.left, e.clientY-rect.top)); }}
      onMouseUp={e => { const rect = e.currentTarget.getBoundingClientRect(); onMouseUp?.(e, sqFromXY(e.clientX-rect.left, e.clientY-rect.top)); }}
      onMouseLeave={e => onMouseUp?.(e, null)}
    />
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN ChessGame COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

export default function ChessGame({ onNavigate }) {
  // ── Game access & timer ────────────────────────────────────────────────────
  const { initialGameplaySeconds, isStudySessionActive } = useGameAccess();
  // ── Mode selection ─────────────────────────────────────────────────────────
  const [gameMode, setGameMode] = useState(() => {
    // If the multiplayer singleton already has an active game (user was navigated
    // here after accepting an invite from the global overlay), jump straight in.
    const s = chessMultiplayer.state;
    if (s.phase === 'active') return 'friend';
    return null;
  });
  const [friendPickerStep, setFriendPickerStep] = useState(() => {
    const s = chessMultiplayer.state;
    if (s.phase === 'active') return 'playing';
    return 'pick';
  });
  const [pendingInvite, setPendingInvite] = useState(null); // { friend, myColor }

  // ── Game engine ────────────────────────────────────────────────────────────
  const gameRef = useRef(new Chess());
  const clockRef = useRef(null);

  const [fen, setFen] = useState(gameRef.current.fen());
  const [turn, setTurn] = useState('w');
  const [inCheck, setInCheck] = useState(false);
  const [isOver, setIsOver] = useState(false);
  const [moveHistory, setMoveHistory] = useState([]); // verbose moves
  const [selected, setSelected] = useState(null);
  const [legalSquares, setLegalSquares] = useState([]);
  const [lastMove, setLastMove] = useState(null);
  const [isFlipped, setIsFlipped] = useState(false);
  const [playerColor, setPlayerColor] = useState('w');
  const [clocks, setClocks] = useState({ w: 600, b: 600 });
  const [clockRunning, setClockRunning] = useState(false);
  const [promotionDialog, setPromotionDialog] = useState(null);
  const [gameResult, setGameResult] = useState(null);
  const [dragState, setDragState] = useState(null);

  // ── AI-mode state ──────────────────────────────────────────────────────────
  const [noAi, setNoAi] = useState(false);
  const [aiThinking, setAiThinking] = useState(false);
  const [aiReasoning, setAiReasoning] = useState('');
  const [aiError, setAiError] = useState('');

  // ── Friend-mode state ──────────────────────────────────────────────────────
  const [mpState, setMpState] = useState(chessMultiplayer.state);
  const [chatInput, setChatInput] = useState('');
  const [showChat, setShowChat] = useState(false);
  const [drawOfferReceived, setDrawOfferReceived] = useState(false);
  const chatBottomRef = useRef(null);

  // ── isGameActive for timer: only tick while a game is running ──────────────
  const isChessActive = gameMode !== null &&
    (gameMode !== 'friend' || friendPickerStep === 'playing');
  const chessGameActive = isChessActive && !isOver;
  const { remainingSeconds, gameEnded } = useGameTimer(initialGameplaySeconds, true, chessGameActive);

  // ── AI check ──────────────────────────────────────────────────────────────
  useEffect(() => {
    window.electron?.aiProvider?.hasAnyKey?.().then(k => { if (!k) setNoAi(true); }).catch(() => setNoAi(true));
  }, []);

  // ── On mount: bootstrap board if we already have an active MP session ─────
  // This happens when user accepted an invite from the global ChessInviteOverlay
  // and was navigated here by App.jsx while chessMultiplayer.phase is already 'active'.
  useEffect(() => {
    const s = chessMultiplayer.state;
    if (s.phase === 'active' && gameMode === 'friend' && friendPickerStep === 'playing') {
      const color = s.myColor || 'b'; // accepted = receiver, who gets opposite of challenger
      gameRef.current = new Chess();
      setPlayerColor(color);
      setFen(gameRef.current.fen());
      setTurn('w');
      setInCheck(false);
      setIsOver(false);
      setMoveHistory([]);
      setSelected(null);
      setLegalSquares([]);
      setLastMove(null);
      setClocks({ w: 600, b: 600 });
      setIsFlipped(color === 'b');
      setClockRunning(color === 'w'); // start clock if it's our turn (white)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // run ONCE on mount only

  // ── Multiplayer state sync ─────────────────────────────────────────────────
  useEffect(() => {
    const unsub = chessMultiplayer.onStateChange(snap => {
      setMpState({ ...snap });

      // Handle special events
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
        endClock();
      }
      if (snap._drawAgreed) {
        setGameResult('Draw agreed. 🤝');
        endClock();
      }
      if (snap._abandonReason) {
        setGameResult(snap._abandonReason);
        endClock();
      }

      // Game accepted — switch from waiting to active (challenger side)
      if (snap.phase === 'active' && gameMode === 'friend' && friendPickerStep === 'waiting') {
        setFriendPickerStep('playing');
        // startFriendGame reads from snap.myColor — use functional updates to avoid stale ref
        const color = snap.myColor || 'w';
        gameRef.current = new Chess();
        setPlayerColor(color);
        setFen(gameRef.current.fen());
        setTurn('w');
        setInCheck(false);
        setIsOver(false);
        setMoveHistory([]);
        setSelected(null);
        setLegalSquares([]);
        setLastMove(null);
        setClocks({ w: 600, b: 600 });
        setGameResult(null);
        setIsFlipped(color === 'b');
        setClockRunning(true);
      }

      // Remote move received
      if (snap.phase === 'active' && snap.fen && snap.fen !== fen) {
        // Apply remote move to our engine
        try {
          const remoteGame = new Chess(snap.fen);
          gameRef.current = remoteGame;
          syncGame();
          setClockRunning(true);
        } catch {}
      }

      // Draw offer
      if (snap.drawOffered && !drawOfferReceived) {
        setDrawOfferReceived(true);
      }
      if (!snap.drawOffered) {
        setDrawOfferReceived(false);
      }
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameMode, friendPickerStep, drawOfferReceived]); // fen excluded intentionally (remote FEN applied via Chess(snap.fen))

  // ── Scroll chat to bottom ──────────────────────────────────────────────────
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [mpState.chatMessages]);

  // ── Sync game state from gameRef ───────────────────────────────────────────
  const syncGame = useCallback(() => {
    const g = gameRef.current;
    setFen(g.fen());
    setTurn(g.turn());
    setInCheck(g.isCheck());
    setIsOver(g.isGameOver());
    setMoveHistory(g.history({ verbose: true }));
    if (g.isGameOver()) endClock();
  }, []);

  const endClock = () => {
    setClockRunning(false);
    clearInterval(clockRef.current);
  };

  // ── Clock ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!clockRunning || isOver) return;
    const curTurn = gameRef.current.turn();
    if (gameMode === 'ai' && curTurn !== playerColor) return; // don't tick during AI turn
    clockRef.current = setInterval(() => {
      const t = gameRef.current.turn();
      setClocks(prev => {
        const nxt = { ...prev, [t]: Math.max(0, prev[t] - 1) };
        if (nxt[t] === 0) { handleGameOver(`Time! ${t === 'w' ? 'Black' : 'White'} wins.`); }
        return nxt;
      });
    }, 1000);
    return () => clearInterval(clockRef.current);
  }, [clockRunning, isOver, gameMode, playerColor]);

  // ── Game over handler ──────────────────────────────────────────────────────
  const handleGameOver = useCallback((msg) => {
    setGameResult(msg);
    setIsOver(true);
    endClock();
  }, []);

  // ── Reset board ────────────────────────────────────────────────────────────
  const resetBoard = (color) => {
    gameRef.current = new Chess();
    setPlayerColor(color);
    setFen(gameRef.current.fen());
    setTurn('w');
    setInCheck(false);
    setIsOver(false);
    setMoveHistory([]);
    setSelected(null);
    setLegalSquares([]);
    setLastMove(null);
    setClocks({ w: 600, b: 600 });
    setGameResult(null);
    setAiThinking(false);
    setAiReasoning('');
    setAiError('');
    setDragState(null);
    setIsFlipped(color === 'b');
  };

  // ══════════════════════════════════════════════════════════════════════════
  // AI MODE
  // ══════════════════════════════════════════════════════════════════════════

  const aiColor = playerColor === 'w' ? 'b' : 'w';

  const triggerAI = useCallback(async () => {
    const g = gameRef.current;
    if (g.isGameOver() || g.turn() !== aiColor) return;
    setAiThinking(true); setAiError(''); setAiReasoning('Thinking…');
    try {
      const result = await window.electron.invoke('chess:ai-move', {
        fen: g.fen(), legalMoves: g.moves(), recentMoves: g.history().slice(-5),
      });
      if (!result.success) { setAiError(result.error || 'AI error'); return; }
      setAiReasoning(result.reasoning || '');
      const mv = g.move(result.move);
      if (!mv) { setAiError(`Invalid AI move: ${result.move}`); return; }
      setLastMove({ from: mv.from, to: mv.to });
      setSelected(null); setLegalSquares([]);
      syncGame();
      if (g.isCheckmate()) handleGameOver(`Checkmate! ${g.turn() === 'w' ? 'Black' : 'White'} wins!`);
      else if (g.isDraw()) handleGameOver('Draw!');
      else setClockRunning(true);
    } catch (e) { setAiError('AI error: ' + (e.message || 'Unknown')); }
    finally { setAiThinking(false); }
  }, [aiColor, syncGame, handleGameOver]);

  const startAIGame = (color) => {
    resetBoard(color);
    setClockRunning(true);
    setGameMode('ai');
    if (color === 'b') setTimeout(() => triggerAI(), 300);
  };

  // ══════════════════════════════════════════════════════════════════════════
  // FRIEND MODE
  // ══════════════════════════════════════════════════════════════════════════

  const startFriendGame = (color) => {
    resetBoard(color);
    setClockRunning(true);
    setFriendPickerStep('playing');
  };

  const handleInviteSent = ({ friend, myColor }) => {
    setPendingInvite({ friend, myColor });
    setFriendPickerStep('waiting');
  };

  const handleCancelInvite = async () => {
    await chessMultiplayer.abandon();
    setFriendPickerStep('pick');
    setPendingInvite(null);
  };

  // ══════════════════════════════════════════════════════════════════════════
  // MOVE HANDLING (shared)
  // ══════════════════════════════════════════════════════════════════════════

  const makeMove = useCallback(async (from, to, promotion) => {
    const g = gameRef.current;
    if (g.turn() !== playerColor) return false;
    let mv;
    try { mv = g.move({ from, to, promotion: promotion || 'q' }); } catch { return false; }
    if (!mv) return false;

    setLastMove({ from: mv.from, to: mv.to });
    setSelected(null); setLegalSquares([]);
    syncGame();

    if (gameMode === 'friend') {
      await chessMultiplayer.sendMove(mv.san, g.fen(), g.history().length - 1);
      setClockRunning(false); // wait for opponent
    }

    if (g.isCheckmate()) { handleGameOver(`Checkmate! ${g.turn() === 'w' ? 'Black' : 'White'} wins!`); return true; }
    if (g.isDraw()) { handleGameOver('Draw!'); return true; }

    if (gameMode === 'ai') {
      setClockRunning(false);
      setTimeout(() => triggerAI(), 200);
    }
    return true;
  }, [playerColor, gameMode, syncGame, triggerAI, handleGameOver]);

  // ── Square click ──────────────────────────────────────────────────────────
  const handleSquareClick = useCallback((sq) => {
    if (!sq || isOver || (gameMode === 'ai' && aiThinking)) return;
    const g = gameRef.current;
    if (g.turn() !== playerColor) return;
    const board = fenToBoard(fen);

    if (selected) {
      if (legalSquares.includes(sq)) {
        const piece = board[selected];
        if (piece?.type === 'P') {
          const r = parseInt(sq[1]);
          if ((piece.color === 'w' && r === 8) || (piece.color === 'b' && r === 1)) {
            setPromotionDialog({ from: selected, to: sq }); return;
          }
        }
        makeMove(selected, sq);
      } else if (board[sq]?.color === playerColor) {
        setSelected(sq);
        setLegalSquares(g.moves({ square: sq, verbose: true }).map(m => m.to));
      } else { setSelected(null); setLegalSquares([]); }
    } else {
      if (board[sq]?.color === playerColor) {
        setSelected(sq);
        setLegalSquares(g.moves({ square: sq, verbose: true }).map(m => m.to));
      }
    }
  }, [fen, selected, legalSquares, playerColor, isOver, gameMode, aiThinking, makeMove]);

  // ── Drag ──────────────────────────────────────────────────────────────────
  const handleMouseDown = useCallback((e, sq) => {
    if (!sq || isOver || (gameMode === 'ai' && aiThinking)) return;
    const g = gameRef.current;
    if (g.turn() !== playerColor) return;
    const board = fenToBoard(fen);
    const piece = board[sq];
    if (!piece || piece.color !== playerColor) return;
    const rect = e.currentTarget.getBoundingClientRect?.() || { left: 0, top: 0 };
    setSelected(sq);
    setLegalSquares(g.moves({ square: sq, verbose: true }).map(m => m.to));
    setDragState({ from: sq, piece, x: e.clientX - rect.left, y: e.clientY - rect.top });
  }, [fen, playerColor, isOver, gameMode, aiThinking]);

  const handleMouseMove = useCallback((e, sq) => {
    if (!dragState) return;
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect?.() || { left: 0, top: 0 };
    setDragState(p => ({ ...p, x: e.clientX - rect.left, y: e.clientY - rect.top }));
  }, [dragState]);

  const handleMouseUp = useCallback((e, sq) => {
    if (!dragState) return;
    const { from } = dragState;
    setDragState(null);
    if (sq && sq !== from && legalSquares.includes(sq)) {
      const board = fenToBoard(fen);
      const piece = board[from];
      if (piece?.type === 'P') {
        const r = parseInt(sq[1]);
        if ((piece.color === 'w' && r === 8) || (piece.color === 'b' && r === 1)) {
          setPromotionDialog({ from, to: sq }); return;
        }
      }
      makeMove(from, sq);
    }
  }, [dragState, legalSquares, fen, makeMove]);

  // ══════════════════════════════════════════════════════════════════════════
  // COMPUTED
  // ══════════════════════════════════════════════════════════════════════════

  const moveRows = useMemo(() => {
    const rows = [];
    for (let i = 0; i < moveHistory.length; i += 2)
      rows.push({ num: Math.floor(i/2)+1, w: moveHistory[i]?.san, b: moveHistory[i+1]?.san });
    return rows;
  }, [moveHistory]);

  const captured = useMemo(() => {
    const c = { w: [], b: [] };
    for (const m of moveHistory) if (m.captured) c[m.color].push(m.captured.toUpperCase());
    return c;
  }, [moveHistory]);
  const PS = { P:'♟', N:'♞', B:'♝', R:'♜', Q:'♛' };

  const opponentLabel = gameMode === 'friend'
    ? (mpState.remoteName || 'Opponent')
    : `AI (${aiColor === 'w' ? 'White' : 'Black'})`;

  // ── Blocked state ──────────────────────────────────────────────────────────
  const isBlocked = isStudySessionActive || initialGameplaySeconds < 1 || gameEnded;
  if (isBlocked) {
    return <GameAccessBlocker isStudySessionActive={isStudySessionActive} gameEnded={gameEnded} onBack={() => onNavigate?.('game')} />;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // RENDER — MODE SELECTION
  // ══════════════════════════════════════════════════════════════════════════

  if (!gameMode) {
    return (
      <div className="h-full w-full flex items-center justify-center relative overflow-hidden bg-zinc-950">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,_var(--tw-gradient-stops))] from-blue-900/10 via-zinc-950 to-zinc-950"></div>
        <div className="max-w-xl w-full mx-4 relative z-10">
          <div className="text-center mb-10">
            <div className="inline-flex p-4 rounded-3xl bg-white/5 border border-white/10 mb-6 shadow-2xl shadow-blue-900/20">
              <Crown size={42} color={C.amber} />
            </div>
            <h1 className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white to-white/60 mb-2 tracking-tight">Chess Master</h1>
            <p className="text-sm text-zinc-400 font-medium">Select your preferred game mode</p>
          </div>

          {gameResult && (
            <div className="mb-8 px-5 py-4 rounded-2xl text-center text-sm font-medium animate-in slide-in-from-bottom-4"
              style={{ background: 'rgba(231,76,60,0.1)', border: '1px solid rgba(231,76,60,0.2)', color: '#e74c3c' }}>
              {gameResult}
            </div>
          )}

          <div className="flex gap-4 mb-6">
            {/* vs AI */}
            <button
              onClick={() => { if (!noAi) { setGameResult(null); setGameMode('ai-setup'); } }}
              disabled={noAi}
              className="flex-1 group relative rounded-3xl p-8 text-center transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] border border-white/5 bg-white/5 hover:bg-white/10"
              style={{ opacity: noAi ? 0.5 : 1 }}>
              <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-5 transition-all group-hover:scale-110 shadow-lg shadow-blue-500/20"
                style={{ background: 'linear-gradient(135deg, rgba(52,152,219,0.2), rgba(41,128,185,0.2))', border: `1px solid rgba(52,152,219,0.3)` }}>
                <Cpu size={32} color={C.accent} />
              </div>
              <h3 className="font-bold text-lg text-white mb-2">Agentic AI</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {noAi ? 'Connect an AI in Settings first' : 'Play against an autonomous grandmaster AI'}
              </p>
            </button>

            {/* vs Friend */}
            <button
              onClick={() => { setGameResult(null); setGameMode('friend'); setFriendPickerStep('pick'); }}
              className="flex-1 group relative rounded-3xl p-8 text-center transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] border border-white/5 bg-white/5 hover:bg-white/10">
              <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-5 transition-all group-hover:scale-110 shadow-lg shadow-emerald-500/20"
                style={{ background: 'linear-gradient(135deg, rgba(46,204,113,0.2), rgba(39,174,96,0.2))', border: '1px solid rgba(46,204,113,0.3)' }}>
                <Users size={32} color={C.green} />
              </div>
              <h3 className="font-bold text-lg text-white mb-2">Play a Friend</h3>
              <p className="text-xs text-zinc-400 leading-relaxed">Pro Live 1v1 Multiplayer via Hyperswarm P2P</p>
            </button>
          </div>

          {noAi && (
            <button onClick={() => onNavigate('settings')}
              className="w-full py-3.5 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 transition-all hover:opacity-80"
              style={{ background: 'rgba(52,152,219,0.1)', color: C.accent, border: `1px solid rgba(52,152,219,0.2)` }}>
              <Settings size={16} /> Configure AI Providers
            </button>
          )}

          <button onClick={() => onNavigate('game')}
            className="w-full mt-4 py-3 rounded-2xl text-sm font-medium transition-all hover:bg-white/5 text-zinc-500 hover:text-zinc-300">
            ← Back to App Gallery
          </button>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // RENDER — AI COLOR SETUP
  // ══════════════════════════════════════════════════════════════════════════

  if (gameMode === 'ai-setup') {
    return (
      <div className="h-full w-full flex items-center justify-center" style={{ background: C.bg }}>
        <div className="max-w-sm w-full mx-4 rounded-2xl p-8 text-center"
          style={{ background: C.panel, border: `1px solid ${C.border}`, color: C.textPri }}>
          <Crown size={32} color={C.accent} className="mx-auto mb-4" />
          <h2 className="text-xl font-bold mb-2">Choose Your Color</h2>
          <p className="text-sm mb-6" style={{ color: C.textSec }}>AI plays as the other side.</p>
          <div className="flex gap-3 mb-4">
            <button onClick={() => startAIGame('w')}
              className="flex-1 py-4 rounded-xl font-bold text-lg transition-all hover:opacity-90"
              style={{ background: '#BDC3C7', color: '#1a1a2e' }}>♔ White</button>
            <button onClick={() => startAIGame('b')}
              className="flex-1 py-4 rounded-xl font-bold text-lg transition-all hover:opacity-90"
              style={{ background: '#2C3E50', color: '#fff', border: `2px solid ${C.accent}` }}>♚ Black</button>
          </div>
          <button onClick={() => setGameMode(null)}
            className="w-full py-2 text-sm transition-all hover:opacity-70" style={{ color: C.textSec }}>← Back</button>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // RENDER — FRIEND MODE FLOW (pick / waiting)
  // ══════════════════════════════════════════════════════════════════════════

  if (gameMode === 'friend' && friendPickerStep !== 'playing') {
    return (
      <div className="h-full w-full flex" style={{ background: C.bg }}>
        <div className="m-auto w-full max-w-md h-full max-h-[620px] rounded-2xl p-6 flex flex-col"
          style={{ background: C.panel, border: `1px solid ${C.border}`, color: C.textPri, margin: 'auto' }}>

          {friendPickerStep === 'pick' && (
            <FriendPicker
              onInvite={handleInviteSent}
              onBack={() => setGameMode(null)}
            />
          )}

          {friendPickerStep === 'waiting' && (
            <WaitingForAccept
              friend={pendingInvite?.friend}
              myColor={pendingInvite?.myColor}
              onCancel={handleCancelInvite}
            />
          )}
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // RENDER — ACTIVE GAME (AI or Friend)
  // ══════════════════════════════════════════════════════════════════════════

  const isFriendGame = gameMode === 'friend';
  const isMyTurn = turn === playerColor;
  const waitingForOpponent = isFriendGame && !isMyTurn && !isOver;

  return (
    <div className="h-full w-full flex flex-col overflow-hidden"
      style={{ background: C.bg, color: C.textPri, fontFamily: 'Inter, system-ui, sans-serif' }}>

      {/* Draw offer banner */}
      {isFriendGame && drawOfferReceived && (
        <div className="px-4 py-2 flex items-center justify-between shrink-0"
          style={{ background: 'rgba(243,156,18,0.15)', borderBottom: `1px solid rgba(243,156,18,0.3)` }}>
          <span className="text-sm font-medium">🤝 {mpState.remoteName} offers a draw</span>
          <div className="flex gap-2">
            <button onClick={() => { chessMultiplayer.offerDraw(); handleGameOver('Draw agreed. 🤝'); }}
              className="px-3 py-1 rounded-lg text-xs font-semibold" style={{ background: C.green, color: '#fff' }}>Accept</button>
            <button onClick={() => chessMultiplayer.declineDraw()}
              className="px-3 py-1 rounded-lg text-xs font-medium" style={{ background: 'rgba(255,255,255,0.08)', color: C.textSec }}>Decline</button>
          </div>
        </div>
      )}

      {/* Top bar */}
      <div className="flex items-center justify-between px-6 py-4 shrink-0 bg-zinc-950/80 backdrop-blur-xl border-b border-white/5 z-20 relative">
        <div className="flex items-center gap-4">
          <button onClick={() => {
            if (isFriendGame && mpState.phase === 'active') chessMultiplayer.abandon();
            setGameMode(null);
          }} className="p-2 rounded-xl hover:bg-white/10 transition-colors bg-white/5">
            <ArrowLeft size={18} className="text-zinc-400" />
          </button>
          <div className="h-6 w-px bg-white/10 mx-1"></div>
          <Crown size={20} color={C.amber} className="drop-shadow-[0_0_8px_rgba(243,156,18,0.5)]" />
          <span className="font-bold text-base text-white tracking-wide">
            {isFriendGame ? `vs ${mpState.remoteName || 'Friend'}` : 'vs Agentic AI'}
          </span>
          {isFriendGame && (
            <div className="flex items-center gap-2 ml-2 px-2.5 py-1 rounded-full bg-white/5 border border-white/5">
              <div className={`w-2 h-2 rounded-full animate-pulse ${mpState.phase === 'active' ? 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.8)]' : 'bg-amber-500'}`} />
              <span className="text-xs font-medium text-zinc-400">
                {mpState.phase === 'active' ? 'Live' : 'Connecting'}
              </span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2.5">
          {/* Game Timer Badge */}
          {chessGameActive && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10">
              <Clock size={13} className="text-zinc-400" />
              <GameTimerDisplay remainingSeconds={remainingSeconds} />
            </div>
          )}
          {isFriendGame && (
            <>
              <button onClick={() => setShowChat(c => !c)}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all hover:scale-105 active:scale-95 ${showChat ? 'bg-blue-500 text-white' : 'bg-white/5 text-zinc-300 hover:bg-white/10'} border border-white/5`}>
                <MessageSquare size={14} className="inline mr-1.5" />Chat
              </button>
              {!mpState.drawOfferedByMe && (
                <button onClick={() => chessMultiplayer.offerDraw()}
                  className="px-4 py-2 rounded-xl text-xs font-bold transition-all hover:scale-105 active:scale-95 bg-white/5 text-zinc-300 hover:bg-white/10 border border-white/5">
                  <Handshake size={14} className="inline mr-1.5" />Draw
                </button>
              )}
              <button onClick={async () => { await chessMultiplayer.resign(); handleGameOver('You resigned.'); }}
                className="px-4 py-2 rounded-xl text-xs font-bold transition-all hover:scale-105 active:scale-95 bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/20">
                <Flag size={14} className="inline mr-1.5" />Resign
              </button>
            </>
          )}
          <button onClick={() => setIsFlipped(f => !f)}
            className="p-2 rounded-xl text-xs font-bold transition-all hover:scale-105 active:scale-95 bg-white/5 text-zinc-300 hover:bg-white/10 border border-white/5" title="Flip Board">
            <RotateCcw size={16} />
          </button>
          {!isFriendGame && (
            <button onClick={() => setGameMode('ai-setup')}
              className="px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all hover:scale-105 active:scale-95 bg-white/5 text-zinc-300 hover:bg-white/10 border border-white/5">
              <RotateCcw size={14} />New Game
            </button>
          )}
        </div>
      </div>

      {/* Main */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {/* Board */}
        <div className="flex-1 flex items-center justify-center p-4 overflow-hidden relative">
          {waitingForOpponent && (
            <div className="absolute inset-0 z-10 flex items-center justify-center"
              style={{ background: 'rgba(13,15,20,0.6)', backdropFilter: 'blur(2px)' }}>
              <div className="flex flex-col items-center gap-3">
                <Loader2 size={28} color={C.accent} className="animate-spin" />
                <p className="text-sm font-medium" style={{ color: C.textSec }}>Waiting for opponent's move…</p>
              </div>
            </div>
          )}
          <div style={{ width: SQ*8, height: SQ*8 }}>
            <ChessBoard
              fen={fen}
              playerColor={playerColor}
              selected={selected}
              legalSquares={legalSquares}
              lastMove={lastMove}
              isFlipped={isFlipped}
              dragState={dragState}
              onSquareClick={handleSquareClick}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
            />
          </div>
        </div>

        {/* Sidebar */}
        <div className="w-[300px] shrink-0 flex flex-col overflow-hidden bg-zinc-950/50 backdrop-blur-md border-l border-white/5 z-10 relative">

          {/* Opponent info */}
          <div className="p-4 shrink-0 bg-white/5 border-b border-white/5 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-blue-500/10 blur-3xl rounded-full"></div>
            <div className="flex items-center gap-3 mb-1">
              <div className="relative flex items-center justify-center w-4 h-4">
                <div className={`absolute inset-0 rounded-full animate-ping opacity-30 ${isFriendGame ? (mpState.phase === 'active' ? 'bg-emerald-500' : 'bg-amber-500') : 'bg-zinc-500'}`}></div>
                <div className={`w-2 h-2 rounded-full ${isFriendGame ? (mpState.phase === 'active' ? 'bg-emerald-500' : 'bg-amber-500') : 'bg-zinc-400'}`} />
              </div>
              <span className="text-sm font-bold truncate text-white">
                {opponentLabel}
              </span>
              {!isFriendGame && aiThinking && <span className="text-xs" style={{ color: C.accent }}>Thinking…</span>}
            </div>
            {!isFriendGame && aiReasoning && (
              <p className="text-xs italic leading-relaxed" style={{ color: C.textSec }}>"{aiReasoning}"</p>
            )}
            {!isFriendGame && aiError && (
              <p className="text-xs" style={{ color: C.red }}>{aiError}</p>
            )}
          </div>

          {/* Clocks */}
          <div className="flex gap-3 px-4 py-3 shrink-0 border-b border-white/5">
            {(['b','w']).map(c => (
              <div key={c} className={`flex-1 p-3 rounded-2xl text-center relative overflow-hidden transition-all duration-300 ${turn === c && clockRunning && !isOver ? 'bg-blue-500/10 shadow-[inset_0_0_20px_rgba(52,152,219,0.15)] border border-blue-500/30' : 'bg-white/5 border border-white/5'}`}>
                {turn === c && clockRunning && !isOver && (
                  <div className="absolute -top-10 -right-10 w-20 h-20 bg-blue-500/20 blur-2xl rounded-full"></div>
                )}
                <div className="text-xs font-bold uppercase tracking-wider mb-1 text-zinc-500">
                  {c === playerColor ? '👤 You' : '🤖 Opp'}
                </div>
                <div className={`font-mono font-black text-xl tracking-tight ${clocks[c] < 30 ? 'text-red-400 animate-pulse' : 'text-white'}`}>
                  {fmt(clocks[c])}
                </div>
              </div>
            ))}
          </div>

          {/* Captured */}
          <div className="px-4 py-3 shrink-0 border-b border-white/5 bg-white/[0.02]">
            <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500 mb-2">Captured Pieces</p>
            <div className="text-base leading-snug">
              <div className="text-white drop-shadow-md mb-1"><span className="text-zinc-600 mr-2 text-xs">W</span> {captured.w.map(p => PS[p]||p).join(' ')||'—'}</div>
              <div className="text-black drop-shadow-[0_0_2px_rgba(255,255,255,0.5)]"><span className="text-zinc-600 mr-2 text-xs">B</span> {captured.b.map(p => PS[p]||p).join(' ')||'—'}</div>
            </div>
          </div>

          {/* Moves / Chat toggle */}
          {isFriendGame && showChat ? (
            <div className="flex-1 flex flex-col overflow-hidden">
              <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-2">
                {mpState.chatMessages.length === 0 && (
                  <p className="text-xs font-medium text-center py-6 text-zinc-500">Say hello!</p>
                )}
                {mpState.chatMessages.map((m, i) => (
                  <div key={i} className={`flex ${m.from === 'You' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-sm shadow-md ${m.from === 'You' ? 'bg-blue-500 text-white rounded-br-sm' : 'bg-white/10 text-zinc-200 rounded-bl-sm border border-white/5'}`}>
                      <span className="text-[10px] font-bold uppercase opacity-60 block mb-0.5">{m.from}</span>
                      {m.text}
                    </div>
                  </div>
                ))}
                <div ref={chatBottomRef} />
              </div>
              <div className="p-3 shrink-0 border-t border-white/5 bg-zinc-950">
                <div className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-xl p-1 shadow-inner focus-within:border-blue-500/50 focus-within:bg-white/10 transition-colors">
                  <input
                    value={chatInput}
                    onChange={e => setChatInput(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && chatInput.trim()) { chessMultiplayer.sendChat(chatInput); setChatInput(''); } }}
                    placeholder="Type a message…"
                    className="flex-1 px-3 py-1.5 text-sm bg-transparent outline-none text-white placeholder-zinc-500"
                  />
                  <button onClick={() => { if (chatInput.trim()) { chessMultiplayer.sendChat(chatInput); setChatInput(''); } }}
                    className="p-2 rounded-lg bg-blue-500 hover:bg-blue-400 text-white transition-colors shadow-lg shadow-blue-500/20">
                    <Send size={16} />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto px-4 py-2">
              <div className="sticky top-0 py-2 z-10 bg-zinc-950/80 backdrop-blur-md">
                <p className="text-[10px] font-black uppercase tracking-widest text-zinc-500">Moves History</p>
              </div>
              <div className="flex flex-col gap-1 mt-1 pb-4">
                {moveRows.length === 0 && <p className="text-xs text-zinc-500 py-4 text-center">No moves yet.</p>}
                {moveRows.map((row, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm">
                    <span className="w-6 text-right shrink-0 text-zinc-600 font-mono text-xs">{row.num}.</span>
                    <span className={`flex-1 px-2 py-1 rounded-md font-mono ${i === moveRows.length-1 && !row.b ? 'bg-blue-500/20 text-blue-300 font-bold' : 'text-zinc-300'}`}>{row.w}</span>
                    <span className={`flex-1 px-2 py-1 rounded-md font-mono ${i === moveRows.length-1 && row.b ? 'bg-blue-500/20 text-blue-300 font-bold' : 'text-zinc-300'}`}>{row.b}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Status */}
          <div className="p-4 shrink-0 bg-white/[0.02] border-t border-white/5">
            <div className={`py-2.5 px-4 rounded-xl text-sm font-bold text-center tracking-wide shadow-inner ${isOver ? 'bg-zinc-800 text-white' : inCheck ? 'bg-red-500/20 text-red-400 border border-red-500/30' : isMyTurn ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-white/5 text-zinc-400 border border-white/10'}`}>
              {isOver ? 'Game over' : inCheck ? '⚠ CHECK!' : isMyTurn ? 'YOUR TURN' : "OPPONENT'S TURN"}
            </div>
          </div>
        </div>
      </div>

      {/* Promotion dialog */}
      {promotionDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(10px)' }}>
          <div className="rounded-3xl p-6 text-center shadow-2xl animate-in zoom-in-95 duration-200"
            style={{ background: 'rgba(22, 26, 34, 0.9)', backdropFilter: 'blur(20px)', border: `1px solid rgba(255,255,255,0.1)` }}>
            <h3 className="text-lg font-black tracking-tight text-white mb-5">Promote Pawn</h3>
            <div className="flex gap-4">
              {['q','r','b','n'].map(p => (
                <button key={p}
                  onClick={() => { const {from,to} = promotionDialog; setPromotionDialog(null); makeMove(from, to, p); }}
                  className="w-16 h-16 rounded-2xl flex items-center justify-center transition-all hover:scale-110 hover:bg-white/10 shadow-lg"
                  style={{ background: 'rgba(52,152,219,0.15)', border: `1px solid rgba(52,152,219,0.3)` }}
                  dangerouslySetInnerHTML={{ __html: PIECE_SVGS[playerColor + p.toUpperCase()] }} />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Game result overlay */}
      {gameResult && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(12px)' }}>
          <div className="max-w-sm w-full mx-auto rounded-3xl p-10 text-center shadow-2xl animate-in fade-in zoom-in-95 duration-300"
            style={{ background: 'rgba(22, 26, 34, 0.9)', backdropFilter: 'blur(20px)', border: `1px solid rgba(255,255,255,0.1)` }}>
            <div className="text-6xl mb-6 drop-shadow-[0_0_15px_rgba(255,255,255,0.2)]">
              {gameResult.includes('win') || gameResult.includes('Win') ? '🏆'
                : gameResult.includes('Draw') || gameResult.includes('draw') ? '🤝'
                : gameResult.includes('resign') ? '🏳️' : '♟'}
            </div>
            <h2 className="text-3xl font-black text-white tracking-tight mb-2">{gameResult}</h2>
            <p className="text-sm font-medium text-zinc-400 mb-8">{moveHistory.length} moves played in total.</p>
            <div className="flex gap-4">
              <button onClick={() => { setGameResult(null); setGameMode(null); }}
                className="flex-1 py-4 rounded-2xl font-bold text-sm transition-all hover:scale-[1.02] active:scale-95 shadow-lg shadow-blue-500/20"
                style={{ background: `linear-gradient(135deg, ${C.accent}, #2980b9)`, color: '#fff' }}>Play Again</button>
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
