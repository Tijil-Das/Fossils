/**
 * chessMultiplayer.js — Singleton P2P chess game state machine.
 *
 * Lifecycle:
 *   'idle'       → waiting for action
 *   'inviting'   → we sent CHESS_INVITE, waiting for ACCEPT/REJECT
 *   'invited'    → received CHESS_INVITE, waiting for user to accept/reject
 *   'active'     → game in progress, exchanging CHESS_MOVE
 *
 * Transport: window.electron.sendP2PData (Hyperswarm).
 * Fallback: The P2P channel is the same underlying Hyperswarm DHT used by calls,
 * so the eternalTurn/TURN fallback is not separate — it's the same relay path.
 *
 * Bandwidth: Only SAN move strings + FEN are exchanged (< 100 bytes/move).
 */

import {
    P2P_CHESS_INVITE,
    P2P_CHESS_ACCEPT,
    P2P_CHESS_REJECT,
    P2P_CHESS_MOVE,
    P2P_CHESS_RESIGN,
    P2P_CHESS_DRAW_OFFER,
    P2P_CHESS_DRAW_ACCEPT,
    P2P_CHESS_DRAW_DECLINE,
    P2P_CHESS_CHAT,
    P2P_CHESS_PING,
    P2P_CHESS_PONG,
} from '../utils/values.js';

// ── Helpers ────────────────────────────────────────────────────────────────────

function genGameId() {
    return 'chess-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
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
    phase: 'idle',      // 'idle' | 'inviting' | 'invited' | 'active'
    gameId: null,
    myDeviceId: null,
    myColor: null,       // 'w' | 'b'
    remoteDeviceId: null,
    remoteUserId: null,
    remoteName: null,
    moveHistory: [],     // array of SAN strings
    fen: null,           // current FEN
    drawOffered: false,  // remote offered a draw
    drawOfferedByMe: false,
    pingSeq: 0,
    lastPong: 0,
    chatMessages: [],    // [{ from, text, ts }]
};

const _listeners = new Set();
const _chatListeners = new Set();
const _inviteListeners = new Set();  // fires when we receive a CHESS_INVITE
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
        console.warn('[ChessMP] send failed:', e.message);
    }
}

// ── Heartbeat ─────────────────────────────────────────────────────────────────

const PING_INTERVAL_MS = 15000;
const PONG_TIMEOUT_MS  = 30000;   // 2 missed pings → consider disconnected

function _startHeartbeat() {
    _stopHeartbeat();
    _state.lastPong = Date.now();
    _pingInterval = setInterval(async () => {
        if (_state.phase !== 'active') { _stopHeartbeat(); return; }
        // Send ping
        const seq = ++_state.pingSeq;
        _setState({ pingSeq: seq });
        await _send({ code: P2P_CHESS_PING, gameId: _state.gameId, seq });
        // Check if remote is still alive
        if (Date.now() - _state.lastPong > PONG_TIMEOUT_MS) {
            console.warn('[ChessMP] Remote appears disconnected (no pong).');
            chessMultiplayer.abandon('Connection lost — opponent may have disconnected.');
        }
    }, PING_INTERVAL_MS);
}

function _stopHeartbeat() {
    if (_pingInterval) { clearInterval(_pingInterval); _pingInterval = null; }
}

// ── Cleanup ────────────────────────────────────────────────────────────────────

function _reset(keepListener = true) {
    _stopHeartbeat();
    if (_inviteTimeout) { clearTimeout(_inviteTimeout); _inviteTimeout = null; }
    _state = {
        phase: 'idle',
        gameId: null,
        myDeviceId: _state.myDeviceId,
        myColor: null,
        remoteDeviceId: null,
        remoteUserId: null,
        remoteName: null,
        moveHistory: [],
        fen: null,
        drawOffered: false,
        drawOfferedByMe: false,
        pingSeq: 0,
        lastPong: 0,
        chatMessages: [],
    };
    if (!keepListener && _p2pCleanup) {
        _p2pCleanup();
        _p2pCleanup = null;
    }
    _notify();
}

// ── Incoming P2P message dispatch ─────────────────────────────────────────────

