import { useState, useEffect, useCallback, useRef } from 'react';
import { Trophy, Handshake, RefreshCw, RotateCcw, Bot, Users, ChevronRight, Send, MessageCircle, X, Flag, Clock } from 'lucide-react';
import tttMultiplayer from '../ticTacToe/tttMultiplayer.js';
import { useGameAccess } from '../hooks/useGameAccess';
import { useGameTimer } from '../hooks/useGameTimer';
import GameAccessBlocker from './GameAccessBlocker';
import GameTimerDisplay from './GameTimerDisplay';

// ─────────────────────────────────────────────
// CSS ANIMATIONS — injected once via module-level guard
// ─────────────────────────────────────────────
const STYLES = `
  @keyframes popIn {
    0%   { transform: scale(0); opacity: 0; }
    60%  { transform: scale(1.18); opacity: 1; }
    100% { transform: scale(1); }
  }
  @keyframes winPulse {
    0%, 100% { box-shadow: 0 0 0px 0px rgba(var(--win-rgb), 0.5); }
    50%       { box-shadow: 0 0 20px 8px rgba(var(--win-rgb), 0.8); }
  }
  @keyframes overlayIn {
    from { transform: scale(0.85); opacity: 0; }
    to   { transform: scale(1);    opacity: 1; }
  }
  @keyframes confettiAnim {
    0%   { transform: translate(0,0) rotate(0deg) scale(1); opacity: 1; }
    100% { transform: translate(var(--cx), var(--cy)) rotate(720deg) scale(0.3); opacity: 0; }
  }
  @keyframes scoreFlash {
    0%   { transform: scale(1); }
    40%  { transform: scale(1.45); }
    100% { transform: scale(1); }
  }
  @keyframes fadeInUp {
    from { transform: translateY(16px); opacity: 0; }
    to   { transform: translateY(0);    opacity: 1; }
  }
  @keyframes thinking {
    0%, 100% { opacity: 0.6; }
    50%       { opacity: 1; }
  }
  @keyframes slideDown {
    from { transform: translateY(-12px); opacity: 0; }
    to   { transform: translateY(0);     opacity: 1; }
  }
  .cell-pop   { animation: popIn 0.35s cubic-bezier(0.34,1.56,0.64,1) both; }
  .overlay-in { animation: overlayIn 0.3s cubic-bezier(0.34,1.56,0.64,1) both; }
  .fade-up    { animation: fadeInUp 0.4s ease both; }
  .slide-down { animation: slideDown 0.3s ease both; }
  .thinking-dot { animation: thinking 1s ease-in-out infinite; }
  .thinking-dot:nth-child(2) { animation-delay: 0.2s; }
  .thinking-dot:nth-child(3) { animation-delay: 0.4s; }
`;

let _styleInjected = false;

// ─────────────────────────────────────────────
// CONFETTI
// ─────────────────────────────────────────────
const CONFETTI_COLORS = ['#3b82f6', '#8b5cf6', '#34d399', '#f59e0b', '#ef4444', '#ec4899', '#06b6d4'];
const CONFETTI_PARTICLES = Array.from({ length: 28 }, (_, i) => {
  const angle = (i / 28) * 360;
  const dist = 95 + Math.sin(i * 2.3) * 55 + Math.cos(i * 1.7) * 30;
  return {
    i,
    cx: `${Math.cos((angle * Math.PI) / 180) * dist}px`,
    cy: `${Math.sin((angle * Math.PI) / 180) * dist}px`,
    color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
    size: 7 + (i % 7),
    delay: (i % 6) * 0.05,
    isCircle: i % 2 === 0,
  };
});

// ─────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────
const freshBoard = (size) => Array(size === 3 ? 9 : 81).fill(null);

const WINNING_LINES_3 = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

function getWinningLine3(board) {
  for (const line of WINNING_LINES_3) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return line;
  }
  return null;
}

function checkWin9(board, size = 9, streak = 5) {
  const get = (r, c) => (r >= 0 && r < size && c >= 0 && c < size) ? board[r * size + c] : null;
  const directions = [[0, 1], [1, 0], [1, 1], [1, -1]];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const p = get(r, c);
      if (!p) continue;
      for (const [dr, dc] of directions) {
        const cells = [[r, c]];
        for (let k = 1; k < streak; k++) {
          const nr = r + dr * k, nc = c + dc * k;
          if (get(nr, nc) !== p) break;
          cells.push([nr, nc]);
        }
        if (cells.length === streak) {
          return { winner: p, cells: cells.map(([r2, c2]) => r2 * size + c2) };
        }
      }
    }
  }
  return null;
}

// ─────────────────────────────────────────────
// AI — 3x3 Minimax with alpha-beta pruning
// ─────────────────────────────────────────────
function minimax(board, depth, isMax, alpha, beta) {
  const line = getWinningLine3(board);
  if (line) return isMax ? -10 + depth : 10 - depth;
  if (board.every(Boolean)) return 0;
  if (isMax) {
    let best = -Infinity;
    for (let i = 0; i < 9; i++) {
      if (!board[i]) {
        board[i] = 'O';
        best = Math.max(best, minimax(board, depth + 1, false, alpha, beta));
        board[i] = null;
        alpha = Math.max(alpha, best);
        if (beta <= alpha) break;
      }
    }
    return best;
  } else {
    let best = Infinity;
    for (let i = 0; i < 9; i++) {
      if (!board[i]) {
        board[i] = 'X';
        best = Math.min(best, minimax(board, depth + 1, true, alpha, beta));
        board[i] = null;
        beta = Math.min(beta, best);
        if (beta <= alpha) break;
      }
    }
    return best;
  }
}

