/**
 * ludoMultiplayer.js — Singleton P2P Ludo game state machine.
 *
 * Lifecycle:
 *   'idle'       → waiting for action
 *   'inviting'   → we sent P2P_LUDO_INVITE, waiting for ACCEPT/REJECT
 *   'invited'    → received P2P_LUDO_INVITE, waiting for user to accept/reject
 *   'active'     → game in progress, exchanging DICE + MOVE packets
 *
 * Transport: window.electron.sendP2PData (Hyperswarm + EternalTurn TURN fallback).
 *
 * Bandwidth optimisation:
 *   Only 2 packet types carry game data:
 *     P2P_LUDO_DICE  — dice roll result     (~50 bytes)
 *     P2P_LUDO_MOVE  — tokenId + action     (~70 bytes)
 *   Full game state is NEVER transmitted — each client runs the same
 *   deterministic ludoLogic and applies moves locally.
 *
 * 2-player mode: local player = 'red', remote player = 'green'.
 */

import {
  P2P_LUDO_INVITE,
  P2P_LUDO_ACCEPT,
  P2P_LUDO_REJECT,
  P2P_LUDO_DICE,
  P2P_LUDO_MOVE,
  P2P_LUDO_RESIGN,
  P2P_LUDO_CHAT,
  P2P_LUDO_PING,
  P2P_LUDO_PONG,
  P2P_LUDO_PASS,
} from '../utils/values.js';

// ── Helpers ────────────────────────────────────────────────────────────────────

