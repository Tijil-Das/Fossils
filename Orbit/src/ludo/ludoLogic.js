// ludoLogic.js — Core Ludo game rules. Supports both 4-player (AI) and 2-player (Friend) modes.

export const COLORS = ['red', 'green', 'yellow', 'blue'];
export const PATH_LENGTH = 57;

export const SAFE_ZONES = [0, 8, 13, 21, 26, 34, 39, 47];

export const START_OFFSETS = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39
};

/** Standard 4-player state. */
export function createInitialState() {
  return {
    tokens: {
      red:    [0, 1, 2, 3].map(id => ({ id: `r${id}`, state: 'base', pos: -1 })),
      green:  [0, 1, 2, 3].map(id => ({ id: `g${id}`, state: 'base', pos: -1 })),
      yellow: [0, 1, 2, 3].map(id => ({ id: `y${id}`, state: 'base', pos: -1 })),
      blue:   [0, 1, 2, 3].map(id => ({ id: `b${id}`, state: 'base', pos: -1 })),
    },
    turn: 'red',
    dice: null,
    phase: 'roll',
    winner: null,
    message: 'Red to roll.',
    activeColors: ['red', 'green', 'yellow', 'blue'],
  };
}

/** 2-player friend-mode state (Red vs Green only). */
export function createFriendState() {
  return {
    tokens: {
      red:   [0, 1, 2, 3].map(id => ({ id: `r${id}`, state: 'base', pos: -1 })),
      green: [0, 1, 2, 3].map(id => ({ id: `g${id}`, state: 'base', pos: -1 })),
    },
    turn: 'red',
    dice: null,
    phase: 'roll',
    winner: null,
    message: 'Red to roll.',
    activeColors: ['red', 'green'],
  };
}

export function getPathCoordinates(color) {
  const track = [
    [1, 6], [2, 6], [3, 6], [4, 6], [5, 6],
    [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0],
    [7, 0], [8, 0],
    [8, 1], [8, 2], [8, 3], [8, 4], [8, 5],
    [9, 6], [10, 6], [11, 6], [12, 6], [13, 6], [14, 6],
    [14, 7], [14, 8],
    [13, 8], [12, 8], [11, 8], [10, 8], [9, 8],
    [8, 9], [8, 10], [8, 11], [8, 12], [8, 13], [8, 14],
    [7, 14], [6, 14],
    [6, 13], [6, 12], [6, 11], [6, 10], [6, 9],
    [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
    [0, 7]
  ];

  const offset = START_OFFSETS[color];
  const path = [];

  for (let i = 0; i < 51; i++) {
    path.push(track[(offset + i) % 52]);
  }

  if (color === 'red') {
    for (let i = 1; i <= 5; i++) path.push([i, 7]);
  } else if (color === 'green') {
    for (let i = 1; i <= 5; i++) path.push([7, i]);
  } else if (color === 'yellow') {
    for (let i = 1; i <= 5; i++) path.push([14 - i, 7]);
  } else if (color === 'blue') {
    for (let i = 1; i <= 5; i++) path.push([7, 14 - i]);
  }

  path.push([7, 7]);
  return path;
}

export function getLogicalPaths() {
  const paths = {};
  COLORS.forEach(c => (paths[c] = getPathCoordinates(c)));
  return paths;
}

/**
 * Get legal moves for the current turn.
 * Works for both 4-player and 2-player states.
 */
export function getLegalMoves(state, diceRoll) {
  const color = state.turn;
  const tokens = state.tokens[color];
  if (!tokens) return [];
  const moves = [];

  tokens.forEach(t => {
    if (t.state === 'base') {
      if (diceRoll === 6) moves.push({ id: t.id, action: 'spawn' });
    } else if (t.state === 'active') {
      const nextPos = t.pos + diceRoll;
      if (nextPos <= 56) {
        moves.push({ id: t.id, action: 'move', nextPos });
      }
    }
  });

  return moves;
}

/**
 * Apply a move and advance the turn.
 * Reads `state.activeColors` to determine turn order (supports 2-player and 4-player).
 */
export function applyMove(state, moveObj) {
  const newState = JSON.parse(JSON.stringify(state));
  const color = newState.turn;
  const tokens = newState.tokens[color];
  if (!tokens) return newState;

  const token = tokens.find(t => t.id === moveObj.id);
  if (!token) return newState;

  let captured = false;
  let reachedHome = false;

  // Derive active colors from state (default to COLORS for backward-compat)
  const activeCols = newState.activeColors || COLORS;

  if (moveObj.action === 'spawn') {
    token.state = 'active';
    token.pos = 0;
  } else if (moveObj.action === 'move') {
    token.pos = moveObj.nextPos;
    if (token.pos === 56) {
      token.state = 'home';
      reachedHome = true;
    } else {
      if (token.pos < 51) {
        const globalPos = (START_OFFSETS[color] + token.pos) % 52;
        if (!SAFE_ZONES.includes(globalPos)) {
          // Check captures only against active colors in this game
          activeCols.forEach(c => {
            if (c !== color && newState.tokens[c]) {
              newState.tokens[c].forEach(enemyT => {
                if (enemyT.state === 'active' && enemyT.pos < 51) {
                  const enemyGlobalPos = (START_OFFSETS[c] + enemyT.pos) % 52;
                  if (globalPos === enemyGlobalPos) {
                    enemyT.state = 'base';
                    enemyT.pos = -1;
                    captured = true;
                  }
                }
              });
            }
          });
        }
      }
    }
  }

  // Determine next turn using activeColors
  let nextTurn = color;
  if (newState.dice === 6 || captured || reachedHome) {
    nextTurn = color; // bonus turn
  } else {
    const idx = activeCols.indexOf(color);
    nextTurn = activeCols[(idx + 1) % activeCols.length];
  }

  // Win detection
  const won = newState.tokens[color].every(t => t.state === 'home');
  if (won) {
    newState.winner = color;
    newState.phase = 'end';
    newState.message = `${color.toUpperCase()} wins!`;
    return newState;
  }

  newState.turn = nextTurn;
  newState.phase = 'roll';
  newState.dice = null;
  newState.message = `${nextTurn.charAt(0).toUpperCase() + nextTurn.slice(1)}'s turn to roll.`;

  return newState;
}

/**
 * Pass the turn without a move (no legal moves available).
 * Respects activeColors for turn cycling.
 */
export function passTurn(state) {
  const newState = JSON.parse(JSON.stringify(state));
  const color = newState.turn;
  const activeCols = newState.activeColors || COLORS;

  let nextTurn = color;
  if (newState.dice !== 6) {
    const idx = activeCols.indexOf(color);
    nextTurn = activeCols[(idx + 1) % activeCols.length];
  }

  newState.turn = nextTurn;
  newState.phase = 'roll';
  newState.dice = null;
  newState.message = `${nextTurn.charAt(0).toUpperCase() + nextTurn.slice(1)}'s turn to roll.`;

  return newState;
}