function _handleP2PData(payload) {
    if (!payload?.data?.code) return;
    const { code, gameId } = payload.data;

    // Only process chess codes
    if (code < 3000 || code > 3010) return;

    // Reject messages from wrong game session (except invites)
    if (gameId && _state.gameId && gameId !== _state.gameId) return;

    switch (code) {
        case P2P_CHESS_INVITE:
            // Someone is challenging us
            if (_state.phase !== 'idle') return; // already in a game
            {
                const incomingGameId = payload.data.gameId;
                const fromDeviceId = payload.from || payload.data.challengerDeviceId;
                _setState({
                    phase: 'invited',
                    gameId: incomingGameId,
                    remoteDeviceId: fromDeviceId,
                    remoteUserId: payload.data.challengerUserId || null,
                    remoteName: payload.data.challengerName || 'A friend',
                    // If challenger chose 'w', we play 'b' and vice versa
                    myColor: payload.data.color === 'w' ? 'b' : 'w',
                });
                for (const cb of _inviteListeners) { try { cb({ ..._state }); } catch (_) {} }
            }
            break;

        case P2P_CHESS_ACCEPT:
            if (_state.phase !== 'inviting') return;
            {
                // They accepted — game starts. We were challenger, so our color stands.
                _setState({ phase: 'active', fen: null, moveHistory: [] });
                _startHeartbeat();
            }
            break;

        case P2P_CHESS_REJECT:
            if (_state.phase !== 'inviting') return;
            _reset();
            // Fire listeners with a special 'rejected' note
            for (const cb of _listeners) {
                try { cb({ ..._state, _rejected: true }); } catch (_) {}
            }
            break;

        case P2P_CHESS_MOVE:
            if (_state.phase !== 'active') return;
            {
                const { move, fen, moveNum } = payload.data;
                const newHistory = [..._state.moveHistory];
                if (typeof moveNum === 'number') {
                    newHistory[moveNum] = move;
                } else {
                    newHistory.push(move);
                }
                _setState({ moveHistory: newHistory, fen });
            }
            break;

        case P2P_CHESS_RESIGN:
            if (_state.phase !== 'active') return;
            _setState({ phase: 'idle', _remoteResigned: true });
            _reset();
            for (const cb of _listeners) {
                try { cb({ ..._state, _remoteResigned: true }); } catch (_) {}
            }
            break;

        case P2P_CHESS_DRAW_OFFER:
            if (_state.phase !== 'active') return;
            _setState({ drawOffered: true });
            break;

        case P2P_CHESS_DRAW_ACCEPT:
            if (_state.phase !== 'active') return;
            _setState({ phase: 'idle', _drawAgreed: true });
            _reset();
            for (const cb of _listeners) {
                try { cb({ ..._state, _drawAgreed: true }); } catch (_) {}
            }
            break;

        case P2P_CHESS_DRAW_DECLINE:
            if (_state.phase !== 'active') return;
            _setState({ drawOfferedByMe: false });
            break;

        case P2P_CHESS_CHAT:
            if (_state.phase !== 'active') return;
            {
                const msg = {
                    from: _state.remoteName || 'Opponent',
                    text: payload.data.message || '',
                    ts: Date.now(),
                };
                _state.chatMessages = [..._state.chatMessages, msg];
                _notify();
                for (const cb of _chatListeners) { try { cb(msg); } catch (_) {} }
            }
            break;

        case P2P_CHESS_PING:
            // Reply with pong immediately
            if (_state.remoteDeviceId) {
                window.electron.sendP2PData({
                    target: payload.from,
                    data: { code: P2P_CHESS_PONG, gameId: _state.gameId, seq: payload.data.seq },
                    sender: _state.myDeviceId,
                }).catch(() => {});
            }
            break;

        case P2P_CHESS_PONG:
            _state.lastPong = Date.now();
            break;

        default:
            break;
    }
}

// ── Ensure listener is registered ─────────────────────────────────────────────

function _ensureListener() {
    if (_p2pCleanup) return;
    if (!window.electron?.onP2PData) return;
    _p2pCleanup = window.electron.onP2PData(_handleP2PData);
}

// ── Public API ─────────────────────────────────────────────────────────────────