function getBestMove3(board, difficulty) {
  const empty = board.map((v, i) => v ? null : i).filter(i => i !== null);
  if (!empty.length) return -1;
  if (difficulty === 'easy' && Math.random() < 0.7) return empty[Math.floor(Math.random() * empty.length)];
  if (difficulty === 'medium' && Math.random() < 0.3) return empty[Math.floor(Math.random() * empty.length)];
  let bestScore = -Infinity, bestMoves = [];
  const b = [...board];
  for (const i of empty) {
    b[i] = 'O';
    const score = minimax(b, 0, false, -Infinity, Infinity);
    b[i] = null;
    if (score > bestScore) { bestScore = score; bestMoves = [i]; }
    else if (score === bestScore) { bestMoves.push(i); }
  }
  if (bestScore === 0 && bestMoves.length > 1) {
    if (bestMoves.includes(4)) return 4;
    const corners = bestMoves.filter(m => [0, 2, 6, 8].includes(m));
    if (corners.length > 0) return corners[Math.floor(Math.random() * corners.length)];
  }
  return bestMoves[Math.floor(Math.random() * bestMoves.length)];
}

// ─────────────────────────────────────────────
// AI — 9x9 Heuristic
// ─────────────────────────────────────────────
function evaluateCell9(board, idx, player, size = 9, streak = 5) {
  const opp = player === 'O' ? 'X' : 'O';
  const r = Math.floor(idx / size), c = idx % size;
  const directions = [[0, 1], [1, 0], [1, 1], [1, -1]];
  let score = 0;
  const get = (rr, cc) => (rr >= 0 && rr < size && cc >= 0 && cc < size) ? board[rr * size + cc] : null;
  for (const [dr, dc] of directions) {
    for (const p2 of [player, opp]) {
      let count = 1, openEnds = 0, spaceBefore = 0, spaceAfter = 0;
      let k = 1;
      while (k < streak) {
        const v = get(r - dr * k, c - dc * k);
        if (v === p2) { count++; } else if (v === null) { spaceBefore++; break; } else { break; }
        k++;
      }
      k = 1;
      while (k < streak) {
        const v = get(r + dr * k, c + dc * k);
        if (v === p2) { count++; } else if (v === null) { spaceAfter++; break; } else { break; }
        k++;
      }
      openEnds = (spaceBefore > 0 ? 1 : 0) + (spaceAfter > 0 ? 1 : 0);
      const mult = p2 === player ? 1 : 1.2;
      if (count >= streak) score += mult * 10000000;
      else if (count === streak - 1) {
        if (openEnds === 2) score += mult * 1000000;
        else if (openEnds === 1) score += mult * 100000;
      } else if (count === streak - 2) {
        if (openEnds === 2) score += mult * 50000;
        else if (openEnds === 1) score += mult * 500;
      } else if (count >= 2 && openEnds > 0) {
        score += mult * count * 20;
      }
    }
  }
  const center = Math.floor(size / 2);
  score += Math.max(0, 5 - (Math.abs(r - center) + Math.abs(c - center))) * 2 + (Math.random() * 0.1);
  return score;
}

function getBestMove9(board, difficulty, size = 9) {
  const empty = board.map((v, i) => v ? null : i).filter(i => i !== null);
  if (!empty.length) return -1;
  if (difficulty === 'easy' && Math.random() < 0.75) return empty[Math.floor(Math.random() * empty.length)];
  if (difficulty === 'medium' && Math.random() < 0.35) return empty[Math.floor(Math.random() * empty.length)];
  let bestScore = -Infinity, bestMoves = [];
  for (const i of empty) {
    const score = evaluateCell9(board, i, 'O', size, 5);
    if (score > bestScore) { bestScore = score; bestMoves = [i]; }
    else if (score === bestScore) { bestMoves.push(i); }
  }
  return bestMoves[Math.floor(Math.random() * bestMoves.length)];
}

// ─────────────────────────────────────────────
// SUB-COMPONENTS
// ─────────────────────────────────────────────
function Confetti() {
  return (
    <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-0">
      {CONFETTI_PARTICLES.map(p => (
        <div key={p.i} style={{
          position: 'absolute', width: p.size, height: p.size,
          borderRadius: p.isCircle ? '50%' : '2px', backgroundColor: p.color,
          '--cx': p.cx, '--cy': p.cy,
          animation: `confettiAnim 0.85s cubic-bezier(0.25,0.46,0.45,0.94) ${p.delay}s both`,
        }} />
      ))}
    </div>
  );
}

function XSymbol({ size = 56 }) {
  const p = size * 0.18, e = size - p;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <line x1={p} y1={p} x2={e} y2={e} stroke="#3b82f6" strokeWidth={size * 0.115} strokeLinecap="round" />
      <line x1={e} y1={p} x2={p} y2={e} stroke="#3b82f6" strokeWidth={size * 0.115} strokeLinecap="round" />
    </svg>
  );
}

function OSymbol({ size = 56 }) {
  const r = size * 0.36, cx = size / 2, cy = size / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#a855f7" strokeWidth={size * 0.115} strokeLinecap="round" />
    </svg>
  );
}

