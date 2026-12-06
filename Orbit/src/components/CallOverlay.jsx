import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Phone, PhoneOff, Mic, MicOff, Video, VideoOff, X, MessageSquare, Send, Circle, Square, Save, MonitorUp, MonitorX } from 'lucide-react';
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

    // Chat states
    const [chatMessages, setChatMessages] = useState([]);
    const [chatInput, setChatInput] = useState('');
    const messagesEndRef = useRef(null);

    const localVideoRef = useRef(null);
    const remoteVideoRef = useRef(null);

    // Subscribe to callManager state
    useEffect(() => {
        const unsub = callManager.onStateChange((state) => {
            setCallState(state);
            setIsMuted(callManager.isMuted);
            setIsCameraOff(callManager.isCameraOff);
            if (state.phase === 'idle') setChatMessages([]); // clear on end
        });
        const unsubChat = callManager.onChatMessage((msg) => {
            setChatMessages(prev => [...prev, { from: 'remote', text: msg, time: Date.now() }]);
            setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
        });
        return () => { unsub(); unsubChat(); };
    }, []);

    // Wire local stream to local video element.
    // Also depends on phase: the <video> only mounts when phase==='active' && isVideo.
    useEffect(() => {
        if (localVideoRef.current) {
            localVideoRef.current.srcObject = callState.isScreenSharing ? callState.screenStream : callState.localStream;
        }
    }, [callState.localStream, callState.screenStream, callState.isScreenSharing, callState.phase]);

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

    const toggleRecording = useCallback(() => {
        if (callState.isRecording) callManager.stopRecording();
        else callManager.startRecording();
    }, [callState.isRecording]);

    const toggleScreenShare = useCallback(() => {
        if (callState.isScreenSharing) callManager.stopScreenShare();
        else callManager.startScreenShare();
    }, [callState.isScreenSharing]);

    const handleHangup = useCallback(() => callManager.hangup(), []);
    const handleAccept = useCallback(() => callManager.acceptCall(), []);
    const handleReject = useCallback(() => callManager.rejectCall(), []);

    const handleSendChat = (e) => {
        e.preventDefault();
        if (!chatInput.trim()) return;
        callManager.sendChatMessage(chatInput.trim());
        setChatMessages(prev => [...prev, { from: 'local', text: chatInput.trim(), time: Date.now() }]);
        setChatInput('');
        setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
    };

    const handleExportChat = () => {
        if (chatMessages.length === 0) return;
        const textContent = chatMessages.map(msg => {
            const time = new Date(msg.time).toLocaleTimeString();
            const sender = msg.from === 'local' ? 'Me' : (callState.remoteUserName || 'Remote');
            return `[${time}] ${sender}: ${msg.text}`;
        }).join('\n');
        
        const blob = new Blob([textContent], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        document.body.appendChild(a);
        a.style = 'display: none';
        a.href = url;
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        a.download = `chat-${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}.txt`;
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
    };

    if (callState.phase === 'idle') return null;

    const isVideo = callState.callType === 'video';
    const isChat = callState.callType === 'chat';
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
                            {callState.isScreenSharing && (
                                <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center backdrop-blur-sm z-10 text-center px-1">
                                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse mb-1" />
                                    <span className="text-[9px] text-white font-bold uppercase tracking-wider leading-tight">Sharing<br/>Screen</span>
                                </div>
                            )}
                        </div>

                        {/* Quality Selector */}
                        <div className="absolute top-4 left-4 z-10">
                            <select
                                className="bg-black/60 text-white/80 text-[10px] uppercase font-bold px-3 py-1.5 rounded-lg border border-white/10 outline-none backdrop-blur-md cursor-pointer"
                                onChange={(e) => callManager.setVideoQuality(e.target.value)}
                                defaultValue="medium"
                            >
                                <option value="low">Low (360p)</option>
                                <option value="medium">Med (480p)</option>
                                <option value="high">High (720p)</option>
                            </select>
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
                            <ControlBtn onClick={toggleScreenShare} active={callState.isScreenSharing}
                                icon={callState.isScreenSharing ? <MonitorX size={18} /> : <MonitorUp size={18} />}
                                label={callState.isScreenSharing ? 'Stop Share' : 'Share Screen'} />
                            <ControlBtn onClick={toggleRecording} danger={callState.isRecording}
                                icon={callState.isRecording ? <Square size={18} className="fill-current" /> : <Circle size={18} className="text-red-500 fill-current" />}
                                label={callState.isRecording ? 'Stop Rec' : 'Record'} 
                                isPulsing={callState.isRecording} />
                            <ControlBtn onClick={handleHangup} danger
                                icon={<PhoneOff size={18} />} label="End" />
                        </div>
                    </div>
                )}

                {/* ── AUDIO CALL: active ── */}
                {!isVideo && !isChat && callState.phase === 'active' && (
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
                            <ControlBtn onClick={toggleRecording} danger={callState.isRecording}
                                icon={callState.isRecording ? <Square size={18} className="fill-current" /> : <Circle size={18} className="text-red-500 fill-current" />}
                                label={callState.isRecording ? 'Stop Rec' : 'Record'} 
                                isPulsing={callState.isRecording} />
                            <ControlBtn onClick={handleHangup} danger
                                icon={<PhoneOff size={18} />} label="End" />
                        </div>
                    </div>
                )}

                {/* ── CHAT CALL: active ── */}
                {isChat && callState.phase === 'active' && (
                    <div className="flex flex-col h-[450px]">
                        <div className="flex items-center justify-between p-4 border-b border-white/10 bg-black/20">
                            <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-full overflow-hidden border border-white/10"
                                     dangerouslySetInnerHTML={{ __html: generateAvatarSVG(name, 40) }} />
                                <div>
                                    <h3 className="text-white font-semibold text-sm">{name}</h3>
                                    <p className="text-emerald-400 text-[10px] font-medium flex items-center gap-1">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Connected
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                <button onClick={handleExportChat} className="p-2 bg-blue-500/20 hover:bg-blue-500/30 text-blue-400 rounded-lg transition-colors flex items-center gap-2 text-xs font-semibold px-3" title="Export Chat">
                                    <Save size={16} /> Export
                                </button>
                                <button onClick={handleHangup} className="p-2 bg-red-500/20 hover:bg-red-500/30 text-red-400 rounded-lg transition-colors" title="End Chat">
                                    <PhoneOff size={16} />
                                </button>
                            </div>
                        </div>
                        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
                            {chatMessages.length === 0 && (
                                <div className="text-center text-white/30 text-xs my-auto">
                                    Start chatting with {name}
                                </div>
                            )}
                            {chatMessages.map((msg, i) => (
                                <div key={i} className={`max-w-[80%] rounded-xl px-4 py-2 text-sm shadow-md ${
                                    msg.from === 'local' 
                                        ? 'bg-indigo-600 text-white self-end rounded-br-sm' 
                                        : 'bg-zinc-800 border border-white/5 text-white self-start rounded-bl-sm'
                                }`}>
                                    {msg.text}
                                </div>
                            ))}
                            <div ref={messagesEndRef} />
                        </div>
                        <form onSubmit={handleSendChat} className="p-3 border-t border-white/10 bg-black/20 flex gap-2">
                            <input 
                                type="text"
                                value={chatInput}
                                onChange={e => setChatInput(e.target.value)}
                                placeholder="Message..."
                                className="flex-1 bg-black/30 border border-white/10 rounded-xl px-4 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                                autoFocus
                            />
                            <button type="submit" disabled={!chatInput.trim()}
                                className="p-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:hover:bg-indigo-600 text-white rounded-xl transition-colors shadow-lg shadow-indigo-500/20">
                                <Send size={16} />
                            </button>
                        </form>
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
                                {isVideo ? 'Video calling' : isChat ? 'Starting chat with' : 'Calling'}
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
                                Incoming {isVideo ? 'video' : isChat ? 'chat' : 'voice'} request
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
                                    {isVideo ? <Video size={22} /> : isChat ? <MessageSquare size={22} /> : <Phone size={22} />}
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

function ControlBtn({ onClick, icon, label, active, danger, isPulsing }) {
    return (
        <div className="flex flex-col items-center gap-1.5">
            <button
                onClick={onClick}
                className={`w-12 h-12 rounded-full flex items-center justify-center transition-all active:scale-90 relative
                    ${danger
                        ? 'bg-red-500 hover:bg-red-400 shadow-lg shadow-red-500/30 text-white'
                        : active
                            ? 'bg-white/20 hover:bg-white/30 text-white'
                            : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
            >
                {isPulsing && (
                    <div className="absolute inset-0 rounded-full border-2 border-red-500 animate-ping opacity-75" />
                )}
                <span className="relative z-10">{icon}</span>
            </button>
            <span className="text-[10px] text-white/40">{label}</span>
        </div>
    );
}

export default CallOverlay;