const chessMultiplayer = {

    /** Call once at app startup with the user's device ID. */
    init(myDeviceId) {
        _state.myDeviceId = myDeviceId;
        _ensureListener();
    },

    /** Subscribe to state changes. Returns an unsubscribe function. */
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

    /** Subscribe to in-game chat messages. Returns an unsubscribe function. */
    onChatMessage(cb) {
        _chatListeners.add(cb);
        return () => _chatListeners.delete(cb);
    },

    /** Send a chess game invite to a friend. color: 'w'|'b' = our chosen color. */
    async invite(targetDeviceId, targetUserId, targetName, myColor = 'w') {
        if (_state.phase !== 'idle') return;
        _ensureListener();

        const myDeviceId = _state.myDeviceId || await window.electron.invoke('get-device-id');
        const gameId = genGameId();

        _setState({
            phase: 'inviting',
            gameId,
            myDeviceId,
            myColor,
            remoteDeviceId: targetDeviceId,
            remoteUserId: targetUserId,
            remoteName: targetName,
        });

        try {
            await window.electron.sendP2PData({
                target: targetDeviceId,
                data: {
                    code: P2P_CHESS_INVITE,
                    gameId,
                    challengerUserId: getSelfUserId(),
                    challengerName: getSelfName(),
                    challengerDeviceId: myDeviceId,
                    color: myColor,  // my color; receiver gets the other
                },
                sender: myDeviceId,
            });
        } catch (e) {
            console.error('[ChessMP] Failed to send invite:', e);
            _reset();
            return;
        }

        // Auto-cancel invite after 60s if no response
        _inviteTimeout = setTimeout(() => {
            if (_state.phase === 'inviting') {
                _reset();
                for (const cb of _listeners) {
                    try { cb({ ..._state, _inviteTimedOut: true }); } catch (_) {}
                }
            }
        }, 60000);
    },

    /** Accept an incoming invite. */
    async accept() {
        if (_state.phase !== 'invited') return;
        if (_inviteTimeout) { clearTimeout(_inviteTimeout); _inviteTimeout = null; }

        await _send({ code: P2P_CHESS_ACCEPT, gameId: _state.gameId });
        _setState({ phase: 'active', moveHistory: [], fen: null });
        _startHeartbeat();
    },

    /** Reject an incoming invite. */
    async reject() {
        if (_state.phase !== 'invited') return;
        await _send({ code: P2P_CHESS_REJECT, gameId: _state.gameId });
        _reset();
    },

    /**
     * Send a move to the opponent.
     * @param {string} sanMove  - move in SAN notation
     * @param {string} fen      - resulting FEN after the move
     * @param {number} moveNum  - 0-indexed move number in history
     */
    async sendMove(sanMove, fen, moveNum) {
        if (_state.phase !== 'active') return;
        const newHistory = [..._state.moveHistory];
        newHistory[moveNum] = sanMove;
        _setState({ moveHistory: newHistory, fen });
        await _send({ code: P2P_CHESS_MOVE, gameId: _state.gameId, move: sanMove, fen, moveNum });
    },

    /** Resign the game. */
    async resign() {
        if (_state.phase !== 'active') return;
        await _send({ code: P2P_CHESS_RESIGN, gameId: _state.gameId });
        _reset();
    },

    /** Offer or accept a draw. */
    async offerDraw() {
        if (_state.phase !== 'active') return;
        if (_state.drawOffered) {
            // Remote already offered — accept
            await _send({ code: P2P_CHESS_DRAW_ACCEPT, gameId: _state.gameId });
            _reset();
        } else {
            _setState({ drawOfferedByMe: true });
            await _send({ code: P2P_CHESS_DRAW_OFFER, gameId: _state.gameId });
        }
    },

    /** Decline a draw offer from remote. */
    async declineDraw() {
        if (!_state.drawOffered) return;
        _setState({ drawOffered: false });
        await _send({ code: P2P_CHESS_DRAW_DECLINE, gameId: _state.gameId });
    },

    /** Send an in-game chat message. */
    async sendChat(message) {
        if (_state.phase !== 'active' || !message?.trim()) return;
        const msg = { from: 'You', text: message.trim(), ts: Date.now() };
        _state.chatMessages = [..._state.chatMessages, msg];
        _notify();
        await _send({ code: P2P_CHESS_CHAT, gameId: _state.gameId, message: message.trim() });
    },

    /** Leave/abandon the current game session. */
    async abandon(reason) {
        if (_state.phase === 'active') {
            await _send({ code: P2P_CHESS_RESIGN, gameId: _state.gameId }).catch(() => {});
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

export default chessMultiplayer;
