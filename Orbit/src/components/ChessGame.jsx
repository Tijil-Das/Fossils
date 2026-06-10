import { useState, useEffect, useRef, useCallback } from 'react';
import { Chess } from 'chess.js';
import { ArrowLeft, RotateCcw, Settings, Crown, Cpu } from 'lucide-react';

// ── Piece SVG paths (Merida/Cburnett-inspired inline SVGs) ──────────────────
const PIECE_SVGS = {
  wK: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V17s.5-5.5-5.5-5.5S9 17 9 17v6.5c-2.5 7 4 10.5 2.5 13.5"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0"/></g></svg>`,
  bK: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#000" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M22.5 11.63V6M20 8h5" stroke="#fff"/><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5"/><path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V17s.5-5.5-5.5-5.5S9 17 9 17v6.5c-2.5 7 4 10.5 2.5 13.5"/><path d="M11.5 30c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0m-21 3.5c5.5-3 15.5-3 21 0" stroke="#fff"/></g></svg>`,
  wQ: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><circle cx="6" cy="12" r="2.75"/><circle cx="14" cy="9" r="2.75"/><circle cx="22.5" cy="8" r="2.75"/><circle cx="31" cy="9" r="2.75"/><circle cx="39" cy="12" r="2.75"/><path d="M9 26c8.5-8.5 15.5-8.5 27 0l2.5-12.5L31 25l-.3-14.1-8.2 13.4-8.2-13.4L14 25 6.5 13.5z"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11.5 30c3.5-1 18.5-1 22 0"/><path d="M12 33.5c4-1.5 17-1.5 21 0"/></g></svg>`,
  bQ: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#000" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><circle cx="6" cy="12" r="2.75"/><circle cx="14" cy="9" r="2.75"/><circle cx="22.5" cy="8" r="2.75"/><circle cx="31" cy="9" r="2.75"/><circle cx="39" cy="12" r="2.75"/><path d="M9 26c8.5-8.5 15.5-8.5 27 0l2.5-12.5L31 25l-.3-14.1-8.2 13.4-8.2-13.4L14 25 6.5 13.5z" fill="#000"/><path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z"/><path d="M11.5 30c3.5-1 18.5-1 22 0" stroke="#fff"/><path d="M12 33.5c4-1.5 17-1.5 21 0" stroke="#fff"/></g></svg>`,
  wR: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zm3.5-7 1.5-2.5h17l1.5 2.5h-20zm-.5 4v-4h21v4H12z"/><path d="M14 29.5v-13h17v13H14zm0-13-3-8h23l-3 8H14z"/><path d="M11 14H9v-5h4V7h5V4h7v3h5v2h4v5h-2"/></g></svg>`,
  bR: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#000" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M9 39h27v-3H9v3zm3.5-7 1.5-2.5h17l1.5 2.5h-20zm-.5 4v-4h21v4H12z"/><path d="M14 29.5v-13h17v13H14zm0-13-3-8h23l-3 8H14z"/><path d="M11 14H9v-5h4V7h5V4h7v3h5v2h4v5h-2" stroke="#fff"/></g></svg>`,
  wB: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><g fill="#fff" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.46 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke="#000" stroke-linejoin="miter"/></g></svg>`,
  bB: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#000" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><g fill="#000" stroke-linecap="butt"><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.35.49-2.32.47-3-.5 1.35-1.46 3-2 3-2z"/><path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z"/><path d="M25 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/></g><path d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" stroke="#fff" stroke-linejoin="miter"/></g></svg>`,
  wN: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path d="M24 18c.38 5.12-5.4 6.6-6 4-1.54-3 2.36-6.2 3-5"/><path d="M9.5 25.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z" transform="translate(15.5 -1.5)"/><path d="M14.5 37c0 2 1.5 2 2.5 4h10c1-2 2.5-2 2.5-4H14.5z"/></g></svg>`,
  bN: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><g fill="#000" stroke="#000" stroke-width="1.5" stroke-linejoin="round"><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21"/><path d="M24 18c.38 5.12-5.4 6.6-6 4-1.54-3 2.36-6.2 3-5"/><path d="M9.5 25.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z" transform="translate(15.5 -1.5)"/><path d="M14.5 37c0 2 1.5 2 2.5 4h10c1-2 2.5-2 2.5-4H14.5z" stroke="#fff"/><path d="M24.55 10.4l-.45 1.45.5.15c3.15 1 5.65 2.49 6.9 4.05 1.25 1.56 1.58 3.1.15 5.8-1.4 2.69-3.29 5.28-2.55 8.26 1.84 7.43-1.45 14.58-8.44 16.5L14.6 39l.45-2.2.94.9c1.53 1.47 3.65 2.27 5.83 2.27 2.32 0 4.42-.98 5.97-2.53 3.1-3.1 4.27-8.42 3.11-13.9-.69-3.23-3.11-5.7-5.11-8.27-1.5-1.94-2.74-4.14-1.95-6.55z" fill="#fff" stroke="none"/></g></svg>`,
  wP: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38-1.95 1.12-3.28 3.21-3.28 5.62 0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#fff" stroke="#000" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  bP: `<svg viewBox="0 0 45 45" xmlns="http://www.w3.org/2000/svg"><path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38-1.95 1.12-3.28 3.21-3.28 5.62 0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" fill="#000" stroke="#000" stroke-width="1.5" stroke-linecap="round"/></svg>`,
};

