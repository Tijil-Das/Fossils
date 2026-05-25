import { startReceiver as _startReceiver, stopReceiver as _stopReceiver, onData as _onData, offData as _offData, isReceiving } from './receiver.js';
import { sendData as _sendData, isSenderReady } from './sender.js';

/**
 * Starts listening for incoming connections.
 * @param {string} deviceId 
 * @returns {object} The active Hyperswarm instance
 */
export const startReceiver = _startReceiver;

/**
 * Stops the receiver and cleanly destroys all active swarms.
 * @returns {void}
 */
export const stopReceiver = _stopReceiver;

/**
 * Registers a callback for incoming data.
 * @param {function} callback 
 * @returns {void}
 */
export const onData = _onData;

/**
 * Removes a specific listener from the callbacks array.
 * @param {function} callback 
 * @returns {void}
 */
export const offData = _offData;

/**
 * Connects to a remote peer and sends data.
 * @param {string} targetDeviceId 
 * @param {any} data 
 * @param {string} senderDeviceId 
 * @returns {Promise<void>}
 */
export const sendData = _sendData;

/**
 * Returns the current active state of both swarms.
 * @returns {{ receiving: boolean, senderReady: boolean }}
 */
export function getStatus() {
    return {
        receiving: isReceiving(),
        senderReady: isSenderReady()
    };
}
