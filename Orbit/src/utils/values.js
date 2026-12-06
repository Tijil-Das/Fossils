/**
 * values.js — Frontend constants mirror for the Orbit renderer process.
 *
 * Contains the subset of constants from electron/values.cjs that are
 * needed by React components, hooks, and utility functions.
 * Keep in sync with electron/values.cjs for any shared constant.
 */

// ── Profile Sync (syncService.js) ───────────────────────────────────────────

/**
 * Maximum retries for sending a profile update broadcast to the middleman server.
 */
export const SYNC_MAX_RETRIES = 3;

/**
 * Delay (ms) to wait before retrying a failed sync broadcast request (30 seconds).
 */
export const SYNC_RETRY_DELAY_MS = 30000;

// ── Undo/Redo (useUndoRedo.js) ────────────────────────────────────────────────

/**
 * Operation-based undo stack limit for standard note editing operations.
 */
export const UNDO_STACK_LIMIT = 50;

/**
 * Threshold delay (ms) inside typing merge logic where subsequent characters are grouped.
 */
export const TYPING_MERGE_THRESHOLD = 800;

// ── Basic Undo/Redo (useBasicUndoRedo_V2.js & useBasicUndoRedo.js) ───────────

/**
 * Maximum state snapshots retained by the basic undo/redo V2 hook history stack.
 */
export const BASIC_UNDO_LIMIT = 70;

/**
 * Delay threshold (ms) for batching inputs in the basic undo/redo V2 hook.
 */
export const BASIC_UNDO_BATCH_THRESHOLD_MS = 800;

// ── Memory Manager (MemoryManager.js) ────────────────────────────────────────

/**
 * Maximum memory snapshots history items kept for leak detection growth rate analysis.
 */
export const MEMORY_HISTORY_LIMIT = 100;

/**
 * Delay interval (ms) between successive cache health audits (10 minutes).
 */
export const MEMORY_HEALTH_CHECK_INTERVAL_MS = 600000;

/**
 * Percentage threshold of jsHeapSizeLimit that flags a memory 'warning' state.
 */
export const MEMORY_THRESHOLD_WARNING = 0.60;

/**
 * Percentage threshold of jsHeapSizeLimit that flags a memory 'critical' state.
 */
export const MEMORY_THRESHOLD_CRITICAL = 0.75;

/**
 * Percentage threshold of jsHeapSizeLimit that flags a memory 'emergency' state.
 */
export const MEMORY_THRESHOLD_EMERGENCY = 0.85;

/**
 * Session duration threshold (hours) that triggers emergency mode if heap is unmeasurable.
 */
export const MEMORY_HOURS_EMERGENCY = 40;

/**
 * Session duration threshold (hours) that triggers critical mode if heap is unmeasurable.
 */
export const MEMORY_HOURS_CRITICAL = 24;

/**
 * Session duration threshold (hours) that triggers warning mode if heap is unmeasurable.
 */
export const MEMORY_HOURS_WARNING = 8;

/**
 * Target cache fill ratio (0-1) to evict down to during warning pressure (70%).
 */
export const MEMORY_RELIEF_WARNING_FILL = 0.7;

/**
 * Target cache fill ratio (0-1) to evict down to during critical pressure (50%).
 */
export const MEMORY_RELIEF_CRITICAL_FILL = 0.5;

/**
 * Target cache fill ratio (0-1) to evict down to during emergency pressure (10%).
 */
export const MEMORY_RELIEF_EMERGENCY_FILL = 0.1;

/**
 * Periodic interval (ms) for triggering standard cache memory checks (5 minutes).
 */
export const MEMORY_CLEANUP_INTERVAL_MS = 300000;

/**
 * Periodic interval (ms) for generational cleanup checks (30 minutes).
 */
export const MEMORY_GENERATIONAL_INTERVAL_MS = 1800000;

/**
 * Session age threshold (hours) for stage 1 generational cache pruning.
 */
export const MEMORY_GEN_LIMIT_1_HOURS = 2;

/**
 * Session age threshold (hours) for stage 2 generational cache pruning.
 */
export const MEMORY_GEN_LIMIT_2_HOURS = 8;

/**
 * Session age threshold (hours) for stage 3 generational cache pruning.
 */
export const MEMORY_GEN_LIMIT_3_HOURS = 24;

/**
 * Session age threshold (hours) for stage 4 generational cache pruning.
 */
export const MEMORY_GEN_LIMIT_4_HOURS = 40;

/**
 * Cache fill ratio target for stage 1 generational cleanup (80%).
 */
export const MEMORY_GEN_RATIO_1 = 0.8;

/**
 * Cache fill ratio target for stage 2 generational cleanup (70%).
 */
export const MEMORY_GEN_RATIO_2 = 0.7;

/**
 * Cache fill ratio target for stage 3 generational cleanup (60%).
 */
