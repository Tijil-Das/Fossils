/**
 * callManager.js — Singleton WebRTC call state machine for Orbit.
 *
 * Responsibilities:
 *  - Obtain local media stream (getUserMedia) once per call
 *  - Create / destroy SimplePeer instances
 *  - Bridge SimplePeer signals ↔ Hyperswarm persistent socket (window.orbitCall)
 *  - Expose a simple onStateChange() subscription for the React UI
 *
 * Call codes (from values.js):
 *   2000 = CALL_INVITE   (initiator → receiver: start call)
 *   2001 = CALL_SIGNAL   (SDP / ICE relay, both directions)
 *   2002 = CALL_REJECTED (receiver → initiator)
 *   2003 = CALL_ENDED    (either side)
 *   2004 = CALL_ACCEPTED (receiver → initiator, before signal exchange)
 */

import SimplePeer from 'simple-peer';
import {
  P2P_CALL_OFFER,
  P2P_WEBRTC_SIGNAL,
  P2P_CALL_REJECT,
  P2P_CALL_HANGUP,
  P2P_CALL_ANSWER,
  P2P_CALL_CHAT_MESSAGE,
} from '../utils/values.js';
import { generateMessageId } from '../data_exchange/messageId.js';

// ── Internal state ─────────────────────────────────────────────────────────

let _state = {
  phase: 'idle',          // 'idle' | 'calling' | 'incoming' | 'active'
  callId: null,
  callType: 'audio',      // 'audio' | 'video'
  remoteDeviceId: null,
  remoteUserId: null,
  remoteUserName: null,
  localStream: null,
  remoteStream: null,
  peer: null,
  myDeviceId: null,
  isRecording: false,
  isScreenSharing: false,
  screenStream: null,
};

const _listeners = new Set();
const _chatListeners = new Set();
let _signalCleanup = null; // unsubscribe from window.orbitCall.onSignal
let _turnConfig = null;    // cached ICE server config from Credentials.env

let _mediaRecorder = null;
let _recordedChunks = [];
let _audioContext = null;

// ── ICE server config (loaded from Credentials.env once per session) ────────

async function _getIceServers() {
  if (_turnConfig) return _turnConfig;
  try {
    const cfg = await window.orbitCall.getTurnConfig();
    _turnConfig = [];
    if (cfg.stunUrl)    _turnConfig.push({ urls: cfg.stunUrl });
    if (cfg.turnUrlUdp) _turnConfig.push({ urls: cfg.turnUrlUdp, username: cfg.username, credential: cfg.credential });
    if (cfg.turnUrlTcp) _turnConfig.push({ urls: cfg.turnUrlTcp, username: cfg.username, credential: cfg.credential });
  } catch (e) {
    console.warn('[Call] Failed to load TURN config, using fallback STUN:', e);
    _turnConfig = [{ urls: 'stun:stun.relay.metered.ca:80' }];
  }
  return _turnConfig;
}

// ── Notify subscribers ─────────────────────────────────────────────────────

function _notify() {
  const snapshot = { ..._state };
  for (const cb of _listeners) {
    try { cb(snapshot); } catch (_) {}
  }
}

function _setState(patch) {
  _state = { ..._state, ...patch };
  _notify();
}

// ── Local media ────────────────────────────────────────────────────────────

async function _getLocalStream(callType) {
  if (callType === 'chat') return null;
  const constraints = callType === 'video'
    ? { audio: true, video: { width: 854, height: 480 } }
    : { audio: true, video: false };
  return navigator.mediaDevices.getUserMedia(constraints);
}

// ── Peer lifecycle ─────────────────────────────────────────────────────────

async function _createPeer(initiator, localStream) {
  const iceServers = await _getIceServers();
  const opts = {
    initiator,
    trickle: true,
    config: { iceServers }
  };
  if (localStream) opts.stream = localStream;
  const peer = new SimplePeer(opts);

  peer.on('signal', (signalData) => {
    // Forward WebRTC signal to remote over persistent Hyperswarm socket
    window.orbitCall.sendSignal({
      target: _state.remoteDeviceId,
      data: {
        code: P2P_WEBRTC_SIGNAL,
        callId: _state.callId,
        signal: signalData,
      },
      sender: _state.myDeviceId,
    }).catch(e => console.warn('[Call] Failed to send WebRTC signal:', e));
  });

  peer.on('stream', (remoteStream) => {
    _setState({ remoteStream, phase: 'active' });
  });

  peer.on('error', (err) => {
    console.error('[Call] SimplePeer error:', err);
    _cleanup();
  });

  peer.on('close', () => {
    if (_state.phase !== 'idle') _cleanup();
  });

  return peer;
}

