// ================================================================
// liveRoomTerminator.js
// ================================================================
//
// A module that handles graceful/intentional exits from the Live
// Study Room. It accepts a termination code and:
//   1. Broadcasts the appropriate P2P message to all room peers
//   2. Clears the local live study state
//   3. Closes the live study window
//
// HARDCODED CODES:
//   1 → 1298 MEMBER_LEAVE_NORMAL
//       Peers show: "<dp> <name> Left the Room"
//
//   2 → 1299 MEMBER_LEAVE_GOAL_ACHIEVED
//       Peers show: "<dp> <name> Left the Room after achieving their Goal!"
//
// The caller (LiveStudyRoom) decides which code to pass based on
// the user's answer to "Did you achieve your Study Room goal?"
// ================================================================

import { generateMessageId } from '../data_exchange/messageId';
import { getTrueUtcEpoch } from './clockDrift';
import {
    LIVE_STUDY_STATE_KEY,
    P2P_MEMBER_LEAVE_NORMAL,
    P2P_MEMBER_LEAVE_GOAL_ACHIEVED
} from './values.js';

const TERMINATION_CODES = {
    NORMAL_LEAVE:       1,   // → broadcasts 1298
    GOAL_ACHIEVED:      2,   // → broadcasts 1299
};

const P2P_CODES = {
    [TERMINATION_CODES.NORMAL_LEAVE]:    P2P_MEMBER_LEAVE_NORMAL,
    [TERMINATION_CODES.GOAL_ACHIEVED]:   P2P_MEMBER_LEAVE_GOAL_ACHIEVED,
};

export { TERMINATION_CODES };

/**
 * Terminate the live study room for this user.
 *
 * @param {1|2} terminationCode  One of TERMINATION_CODES.NORMAL_LEAVE or TERMINATION_CODES.GOAL_ACHIEVED
 */
export async function terminateLiveRoom(terminationCode) {
    if (!TERMINATION_CODES[Object.keys(TERMINATION_CODES).find(k => TERMINATION_CODES[k] === terminationCode)]) {
        console.error('[LiveRoomTerminator] Unknown termination code:', terminationCode);
        return;
    }

    const p2pCode = P2P_CODES[terminationCode];

    // --- 1. Broadcast to all room peers ---
    try {
        if (window.electron) {
            const stateStr = localStorage.getItem(LIVE_STUDY_STATE_KEY);
            if (stateStr) {
                const state = JSON.parse(stateStr);
                if (state.isActive && state.roomId) {
                    const myDeviceId = await window.electron.invoke('get-device-id');
                    const friendsList = await window.electron.invoke('friends:get');

                    if (friendsList?.length && myDeviceId) {
                        const leftRoomAtUtc = getTrueUtcEpoch();
                        const payload = {
                            code: p2pCode,
                            messageId: generateMessageId(),
                            roomId: state.roomId,
                            userId: state.userId,
                            deviceId: myDeviceId,
                            userName: state.userName,
                            leftRoomAtUtc,
                        };

                        for (const friend of friendsList) {
                            try {
                                const friendDeviceId = await window.electron.invoke('get-friend-device-id', friend.id);
                                if (friendDeviceId) {
                                    await window.electron.sendP2PData({
                                        target: friendDeviceId,
                                        data: payload,
                                        sender: myDeviceId
                                    });
                                }
                            } catch { /* per-friend failures are non-fatal */ }
                        }
                    }
                }
            }
        }
    } catch (e) {
        console.error('[LiveRoomTerminator] Error broadcasting termination:', e);
        // Non-fatal — still close the window
    }

    // --- 2. Delete local live study state entirely ---
    // "anyone who leaves the room would delete the room data from that device"
    try {
        localStorage.removeItem(LIVE_STUDY_STATE_KEY);
    } catch { /* ignore */ }

    // --- 3. Close the live study window ---
    try {
        if (window.electron) {
            await window.electron.invoke('force-close-live-study-window');
        } else {
            window.close();
        }
    } catch {
        window.close();
    }
}