function Cell({ value, onClick, isWin, isOver, animate, is9 }) {
  const winRgb = value === 'X' ? '59,130,246' : '168,85,247';
  const cellPx = is9 ? 52 : 118;
  return (
    <button onClick={onClick} disabled={!!value || isOver}
      style={{
        width: cellPx, height: cellPx,
        background: isWin ? `rgba(${winRgb}, 0.35)` : '#1a1a1c',
        border: isWin ? `2px solid rgba(${winRgb}, 1)` : '1px solid #333336',
        borderRadius: is9 ? 10 : 18,
        cursor: value || isOver ? 'default' : 'pointer',
        transition: 'border 0.2s, background 0.2s',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        position: 'relative',
        ...(isWin ? { '--win-rgb': winRgb, animation: 'winPulse 1.4s ease-in-out infinite', zIndex: 10 } : {}),
      }}
      className={`group ${!value && !isOver ? 'hover:!border-blue-500 hover:!bg-[#232326]' : ''}`}
    >
      {value && (
        <span className={animate ? 'cell-pop' : ''}>
          {value === 'X' ? <XSymbol size={is9 ? 30 : 58} /> : <OSymbol size={is9 ? 30 : 58} />}
        </span>
      )}
    </button>
  );
}

function ScoreDisplay({ scores, flashKey, myMark, gameMode }) {
  return (
    <div className="flex items-center gap-4 mb-5">
      {[
        { label: gameMode === 'friend' && myMark === 'X' ? 'You (X)' : 'X', key: 'X', color: '#3b82f6' },
        { label: 'Draws', key: 'draw', color: '#71717a' },
        { label: gameMode === 'friend' && myMark === 'O' ? 'You (O)' : 'O', key: 'O', color: '#a855f7' },
      ].map(({ label, key, color }) => (
        <div key={key} className="flex flex-col items-center"
          style={{ minWidth: 70, background: 'rgba(255,255,255,0.04)', borderRadius: 14, border: '1px solid rgba(255,255,255,0.07)', padding: '8px 16px' }}>
          <span style={{ fontSize: 11, color: '#71717a', fontWeight: 600, letterSpacing: 1, textTransform: 'uppercase' }}>{label}</span>
          <span key={`${key}-${scores[key]}`}
            style={{ fontSize: 26, fontWeight: 800, color, animation: flashKey === key ? 'scoreFlash 0.45s ease both' : 'none' }}>
            {scores[key]}
          </span>
        </div>
      ))}
    </div>
  );
}

