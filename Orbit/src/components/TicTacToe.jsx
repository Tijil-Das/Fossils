import { useState, useEffect, useCallback, useRef } from 'react';
import { Trophy, Handshake, RefreshCw, RotateCcw, Bot, Users, ChevronRight } from 'lucide-react';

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
  .cell-pop   { animation: popIn 0.35s cubic-bezier(0.34,1.56,0.64,1) both; }
  .overlay-in { animation: overlayIn 0.3s cubic-bezier(0.34,1.56,0.64,1) both; }
  .fade-up    { animation: fadeInUp 0.4s ease both; }
  .thinking-dot { animation: thinking 1s ease-in-out infinite; }
  .thinking-dot:nth-child(2) { animation-delay: 0.2s; }
  .thinking-dot:nth-child(3) { animation-delay: 0.4s; }
`;

// Module-level style guard — no setState needed
let _styleInjected = false;

// ─────────────────────────────────────────────
// CONFETTI PARTICLES — precomputed at module level (no Math.random in render)
// Deterministic values using trig offsets for visual variety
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

// Called from event handlers — Math.random here is fine (not in render)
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
        if (score > bestScore) {
            bestScore = score;
            bestMoves = [i];
        } else if (score === bestScore) {
            bestMoves.push(i);
        }
    }
    // Optimization to prefer the center and corners if there are multiple "perfect" opening moves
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
            let count = 1;
            let openEnds = 0;
            let spaceBefore = 0;
            let spaceAfter = 0;

            // Look backward
            let k = 1;
            while (k < streak) {
                const v = get(r - dr * k, c - dc * k);
                if (v === p2) {
                    count++;
                } else if (v === null) {
                    spaceBefore++;
                    break;
                } else {
                    break;
                }
                k++;
            }

            // Look forward
            k = 1;
            while (k < streak) {
                const v = get(r + dr * k, c + dc * k);
                if (v === p2) {
                    count++;
                } else if (v === null) {
                    spaceAfter++;
                    break;
                } else {
                    break;
                }
                k++;
            }

            openEnds = (spaceBefore > 0 ? 1 : 0) + (spaceAfter > 0 ? 1 : 0);

            // Defensive mult is higher to ensure it ALWAYS blocks a loss if it can't win
            const mult = p2 === player ? 1 : 1.2;

            if (count >= streak) {
                // Instant win / Instant block of a win
                score += mult * 10000000;
            } else if (count === streak - 1) {
                if (openEnds === 2) {
                    // Open 4 - guaranteed win next turn if not blocked (block immediately!)
                    score += mult * 1000000;
                } else if (openEnds === 1) {
                    // Blocked 4 - must block or it's a win
                    score += mult * 100000;
                }
            } else if (count === streak - 2) {
                if (openEnds === 2) {
                    // Open 3 - will become an open 4 next turn, extremely dangerous, MUST block
                    score += mult * 50000;
                } else if (openEnds === 1) {
                    // Blocked 3 - threatening
                    score += mult * 500;
                }
            } else if (count >= 2 && openEnds > 0) {
                score += mult * count * 20;
            }
        }
    }
    const center = Math.floor(size / 2);
    // position heuristic + noise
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
        if (score > bestScore) {
            bestScore = score;
            bestMoves = [i];
        } else if (score === bestScore) { // practically never hit perfectly due to Math.random noise, but safe
            bestMoves.push(i);
        }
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
                    position: 'absolute',
                    width: p.size, height: p.size,
                    borderRadius: p.isCircle ? '50%' : '2px',
                    backgroundColor: p.color,
                    '--cx': p.cx, '--cy': p.cy,
                    animation: `confettiAnim 0.85s cubic-bezier(0.25,0.46,0.45,0.94) ${p.delay}s both`,
                }} />
            ))}
        </div>
    );
}

function XSymbol({ size = 56, animate = false }) {
    const p = size * 0.18;
    const e = size - p;
    return (
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <line x1={p} y1={p} x2={e} y2={e}
                stroke="#3b82f6" strokeWidth={size * 0.115} strokeLinecap="round"
            />
            <line x1={e} y1={p} x2={p} y2={e}
                stroke="#3b82f6" strokeWidth={size * 0.115} strokeLinecap="round"
            />
        </svg>
    );
}

function OSymbol({ size = 56, animate = false, is9 = false }) {
    const r = size * 0.36;
    const cx = size / 2, cy = size / 2;
    return (
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <circle cx={cx} cy={cy} r={r}
                fill="none"
                stroke="#a855f7" strokeWidth={size * 0.115} strokeLinecap="round"
            />
        </svg>
    );
}

// 'size' prop removed — was unused
function Cell({ value, onClick, isWin, isOver, animate, is9 }) {
    const winRgb = value === 'X' ? '59,130,246' : '168,85,247'; // matches #3b82f6 and #a855f7
    const cellPx = is9 ? 52 : 118;

    return (
        <button
            onClick={onClick}
            disabled={!!value || isOver}
            style={{
                width: cellPx, height: cellPx,
                background: isWin ? `rgba(${winRgb}, 0.35)` : '#1a1a1c',
                border: isWin ? `2px solid rgba(${winRgb}, 1)` : '1px solid #333336',
                borderRadius: is9 ? 10 : 18,
                cursor: value || isOver ? 'default' : 'pointer',
                opacity: 1,
                transition: 'border 0.2s, background 0.2s',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                position: 'relative',
                ...(isWin ? { '--win-rgb': winRgb, animation: 'winPulse 1.4s ease-in-out infinite', zIndex: 10 } : {}),
            }}
            className={`group ${!value && !isOver ? 'hover:!border-blue-500 hover:!bg-[#232326]' : ''}`}
        >
            {value && (
                <span className={animate ? 'cell-pop' : ''}>
                    {value === 'X'
                        ? <XSymbol size={is9 ? 30 : 58} animate={animate} />
                        : <OSymbol size={is9 ? 30 : 58} animate={animate} is9={is9} />
                    }
                </span>
            )}
        </button>
    );
}

function ScoreDisplay({ scores, flashKey }) {
    return (
        <div className="flex items-center gap-4 mb-5">
            {[
                { label: 'X', key: 'X', color: '#3b82f6' },
                { label: 'Draws', key: 'draw', color: '#71717a' },
                { label: 'O', key: 'O', color: '#a855f7' },
            ].map(({ label, key, color }) => (
                <div key={key} className="flex flex-col items-center"
                    style={{ minWidth: 70, background: 'rgba(255,255,255,0.04)', borderRadius: 14, border: '1px solid rgba(255,255,255,0.07)', padding: '8px 16px' }}>
                    <span style={{ fontSize: 11, color: '#71717a', fontWeight: 600, letterSpacing: 1, textTransform: 'uppercase' }}>
                        {label}
                    </span>
                    <span
                        key={`${key}-${scores[key]}`}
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

function ResultOverlay({ winner, onPlayAgain, onMenu }) {
    const isDraw = winner === 'draw';
    const color = isDraw ? '#71717a' : winner === 'X' ? 'var(--primary)' : 'var(--accent)';
    const winRgb = isDraw ? '113,113,122' : winner === 'X' ? '59,130,246' : '139,92,246';
    return (
        <div style={{
            position: 'absolute', inset: 0, zIndex: 30,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'rgba(0,0,0,0.4)', // Solid dark dim, no blur
            borderRadius: 'inherit',
        }}>
            <div className="overlay-in" style={{
                background: '#18181b', border: '1px solid #3f3f46',
                borderRadius: 24, padding: '36px 48px',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16,
                position: 'relative', overflow: 'hidden', minWidth: 260,
                boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.9)',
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
                    <div style={{ fontSize: 28, fontWeight: 800, color, marginBottom: 4 }}>
                        {isDraw ? "It's a Draw!" : `${winner} Wins!`}
                    </div>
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
                        <RefreshCw size={14} /> Play Again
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

// ─────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────
export default function TicTacToe() {
    const [boardSize, setBoardSize] = useState(3);
    const [gameMode, setGameMode] = useState('pvp');
    const [difficulty, setDifficulty] = useState('hard');
    const [board, setBoard] = useState(Array(9).fill(null));
    const [currentPlayer, setCurrentPlayer] = useState('X');
    const [winner, setWinner] = useState(null);
    const [winningCells, setWinningCells] = useState([]);
    const [scores, setScores] = useState({ X: 0, O: 0, draw: 0 });
    const [isAIThinking, setIsAIThinking] = useState(false);
    const [lastPlaced, setLastPlaced] = useState(null);
    const [flashKey, setFlashKey] = useState(null);

    // useRef for AI timer cancellation (fixes unused useRef import)
    const aiTimerRef = useRef(null);

    // Inject CSS once — module-level guard, no setState in effect
    useEffect(() => {
        if (_styleInjected) return;
        _styleInjected = true;
        const tag = document.createElement('style');
        tag.textContent = STYLES;
        document.head.appendChild(tag);
        // Cleanup: cancel any pending AI timer on unmount
        return () => {
            if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
        };
    }, []);

    // ── Check outcome after a move — pure helper, called from event handlers (not effects)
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

    // ── Reset — called directly from handlers, never from effects
    const doReset = useCallback((size, keepScores) => {
        if (aiTimerRef.current) {
            clearTimeout(aiTimerRef.current);
            aiTimerRef.current = null;
        }
        setBoard(freshBoard(size));
        setCurrentPlayer('X');
        setWinner(null);
        setWinningCells([]);
        setLastPlaced(null);
        setIsAIThinking(false);
        if (!keepScores) setScores({ X: 0, O: 0, draw: 0 });
    }, []);

    // ── Size change handler — resets board inline without useEffect
    const handleSizeChange = useCallback((s) => {
        const newSize = Number(s);
        setBoardSize(newSize);
        doReset(newSize, true);
    }, [doReset]);

    // ── Mode change handler — resets board inline without useEffect
    const handleModeChange = useCallback((mode, size) => {
        setGameMode(mode);
        doReset(size, true);
    }, [doReset]);

    // ── Cell click — all state updates happen here, not in effects
    const handleCellClick = useCallback((i, curBoard, curPlayer, curWinner, curBoardSize, curGameMode, curDifficulty) => {
        if (curBoard[i] || curWinner || isAIThinking) return;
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
            // Math.random in event handler chain — not a render, so no lint issue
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

    const isGameOver = !!winner;
    const gap = boardSize === 9 ? 5 : 8;
    const turnColor = currentPlayer === 'X' ? 'var(--primary)' : 'var(--accent)';

    return (
        <div style={{
            minHeight: '100%', background: 'var(--background)',
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            paddingTop: 36, paddingBottom: 48, paddingInline: 16,
            position: 'relative', overflow: 'hidden',
        }}>
            {/* Ambient glow removed as per request to not use gradients */}
            <div style={{
                position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none',
            }} />

            <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>

                {/* Title */}
                <h1 className="fade-up" style={{
                    fontSize: 36, fontWeight: 900, marginBottom: 6,
                    color: '#3b82f6', // Bright Blue
                    letterSpacing: -0.5,
                }}>
                    Tic-Tac-Toe
                </h1>

                {/* Board size tabs */}
                <div className="fade-up" style={{ marginBottom: 14, animationDelay: '0.05s' }}>
                    <PillTabs
                        options={[{ label: '3×3 Classic', value: '3' }, { label: '9×9 Ultimate', value: '9' }]}
                        value={String(boardSize)}
                        onChange={handleSizeChange}
                    />
                </div>

                {/* Mode + difficulty */}
                <div className="fade-up" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20, animationDelay: '0.1s' }}>
                    <PillTabs
                        options={[{ label: 'vs Player', value: 'pvp' }, { label: 'vs AI', value: 'pvai' }]}
                        value={gameMode}
                        onChange={(v) => handleModeChange(v, boardSize)}
                        accent="rgba(139,92,246,0.85)"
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

                {/* Score */}
                <div className="fade-up" style={{ animationDelay: '0.12s' }}>
                    <ScoreDisplay scores={scores} flashKey={flashKey} />
                </div>

                {/* Turn indicator */}
                <div style={{ height: 24, marginBottom: 12, display: 'flex', alignItems: 'center' }}>
                    {isAIThinking
                        ? <ThinkingIndicator />
                        : !isGameOver && (
                            <div style={{ fontSize: 14, color: '#71717a', display: 'flex', alignItems: 'center', gap: 6 }}>
                                {gameMode === 'pvai' && currentPlayer === 'O' ? <Bot size={14} /> : <Users size={14} />}
                                <span style={{ color: turnColor, fontWeight: 700 }}>{currentPlayer}</span>
                                <span>'s turn</span>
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
                                isOver={isGameOver}
                                animate={i === lastPlaced}
                                is9={boardSize === 9}
                            />
                        ))}
                    </div>

                    {isGameOver && (
                        <ResultOverlay
                            winner={winner}
                            onPlayAgain={() => doReset(boardSize, true)}
                            onMenu={() => doReset(boardSize, false)}
                        />
                    )}
                </div>

                {/* Action buttons */}
                <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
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
                </div>

                {boardSize === 9 && (
                    <p style={{ marginTop: 14, fontSize: 12, color: '#3f3f46', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <ChevronRight size={12} /> Get 5 in a row to win
                    </p>
                )}
            </div>
        </div>
    );
}
