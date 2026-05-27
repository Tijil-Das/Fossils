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
    "userId": "uuid-string-of-sender"
  }
  ```
- **Expected Action**: The receiver checks if they are currently in the same `roomId`. If yes, they show a notification to the user that `<Sender's DP> <userName> Joined the Study Room`.