function PillTabs({ options, value, onChange, accent }) {
  return (
    <div style={{ display: 'inline-flex', background: 'rgba(255,255,255,0.05)', borderRadius: 999, padding: 3, border: '1px solid rgba(255,255,255,0.08)' }}>
      {options.map(o => (
        <button key={o.value} onClick={() => onChange(o.value)}
          style={{
            padding: '5px 18px', borderRadius: 999, fontSize: 13, fontWeight: 600,
            background: value === o.value ? (accent || 'var(--primary)') : 'transparent',
            color: value === o.value ? '#fff' : '#71717a',
            border: 'none', cursor: 'pointer', transition: 'all 0.2s ease',
          }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function ResultOverlay({ winner, myMark, gameMode, remoteName, onPlayAgain, onMenu }) {
  const isDraw = winner === 'draw';
  const iWon = gameMode === 'friend' ? winner === myMark : winner === 'X';
  const color = isDraw ? '#71717a' : winner === 'X' ? 'var(--primary)' : 'var(--accent)';
  const winRgb = isDraw ? '113,113,122' : winner === 'X' ? '59,130,246' : '139,92,246';
  const label = isDraw ? "It's a Draw!" : gameMode === 'friend'
    ? (iWon ? 'You Win! 🏆' : `${remoteName || 'Opponent'} Wins!`)
    : `${winner} Wins!`;
  return (
    <div style={{
      position: 'absolute', inset: 0, zIndex: 30,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'rgba(0,0,0,0.4)', borderRadius: 'inherit',
    }}>
      <div className="overlay-in" style={{
        background: '#18181b', border: '1px solid #3f3f46',
        borderRadius: 24, padding: '36px 48px',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16,
        position: 'relative', overflow: 'hidden', minWidth: 260,
        boxShadow: '0 25px 50px -12px rgba(0,0,0,0.9)',
      }}>
        {!isDraw && <Confetti />}
        <div style={{ position: 'relative', zIndex: 1, textAlign: 'center' }}>
          <div style={{
            width: 72, height: 72, borderRadius: '50%',
            background: `rgba(${winRgb}, 0.12)`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            margin: '0 auto 12px', border: `1.5px solid ${color}`,
          }}>
            {isDraw ? <Handshake size={32} color={color} /> : <Trophy size={32} color={color} />}
          </div>
          <div style={{ fontSize: 28, fontWeight: 800, color, marginBottom: 4 }}>{label}</div>
          <div style={{ fontSize: 13, color: '#52525b' }}>
            {isDraw ? 'Great game from both sides' : 'Incredible play!'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 8, position: 'relative', zIndex: 1 }}>
          <button onClick={onPlayAgain} style={{
            padding: '10px 24px', borderRadius: 999, fontWeight: 700, fontSize: 14,
            background: 'var(--primary)', color: '#fff', border: 'none', cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: 6,
          }}>
            <RefreshCw size={14} /> {gameMode === 'friend' ? 'Rematch' : 'Play Again'}
          </button>
          <button onClick={onMenu} style={{
            padding: '10px 24px', borderRadius: 999, fontWeight: 700, fontSize: 14,
            background: 'rgba(255,255,255,0.07)', color: '#aaa',
            border: '1px solid rgba(255,255,255,0.1)', cursor: 'pointer',
          }}>
            Menu
          </button>
        </div>
      </div>
    </div>
  );
}

function ThinkingIndicator() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#71717a', fontSize: 13 }}>
      <Bot size={14} />
      <span>AI is thinking</span>
      {[0, 1, 2].map(i => (
        <span key={i} className="thinking-dot" style={{ display: 'inline-block', width: 5, height: 5, borderRadius: '50%', background: 'var(--accent)' }} />
      ))}
    </div>
  );
}

// ── Friend Invite Screen ──────────────────────────────────────────────────────
function FriendPicker({ boardSize, onInvite, onCancel }) {
  const [friends, setFriends] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(null);

  useEffect(() => {
    async function loadFriends() {
      try {
        const list = await window.electron.invoke('get-online-friends');
        setFriends(list || []);
      } catch { setFriends([]); }
      finally { setLoading(false); }
    }
    loadFriends();
  }, []);

  return (
    <div className="slide-down" style={{
      background: 'rgba(24,24,27,0.95)',
      border: '1px solid rgba(255,255,255,0.08)',
      borderRadius: 20, padding: '24px 20px',
      width: '100%', maxWidth: 380,
    }}>
      <div style={{ fontSize: 16, fontWeight: 700, color: '#fff', marginBottom: 4 }}>
        Challenge a Friend
      </div>
      <div style={{ fontSize: 12, color: '#71717a', marginBottom: 16 }}>
        {boardSize === 3 ? '3×3 Classic' : '9×9 Ultimate'} · You play as X
      </div>
      {loading ? (
        <div style={{ color: '#52525b', fontSize: 13, textAlign: 'center', padding: '20px 0' }}>Loading friends…</div>
      ) : friends.length === 0 ? (
        <div style={{ color: '#52525b', fontSize: 13, textAlign: 'center', padding: '20px 0' }}>No friends online right now.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 240, overflowY: 'auto' }}>
          {friends.map(f => (
            <button key={f.deviceId} disabled={!!sending} onClick={async () => {
              setSending(f.deviceId);
              await onInvite(f);
            }} style={{
              display: 'flex', alignItems: 'center', gap: 12,
              padding: '10px 14px', borderRadius: 12,
              background: sending === f.deviceId ? 'rgba(59,130,246,0.15)' : 'rgba(255,255,255,0.04)',
              border: '1px solid rgba(255,255,255,0.07)',
              cursor: sending ? 'default' : 'pointer',
              color: '#fff', textAlign: 'left', transition: 'background 0.2s',
            }}>
              <div style={{
                width: 36, height: 36, borderRadius: '50%',
                background: 'rgba(59,130,246,0.2)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 15, fontWeight: 700, color: '#3b82f6', flexShrink: 0,
              }}>
                {(f.userName || f.name || '?')[0].toUpperCase()}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: '#fff' }}>{f.userName || f.name}</div>
                <div style={{ fontSize: 11, color: '#52525b' }}>Online</div>
              </div>
              {sending === f.deviceId
                ? <span style={{ fontSize: 11, color: '#3b82f6' }}>Sending…</span>
                : <ChevronRight size={16} color="#52525b" />
              }
            </button>
          ))}
        </div>
      )}
      <button onClick={onCancel} style={{
        marginTop: 16, width: '100%', padding: '9px 0', borderRadius: 999,
        background: 'rgba(255,255,255,0.05)', color: '#71717a', fontWeight: 600, fontSize: 13,
        border: '1px solid rgba(255,255,255,0.08)', cursor: 'pointer',
      }}>
        Cancel
      </button>
    </div>
  );
}

// ── Waiting for Opponent Screen ───────────────────────────────────────────────
function WaitingScreen({ remoteName, onCancel }) {
  return (
    <div className="slide-down" style={{
      background: 'rgba(24,24,27,0.95)', border: '1px solid rgba(255,255,255,0.08)',
      borderRadius: 20, padding: '32px 28px', textAlign: 'center', maxWidth: 340,
    }}>
      <div style={{ fontSize: 32, marginBottom: 12 }}>⌛</div>
      <div style={{ fontSize: 16, fontWeight: 700, color: '#fff', marginBottom: 6 }}>
        Waiting for {remoteName || 'friend'}…
      </div>
      <div style={{ fontSize: 13, color: '#52525b', marginBottom: 20 }}>
        Invite sent! They'll see a popup.
      </div>
      <button onClick={onCancel} style={{
        padding: '9px 28px', borderRadius: 999, background: 'rgba(255,255,255,0.06)',
        color: '#71717a', fontWeight: 600, fontSize: 13,
        border: '1px solid rgba(255,255,255,0.08)', cursor: 'pointer',
      }}>
        Cancel
      </button>
    </div>
  );
}