const SQUARE_SIZE = 68;
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = [8, 7, 6, 5, 4, 3, 2, 1];

// ── Colors ────────────────────────────────────────────────────────────────────
const COLORS = {
  bgDeep: '#0D0F14',
  bgPanel: '#161A22',
  boardDark: '#2C3E50',
  boardLight: '#BDC3C7',
  boardHighlight: 'rgba(243,156,18,0.6)',
  boardCheck: 'rgba(231,76,60,0.8)',
  boardLegal: 'rgba(52,152,219,0.5)',
  boardSelected: 'rgba(52,152,219,0.55)',
  accent: '#3498DB',
  textPrimary: '#ECF0F1',
  textSecondary: '#7F8C8D',
  border: '#1E2530',
};

// ── SVG Piece Image Cache ─────────────────────────────────────────────────────
const pieceImageCache = {};
function getPieceImage(pieceKey) {
  if (pieceImageCache[pieceKey]) return pieceImageCache[pieceKey];
  const svg = PIECE_SVGS[pieceKey];
  if (!svg) return null;
  const img = new Image();
  const blob = new Blob([svg], { type: 'image/svg+xml' });
  img.src = URL.createObjectURL(blob);
  pieceImageCache[pieceKey] = img;
  return img;
}

// ── Helper: FEN → board map ────────────────────────────────────────────────
function fenToBoard(fen) {
  const board = {};
  const rows = fen.split(' ')[0].split('/');
  for (let r = 0; r < 8; r++) {
    let file = 0;
    for (const ch of rows[r]) {
      if (/\d/.test(ch)) { file += parseInt(ch); }
      else {
        const color = ch === ch.toUpperCase() ? 'w' : 'b';
        const type = ch.toUpperCase();
        const sq = FILES[file] + (8 - r);
        board[sq] = { color, type };
        file++;
      }
    }
  }
  return board;
}

