import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Phone, PhoneOff, Mic, MicOff, Video, VideoOff, X } from 'lucide-react';
import callManager from '../call/callManager';
import { generateAvatarSVG } from '../utils/avatarUtils';

/**
 * CallOverlay — Floating call UI.
 *
 * Phases:
 *  'calling'  → outgoing ringing + Cancel
 *  'incoming' → incoming ring + Accept + Reject
 *  'active'   → video/audio call in progress + Mute + CamOff + Hangup
 *  'idle'     → renders nothing
 */
const CallOverlay = () => {
    const [callState, setCallState] = useState(callManager.state);
    const [isMuted, setIsMuted] = useState(false);
    const [isCameraOff, setIsCameraOff] = useState(false);

    const localVideoRef = useRef(null);
    const remoteVideoRef = useRef(null);

    // Subscribe to callManager state
    useEffect(() => {
        const unsub = callManager.onStateChange((state) => {
            setCallState(state);
            setIsMuted(callManager.isMuted);
            setIsCameraOff(callManager.isCameraOff);
        });
        return unsub;
    }, []);

    // Wire local stream to local video element.
    // Also depends on phase: the <video> only mounts when phase==='active' && isVideo.
    useEffect(() => {
        if (localVideoRef.current && callState.localStream) {
            localVideoRef.current.srcObject = callState.localStream;
        }
    }, [callState.localStream, callState.phase]);

    // Wire remote stream to remote video/audio element.
    // Also depends on phase: the element only mounts when phase==='active'.
    useEffect(() => {
        if (remoteVideoRef.current && callState.remoteStream) {
            remoteVideoRef.current.srcObject = callState.remoteStream;
        }
    }, [callState.remoteStream, callState.phase]);

    const handleMute = useCallback(() => {
        callManager.toggleMute();
        setIsMuted(callManager.isMuted);
    }, []);

    const handleCamera = useCallback(() => {
        callManager.toggleCamera();
        setIsCameraOff(callManager.isCameraOff);
    }, []);

    const handleHangup = useCallback(() => callManager.hangup(), []);
    const handleAccept = useCallback(() => callManager.acceptCall(), []);
    const handleReject = useCallback(() => callManager.rejectCall(), []);

    if (callState.phase === 'idle') return null;

    const isVideo = callState.callType === 'video';
    const name = callState.remoteUserName || 'Unknown';

    return (
        <div
            className="fixed inset-0 z-[500] flex items-center justify-center bg-black/70 backdrop-blur-md"
            style={{ animation: 'fadeIn 0.2s ease' }}
        >
            <div
                className="relative w-full max-w-md flex flex-col rounded-3xl overflow-hidden shadow-2xl"
                style={{
                    background: isVideo && callState.phase === 'active'
                        ? 'transparent'
                        : 'linear-gradient(135deg, #0f0f14 0%, #17172a 100%)',
                    border: '1px solid rgba(255,255,255,0.10)',
                    boxShadow: '0 0 80px rgba(99,102,241,0.25)',
                }}
            >
                {/* ── VIDEO CALL: active ── */}
                {isVideo && callState.phase === 'active' && (
                    <div className="relative w-full" style={{ aspectRatio: '16/9', background: '#000' }}>
                        {/* Remote video — fullscreen */}
                        <video
                            ref={remoteVideoRef}
                            autoPlay
                            playsInline
                            className="w-full h-full object-cover"
                        />

                        {/* Local video — PiP corner */}
                        <div className="absolute bottom-3 right-3 w-28 rounded-xl overflow-hidden border-2 border-white/20 shadow-lg"
                             style={{ aspectRatio: '4/3' }}>
                            <video
                                ref={localVideoRef}
                                autoPlay
                                playsInline
                                muted
                                className="w-full h-full object-cover"
                            />
                        </div>

                        {/* Controls overlay */}
                        <div className="absolute bottom-0 left-0 right-0 flex justify-center gap-4 pb-4 pt-8"
                             style={{ background: 'linear-gradient(transparent, rgba(0,0,0,0.6))' }}>
                            <ControlBtn onClick={handleMute} active={isMuted}
                                icon={isMuted ? <MicOff size={18} /> : <Mic size={18} />}
                                label={isMuted ? 'Unmute' : 'Mute'} />
                            <ControlBtn onClick={handleCamera} active={isCameraOff}
                                icon={isCameraOff ? <VideoOff size={18} /> : <Video size={18} />}
                                label={isCameraOff ? 'Camera On' : 'Camera Off'} />
                            <ControlBtn onClick={handleHangup} danger
                                icon={<PhoneOff size={18} />} label="End" />
                        </div>
                    </div>
                )}

                {/* ── AUDIO CALL: active ── */}
                {!isVideo && callState.phase === 'active' && (
                    <div className="flex flex-col items-center py-10 px-6 gap-6">
                        <audio ref={remoteVideoRef} autoPlay playsInline />
                        <div className="w-24 h-24 rounded-full overflow-hidden border-4 border-indigo-500/40 shadow-xl shadow-indigo-500/20"
                             dangerouslySetInnerHTML={{ __html: generateAvatarSVG(name, 96) }} />
                        <div className="text-center">
                            <p className="text-white text-xl font-bold">{name}</p>
                            <p className="text-white/40 text-sm mt-1">In call</p>
                        </div>
                        <div className="flex items-center gap-4 mt-2">
                            <ControlBtn onClick={handleMute} active={isMuted}
                                icon={isMuted ? <MicOff size={18} /> : <Mic size={18} />}
                                label={isMuted ? 'Unmute' : 'Mute'} />
                            <ControlBtn onClick={handleHangup} danger
                                icon={<PhoneOff size={18} />} label="End" />
                        </div>
                    </div>
                )}

                {/* ── OUTGOING / CALLING ── */}
                {callState.phase === 'calling' && (
                    <div className="flex flex-col items-center py-10 px-6 gap-6">
                        <div className="relative">
                            <div className="w-24 h-24 rounded-full overflow-hidden border-4 border-emerald-500/30 shadow-xl"
                                 dangerouslySetInnerHTML={{ __html: generateAvatarSVG(name, 96) }} />
                            {/* Pulse rings */}
                            <div className="absolute inset-0 rounded-full border-2 border-emerald-400/30 animate-ping" />
                            <div className="absolute -inset-3 rounded-full border border-emerald-400/15 animate-ping"
                                 style={{ animationDelay: '0.3s' }} />
                        </div>
                        <div className="text-center">
                            <p className="text-white/50 text-xs uppercase tracking-widest mb-1">
                                {isVideo ? 'Video calling' : 'Calling'}
                            </p>
                            <p className="text-white text-xl font-bold">{name}</p>
                            <p className="text-white/30 text-sm mt-1 animate-pulse">Ringing…</p>
                        </div>
                        <button
                            onClick={handleHangup}
                            className="w-14 h-14 rounded-full bg-red-500 hover:bg-red-400 flex items-center justify-center
                                       text-white shadow-lg shadow-red-500/40 transition-all active:scale-90"
                        >
                            <PhoneOff size={22} />
                        </button>
                    </div>
                )}

                {/* ── INCOMING CALL ── */}
                {callState.phase === 'incoming' && (
                    <div className="flex flex-col items-center py-10 px-6 gap-6">
                        <div className="relative">
                            <div className="w-24 h-24 rounded-full overflow-hidden border-4 border-indigo-500/40 shadow-xl"
                                 dangerouslySetInnerHTML={{ __html: generateAvatarSVG(name, 96) }} />
                            <div className="absolute inset-0 rounded-full border-2 border-indigo-400/30 animate-ping" />
                            <div className="absolute -inset-3 rounded-full border border-indigo-400/15 animate-ping"
                                 style={{ animationDelay: '0.4s' }} />
                        </div>
                        <div className="text-center">
                            <p className="text-white/50 text-xs uppercase tracking-widest mb-1">
                                Incoming {isVideo ? 'video' : 'voice'} call
                            </p>
                            <p className="text-white text-xl font-bold">{name}</p>
                        </div>
                        <div className="flex items-center gap-8">
                            {/* Reject */}
                            <div className="flex flex-col items-center gap-2">
                                <button
                                    onClick={handleReject}
                                    className="w-14 h-14 rounded-full bg-red-500 hover:bg-red-400 flex items-center justify-center
                                               text-white shadow-lg shadow-red-500/30 transition-all active:scale-90"
                                >
                                    <PhoneOff size={22} />
                                </button>
                                <span className="text-white/40 text-[10px]">Decline</span>
                            </div>
                            {/* Accept */}
                            <div className="flex flex-col items-center gap-2">
                                <button
                                    onClick={handleAccept}
                                    className="w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-400 flex items-center justify-center
                                               text-white shadow-lg shadow-emerald-500/30 transition-all active:scale-90"
                                >
                                    {isVideo ? <Video size={22} /> : <Phone size={22} />}
                                </button>
                                <span className="text-white/40 text-[10px]">Accept</span>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            <style>{`
                @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
            `}</style>
        </div>
    );
};

// ── Control button ─────────────────────────────────────────────────────────

function ControlBtn({ onClick, icon, label, active, danger }) {
    return (
        <div className="flex flex-col items-center gap-1.5">
            <button
                onClick={onClick}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-90
                    ${danger
                        ? 'bg-red-500 hover:bg-red-400 shadow-lg shadow-red-500/30'
                        : active
                            ? 'bg-white/20 hover:bg-white/30'
                            : 'bg-white/10 hover:bg-white/20'
                    } text-white`}
            >
                {icon}
            </button>
            <span className="text-[10px] text-white/40">{label}</span>
        </div>
    );
}

export default CallOverlay;