export const MEMORY_GEN_RATIO_3 = 0.6;

/**
 * Cache fill ratio target for stage 4 generational cleanup (50%).
 */
export const MEMORY_GEN_RATIO_4 = 0.5;

/**
 * Consistent heap growth rate threshold (bytes/minute) indicating a memory leak (5MB/min).
 */
export const MEMORY_LEAK_GROWTH_THRESHOLD = 5 * 1024 * 1024;

/**
 * Force cleanup target fill ratio triggered during leak detection warning relief (25%).
 */
export const MEMORY_FORCE_CLEANUP_FILL = 0.25;

// ── Resource Library (ResourceLibrary.jsx) ───────────────────────────────────

/**
 * Number of resources loaded per page in home feed queries.
 */
export const RESOURCE_LIBRARY_PAGE_SIZE = 50;

/**
 * Max width boundary (px) of a resource card in the library feed grid.
 */
export const RESOURCE_CARD_MAX_WIDTH = 285;

/**
 * Min width boundary (px) of a resource card in the library feed grid.
 */
export const RESOURCE_CARD_MIN_WIDTH = 220;

/**
 * Minimum margin gap spacing (px) in the library card grid.
 */
export const RESOURCE_GRID_MIN_GAP = 16;

/**
 * Maximum margin gap spacing (px) in the library card grid.
 */
export const RESOURCE_GRID_MAX_GAP = 48;

// ── Shared Dimensions (Mirrored from values.cjs) ────────────────────────────

/**
 * Maximum width (px) for resource thumbnail images uploaded to Turso.
 */
export const THUMBNAIL_MAX_WIDTH = 267;

/**
 * Maximum height (px) for resource thumbnail images uploaded to Turso.
 */
export const THUMBNAIL_MAX_HEIGHT = 160;

/**
 * Font size ratio for avatar initials: fontSize = size × AVATAR_FONT_RATIO.
 */
export const AVATAR_FONT_RATIO = 0.56;

/**
 * Maximum size (px) for a circular user DP image.
 */
export const USER_DP_MAX_SIZE = 150;

/**
 * Size (px) of the circular WebP used for publisher account photos in resource cards.
 */
export const PUBLISHER_PHOTO_SIZE = 32;

// ── P2P Study Room & Live Session Constants ──────────────────────────────────

/**
 * Single source of truth for the local storage state key of live study rooms.
 */
export const LIVE_STUDY_STATE_KEY = 'orbit_live_study_state';

/**
 * P2P study room interaction codes
 */
export const P2P_LIVE_STUDY_PROBE = 1290;
export const P2P_LIVE_STUDY_YES = 1291;
export const P2P_LIVE_STUDY_NO = 1292;
export const P2P_JOIN_ROOM = 1293;
export const P2P_MEMBER_PING = 1294;
export const P2P_MEMBER_PONG = 1295;
export const P2P_MEMBER_LEAVE = 1296;
export const P2P_MEMBER_UPDATE = 1297;
export const P2P_MEMBER_LEAVE_NORMAL = 1298;
export const P2P_MEMBER_LEAVE_GOAL_ACHIEVED = 1299;
export const P2P_BREAK_START = 1300;
export const P2P_BREAK_END = 1301;
export const P2P_DAY_RESET = 1302;

// ── Call Presence Probe (My Network → "Find online friends") ─────────────────

/**
 * Sent to all friends to ask if they are currently online/reachable.
 * Payload: { code: 1303, messageId: string }
 */
export const P2P_CALL_PRESENCE_PROBE = 1303;

/**
 * Reply to a presence probe, confirming the friend is online.
 * Payload: { code: 1304, messageId: string, userId: string, userName: string }
 */
export const P2P_CALL_PRESENCE_REPLY = 1304;

// ── Call Protocol Codes ───────────────────────────────────────────────────────

/** Caller sends a call invite. Payload: { code, callId, callerUserId, callerName, callerDeviceId, type: 'video'|'audio' } */
export const P2P_CALL_OFFER = 2000;

/** Callee accepts. Payload: { code, callId } */
export const P2P_CALL_ANSWER = 2001;

/** Callee rejects. Payload: { code, callId } */
export const P2P_CALL_REJECT = 2002;

/** Either side ends the call. Payload: { code, callId } */
export const P2P_CALL_HANGUP = 2003;

/** Relay of a SimplePeer WebRTC signal object. Payload: { code, callId, signal: {...} } */
export const P2P_WEBRTC_SIGNAL = 2004;

/** Relay of a chat message in a text chat call. Payload: { code, callId, message: string } */
export const P2P_CALL_CHAT_MESSAGE = 2005;

// ── Chess Multiplayer Protocol Codes ──────────────────────────────────────────