// ── Format seconds to MM:SS ────────────────────────────────────────────────
function formatTime(secs) {
  const m = Math.floor(secs / 60).toString().padStart(2, '0');
  const s = (secs % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

// ── Main ChessGame Component ──────────────────────────────────────────────────
export default function ChessGame({ onNavigate }) {
  const canvasRef = useRef(null);
  const gameRef = useRef(new Chess());
  const clockRef = useRef(null);

  const [gameState, setGameState] = useState({
    fen: gameRef.current.fen(),
    turn: 'w',
    history: [],
    inCheck: false,
    isOver: false,
    result: null,
  });

  const [selected, setSelected] = useState(null);
  const [legalSquares, setLegalSquares] = useState([]);
  const [lastMove, setLastMove] = useState(null);
  const [isFlipped, setIsFlipped] = useState(false);
  const [playerColor, setPlayerColor] = useState('w'); // human plays white
  // aiColor is always the opposite of playerColor
  const aiColor = playerColor === 'w' ? 'b' : 'w';
  const [aiThinking, setAiThinking] = useState(false);
  const [aiReasoning, setAiReasoning] = useState('');
  const [aiError, setAiError] = useState('');
  const [noAiConnected, setNoAiConnected] = useState(false);

  // Clock state: 10 min each
  const [clocks, setClocks] = useState({ w: 600, b: 600 });
  const [clockRunning, setClockRunning] = useState(false);

  // Promotion dialog
  const [promotionDialog, setPromotionDialog] = useState(null); // { from, to }

  // New game dialog
  const [showNewGame, setShowNewGame] = useState(true);

  // Game result overlay
  const [gameResult, setGameResult] = useState(null);

  // Drag animation state
  const [dragState, setDragState] = useState(null);

  // On mount, check if AI is connected
  useEffect(() => {
    const checkAI = async () => {
      try {
        const hasKey = await window.electron?.aiProvider?.hasAnyKey?.();
        if (!hasKey) setNoAiConnected(true);
      } catch {
        setNoAiConnected(true);
      }
    };
    checkAI();
  }, []);

  // Clock tick
  useEffect(() => {
    if (!clockRunning || gameState.isOver) return;
    const tick = () => {
      const currentTurn = gameRef.current.turn();
      // Don't tick AI's clock while it's thinking
      if (currentTurn === aiColor && aiThinking) return;
      setClocks(prev => {
        const next = { ...prev, [currentTurn]: Math.max(0, prev[currentTurn] - 1) };
        if (next[currentTurn] === 0) {
          handleGameOver(`Time out! ${currentTurn === 'w' ? 'Black' : 'White'} wins!`);
        }
        return next;
      });
    };
    clockRef.current = setInterval(tick, 1000);
    return () => clearInterval(clockRef.current);
  }, [clockRunning, gameState.isOver, aiThinking, aiColor]);

  // Sync game state
  const syncState = useCallback(() => {
    const g = gameRef.current;
    setGameState({
      fen: g.fen(),
      turn: g.turn(),
      history: g.history({ verbose: true }),
      inCheck: g.isCheck(),
      isOver: g.isGameOver(),
      result: null,
    });
  }, []);

  const handleGameOver = useCallback((msg) => {
    setClockRunning(false);
    setGameResult(msg);
    clearInterval(clockRef.current);
  }, []);

  // Trigger AI move
  const triggerAIMove = useCallback(async () => {
    const g = gameRef.current;
    if (g.isGameOver()) return;
    if (g.turn() !== aiColor) return;

    setAiThinking(true);
    setAiError('');
    setAiReasoning('Thinking...');

    try {
      const fen = g.fen();
      const legalMoves = g.moves();
      const history = g.history();

      // Call via IPC to main process (keeps API key secure)
      const result = await window.electron.invoke('chess:ai-move', {
        fen,
        legalMoves,
        recentMoves: history.slice(-5),
      });

      if (!result.success) {
        setAiError(result.error || 'AI failed to move.');
        setAiThinking(false);
        return;
      }

      const { move: aiMove, reasoning } = result;
      setAiReasoning(reasoning || '');

      // Attempt move
      const moveResult = g.move(aiMove);
      if (!moveResult) {
        setAiError(`AI returned invalid move: ${aiMove}`);
        setAiThinking(false);
        return;
      }

      // Animate AI move
      setLastMove({ from: moveResult.from, to: moveResult.to });
      setSelected(null);
      setLegalSquares([]);
      syncState();

      // Check game over
      if (g.isCheckmate()) handleGameOver(`Checkmate! ${g.turn() === 'w' ? 'Black' : 'White'} wins!`);
      else if (g.isDraw()) handleGameOver("Draw!");
      else if (g.isStalemate()) handleGameOver("Stalemate — Draw!");
      else setClockRunning(true);

    } catch (err) {
      setAiError('AI error: ' + (err.message || 'Unknown error'));
    } finally {
      setAiThinking(false);
    }
  }, [aiColor, syncState, handleGameOver]);

  // Handle human move
  const makeMove = useCallback(async (from, to, promotion) => {
    const g = gameRef.current;
    if (g.turn() !== playerColor) return false;

    // Try move
    let moveResult;
    try {
      moveResult = g.move({ from, to, promotion: promotion || 'q' });
    } catch {
      return false;
    }
    if (!moveResult) return false;

    setLastMove({ from: moveResult.from, to: moveResult.to });
    setSelected(null);
    setLegalSquares([]);
    syncState();

    if (g.isCheckmate()) { handleGameOver(`Checkmate! You ${playerColor === 'w' ? 'win' : 'lose'}!`); return true; }
    if (g.isDraw()) { handleGameOver("Draw!"); return true; }
    if (g.isStalemate()) { handleGameOver("Stalemate — Draw!"); return true; }

    // Switch clock to AI
    setClockRunning(false);
    setTimeout(() => triggerAIMove(), 200);
    return true;
  }, [playerColor, syncState, triggerAIMove, handleGameOver]);

  // Canvas rendering
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const board = fenToBoard(gameState.fen);
    const g = gameRef.current;

    // Find king in check square
    let checkKingSq = null;
    if (gameState.inCheck) {
      // Find the king of the side to move
      for (const sq in board) {
        const p = board[sq];
        if (p.type === 'K' && p.color === g.turn()) { checkKingSq = sq; break; }
      }
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (let rank = 7; rank >= 0; rank--) {
      for (let file = 0; file < 8; file++) {
        const sq = FILES[file] + (rank + 1);
        const drawFile = isFlipped ? 7 - file : file;
        const drawRank = isFlipped ? rank : 7 - rank;
        const x = drawFile * SQUARE_SIZE;
        const y = drawRank * SQUARE_SIZE;
        const isLight = (rank + file) % 2 === 1;

        // Base color
        let fillColor = isLight ? COLORS.boardLight : COLORS.boardDark;

        // Overlays
        if (lastMove && (sq === lastMove.from || sq === lastMove.to)) fillColor = COLORS.boardHighlight;
        if (sq === checkKingSq) fillColor = COLORS.boardCheck;
        if (sq === selected) fillColor = COLORS.boardSelected;

        ctx.fillStyle = fillColor;
        ctx.fillRect(x, y, SQUARE_SIZE, SQUARE_SIZE);

        // Legal move dots
        if (legalSquares.includes(sq)) {
          const hasCapture = board[sq];
          if (hasCapture) {
            // Ring for capture
            ctx.strokeStyle = COLORS.boardLegal;
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.arc(x + SQUARE_SIZE / 2, y + SQUARE_SIZE / 2, SQUARE_SIZE / 2 - 3, 0, Math.PI * 2);
            ctx.stroke();
          } else {
            // Dot for move
            ctx.fillStyle = COLORS.boardLegal;
            ctx.beginPath();
            ctx.arc(x + SQUARE_SIZE / 2, y + SQUARE_SIZE / 2, 11, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Piece
        const piece = board[sq];
        if (piece && !(dragState && dragState.from === sq)) {
          const key = piece.color + piece.type;
          const img = getPieceImage(key);
          if (img && img.complete) {
            ctx.drawImage(img, x + 4, y + 4, SQUARE_SIZE - 8, SQUARE_SIZE - 8);
          } else if (img) {
            img.onload = () => {
              ctx.drawImage(img, x + 4, y + 4, SQUARE_SIZE - 8, SQUARE_SIZE - 8);
            };
          }
        }
      }
    }

    // Draw coordinates
    ctx.font = 'bold 11px "JetBrains Mono", monospace';
    ctx.fillStyle = COLORS.textSecondary;
    for (let i = 0; i < 8; i++) {
      const file = isFlipped ? FILES[7 - i] : FILES[i];
      const rank = isFlipped ? i + 1 : 8 - i;
      ctx.fillText(file, i * SQUARE_SIZE + 4, SQUARE_SIZE * 8 - 3);
      ctx.fillText(rank, 2, i * SQUARE_SIZE + 14);
    }

    // Draw floating dragged piece
    if (dragState) {
      const { piece: dragPiece, x: dx, y: dy } = dragState;
      const key = dragPiece.color + dragPiece.type;
      const img = getPieceImage(key);
      if (img && img.complete) {
        ctx.drawImage(img, dx - SQUARE_SIZE / 2, dy - SQUARE_SIZE / 2, SQUARE_SIZE, SQUARE_SIZE);
      }
    }

  }, [gameState, selected, legalSquares, lastMove, isFlipped, dragState]);

  // Pre-warm piece images
  useEffect(() => {
    Object.keys(PIECE_SVGS).forEach(k => getPieceImage(k));
  }, []);

  // Square from canvas click coords
  const getSquareFromXY = useCallback((x, y) => {
    const file = Math.floor(x / SQUARE_SIZE);
    const rank = Math.floor(y / SQUARE_SIZE);
    if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
    const f = isFlipped ? FILES[7 - file] : FILES[file];
    const r = isFlipped ? rank + 1 : 8 - rank;
    return f + r;
  }, [isFlipped]);

  // Click handler
  const handleCanvasClick = useCallback((e) => {
    if (gameState.isOver || aiThinking) return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const sq = getSquareFromXY(x, y);
    if (!sq) return;

    const g = gameRef.current;
    if (g.turn() !== playerColor) return;

    const board = fenToBoard(gameState.fen);

    if (selected) {
      if (legalSquares.includes(sq)) {
        // Check for pawn promotion
        const piece = board[selected];
        if (piece?.type === 'P') {
          const toRank = parseInt(sq[1]);
          if ((piece.color === 'w' && toRank === 8) || (piece.color === 'b' && toRank === 1)) {
            setPromotionDialog({ from: selected, to: sq });
            return;
          }
        }
        makeMove(selected, sq);
      } else if (board[sq]?.color === playerColor) {
        setSelected(sq);
        const moves = g.moves({ square: sq, verbose: true });
        setLegalSquares(moves.map(m => m.to));
      } else {
        setSelected(null);
        setLegalSquares([]);
      }
    } else {
      if (board[sq]?.color === playerColor) {
        setSelected(sq);
        const moves = g.moves({ square: sq, verbose: true });
        setLegalSquares(moves.map(m => m.to));
      }
    }
  }, [gameState, selected, legalSquares, playerColor, aiThinking, getSquareFromXY, makeMove]);

  // Drag handlers
  const handleMouseDown = useCallback((e) => {
    if (gameState.isOver || aiThinking) return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const sq = getSquareFromXY(x, y);
    if (!sq) return;

    const board = fenToBoard(gameState.fen);
    const piece = board[sq];
    if (!piece || piece.color !== playerColor) return;

    const g = gameRef.current;
    if (g.turn() !== playerColor) return;

    const moves = g.moves({ square: sq, verbose: true });
    setSelected(sq);
    setLegalSquares(moves.map(m => m.to));
    setDragState({ from: sq, piece, x, y });
    e.preventDefault();
  }, [gameState, playerColor, aiThinking, getSquareFromXY]);

  const handleMouseMove = useCallback((e) => {
    if (!dragState) return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    setDragState(prev => ({ ...prev, x: e.clientX - rect.left, y: e.clientY - rect.top }));
  }, [dragState]);

  const handleMouseUp = useCallback((e) => {
    if (!dragState) return;
    const canvas = canvasRef.current;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const sq = getSquareFromXY(x, y);
    const { from } = dragState;
    setDragState(null);

    if (sq && sq !== from && legalSquares.includes(sq)) {
      const board = fenToBoard(gameState.fen);
      const piece = board[from];
      if (piece?.type === 'P') {
        const toRank = parseInt(sq[1]);
        if ((piece.color === 'w' && toRank === 8) || (piece.color === 'b' && toRank === 1)) {
          setPromotionDialog({ from, to: sq });
          return;
        }
      }
      makeMove(from, sq);
    }
  }, [dragState, legalSquares, gameState, getSquareFromXY, makeMove]);

  // New game
  const startNewGame = (color) => {
    gameRef.current = new Chess();
    setPlayerColor(color);
    setGameState({
      fen: gameRef.current.fen(),
      turn: 'w',
      history: [],
      inCheck: false,
      isOver: false,
      result: null,
    });
    setSelected(null);
    setLegalSquares([]);
    setLastMove(null);
    setClocks({ w: 600, b: 600 });
    setClockRunning(true);
    setAiThinking(false);
    setAiReasoning('');
    setAiError('');
    setGameResult(null);
    setShowNewGame(false);
    setIsFlipped(color === 'b');

    // If player is black, AI (white) goes first
    if (color === 'b') {
      setTimeout(() => triggerAIMove(), 500);
    }
  };

  // PGN move list
  const history = gameState.history;
  const moveRows = [];
  for (let i = 0; i < history.length; i += 2) {
    moveRows.push({
      num: Math.floor(i / 2) + 1,
      white: history[i]?.san || '',
      black: history[i + 1]?.san || '',
    });
  }

  // Captured pieces
  const getCaptured = () => {
    const captured = { w: [], b: [] };
    for (const move of history) {
      if (move.captured) {
        // The capturing side
        const capturingColor = move.color;
        captured[capturingColor].push(move.captured.toUpperCase());
      }
    }
    return captured;
  };
  const captured = getCaptured();
  const pieceSymbol = { P: '♟', N: '♞', B: '♝', R: '♜', Q: '♛' };

  if (noAiConnected) {
    return (
      <div className="h-full w-full flex items-center justify-center" style={{ background: COLORS.bgDeep }}>
        <div className="max-w-md w-full mx-4 p-8 rounded-2xl border text-center" style={{ background: COLORS.bgPanel, borderColor: COLORS.border }}>
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-5"
            style={{ background: 'rgba(52,152,219,0.1)', border: '1px solid rgba(52,152,219,0.3)' }}>
            <Cpu size={32} color={COLORS.accent} />
          </div>
          <h2 className="text-2xl font-bold mb-3" style={{ color: COLORS.textPrimary }}>No AI Connected</h2>
          <p className="mb-6 text-sm leading-relaxed" style={{ color: COLORS.textSecondary }}>
            Chess uses AI to play against you. Please connect an AI provider first in <strong>Settings → AI Providers</strong>.
          </p>
          <div className="flex gap-3">
            <button
              onClick={() => onNavigate('settings')}
              className="flex-1 py-3 rounded-xl font-semibold flex items-center justify-center gap-2 transition-all hover:opacity-90"
              style={{ background: COLORS.accent, color: '#fff' }}
            >
              <Settings size={16} /> Go to Settings
            </button>
            <button
              onClick={() => onNavigate('game')}
              className="flex-1 py-3 rounded-xl font-medium transition-all hover:opacity-80"
              style={{ background: '#1e2530', color: COLORS.textSecondary, border: `1px solid ${COLORS.border}` }}
            >
              <ArrowLeft size={16} className="inline mr-2" />Back
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full w-full flex flex-col overflow-hidden" style={{ background: COLORS.bgDeep, color: COLORS.textPrimary, fontFamily: 'Inter, system-ui, sans-serif' }}>
      {/* Top bar */}
      <div className="flex items-center justify-between px-5 py-3 shrink-0" style={{ borderBottom: `1px solid ${COLORS.border}`, background: COLORS.bgPanel }}>
        <div className="flex items-center gap-3">
          <button onClick={() => onNavigate('game')} className="p-1.5 rounded-lg hover:bg-white/10 transition-colors">
            <ArrowLeft size={18} color={COLORS.textSecondary} />
          </button>
          <Crown size={20} color={COLORS.accent} />
          <span className="font-bold text-base tracking-wide">AI Chess</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsFlipped(f => !f)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all hover:opacity-80"
            style={{ background: '#1e2530', color: COLORS.textSecondary, border: `1px solid ${COLORS.border}` }}
          >
            ↕ Flip
          </button>
          <button
            onClick={() => setShowNewGame(true)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium transition-all hover:opacity-80 flex items-center gap-1.5"
            style={{ background: '#1e2530', color: COLORS.textSecondary, border: `1px solid ${COLORS.border}` }}
          >
            <RotateCcw size={13} /> New Game
          </button>
        </div>
      </div>

      {/* Main area */}
      <div className="flex-1 flex gap-0 overflow-hidden min-h-0">
        {/* Board area */}
        <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
          <div className="relative" style={{ width: SQUARE_SIZE * 8, height: SQUARE_SIZE * 8 }}>
            <canvas
              ref={canvasRef}
              width={SQUARE_SIZE * 8}
              height={SQUARE_SIZE * 8}
              style={{ display: 'block', borderRadius: 4, boxShadow: '0 20px 60px rgba(0,0,0,0.6)', cursor: dragState ? 'grabbing' : 'default' }}
              onClick={handleCanvasClick}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
            />
          </div>
        </div>

        {/* Sidebar */}
        <div className="w-72 shrink-0 flex flex-col overflow-hidden" style={{ background: COLORS.bgPanel, borderLeft: `1px solid ${COLORS.border}` }}>
          {/* AI Status */}
          <div className="p-4 shrink-0" style={{ borderBottom: `1px solid ${COLORS.border}` }}>
            <div className="flex items-center gap-2 mb-2">
              <div className={`w-2 h-2 rounded-full ${aiThinking ? 'animate-pulse' : ''}`}
                style={{ background: aiThinking ? COLORS.accent : COLORS.textSecondary }} />
              <span className="text-xs font-bold uppercase tracking-wider" style={{ color: COLORS.textSecondary }}>
                AI ({aiColor === 'w' ? 'White' : 'Black'})
              </span>
              {aiThinking && <span className="text-xs" style={{ color: COLORS.accent }}>Thinking…</span>}
            </div>
            {aiReasoning && (
              <p className="text-xs leading-relaxed italic" style={{ color: COLORS.textSecondary }}>
                "{aiReasoning}"
              </p>
            )}
            {aiError && (
              <p className="text-xs mt-1" style={{ color: '#e74c3c' }}>{aiError}</p>
            )}
          </div>

          {/* Clocks */}
          <div className="flex px-4 py-3 gap-3 shrink-0" style={{ borderBottom: `1px solid ${COLORS.border}` }}>
            {(['b', 'w']).map(c => (
              <div key={c} className="flex-1 p-2 rounded-lg text-center" style={{
                background: gameState.turn === c && clockRunning && !gameState.isOver ? 'rgba(52,152,219,0.12)' : 'rgba(255,255,255,0.03)',
                border: `1px solid ${gameState.turn === c && clockRunning ? COLORS.accent : COLORS.border}`,
              }}>
                <div className="text-xs mb-0.5" style={{ color: COLORS.textSecondary }}>{c === playerColor ? '👤 You' : '🤖 AI'}</div>
                <div className="font-mono font-bold text-lg" style={{
                  color: clocks[c] < 30 ? '#e74c3c' : COLORS.textPrimary,
                  fontFamily: '"JetBrains Mono", monospace'
                }}>{formatTime(clocks[c])}</div>
              </div>
            ))}
          </div>

          {/* Captured pieces */}
          <div className="px-4 py-2 shrink-0" style={{ borderBottom: `1px solid ${COLORS.border}` }}>
            <p className="text-xs font-semibold uppercase mb-1.5" style={{ color: COLORS.textSecondary }}>Captured</p>
            <div className="text-sm" style={{ color: COLORS.textPrimary }}>
              <div>⬜ {captured.w.map(p => pieceSymbol[p] || p).join(' ') || '—'}</div>
              <div>⬛ {captured.b.map(p => pieceSymbol[p] || p).join(' ') || '—'}</div>
            </div>
          </div>

          {/* Move history */}
          <div className="flex-1 overflow-y-auto px-4 py-2">
            <p className="text-xs font-semibold uppercase mb-2 sticky top-0 py-1" style={{ color: COLORS.textSecondary, background: COLORS.bgPanel }}>
              Moves
            </p>
            {moveRows.length === 0 && (
              <p className="text-xs" style={{ color: COLORS.textSecondary }}>No moves yet.</p>
            )}
            {moveRows.map((row, i) => (
              <div key={i} className="flex items-center gap-2 mb-1 text-sm">
                <span className="w-6 text-right shrink-0 text-xs" style={{ color: COLORS.textSecondary, fontFamily: 'monospace' }}>{row.num}.</span>
                <span className="w-16 px-1 rounded font-mono text-xs"
                  style={{
                    background: i === moveRows.length - 1 && !row.black ? 'rgba(52,152,219,0.2)' : 'transparent',
                    color: COLORS.textPrimary
                  }}>{row.white}</span>
                <span className="w-16 px-1 rounded font-mono text-xs"
                  style={{
                    background: i === moveRows.length - 1 && row.black ? 'rgba(52,152,219,0.2)' : 'transparent',
                    color: COLORS.textPrimary
                  }}>{row.black}</span>
              </div>
            ))}
          </div>

          {/* Status bar */}
          <div className="px-4 py-3 shrink-0" style={{ borderTop: `1px solid ${COLORS.border}` }}>
            <p className="text-xs text-center font-medium" style={{
              color: gameState.inCheck ? '#e74c3c' : COLORS.textSecondary
            }}>
              {gameState.isOver ? 'Game Over' : gameState.inCheck ? '⚠ Check!' : `${gameState.turn === 'w' ? 'White' : 'Black'} to move`}
            </p>
          </div>
        </div>
      </div>

      {/* Promotion Dialog */}
      {promotionDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.7)' }}>
          <div className="rounded-2xl p-6 text-center" style={{ background: COLORS.bgPanel, border: `1px solid ${COLORS.border}` }}>
            <h3 className="text-lg font-bold mb-4" style={{ color: COLORS.textPrimary }}>Promote Pawn</h3>
            <div className="flex gap-4">
              {['q', 'r', 'b', 'n'].map(p => {
                const col = playerColor;
                const key = col + p.toUpperCase();
                return (
                  <button
                    key={p}
                    onClick={() => {
                      const { from, to } = promotionDialog;
                      setPromotionDialog(null);
                      makeMove(from, to, p);
                    }}
                    className="w-16 h-16 rounded-xl flex items-center justify-center hover:opacity-80 transition-all"
                    style={{ background: 'rgba(52,152,219,0.1)', border: `1px solid ${COLORS.border}` }}
                    dangerouslySetInnerHTML={{ __html: PIECE_SVGS[key] }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* New Game Dialog */}
      {showNewGame && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.8)' }}>
          <div className="max-w-sm w-full mx-4 rounded-2xl p-8 text-center" style={{ background: COLORS.bgPanel, border: `1px solid ${COLORS.border}` }}>
            <Crown size={36} color={COLORS.accent} className="mx-auto mb-4" />
            <h2 className="text-2xl font-bold mb-2" style={{ color: COLORS.textPrimary }}>New Game</h2>
            <p className="text-sm mb-6" style={{ color: COLORS.textSecondary }}>Choose your color. AI plays as the other side.</p>
            <div className="flex gap-4 mb-4">
              <button
                onClick={() => startNewGame('w')}
                className="flex-1 py-4 rounded-xl font-semibold text-lg transition-all hover:opacity-90"
                style={{ background: '#BDC3C7', color: '#1a1a2e' }}
              >
                ♔ Play White
              </button>
              <button
                onClick={() => startNewGame('b')}
                className="flex-1 py-4 rounded-xl font-semibold text-lg transition-all hover:opacity-90"
                style={{ background: '#2C3E50', color: '#fff', border: '2px solid #3498DB' }}
              >
                ♚ Play Black
              </button>
            </div>
            <button
              onClick={() => onNavigate('game')}
              className="w-full py-2.5 rounded-lg text-sm transition-all hover:opacity-80"
              style={{ color: COLORS.textSecondary }}
            >
              ← Back to Games
            </button>
          </div>
        </div>
      )}

      {/* Game Result Overlay */}
      {gameResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.82)' }}>
          <div className="max-w-sm w-full mx-4 rounded-2xl p-8 text-center" style={{ background: COLORS.bgPanel, border: `1px solid ${COLORS.border}` }}>
            <div className="text-5xl mb-4">
              {gameResult.includes('win') ? '🏆' : gameResult.includes('Draw') || gameResult.includes('draw') ? '🤝' : '♟'}
            </div>
            <h2 className="text-2xl font-bold mb-2" style={{ color: COLORS.textPrimary }}>{gameResult}</h2>
            <p className="text-sm mb-6" style={{ color: COLORS.textSecondary }}>
              {history.length} moves played
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setShowNewGame(true)}
                className="flex-1 py-3 rounded-xl font-semibold transition-all hover:opacity-90"
                style={{ background: COLORS.accent, color: '#fff' }}
              >
                Play Again
              </button>
              <button
                onClick={() => onNavigate('game')}
                className="flex-1 py-3 rounded-xl font-medium transition-all hover:opacity-80"
                style={{ background: '#1e2530', color: COLORS.textSecondary, border: `1px solid ${COLORS.border}` }}
              >
                Exit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