function genGameId() {
  return 'ludo-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}

function getSelfName() {
  try {
    const s = JSON.parse(localStorage.getItem('orbit_custom_session'));
    return (
      s?.user?.user_metadata?.full_name ||
      s?.user?.user_metadata?.name ||
      s?.user?.email?.split('@')[0] ||
      'Orbit Player'
    );
  } catch { return 'Orbit Player'; }
}

function getSelfUserId() {
  try {
    const s = JSON.parse(localStorage.getItem('orbit_custom_session'));
    return s?.user?.id || null;
  } catch { return null; }
}

// ── State ──────────────────────────────────────────────────────────────────────

let _state = {
  phase: 'idle',          // 'idle' | 'inviting' | 'invited' | 'active'
  gameId: null,
  myDeviceId: null,
  myColor: null,          // 'red' (challenger) | 'green' (challenged)
  remoteDeviceId: null,
  remoteUserId: null,
  remoteName: null,
  chatMessages: [],       // [{ from, text, ts }]
  pingSeq: 0,
  lastPong: 0,
};

const _listeners     = new Set();
const _chatListeners = new Set();
const _inviteListeners = new Set();
let _p2pCleanup    = null;
let _pingInterval  = null;
let _inviteTimeout = null;

// ── Notify ─────────────────────────────────────────────────────────────────────

function _notify() {
  const snap = { ..._state, chatMessages: [..._state.chatMessages] };
  for (const cb of _listeners) { try { cb(snap); } catch (_) {} }
}

function _setState(patch) {
  _state = { ..._state, ...patch };
  _notify();
}

// ── Send helper ────────────────────────────────────────────────────────────────

async function _send(data) {
  if (!_state.remoteDeviceId || !_state.myDeviceId) return;
  try {
    await window.electron.sendP2PData({
      target: _state.remoteDeviceId,
      data,
      sender: _state.myDeviceId,
    });
  } catch (e) {
    console.warn('[LudoMP] send failed:', e.message);
  }
}

/**
 * _sendWithRetry — attempt up to maxAttempts times with exponential back-off.
 * Returns true if at least one attempt succeeded.
 */
async function _sendWithRetry(data, maxAttempts = 4) {
  if (!_state.remoteDeviceId || !_state.myDeviceId) return false;
  const delays = [0, 1500, 3500, 7000]; // ms before each attempt
  for (let i = 0; i < maxAttempts; i++) {
    if (delays[i] > 0) await new Promise(r => setTimeout(r, delays[i]));
    // Abort if the session changed while we were waiting
    if (!_state.remoteDeviceId || !_state.myDeviceId) return false;
    try {
      await window.electron.sendP2PData({
        target: _state.remoteDeviceId,
        data,
        sender: _state.myDeviceId,
      });
      console.log(`[LudoMP] send succeeded on attempt ${i + 1}`);
      return true;
    } catch (e) {
      console.warn(`[LudoMP] send attempt ${i + 1}/${maxAttempts} failed:`, e.message);
    }
  }
  console.error('[LudoMP] All send attempts failed. Message may be lost.');
  return false;
}

// ── Heartbeat ─────────────────────────────────────────────────────────────────

// PING every 60s, abandon if no PONG for 3 minutes.
// All game packets (DICE/MOVE/PING/PONG/CHAT) use the proven fire-and-forget
// sendP2PData path which calls conn.end() so the receiver's 'end' event fires.
const PING_INTERVAL_MS = 60000;  // ping every 60s
const PONG_TIMEOUT_MS  = 180000; // abandon if no pong for 3 min

function _startHeartbeat() {
  _stopHeartbeat();
  _state.lastPong = Date.now();
  _pingInterval = setInterval(async () => {
    if (_state.phase !== 'active') { _stopHeartbeat(); return; }
    const seq = ++_state.pingSeq;
    _setState({ pingSeq: seq });
    await _send({ code: P2P_LUDO_PING, gameId: _state.gameId, seq });
    if (Date.now() - _state.lastPong > PONG_TIMEOUT_MS) {
      console.warn('[LudoMP] Remote appears disconnected (no pong).');
      ludoMultiplayer.abandon('Connection lost — opponent may have disconnected.');
    }
  }, PING_INTERVAL_MS);
}

function _stopHeartbeat() {
  if (_pingInterval) { clearInterval(_pingInterval); _pingInterval = null; }
}

// ── Persistent game socket ────────────────────────────────────────────────────
// One long-lived Hyperswarm connection per game session.
// Once established, DICE/MOVE/PING/CHAT go through it with near-zero latency.
// Falls back to fire-and-forget (sendP2PData) if the persistent conn isn't
// ready yet (e.g. on the very first DICE packet right after game start).

let _gameConnTarget = null;

async function _openGameConn() {
  if (!_state.remoteDeviceId || !_state.myDeviceId) return;
  if (_gameConnTarget === _state.remoteDeviceId) return; // already open
  try {
    await window.electron.openGameConnection({
      target: _state.remoteDeviceId,
      sender: _state.myDeviceId,
    });
    _gameConnTarget = _state.remoteDeviceId;
    console.log('[LudoMP] Persistent game connection opened to', _state.remoteDeviceId);
  } catch (e) {
    console.warn('[LudoMP] Could not open persistent game connection:', e.message);
  }
}

async function _closeGameConn() {
  if (!_gameConnTarget) return;
  try { await window.electron.closeGameConnection({ target: _gameConnTarget }); } catch (_) {}
  _gameConnTarget = null;
}

/**
 * _sendGame — send a game-phase message.
 * Uses the persistent Hyperswarm socket for instant delivery; falls back to
 * fire-and-forget if the persistent connection isn't established yet.
 */
async function _sendGame(data) {
  if (!_state.remoteDeviceId || !_state.myDeviceId) return;
  try {
    await window.electron.sendGameData({
      target: _state.remoteDeviceId,
      data,
      sender: _state.myDeviceId,
    });
  } catch (e) {
    console.warn('[LudoMP] sendGameData failed, falling back to fire-and-forget:', e.message);
    await _send(data);
  }
}

function _reset(keepListener = true) {
  _stopHeartbeat();
  if (_inviteTimeout) { clearTimeout(_inviteTimeout); _inviteTimeout = null; }
  _closeGameConn();
  _state = {
    phase: 'idle',
    gameId: null,
    myDeviceId: _state.myDeviceId,
    myColor: null,
    remoteDeviceId: null,
    remoteUserId: null,
    remoteName: null,
    chatMessages: [],
    pingSeq: 0,
    lastPong: 0,
  };
  if (!keepListener && _p2pCleanup) {
    _p2pCleanup();
    _p2pCleanup = null;
  }
  _notify();
}

// ── Incoming P2P dispatch ─────────────────────────────────────────────────────

function _handleP2PData(payload) {
  if (!payload?.data?.code) return;
  const { code, gameId } = payload.data;

  // Only handle Ludo codes 4000–4009
  if (code < 4000 || code > 4009) return;

  // Reject cross-session messages (except invites)
  if (gameId && _state.gameId && gameId !== _state.gameId) return;

  switch (code) {
    case P2P_LUDO_INVITE: {
      if (_state.phase !== 'idle') return;
      const fromDeviceId = payload.from || payload.data.challengerDeviceId;
      _setState({
        phase: 'invited',
        gameId: payload.data.gameId,
        remoteDeviceId: fromDeviceId,
        remoteUserId: payload.data.challengerUserId || null,
        remoteName: payload.data.challengerName || 'A friend',
        myColor: 'green', // challenger is red, receiver is green
      });
      for (const cb of _inviteListeners) { try { cb({ ..._state }); } catch (_) {} }
      break;
    }

    case P2P_LUDO_ACCEPT: {
      if (_state.phase !== 'inviting') return;
      _setState({ phase: 'active' });
      _startHeartbeat();
      _openGameConn(); // open persistent socket to the invitee (non-blocking)
      break;
    }

    case P2P_LUDO_REJECT: {
      if (_state.phase !== 'inviting') return;
      _reset();
      for (const cb of _listeners) {
        try { cb({ ..._state, _rejected: true }); } catch (_) {}
      }
      break;
    }

    case P2P_LUDO_DICE: {
      if (_state.phase !== 'active') return;
      // noMoves: true means the sender had no legal moves — treat as an auto-pass.
      // Embedding this in the DICE packet avoids a separate PASS packet that
      // could arrive out of order and break the turn sequence.
      for (const cb of _listeners) {
        try {
          cb({ ..._state, _remoteDice: payload.data.diceRoll, _remoteDiceNoMoves: !!payload.data.noMoves });
        } catch (_) {}
      }
      break;
    }

    case P2P_LUDO_MOVE: {
      if (_state.phase !== 'active') return;
      // Notify subscribers with the remote move
      for (const cb of _listeners) {
        try {
          cb({
            ..._state,
            _remoteMove: {
              tokenId: payload.data.tokenId,
              action:  payload.data.action,
              nextPos: payload.data.nextPos,
            },
          });
        } catch (_) {}
      }
      break;
    }

    case P2P_LUDO_RESIGN: {
      if (_state.phase !== 'active') return;
      const remoteName = _state.remoteName;
      _reset();
      for (const cb of _listeners) {
        try { cb({ ..._state, _remoteResigned: true, remoteName }); } catch (_) {}
      }
      break;
    }

    case P2P_LUDO_CHAT: {
      if (_state.phase !== 'active') return;
      const msg = {
        from: _state.remoteName || 'Opponent',
        text: payload.data.message || '',
        ts: Date.now(),
      };
      _state.chatMessages = [..._state.chatMessages, msg];
      _notify();
      for (const cb of _chatListeners) { try { cb(msg); } catch (_) {} }
      break;
    }

    case P2P_LUDO_PING: {
      if (_state.remoteDeviceId) {
        _send({ code: P2P_LUDO_PONG, gameId: _state.gameId, seq: payload.data.seq }).catch(() => {});
      }
      break;
    }

    case P2P_LUDO_PONG: {
      _state.lastPong = Date.now();
      break;
    }

    case P2P_LUDO_PASS: {
      if (_state.phase !== 'active') return;
      // Opponent had no legal moves — advance the turn on our side too
      for (const cb of _listeners) {
        try { cb({ ..._state, _remotePass: true }); } catch (_) {}
      }
      break;
    }

    default: break;
  }
}

// ── Ensure listener ────────────────────────────────────────────────────────────

function _ensureListener() {
  if (_p2pCleanup) return;
  if (!window.electron?.onP2PData) return;
  _p2pCleanup = window.electron.onP2PData(_handleP2PData);
}

// ── Public API ─────────────────────────────────────────────────────────────────

const ludoMultiplayer = {

  /** Call once with the user's device ID (mirrors chessMultiplayer.init). */
  init(myDeviceId) {
    _state.myDeviceId = myDeviceId;
    _ensureListener();
  },

  /** Subscribe to state/event changes. Returns an unsubscribe function. */
  onStateChange(cb) {
    _listeners.add(cb);
    try { cb({ ..._state }); } catch (_) {}
    return () => _listeners.delete(cb);
  },

  /** Subscribe to incoming invite events. Returns an unsubscribe function. */
  onInvite(cb) {
    _inviteListeners.add(cb);
    return () => _inviteListeners.delete(cb);
  },

  /** Subscribe to chat messages. Returns an unsubscribe function. */
  onChatMessage(cb) {
    _chatListeners.add(cb);
    return () => _chatListeners.delete(cb);
  },

  /** Send a Ludo invite to a friend. */
  async invite(targetDeviceId, targetUserId, targetName) {
    if (_state.phase !== 'idle') return;
    _ensureListener();

    const myDeviceId = _state.myDeviceId || await window.electron.invoke('get-device-id');
    const gameId = genGameId();

    _setState({
      phase: 'inviting',
      gameId,
      myDeviceId,
      myColor: 'red',   // challenger always plays red
      remoteDeviceId: targetDeviceId,
      remoteUserId: targetUserId,
      remoteName: targetName,
    });

    // Use retry — DHT join takes a few seconds so early attempts may fail
    const sent = await _sendWithRetry({
      code: P2P_LUDO_INVITE,
      gameId,
      challengerUserId: getSelfUserId(),
      challengerName: getSelfName(),
      challengerDeviceId: myDeviceId,
    });

    if (!sent) {
      console.error('[LudoMP] Could not deliver invite after retries.');
      _reset();
      for (const cb of _listeners) {
        try { cb({ ..._state, _inviteTimedOut: true }); } catch (_) {}
      }
      return;
    }

    // Auto-cancel after 90s with no response
    _inviteTimeout = setTimeout(() => {
      if (_state.phase === 'inviting') {
        _reset();
        for (const cb of _listeners) {
          try { cb({ ..._state, _inviteTimedOut: true }); } catch (_) {}
        }
      }
    }, 90000);
  },

  /** Accept an incoming invite. */
  async accept() {
    if (_state.phase !== 'invited') return;
    if (_inviteTimeout) { clearTimeout(_inviteTimeout); _inviteTimeout = null; }
    // Transition to active IMMEDIATELY so the invitee's UI never stalls.
    _setState({ phase: 'active' });
    _startHeartbeat();
    // Open persistent socket back to the challenger (non-blocking)
    _openGameConn();
    // Send ACCEPT via reliable retry — challenger will start the game on receipt
    _sendWithRetry({ code: P2P_LUDO_ACCEPT, gameId: _state.gameId }).catch(() => {});
  },

  /** Reject an incoming invite. */
  async reject() {
    if (_state.phase !== 'invited') return;
    const savedRemote = _state.remoteDeviceId;
    const savedDeviceId = _state.myDeviceId;
    const savedGameId = _state.gameId;
    _reset();
    // Try to notify challenger; best-effort with retry
    if (savedRemote && savedDeviceId) {
      (async () => {
        const delays = [0, 1500, 3500];
        for (const d of delays) {
          if (d > 0) await new Promise(r => setTimeout(r, d));
          try {
            await window.electron.sendP2PData({
              target: savedRemote,
              data: { code: P2P_LUDO_REJECT, gameId: savedGameId },
              sender: savedDeviceId,
            });
            break;
          } catch (_) {}
        }
      })();
    }
  },

  /**
   * Broadcast our dice roll to the opponent.
   * @param {number} diceRoll  — result of the dice (1–6)
   * @param {boolean} noMoves  — true if the roller has no legal moves (auto-pass)
   */
  async sendDice(diceRoll, noMoves = false) {
    if (_state.phase !== 'active') return;
    await _sendGame({ code: P2P_LUDO_DICE, gameId: _state.gameId, diceRoll, noMoves });
  },

  /**
   * Broadcast a move to the opponent.
   * @param {string} tokenId  — token ID (e.g. 'r0', 'g1')
   * @param {string} action   — 'spawn' | 'move'
   * @param {number} nextPos  — new position on path
   */
  async sendMove(tokenId, action, nextPos) {
    if (_state.phase !== 'active') return;
    await _sendGame({ code: P2P_LUDO_MOVE, gameId: _state.gameId, tokenId, action, nextPos });
  },

  /** Resign the game. */
  async resign() {
    if (_state.phase !== 'active') return;
    await _sendGame({ code: P2P_LUDO_RESIGN, gameId: _state.gameId });
    _reset();
  },

  /** Send an in-game chat message. */
  async sendChat(message) {
    if (_state.phase !== 'active' || !message?.trim()) return;
    const msg = { from: 'You', text: message.trim(), ts: Date.now() };
    _state.chatMessages = [..._state.chatMessages, msg];
    _notify();
    await _sendGame({ code: P2P_LUDO_CHAT, gameId: _state.gameId, message: message.trim() });
  },

  /** Leave/abandon the current game. */
  async abandon(reason) {
    if (_state.phase === 'active') {
      await _send({ code: P2P_LUDO_RESIGN, gameId: _state.gameId }).catch(() => {});
    }
    _reset();
    if (reason) {
      for (const cb of _listeners) {
        try { cb({ ..._state, _abandonReason: reason }); } catch (_) {}
      }
    }
  },

  /** Current state snapshot. */
  get state() { return { ..._state }; },

  /** True if a multiplayer game is currently active. */
  get isActive() { return _state.phase === 'active'; },
};

export default ludoMultiplayer;