// ── Mini chat panel ───────────────────────────────────────────────────────────
function ChatPanel({ messages, onSend, onClose }) {
  const [input, setInput] = useState('');
  const bottomRef = useRef(null);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  return (
    <div style={{
      position: 'fixed', bottom: 80, right: 16, width: 280,
      background: 'rgba(18,18,20,0.97)', border: '1px solid rgba(255,255,255,0.1)',
      borderRadius: 16, overflow: 'hidden',
      boxShadow: '0 20px 40px rgba(0,0,0,0.6)', zIndex: 100,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
        <span style={{ fontWeight: 700, fontSize: 13, color: '#fff' }}>Chat</span>
        <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#52525b' }}><X size={15} /></button>
      </div>
      <div style={{ height: 160, overflowY: 'auto', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {messages.length === 0 && <div style={{ fontSize: 12, color: '#3f3f46', textAlign: 'center', marginTop: 40 }}>No messages yet</div>}
        {messages.map((m, i) => (
          <div key={i} style={{ display: 'flex', flexDirection: m.from === 'You' ? 'row-reverse' : 'row', gap: 6 }}>
            <div style={{
              maxWidth: '80%', padding: '6px 10px', borderRadius: 10, fontSize: 12,
              background: m.from === 'You' ? 'rgba(59,130,246,0.25)' : 'rgba(255,255,255,0.07)',
              color: '#e4e4e7', wordBreak: 'break-word',
            }}>{m.text}</div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      <div style={{ display: 'flex', gap: 6, padding: '8px 10px', borderTop: '1px solid rgba(255,255,255,0.07)' }}>
        <input
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && input.trim()) { onSend(input); setInput(''); } }}
          placeholder="Message…"
          style={{
            flex: 1, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 8, padding: '6px 10px', fontSize: 12, color: '#fff',
            outline: 'none',
          }}
        />
        <button onClick={() => { if (input.trim()) { onSend(input); setInput(''); } }}
          style={{ background: 'var(--primary)', border: 'none', borderRadius: 8, padding: '6px 10px', cursor: 'pointer', color: '#fff' }}>
          <Send size={13} />
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────
export default function TicTacToe({ onNavigate }) {
  const { initialGameplaySeconds, isStudySessionActive } = useGameAccess();
  const [boardSize, setBoardSize] = useState(() => tttMultiplayer.state.boardSize || 3);
  const [gameMode, setGameMode] = useState(() => tttMultiplayer.state.phase === 'active' ? 'friend' : 'pvp');
  const [difficulty, setDifficulty] = useState('hard');
  const [board, setBoard] = useState(Array(9).fill(null));
  const [currentPlayer, setCurrentPlayer] = useState('X');
  const [winner, setWinner] = useState(null);
  const [winningCells, setWinningCells] = useState([]);
  const [scores, setScores] = useState({ X: 0, O: 0, draw: 0 });
  const [isAIThinking, setIsAIThinking] = useState(false);
  const [lastPlaced, setLastPlaced] = useState(null);
  const [flashKey, setFlashKey] = useState(null);

  // ── Friend mode state ──────────────────────────────────────────────────────
  const [friendStep, setFriendStep] = useState('pick'); // 'pick' | 'waiting' | 'playing'
  const [mpState, setMpState] = useState(tttMultiplayer.state);
  const [gameResult, setGameResult] = useState(null);
  const [showChat, setShowChat] = useState(false);

  // Refs
  const aiTimerRef = useRef(null);
  const myMarkRef = useRef('X');     // stays current in callbacks

  // ── Game access & timer (placed after all state so friendStep is in scope) ──
  const isGameOver = !!winner;
  const isGameActive = gameMode !== null &&
    (gameMode !== 'friend' || friendStep === 'playing') &&
    !isGameOver;
  const { remainingSeconds, gameEnded } = useGameTimer(initialGameplaySeconds, true, isGameActive);

  // Derived
  const myMark = mpState.myMark || 'X';
  const remoteName = mpState.remoteName || 'Opponent';
  useEffect(() => { myMarkRef.current = myMark; }, [myMark]);

  // ── CSS inject ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (_styleInjected) return;
    _styleInjected = true;
    const tag = document.createElement('style');
    tag.textContent = STYLES;
    document.head.appendChild(tag);
    return () => { if (aiTimerRef.current) clearTimeout(aiTimerRef.current); };
  }, []);

  // ── On-mount bootstrap: invitee accepted via overlay before TicTacToe mounted ──
  useEffect(() => {
    const s = tttMultiplayer.state;
    if (s.phase === 'active' && gameMode === 'friend') {
      myMarkRef.current = s.myMark || 'O';
      setBoardSize(s.boardSize || 3);
      setFriendStep('playing');
      setBoard(freshBoard(s.boardSize || 3));
      setCurrentPlayer('X'); // X (challenger) always starts
      setWinner(null);
      setWinningCells([]);
      setLastPlaced(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  // ── Outcome checker ────────────────────────────────────────────────────────
  const checkOutcome = useCallback((newBoard, size) => {
    let result = null;
    if (size === 3) {
      const line = getWinningLine3(newBoard);
      if (line) result = { winner: newBoard[line[0]], cells: line };
    } else {
      result = checkWin9(newBoard);
    }
    if (result) {
      setWinner(result.winner);
      setWinningCells(result.cells);
      setScores(prev => ({ ...prev, [result.winner]: prev[result.winner] + 1 }));
      setFlashKey(result.winner);
      setTimeout(() => setFlashKey(null), 600);
      return result.winner;
    }
    if (newBoard.every(Boolean)) {
      setWinner('draw');
      setScores(prev => ({ ...prev, draw: prev.draw + 1 }));
      setFlashKey('draw');
      setTimeout(() => setFlashKey(null), 600);
      return 'draw';
    }
    return null;
  }, []);

  // ── Reset ──────────────────────────────────────────────────────────────────
  const doReset = useCallback((size, keepScores) => {
    if (aiTimerRef.current) { clearTimeout(aiTimerRef.current); aiTimerRef.current = null; }
    setBoard(freshBoard(size));
    setCurrentPlayer('X');
    setWinner(null);
    setWinningCells([]);
    setLastPlaced(null);
    setIsAIThinking(false);
    setGameResult(null);
    if (!keepScores) setScores({ X: 0, O: 0, draw: 0 });
  }, []);

  // ── Multiplayer state sync ─────────────────────────────────────────────────
  useEffect(() => {
    if (gameMode !== 'friend') return;

    const unsub = tttMultiplayer.onStateChange(snap => {
      setMpState({ ...snap, chatMessages: [...(snap.chatMessages || [])] });

      if (snap._rejected) {
        setGameResult(`${snap.remoteName || 'Friend'} declined the challenge.`);
        setFriendStep('pick');
      }
      if (snap._inviteTimedOut) {
        setGameResult('Invite expired — no response.');
        setFriendStep('pick');
      }
      if (snap._remoteResigned) {
        setGameResult(`${snap.remoteName || 'Opponent'} resigned. You win! 🏆`);
      }
      if (snap._abandonReason) {
        setGameResult(snap._abandonReason);
        setFriendStep('pick');
      }

      // Challenger: game accepted → start
      if (snap.phase === 'active' && friendStep === 'waiting') {
        myMarkRef.current = snap.myMark || 'X';
        setFriendStep('playing');
        doReset(snap.boardSize || boardSize, false);
      }

      // Remote move received
      if (snap._remoteMove !== undefined && snap._remoteMove !== null) {
        const { cellIndex } = snap._remoteMove;
        const remMark = myMarkRef.current === 'X' ? 'O' : 'X';
        setBoard(prev => {
          if (prev[cellIndex]) return prev; // already filled, ignore
          const nb = [...prev];
          nb[cellIndex] = remMark;
          setLastPlaced(cellIndex);
          // Check outcome after opponent move
          const size = nb.length === 9 ? 3 : 9;
          const outcome = (() => {
            if (size === 3) { const l = getWinningLine3(nb); if (l) return { winner: nb[l[0]], cells: l }; }
            else { return checkWin9(nb); }
            return null;
          })();
          if (outcome) {
            setWinner(outcome.winner);
            setWinningCells(outcome.cells);
            setScores(s => ({ ...s, [outcome.winner]: s[outcome.winner] + 1 }));
            setFlashKey(outcome.winner);
            setTimeout(() => setFlashKey(null), 600);
          } else if (nb.every(Boolean)) {
            setWinner('draw');
            setScores(s => ({ ...s, draw: s.draw + 1 }));
            setFlashKey('draw');
            setTimeout(() => setFlashKey(null), 600);
          } else {
            setCurrentPlayer(myMarkRef.current); // now it's our turn
          }
          return nb;
        });
      }
    });

    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameMode, friendStep, boardSize]);

  // ── Invite a friend ────────────────────────────────────────────────────────
  const handleInviteFriend = useCallback(async (friend) => {
    await tttMultiplayer.invite(friend.deviceId, friend.userId, friend.userName || friend.name, boardSize);
    setFriendStep('waiting');
  }, [boardSize]);

  // ── Size change ────────────────────────────────────────────────────────────
  const handleSizeChange = useCallback((s) => {
    const newSize = Number(s);
    setBoardSize(newSize);
    doReset(newSize, true);
  }, [doReset]);

  // ── Mode change ────────────────────────────────────────────────────────────
  const handleModeChange = useCallback((mode, size) => {
    if (mode !== 'friend' && gameMode === 'friend' && tttMultiplayer.isActive) {
      tttMultiplayer.abandon('Opponent left the game.');
    }
    setGameMode(mode);
    setFriendStep('pick');
    setGameResult(null);
    doReset(size, true);
  }, [doReset, gameMode]);

  // ── Cell click ─────────────────────────────────────────────────────────────
  const handleCellClick = useCallback((i, curBoard, curPlayer, curWinner, curBoardSize, curGameMode, curDifficulty) => {
    if (curBoard[i] || curWinner || isAIThinking) return;

    // Friend mode: only allow clicking on our turn
    if (curGameMode === 'friend') {
      if (curPlayer !== myMarkRef.current) return;
      const newBoard = [...curBoard];
      newBoard[i] = curPlayer;
      setBoard(newBoard);
      setLastPlaced(i);
      tttMultiplayer.sendMove(i, curBoardSize);
      const outcome = checkOutcome(newBoard, curBoardSize);
      if (!outcome) {
        const remMark = curPlayer === 'X' ? 'O' : 'X';
        setCurrentPlayer(remMark); // wait for opponent
      }
      return;
    }

    // Local pvp / pvai
    if (curGameMode === 'pvai' && curPlayer === 'O') return;
    const newBoard = [...curBoard];
    newBoard[i] = curPlayer;
    setBoard(newBoard);
    setLastPlaced(i);
    const outcome = checkOutcome(newBoard, curBoardSize);
    if (outcome) return;
    const nextPlayer = curPlayer === 'X' ? 'O' : 'X';
    setCurrentPlayer(nextPlayer);
    if (curGameMode === 'pvai' && nextPlayer === 'O') {
      setIsAIThinking(true);
      const delay = 300 + Math.floor(Math.random() * 300);
      aiTimerRef.current = setTimeout(() => {
        aiTimerRef.current = null;
        const move = curBoardSize === 3
          ? getBestMove3(newBoard, curDifficulty)
          : getBestMove9(newBoard, curDifficulty);
        if (move !== -1) {
          const aiBoard = [...newBoard];
          aiBoard[move] = 'O';
          setBoard(aiBoard);
          setLastPlaced(move);
          const aiOutcome = checkOutcome(aiBoard, curBoardSize);
          if (!aiOutcome) setCurrentPlayer('X');
        }
        setIsAIThinking(false);
      }, delay);
    }
  }, [isAIThinking, checkOutcome]);


  const gap = boardSize === 9 ? 5 : 8;
  const turnColor = currentPlayer === 'X' ? 'var(--primary)' : 'var(--accent)';
  const isFriendPlaying = gameMode === 'friend' && friendStep === 'playing';
  const isMyFriendTurn = isFriendPlaying && currentPlayer === myMark;


  // ── Blocked state ──────────────────────────────────────────────────────────
  const isBlocked = isStudySessionActive || initialGameplaySeconds < 1 || gameEnded;
  if (isBlocked) {
    return <GameAccessBlocker isStudySessionActive={isStudySessionActive} gameEnded={gameEnded} onBack={() => onNavigate?.('game')} />;
  }

  return (
    <div style={{
      minHeight: '100%', background: 'var(--background)',
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      paddingTop: 36, paddingBottom: 48, paddingInline: 16,
      position: 'relative', overflow: 'hidden',
    }}>
      <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>

        {/* Title */}
        <h1 className="fade-up" style={{
          fontSize: 36, fontWeight: 900, marginBottom: 6,
          color: '#3b82f6', letterSpacing: -0.5,
          display: 'flex', alignItems: 'center', gap: 12,
        }}>
          Tic-Tac-Toe
          {isGameActive && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5,
              background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: 999, padding: '3px 10px', fontSize: 13, fontWeight: 600 }}>
              <Clock size={12} style={{ color: '#71717a' }} />
              <GameTimerDisplay remainingSeconds={remainingSeconds} />
            </span>
          )}
        </h1>

        {/* Board size tabs */}
        <div className="fade-up" style={{ marginBottom: 14, animationDelay: '0.05s' }}>
          <PillTabs
            options={[{ label: '3×3 Classic', value: '3' }, { label: '9×9 Ultimate', value: '9' }]}
            value={String(boardSize)}
            onChange={handleSizeChange}
          />
        </div>

        {/* Mode tabs */}
        <div className="fade-up" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20, animationDelay: '0.1s', flexWrap: 'wrap', justifyContent: 'center' }}>
          <PillTabs
            options={[
              { label: 'vs Player', value: 'pvp' },
              { label: 'vs AI', value: 'pvai' },
              { label: '🌐 Friend', value: 'friend' },
            ]}
            value={gameMode}
            onChange={(v) => handleModeChange(v, boardSize)}
            accent={gameMode === 'friend' ? 'rgba(52,211,153,0.85)' : 'rgba(139,92,246,0.85)'}
          />
          {gameMode === 'pvai' && (
            <PillTabs
              options={[{ label: 'Easy', value: 'easy' }, { label: 'Medium', value: 'medium' }, { label: 'Hard', value: 'hard' }]}
              value={difficulty}
              onChange={setDifficulty}
              accent="rgba(52,211,153,0.85)"
            />
          )}
        </div>

        {/* ── Friend mode lobby ── */}
        {gameMode === 'friend' && friendStep !== 'playing' && (
          <div style={{ width: '100%', display: 'flex', justifyContent: 'center', marginBottom: 20 }}>
            {gameResult && (
              <div style={{ color: '#f59e0b', fontSize: 13, marginBottom: 12, textAlign: 'center' }}>{gameResult}</div>
            )}
            {friendStep === 'pick' && (
              <FriendPicker boardSize={boardSize} onInvite={handleInviteFriend} onCancel={() => handleModeChange('pvp', boardSize)} />
            )}
            {friendStep === 'waiting' && (
              <WaitingScreen remoteName={mpState.remoteName} onCancel={() => { tttMultiplayer.abandon(); setFriendStep('pick'); }} />
            )}
          </div>
        )}

        {/* ── Playing UI (local / AI / friend) ── */}
        {(gameMode !== 'friend' || friendStep === 'playing') && (
          <>
            {/* Score */}
            <div className="fade-up" style={{ animationDelay: '0.12s' }}>
              <ScoreDisplay scores={scores} flashKey={flashKey} myMark={myMark} gameMode={gameMode} />
            </div>

            {/* Friend game info bar */}
            {isFriendPlaying && (
              <div style={{
                display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10,
                padding: '6px 14px', background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.07)', borderRadius: 999,
                fontSize: 13, color: '#71717a',
              }}>
                <Users size={13} />
                <span>vs <strong style={{ color: '#e4e4e7' }}>{remoteName}</strong></span>
                <span style={{ color: '#52525b' }}>·</span>
                <span>You are <strong style={{ color: myMark === 'X' ? '#3b82f6' : '#a855f7' }}>{myMark}</strong></span>
              </div>
            )}

            {/* Turn indicator */}
            <div style={{ height: 24, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
              {isAIThinking
                ? <ThinkingIndicator />
                : !isGameOver && (
                  <div style={{ fontSize: 14, color: '#71717a', display: 'flex', alignItems: 'center', gap: 6 }}>
                    {isFriendPlaying
                      ? isMyFriendTurn
                        ? <><span style={{ color: turnColor, fontWeight: 700 }}>Your turn</span></>
                        : <><span style={{ color: '#52525b' }}>Waiting for {remoteName}…</span></>
                      : <>{gameMode === 'pvai' && currentPlayer === 'O' ? <Bot size={14} /> : <Users size={14} />}
                        <span style={{ color: turnColor, fontWeight: 700 }}>{currentPlayer}</span>
                        <span>'s turn</span></>
                    }
                  </div>
                )
              }
            </div>

            {/* Board */}
            <div style={{ position: 'relative', borderRadius: 24 }}>
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${boardSize}, auto)`, gap, position: 'relative' }}>
                {board.map((val, i) => (
                  <Cell
                    key={i}
                    value={val}
                    onClick={() => handleCellClick(i, board, currentPlayer, winner, boardSize, gameMode, difficulty)}
                    isWin={winningCells.includes(i)}
                    isOver={isGameOver || (isFriendPlaying && !isMyFriendTurn)}
                    animate={i === lastPlaced}
                    is9={boardSize === 9}
                  />
                ))}
              </div>

              {isGameOver && (
                <ResultOverlay
                  winner={winner}
                  myMark={myMark}
                  gameMode={gameMode}
                  remoteName={remoteName}
                  onPlayAgain={() => {
                    doReset(boardSize, true);
                    if (gameMode === 'friend') setCurrentPlayer('X'); // X always starts
                  }}
                  onMenu={() => {
                    doReset(boardSize, false);
                    if (gameMode === 'friend') { tttMultiplayer.abandon(); setFriendStep('pick'); }
                  }}
                />
              )}
            </div>

            {/* Action buttons */}
            <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
              {isFriendPlaying ? (
                <>
                  <button onClick={() => setShowChat(v => !v)} style={{
                    padding: '9px 22px', borderRadius: 999, fontSize: 13, fontWeight: 700,
                    background: showChat ? 'rgba(59,130,246,0.2)' : 'rgba(255,255,255,0.06)',
                    color: showChat ? '#3b82f6' : '#71717a',
                    border: `1px solid ${showChat ? 'rgba(59,130,246,0.4)' : 'rgba(255,255,255,0.09)'}`,
                    cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6,
                  }}>
                    <MessageCircle size={14} /> Chat
                    {mpState.chatMessages?.length > 0 && <span style={{ fontSize: 11, background: '#3b82f6', borderRadius: 999, padding: '0 5px', color: '#fff' }}>{mpState.chatMessages.length}</span>}
                  </button>
                  <button onClick={async () => { await tttMultiplayer.resign(); setFriendStep('pick'); doReset(boardSize, false); }} style={{
                    padding: '9px 22px', borderRadius: 999, fontSize: 13, fontWeight: 700,
                    background: 'rgba(239,68,68,0.1)', color: '#ef4444',
                    border: '1px solid rgba(239,68,68,0.2)', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: 6,
                  }}>
                    <Flag size={14} /> Resign
                  </button>
                </>
              ) : (
                <>
                  <button onClick={() => doReset(boardSize, true)} style={{
                    padding: '9px 22px', borderRadius: 999, fontSize: 13, fontWeight: 700,
                    background: 'var(--primary)', color: '#fff', border: 'none', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: 6,
                  }}>
                    <RefreshCw size={14} /> New Game
                  </button>
                  <button onClick={() => doReset(boardSize, false)} style={{
                    padding: '9px 22px', borderRadius: 999, fontSize: 13, fontWeight: 700,
                    background: 'rgba(255,255,255,0.06)', color: '#71717a',
                    border: '1px solid rgba(255,255,255,0.09)', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: 6,
                  }}>
                    <RotateCcw size={14} /> Reset All
                  </button>
                </>
              )}
            </div>

            {boardSize === 9 && (
              <p style={{ marginTop: 14, fontSize: 12, color: '#3f3f46', display: 'flex', alignItems: 'center', gap: 4 }}>
                <ChevronRight size={12} /> Get 5 in a row to win
              </p>
            )}
          </>
        )}
      </div>

      {/* Floating chat panel */}
      {showChat && isFriendPlaying && (
        <ChatPanel
          messages={mpState.chatMessages || []}
          onSend={msg => tttMultiplayer.sendChat(msg)}
          onClose={() => setShowChat(false)}
        />
      )}
    </div>
  );
}

// ── Invite Overlay (exported for App.jsx) ────────────────────────────────────
export function TicTacToeInviteOverlay({ invite, onAccept, onReject }) {
  if (!invite) return null;
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 9999,
      display: 'flex', alignItems: 'flex-end', justifyContent: 'flex-end',
      padding: 24, pointerEvents: 'none',
    }}>
      <div className="overlay-in" style={{
        pointerEvents: 'all',
        background: 'rgba(18,18,20,0.97)', border: '1px solid rgba(255,255,255,0.12)',
        borderRadius: 20, padding: '20px 24px',
        boxShadow: '0 20px 50px rgba(0,0,0,0.7)', minWidth: 280, maxWidth: 320,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <div style={{
            width: 42, height: 42, borderRadius: '50%',
            background: 'rgba(59,130,246,0.15)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 20, flexShrink: 0,
          }}>
            ✕○
          </div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>
              {invite.remoteName || 'A friend'} challenged you!
            </div>
            <div style={{ fontSize: 12, color: '#52525b', marginTop: 2 }}>
              Tic-Tac-Toe · {invite.boardSize === 9 ? '9×9 Ultimate' : '3×3 Classic'} · You play as O
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={onAccept} style={{
            flex: 1, padding: '9px 0', borderRadius: 999, fontWeight: 700, fontSize: 13,
            background: 'var(--primary)', color: '#fff', border: 'none', cursor: 'pointer',
          }}>
            Accept
          </button>
          <button onClick={onReject} style={{
            flex: 1, padding: '9px 0', borderRadius: 999, fontWeight: 700, fontSize: 13,
            background: 'rgba(255,255,255,0.06)', color: '#71717a',
            border: '1px solid rgba(255,255,255,0.08)', cursor: 'pointer',
          }}>
            Decline
          </button>
        </div>
      </div>
    </div>
  );
}