// ── Signal dispatcher ──────────────────────────────────────────────────────

function _handleIncomingSignal(envelope) {
  if (!envelope?.data) return;
  const msg = envelope.data;

  // Messages from a different call session are ignored
  if (msg.callId && _state.callId && msg.callId !== _state.callId) return;

  if (msg.code === P2P_CALL_OFFER && _state.phase === 'idle') {
    // Incoming call invite
    _setState({
      phase: 'incoming',
      callId: msg.callId,
      callType: msg.callType || 'audio',
      remoteDeviceId: envelope.from,
      remoteUserId: msg.callerUserId || null,
      remoteUserName: msg.callerName || 'Unknown',
    });
    return;
  }

  if (msg.code === P2P_CALL_ANSWER && _state.phase === 'calling') {
    // Callee accepted — we (initiator) now create the peer
    _createPeer(true, _state.localStream).then(peer => {
      _setState({ peer, phase: 'active' });
    }).catch(e => console.error('[Call] Failed to create initiator peer:', e));
    return;
  }

  if (msg.code === P2P_WEBRTC_SIGNAL && _state.peer) {
    // Forward SDP / ICE to SimplePeer
    try { _state.peer.signal(msg.signal); } catch (e) {
      console.warn('[Call] peer.signal error:', e);
    }
    return;
  }

  if (msg.code === P2P_CALL_REJECT && _state.phase === 'calling') {
    console.log('[Call] Call rejected by remote.');
    _cleanup();
    return;
  }

  if (msg.code === P2P_CALL_HANGUP) {
    console.log('[Call] Remote ended call.');
    _cleanup();
    return;
  }

  if (msg.code === P2P_CALL_CHAT_MESSAGE && _state.phase === 'active' && _state.callType === 'chat') {
    for (const cb of _chatListeners) {
      try { cb(msg.message); } catch (_) {}
    }
    return;
  }
}

// ── Cleanup ────────────────────────────────────────────────────────────────

function _cleanup() {
  if (_state.isScreenSharing) {
    try { callManager.stopScreenShare(); } catch (_) {}
  }
  if (_state.isRecording && _mediaRecorder) {
    try {
      _mediaRecorder.stop();
      if (_audioContext) _audioContext.close().catch(() => {});
    } catch (_) {}
    _mediaRecorder = null;
    _audioContext = null;
  }
  if (_state.peer) {
    try { _state.peer.destroy(); } catch (_) {}
  }
  if (_state.localStream) {
    _state.localStream.getTracks().forEach(t => t.stop());
  }
  // NOTE: Do NOT remove _signalCleanup here.
  // The global signal listener must stay alive so that subsequent
  // incoming calls are received even after a call ends.
  if (_state.remoteDeviceId) {
    window.orbitCall?.hangup(_state.remoteDeviceId).catch(() => {});
  }
  _state = {
    phase: 'idle', callId: null, callType: 'audio',
    remoteDeviceId: null, remoteUserId: null, remoteUserName: null,
    localStream: null, remoteStream: null, peer: null,
    myDeviceId: _state.myDeviceId,
    isRecording: false,
    isScreenSharing: false,
    screenStream: null,
  };
  _notify();
}

// ── Subscribe to incoming signals on init ──────────────────────────────────

function _ensureSignalListener() {
  if (_signalCleanup) return;
  if (!window.orbitCall) return;
  _signalCleanup = window.orbitCall.onSignal(_handleIncomingSignal);
}

// ── Public API ─────────────────────────────────────────────────────────────

