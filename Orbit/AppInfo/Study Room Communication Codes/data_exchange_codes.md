# Data Exchange Protocol Codes

This document defines the payload codes used over the Hyperswarm `data_exchange` module.

## Live Study Room Protocol

When a user wants to enter an existing Live Study Room, they send a probe to their friends to discover active rooms.

### `1290`: PROBE (Are you in a live study room?)
- **Sender**: A user scanning for active rooms.
- **Payload Structure**: `{ code: 1290, messageId: "unique_string" }`
- **Expected Action**: The receiver checks their local storage (`orbit_live_study_state`). If they are in a room, they reply with `1291` including the `messageId`. If not, they reply with `1292` including the `messageId`.

### `1291`: YES (I am in a live study room)
- **Sender**: A user responding to a `1290` probe, indicating they ARE in a room.
- **Payload Structure**: 
  ```json
  {
    "code": 1291,
    "messageId": "unique_string",
    "roomId": "23_char_random_string",
    "roomName": "Firstname's Study Session",
    "userName": "Firstname"
  }
  ```

### `1292`: NO (I am NOT in a live study room)
- **Sender**: A user responding to a `1290` probe, indicating they are NOT in a room.
- **Payload Structure**: `{ code: 1292, messageId: "unique_string" }`

### `1293`: JOIN_ROOM (I have joined the study room)
- **Sender**: A user who has just joined a Live Study Room.
- **Payload Structure**:
  ```json
  {
    "code": 1293,
    "messageId": "unique_string",
    "roomId": "23_char_random_string",
    "roomName": "Firstname's Study Session",
    "userName": "Firstname",
    "userId": "uuid-string-of-sender",
    "deviceId": "device-id-of-sender",
    "goal": "Finish Chapter 5",
    "studyTillUtc": 1748700000000
  }
  ```
- **Expected Action**: The receiver checks if they are currently in the same `roomId`. If yes, they show a notification to the user and add the sender to the member roster.

---

### `1294`: MEMBER_PING (Who is currently in the room?)
- **Sender**: A room member, broadcast every 3 minutes to friends.
- **Payload Structure**: `{ code: 1294, messageId: "unique_string", roomId: "23_char_string" }`
- **Expected Action**: Each friend checks if they are in the same `roomId`. If yes, they reply with `1295 MEMBER_PONG`.

### `1295`: MEMBER_PONG (I am present in the room)
- **Sender**: A user responding to a `1294` ping, confirming they are in the room.
- **Payload Structure**:
  ```json
  {
    "code": 1295,
    "messageId": "unique_string",
    "roomId": "23_char_string",
    "userId": "uuid",
    "deviceId": "device-id",
    "userName": "Firstname",
    "goal": "Finish Chapter 5",
    "studyTillUtc": 1748700000000,
    "memberIds": ["uuid-1", "uuid-2"]
  }
  ```
- **Note**: `memberIds` is this peer’s gossip view of who they believe is currently in the room. Used by the conflict resolution engine for majority-consensus presence checks.

### `1296`: MEMBER_LEAVE (I am leaving the room)
- **Sender**: A user who has closed their Live Study Room window.
- **Payload Structure**: `{ code: 1296, roomId: "23_char_string", userId: "uuid" }`
- **Expected Action**: All friends in the same room remove this user from their member roster and show a “left the Room” toast.

### `1297`: MEMBER_UPDATE (I changed my goal or study-till time)
- **Sender**: A user who edited their own goal or expected-study-till while already in a room.
- **Payload Structure**:
  ```json
  {
    "code": 1297,
    "messageId": "unique_string",
    "roomId": "23_char_string",
    "userId": "uuid",
    "deviceId": "device-id",
    "userName": "Firstname",
    "goal": "New Goal Text",
    "studyTillUtc": 1748710000000
  }
  ```
- **Expected Action**: All friends in the same room update the sender’s member card with the new goal/time. The `studyTillUtc` is a TRUE UTC epoch (drift-corrected by the sender). Each viewer’s JS Date API renders it in their own local timezone automatically.

---

## Conflict Resolution (Pure P2P)

Since there is no central database, room state consistency is maintained by a gossip-based conflict resolver that runs every 3 minutes during the PING/PONG cycle:

1. **Self-sovereignty**: Each member is the only authority on their own data. Their direct PONG is canonical for their goal/studyTillUtc.
2. **Presence consensus via `memberIds`**: Each PONG includes the responder’s view of who is in the room. If a member doesn’t directly pong AND no other peers report them in their `memberIds`, they are removed.
3. **Grace period**: Members get a 2-cycle (6 min) grace period before removal, unless 0 peers vouch for them.
4. **Phantom discovery**: If a peer pongs but isn’t in our local list, they are auto-added.
5. **Post-resolution**: Removed members trigger a “left the Room” toast with their DP. localStorage `memberIds` is synced so future PONG responses reflect the resolved state.
