# Data Exchange API

This module provides a simple, peer-to-peer data exchange mechanism using Hyperswarm.

## `startReceiver(deviceId)`
Starts listening for incoming connections on a topic derived from the `deviceId`.
- **Parameters:** `deviceId` (string) - The unique ID of the device.
- **Returns:** The active Hyperswarm instance.
- **Example:** `startReceiver('my-device-123');`

## `stopReceiver()`
Stops the receiver and destroys all active swarms (both receiver and sender) to cleanly free up resources on exit.
- **Parameters:** None.
- **Returns:** None.
- **Example:** `stopReceiver();`

## `onData(callback)`
Registers a callback to be fired whenever incoming data is received. This function supports multiple listeners.
- **Parameters:** `callback` (function) - The function to call with the received data payload. The callback receives an object containing `{ from, sentAt, data, receivedAt }`.
- **Returns:** None.
- **Example:** `onData(({ from, sentAt, data, receivedAt }) => console.log('Received from', from, ':', data));`

## `offData(callback)`
Removes a specific listener from the array of callbacks.
- **Parameters:** `callback` (function) - The function to remove.
- **Returns:** None.
- **Example:** `offData(myCallbackFunction);`

## `sendData(targetDeviceId, data, senderDeviceId)`
Connects to a remote peer and sends an enveloped data payload. Resolves on success, rejects on failure or timeout. Under the hood, this uses a lazy-initialized persistent swarm for optimal efficiency across multiple sends.
- **Parameters:** 
  - `targetDeviceId` (string) - The ID of the device to send data to.
  - `data` (object|string) - The data to send.
  - `senderDeviceId` (string) - The ID of the device sending the data.
- **Returns:** Promise.
- **Example:** `await sendData('remote-device-456', { hello: 'world' }, 'my-device-123');`

## `getStatus()`
Returns a plain object describing the current active state of both the receiving and sending swarms.
- **Parameters:** None.
- **Returns:** Object - `{ receiving: boolean, senderReady: boolean }`
- **Example:** `console.log(getStatus()); // { receiving: true, senderReady: false }`

## Error Handling

- `"sendData: missing targetDeviceId or senderDeviceId"`: Thrown immediately when `sendData` is called without required IDs.
- `"Peer not found or unreachable"`: The 10-second timeout expired before a successful peer connection could be established.
- `"Connection closed before data was sent"`: The network socket disconnected or threw an error after connection but before the data write could cleanly finish.
- `"[DataExchange] Received malformed or empty data"`: A warning logged by the receiver if the incoming data stream buffer is entirely empty or fails JSON parsing.
- `"[DataExchange] Failed to start receiver: <error>"`: A fallback error logged by the main initialization process if the receiver throws synchronously.