/** Challenger sends a chess game invite. Payload: { code, gameId, challengerUserId, challengerName, challengerDeviceId, color: 'w'|'b' } */
export const P2P_CHESS_INVITE = 3000;

/** Challenged player accepts the game. Payload: { code, gameId } */
export const P2P_CHESS_ACCEPT = 3001;

/** Challenged player declines the game. Payload: { code, gameId } */
export const P2P_CHESS_REJECT = 3002;

/** A player makes a move. Payload: { code, gameId, move: string, fen: string, moveNum: number } */
export const P2P_CHESS_MOVE = 3003;

/** A player resigns. Payload: { code, gameId } */
export const P2P_CHESS_RESIGN = 3004;

/** A player offers a draw. Payload: { code, gameId } */
export const P2P_CHESS_DRAW_OFFER = 3005;

/** A player accepts a draw offer. Payload: { code, gameId } */
export const P2P_CHESS_DRAW_ACCEPT = 3006;

/** A player declines a draw offer. Payload: { code, gameId } */
export const P2P_CHESS_DRAW_DECLINE = 3007;

/** In-game chat message. Payload: { code, gameId, message: string } */
export const P2P_CHESS_CHAT = 3008;

/** Heartbeat / sync ping to maintain connection. Payload: { code, gameId, seq: number } */
export const P2P_CHESS_PING = 3009;

/** Heartbeat pong. Payload: { code, gameId, seq: number } */
export const P2P_CHESS_PONG = 3010;

// ── Ludo Multiplayer Protocol Codes ───────────────────────────────────────────

/** Challenger sends a Ludo game invite. Payload: { code, gameId, challengerUserId, challengerName, challengerDeviceId } */
export const P2P_LUDO_INVITE = 4000;

/** Challenged player accepts the game. Payload: { code, gameId } */
export const P2P_LUDO_ACCEPT = 4001;

/** Challenged player declines the game. Payload: { code, gameId } */
export const P2P_LUDO_REJECT = 4002;

/** A player's dice roll result. Payload: { code, gameId, diceRoll: number } */
export const P2P_LUDO_DICE = 4003;

/** A player makes a move. Payload: { code, gameId, tokenId: string, action: string, nextPos: number } */
export const P2P_LUDO_MOVE = 4004;

/** A player resigns the game. Payload: { code, gameId } */
export const P2P_LUDO_RESIGN = 4005;

/** In-game chat message. Payload: { code, gameId, message: string } */
export const P2P_LUDO_CHAT = 4006;

/** Heartbeat / sync ping. Payload: { code, gameId, seq: number } */
export const P2P_LUDO_PING = 4007;

/** Heartbeat pong. Payload: { code, gameId, seq: number } */
export const P2P_LUDO_PONG = 4008;

/** A player has no legal moves and passes the turn. Payload: { code, gameId } */
export const P2P_LUDO_PASS = 4009;

// ── Tic-Tac-Toe Multiplayer Protocol Codes ────────────────────────────────────

/** Challenger invites a friend to a TTT game. Payload: { code, gameId, challengerUserId, challengerName, challengerDeviceId, boardSize } */
export const P2P_TTT_INVITE = 5000;

/** Invited player accepts. Payload: { code, gameId } */
export const P2P_TTT_ACCEPT = 5001;

/** Invited player declines. Payload: { code, gameId } */
export const P2P_TTT_REJECT = 5002;

/** A player places their mark. Payload: { code, gameId, cellIndex, boardSize } */
export const P2P_TTT_MOVE = 5003;

/** A player resigns/abandons. Payload: { code, gameId } */
export const P2P_TTT_RESIGN = 5004;

/** In-game chat. Payload: { code, gameId, message: string } */
export const P2P_TTT_CHAT = 5005;

/** Heartbeat ping. Payload: { code, gameId, seq: number } */
export const P2P_TTT_PING = 5006;

/** Heartbeat pong. Payload: { code, gameId, seq: number } */
export const P2P_TTT_PONG = 5007;

// ── Classwork Negotiation Meeting Codes ────────────────────────────────────────

/** Sent when a user invites the group to a classwork negotiation meeting. Payload: { code, groupId, weekId } */
export const P2P_MEETING_INVITE = 6000;

/** Sent when a user joins the meeting. Payload: { code, groupId, weekId } */
export const P2P_MEETING_JOIN = 6001;

/** Broadcast an event sourcing action to peers. Payload: { code, groupId, weekId, event: { eventId, type, payload, fromPeer, vectorClock } } */
export const P2P_MEETING_EVENT = 6002;

/** Request a full state sync from a peer. Payload: { code, groupId, weekId } */
export const P2P_MEETING_SYNC_REQ = 6003;

/** Respond to a state sync request. Payload: { code, groupId, weekId, state: {...} } */
export const P2P_MEETING_SYNC_RES = 6004;
