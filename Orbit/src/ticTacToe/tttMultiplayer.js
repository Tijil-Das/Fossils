/**
 * tttMultiplayer.js — Singleton P2P Tic-Tac-Toe state machine.
 *
 * Lifecycle:
 *   'idle'     → waiting for action
 *   'inviting' → we sent TTT_INVITE, waiting for ACCEPT/REJECT
 *   'invited'  → received TTT_INVITE, waiting for user to accept/reject
 *   'active'   → game in progress, exchanging TTT_MOVE
 *
 * Transport: persistent Hyperswarm socket (game:send-data) with
 * fire-and-forget fallback (sendP2PData), same as Ludo.
 */

import {
  P2P_TTT_INVITE,
  P2P_TTT_ACCEPT,
  P2P_TTT_REJECT,
  P2P_TTT_MOVE,
  P2P_TTT_RESIGN,
  P2P_TTT_CHAT,
  P2P_TTT_PING,
  P2P_TTT_PONG,
} from '../utils/values.js';

// ── Helpers ────────────────────────────────────────────────────────────────────

function genGameId() {
  return 'ttt-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}

function getSelfName() {
  try {
    const s = JSON.parse(localStorage.getItem('orbit_custom_session'));
    return s?.user?.user_metadata?.full_name ||
      s?.user?.user_metadata?.name ||
      s?.user?.email?.split('@')[0] ||
      'Orbit Player';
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
  phase: 'idle',           // 'idle' | 'inviting' | 'invited' | 'active'
  gameId: null,
  myDeviceId: null,
  myMark: null,            // 'X' | 'O'   (challenger = X, invitee = O)
  boardSize: 3,            // 3 or 9
  remoteDeviceId: null,
  remoteUserId: null,
  remoteName: null,
  chatMessages: [],
  pingSeq: 0,
  lastPong: 0,
};

const _listeners = new Set();
const _inviteListeners = new Set();
const _chatListeners = new Set();
let _p2pCleanup = null;
let _pingInterval = null;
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

// ── Fire-and-forget send ───────────────────────────────────────────────────────

async function _send(data) {
  if (!_state.remoteDeviceId || !_state.myDeviceId) return;
  try {
    await window.electron.sendP2PData({
      target: _state.remoteDeviceId,
      data,
      sender: _state.myDeviceId,
    });
  } catch (e) {
    console.warn('[TttMP] _send failed:', e.message);
  }
}

// ── Persistent-socket send (with fire-and-forget fallback) ─────────────────────

async function _sendGame(data) {
  if (!_state.remoteDeviceId || !_state.myDeviceId) return;
  try {
    await window.electron.sendGameData({
      target: _state.remoteDeviceId,
      data,
      sender: _state.myDeviceId,
    });
  } catch (e) {
    console.warn('[TttMP] sendGameData failed, falling back:', e.message);
    await _send(data);
  }
}

// ── Reliable invite send (retries) ────────────────────────────────────────────

async function _sendWithRetry(data, maxAttempts = 3) {
  const delays = [0, 2000, 4000];
  for (let i = 0; i < maxAttempts; i++) {
    if (i > 0) await new Promise(r => setTimeout(r, delays[i]));
    if (_state.phase === 'idle') return; // aborted
    try {
      await window.electron.sendP2PData({
        target: _state.remoteDeviceId,
        data,
        sender: _state.myDeviceId,
      });
      return;
    } catch (_) {}
  }
}

// ── Persistent connection helpers ─────────────────────────────────────────────

let _gameConnTarget = null;

async function _openGameConn() {
  if (!_state.remoteDeviceId || !_state.myDeviceId) return;
  if (_gameConnTarget === _state.remoteDeviceId) return;
  try {
    await window.electron.openGameConnection({
      target: _state.remoteDeviceId,
      sender: _state.myDeviceId,
    });
    _gameConnTarget = _state.remoteDeviceId;
    console.log('[TttMP] Persistent socket opened to', _state.remoteDeviceId);
  } catch (e) {
    console.warn('[TttMP] Could not open persistent socket:', e.message);
  }
}

async function _closeGameConn() {
  if (!_gameConnTarget) return;
  try { await window.electron.closeGameConnection({ target: _gameConnTarget }); } catch (_) {}
  _gameConnTarget = null;
}

// ── Heartbeat ─────────────────────────────────────────────────────────────────

const PING_INTERVAL_MS = 15000;
const PONG_TIMEOUT_MS  = 35000;

function _startHeartbeat() {
  _stopHeartbeat();
  _state.lastPong = Date.now();
  _pingInterval = setInterval(async () => {
    if (_state.phase !== 'active') { _stopHeartbeat(); return; }
    const seq = ++_state.pingSeq;
    _setState({ pingSeq: seq });
    await _sendGame({ code: P2P_TTT_PING, gameId: _state.gameId, seq });
    if (Date.now() - _state.lastPong > PONG_TIMEOUT_MS) {
      console.warn('[TttMP] Remote appears disconnected.');
      tttMultiplayer.abandon('Connection lost — opponent may have disconnected.');
    }
  }, PING_INTERVAL_MS);
}

function _stopHeartbeat() {
  if (_pingInterval) { clearInterval(_pingInterval); _pingInterval = null; }
}

// ── Reset ──────────────────────────────────────────────────────────────────────

function _reset(keepListener = true) {
  _stopHeartbeat();
  if (_inviteTimeout) { clearTimeout(_inviteTimeout); _inviteTimeout = null; }
  _closeGameConn();
  _state = {
    phase: 'idle',
    gameId: null,
    myDeviceId: _state.myDeviceId,
    myMark: null,
    boardSize: 3,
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

// ── P2P message dispatch ───────────────────────────────────────────────────────

function _handleP2PData(payload) {
  if (!payload?.data?.code) return;
  const { code, gameId } = payload.data;

  // Only handle TTT codes 5000–5007
  if (code < 5000 || code > 5007) return;

  // Reject cross-session messages (except invites)
  if (gameId && _state.gameId && gameId !== _state.gameId) return;

  switch (code) {
    case P2P_TTT_INVITE: {
      if (_state.phase !== 'idle') return;
      const fromDeviceId = payload.from || payload.data.challengerDeviceId;
      _setState({
        phase: 'invited',
        gameId: payload.data.gameId,
        myMark: 'O',            // challenger = X, invitee = O
        boardSize: payload.data.boardSize || 3,
        remoteDeviceId: fromDeviceId,
        remoteUserId: payload.data.challengerUserId || null,
        remoteName: payload.data.challengerName || 'A friend',
      });
      for (const cb of _inviteListeners) { try { cb({ ..._state }); } catch (_) {} }
      break;
    }

    case P2P_TTT_ACCEPT: {
      if (_state.phase !== 'inviting') return;
      _setState({ phase: 'active' });
      _startHeartbeat();
      _openGameConn(); // open persistent socket to invitee
      break;
    }

    case P2P_TTT_REJECT: {
      if (_state.phase !== 'inviting') return;
      _reset();
      for (const cb of _listeners) {
        try { cb({ ..._state, _rejected: true }); } catch (_) {}
      }
      break;
    }

    case P2P_TTT_MOVE: {
      if (_state.phase !== 'active') return;
      for (const cb of _listeners) {
        try {
          cb({ ..._state, _remoteMove: { cellIndex: payload.data.cellIndex, boardSize: payload.data.boardSize } });
        } catch (_) {}
      }
      break;
    }

    case P2P_TTT_RESIGN: {
      if (_state.phase !== 'active') return;
      const remoteName = _state.remoteName;
      _reset();
      for (const cb of _listeners) {
        try { cb({ ..._state, _remoteResigned: true, remoteName }); } catch (_) {}
      }
      break;
    }

    case P2P_TTT_CHAT: {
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

    case P2P_TTT_PING: {
      if (_state.remoteDeviceId) {
        _sendGame({ code: P2P_TTT_PONG, gameId: _state.gameId, seq: payload.data.seq }).catch(() => {});
      }
      break;
    }

    case P2P_TTT_PONG: {
      _state.lastPong = Date.now();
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

const tttMultiplayer = {

  /** Call once at app startup with the user's device ID. */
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

  /** Subscribe to incoming invite events. */
  onInvite(cb) {
    _inviteListeners.add(cb);
    return () => _inviteListeners.delete(cb);
  },

  /** Subscribe to in-game chat messages. */
  onChatMessage(cb) {
    _chatListeners.add(cb);
    return () => _chatListeners.delete(cb);
  },

  /** Send an invite to a friend. boardSize: 3 | 9 */
  async invite(targetDeviceId, targetUserId, targetName, boardSize = 3) {
    if (_state.phase !== 'idle') return;
    _ensureListener();

    const myDeviceId = _state.myDeviceId || await window.electron.invoke('get-device-id');
    const gameId = genGameId();

    _setState({
      phase: 'inviting',
      gameId,
      myDeviceId,
      myMark: 'X',     // challenger is always X
      boardSize,
      remoteDeviceId: targetDeviceId,
      remoteUserId: targetUserId,
      remoteName: targetName,
    });

    try {
      await window.electron.sendP2PData({
        target: targetDeviceId,
        data: {
          code: P2P_TTT_INVITE,
          gameId,
          boardSize,
          challengerUserId: getSelfUserId(),
          challengerName: getSelfName(),
          challengerDeviceId: myDeviceId,
        },
        sender: myDeviceId,
      });
    } catch (e) {
      console.error('[TttMP] Failed to send invite:', e);
      _reset();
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
    _setState({ phase: 'active' });
    _startHeartbeat();
    _openGameConn(); // open persistent socket back to challenger
    _sendWithRetry({ code: P2P_TTT_ACCEPT, gameId: _state.gameId }).catch(() => {});
  },

  /** Reject an incoming invite. */
  async reject() {
    if (_state.phase !== 'invited') return;
    const savedRemote = _state.remoteDeviceId;
    const savedDeviceId = _state.myDeviceId;
    const savedGameId = _state.gameId;
    _reset();
    if (savedRemote && savedDeviceId) {
      window.electron.sendP2PData({
        target: savedRemote,
        data: { code: P2P_TTT_REJECT, gameId: savedGameId },
        sender: savedDeviceId,
      }).catch(() => {});
    }
  },

  /**
   * Broadcast a cell click to the opponent.
   * @param {number} cellIndex - index in the flat board array
   * @param {number} boardSize - 3 or 9
   */
  async sendMove(cellIndex, boardSize) {
    if (_state.phase !== 'active') return;
    await _sendGame({ code: P2P_TTT_MOVE, gameId: _state.gameId, cellIndex, boardSize });
  },

  /** Resign / leave the game. */
  async resign() {
    if (_state.phase !== 'active') return;
    await _sendGame({ code: P2P_TTT_RESIGN, gameId: _state.gameId });
    _reset();
  },

  /** Send an in-game chat message. */
  async sendChat(message) {
    if (_state.phase !== 'active' || !message?.trim()) return;
    const msg = { from: 'You', text: message.trim(), ts: Date.now() };
    _state.chatMessages = [..._state.chatMessages, msg];
    _notify();
    await _sendGame({ code: P2P_TTT_CHAT, gameId: _state.gameId, message: message.trim() });
  },

  /** Leave/abandon session (with resign signal if active). */
  async abandon(reason) {
    if (_state.phase === 'active') {
      await _send({ code: P2P_TTT_RESIGN, gameId: _state.gameId }).catch(() => {});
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

  /** True if a multiplayer game is active. */
  get isActive() { return _state.phase === 'active'; },
};

export default tttMultiplayer;