const callManager = {

  /** Subscribe to state changes. Returns an unsubscribe function. */
  onStateChange(cb) {
    _listeners.add(cb);
    // Immediately send current state
    try { cb({ ..._state }); } catch (_) {}
    return () => _listeners.delete(cb);
  },

  /** Kick off an outgoing call to a friend. */
  async initiateCall(targetDeviceId, targetUserId, targetUserName, callType = 'audio') {
    if (_state.phase !== 'idle') {
      console.warn('[Call] Already in a call, ignoring initiateCall.');
      return;
    }

    _ensureSignalListener();

    const myDeviceId = await window.electron.invoke('get-device-id');
    const callId = generateMessageId();
    let localStream;

    try {
      localStream = await _getLocalStream(callType);
    } catch (e) {
      console.error('[Call] getUserMedia failed:', e);
      return;
    }

    _setState({
      phase: 'calling',
      callId,
      callType,
      remoteDeviceId: targetDeviceId,
      remoteUserId: targetUserId,
      remoteUserName: targetUserName,
      localStream,
      myDeviceId,
    });

    // Send CALL_INVITE (2000) via persistent socket
    try {
      // Read actual userId from session (not deviceId)
      let callerUserId = myDeviceId; // fallback
      try {
        const s = JSON.parse(localStorage.getItem('orbit_custom_session'));
        if (s?.user?.id) callerUserId = s.user.id;
      } catch (_) {}

      await window.orbitCall.sendSignal({
        target: targetDeviceId,
        data: {
          code: P2P_CALL_OFFER,
          callId,
          callType,
          callerUserId,
          callerName: (() => {
            try {
              const s = JSON.parse(localStorage.getItem('orbit_custom_session'));
              return s?.user?.user_metadata?.full_name || s?.user?.email?.split('@')[0] || 'Orbit User';
            } catch (_) { return 'Orbit User'; }
          })(),
        },
        sender: myDeviceId,
      });
    } catch (e) {
      console.error('[Call] Failed to send CALL_INVITE:', e);
      _cleanup();
    }
  },

  /** Accept an incoming call. */
  async acceptCall() {
    if (_state.phase !== 'incoming') return;

    _ensureSignalListener();

    let localStream;
    try {
      localStream = await _getLocalStream(_state.callType);
    } catch (e) {
      console.error('[Call] getUserMedia failed on accept:', e);
      return;
    }

    const myDeviceId = _state.myDeviceId || await window.electron.invoke('get-device-id');

    // Send CALL_ACCEPTED (2004) — triggers the initiator to create its peer
    await window.orbitCall.sendSignal({
      target: _state.remoteDeviceId,
      data: { code: P2P_CALL_ANSWER, callId: _state.callId },
      sender: myDeviceId,
    }).catch(e => console.warn('[Call] Failed to send CALL_ACCEPTED:', e));

    // Create our peer (non-initiator)
    const peer = await _createPeer(false, localStream);

    _setState({ localStream, peer, myDeviceId, phase: 'active' });
  },

  /** Reject an incoming call. */
  async rejectCall() {
    if (_state.phase !== 'incoming') return;
    const myDeviceId = _state.myDeviceId || await window.electron.invoke('get-device-id');
    await window.orbitCall.sendSignal({
      target: _state.remoteDeviceId,
      data: { code: P2P_CALL_REJECT, callId: _state.callId },
      sender: myDeviceId,
    }).catch(() => {});
    _cleanup();
  },

  /** Hang up an active or outgoing call. */
  async hangup() {
    if (_state.phase === 'idle') return;
    const myDeviceId = _state.myDeviceId || await window.electron.invoke('get-device-id');
    if (_state.remoteDeviceId) {
      // Await signal delivery so the HANGUP message reaches the peer
      // before we close the persistent socket in _cleanup().
      await window.orbitCall.sendSignal({
        target: _state.remoteDeviceId,
        data: { code: P2P_CALL_HANGUP, callId: _state.callId },
        sender: myDeviceId,
      }).catch(() => {});
    }
    _cleanup();
  },

  /** Toggle microphone mute. */
  toggleMute() {
    if (!_state.localStream) return;
    _state.localStream.getAudioTracks().forEach(t => { t.enabled = !t.enabled; });
    _notify();
  },

  /** Toggle camera on/off (video calls only). */
  toggleCamera() {
    if (!_state.localStream) return;
    _state.localStream.getVideoTracks().forEach(t => { t.enabled = !t.enabled; });
    _notify();
  },

  /** Whether local audio is muted. */
  get isMuted() {
    return !_state.localStream?.getAudioTracks()?.[0]?.enabled;
  },

  /** Whether local camera is off. */
  get isCameraOff() {
    return !_state.localStream?.getVideoTracks()?.[0]?.enabled;
  },

  /** Send a text message over the P2P channel (chat mode only). */
  async sendChatMessage(text) {
    if (_state.phase !== 'active' || _state.callType !== 'chat') return;
    const myDeviceId = _state.myDeviceId || await window.electron.invoke('get-device-id');
    await window.orbitCall.sendSignal({
      target: _state.remoteDeviceId,
      data: { code: P2P_CALL_CHAT_MESSAGE, callId: _state.callId, message: text },
      sender: myDeviceId,
    }).catch(e => console.warn('[Call] Failed to send chat message:', e));
  },

  /** Subscribe to incoming chat messages. */
  onChatMessage(cb) {
    _chatListeners.add(cb);
    return () => _chatListeners.delete(cb);
  },

  /** Apply new video constraints live (low, medium, high). */
  async setVideoQuality(quality) {
    if (!_state.localStream || _state.callType !== 'video') return;
    const track = _state.localStream.getVideoTracks()[0];
    if (!track) return;

    let constraints = { width: 854, height: 480 }; // medium
    if (quality === 'low') constraints = { width: 640, height: 360 };
    if (quality === 'high') constraints = { width: 1280, height: 720 };

    try {
      await track.applyConstraints(constraints);
    } catch (e) {
      console.error('[Call] Failed to apply video quality constraints:', e);
    }
  },

  /** Start recording the active call (video + mixed audio) */
  startRecording() {
    if (_state.phase !== 'active' || _state.callType === 'chat' || _state.isRecording) return;

    _recordedChunks = [];
    _audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const destNode = _audioContext.createMediaStreamDestination();

    // Mix Local Audio
    if (_state.localStream && _state.localStream.getAudioTracks().length > 0) {
      const localSource = _audioContext.createMediaStreamSource(new MediaStream([_state.localStream.getAudioTracks()[0]]));
      localSource.connect(destNode);
    }

    // Mix Remote Audio
    if (_state.remoteStream && _state.remoteStream.getAudioTracks().length > 0) {
      const remoteSource = _audioContext.createMediaStreamSource(new MediaStream([_state.remoteStream.getAudioTracks()[0]]));
      remoteSource.connect(destNode);
    }

    let finalStream;
    // For video, combine mixed audio with remote video track
    if (_state.callType === 'video' && _state.remoteStream && _state.remoteStream.getVideoTracks().length > 0) {
      const videoTrack = _state.remoteStream.getVideoTracks()[0];
      finalStream = new MediaStream([videoTrack, ...destNode.stream.getAudioTracks()]);
    } else {
      finalStream = destNode.stream;
    }

    try {
      _mediaRecorder = new MediaRecorder(finalStream, { mimeType: 'video/webm' });
    } catch (e) {
      console.warn('[Call] video/webm not supported by MediaRecorder, falling back to default', e);
      _mediaRecorder = new MediaRecorder(finalStream);
    }

    _mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) _recordedChunks.push(e.data);
    };

    _mediaRecorder.onstop = () => {
      const blob = new Blob(_recordedChunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      document.body.appendChild(a);
      a.style = 'display: none';
      a.href = url;
      const now = new Date();
      const pad = n => String(n).padStart(2, '0');
      const filename = `call-recording-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}-${pad(now.getMinutes())}.webm`;
      a.download = filename;
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      
      _recordedChunks = [];
    };

    _mediaRecorder.start(1000); // 1-second chunks
    _setState({ isRecording: true });
  },

  /** Stop an active recording */
  stopRecording() {
    if (!_state.isRecording || !_mediaRecorder) return;
    _mediaRecorder.stop();
    if (_audioContext) {
      _audioContext.close().catch(() => {});
      _audioContext = null;
    }
    _mediaRecorder = null;
    _setState({ isRecording: false });
  },

  /** Start screen sharing dynamically in a video call. */
  async startScreenShare() {
    if (_state.phase !== 'active' || _state.callType !== 'video' || _state.isScreenSharing) return;

    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const newVideoTrack = screenStream.getVideoTracks()[0];
      const oldVideoTrack = _state.localStream.getVideoTracks()[0];

      if (_state.peer && oldVideoTrack) {
        _state.peer.replaceTrack(oldVideoTrack, newVideoTrack, _state.localStream);
      }

      newVideoTrack.onended = () => {
        callManager.stopScreenShare();
      };

      _setState({ isScreenSharing: true, screenStream });
    } catch (e) {
      console.warn('[Call] Failed to start screen share:', e);
    }
  },

  /** Stop screen sharing and revert to webcam. */
  stopScreenShare() {
    if (!_state.isScreenSharing || !_state.screenStream) return;

    const screenVideoTrack = _state.screenStream.getVideoTracks()[0];
    const originalVideoTrack = _state.localStream.getVideoTracks()[0];

    if (_state.peer && screenVideoTrack && originalVideoTrack) {
      _state.peer.replaceTrack(screenVideoTrack, originalVideoTrack, _state.localStream);
    }

    _state.screenStream.getTracks().forEach(t => t.stop());
    _setState({ isScreenSharing: false, screenStream: null });
  },

  /** Current call state snapshot. */
  get state() {
    return { ..._state };
  },

  /** Initialize signal listener at app startup so incoming calls work. */
  init(myDeviceId) {
    _state.myDeviceId = myDeviceId;
    _ensureSignalListener();
  },
};

export default callManager;
