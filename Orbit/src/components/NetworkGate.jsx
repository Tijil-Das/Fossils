import React, { useState, useEffect, useCallback } from 'react';
import { Loader2, Wifi, WifiOff, AlertTriangle, RefreshCw, ChevronRight, Settings,
         Network, Bluetooth, Smartphone, Usb, Cable } from 'lucide-react';

/**
 * NetworkGate
 * ──────────────────────────────────────────────────────────────────────────────
 * In-app offline gate. Handles ALL connection types:
 *   WiFi       – enable adapter + connect to saved profiles
 *   Ethernet   – enable adapter if disabled; otherwise "check cable" hint
 *   USB        – enable adapter (USB tethering from phone)
 *   Bluetooth  – enable adapter (Bluetooth PAN)
 *   Cellular   – enable adapter (mobile broadband dongle)
 *
 * Props:
 *   sessionId  string   'live-room' | 'resource-library'
 *   netState   string   'checking' | 'offline' | 'lost' | 'online'
 *
 * Renders null when netState === 'online'.
 */
export default function NetworkGate({ sessionId, netState }) {
    const [netInfo,      setNetInfo]      = useState(null);  // { adapters, savedWifiProfiles }
    const [loading,      setLoading]      = useState(false);
    const [actionState,  setActionState]  = useState('idle'); // 'idle'|'enabling'|'connecting'|'retrying'
    const [enablingName, setEnablingName] = useState(null);
    const [connectingTo, setConnectingTo] = useState(null);
    const [error,        setError]        = useState(null);

    const fetchNetworkInfo = useCallback(async () => {
        if (!window.networkMonitor?.networkStatus) return;
        setLoading(true);
        try {
            const info = await window.networkMonitor.networkStatus();
            setNetInfo(info);
        } catch {}
        setLoading(false);
    }, []);

    useEffect(() => {
        if (netState === 'offline' || netState === 'lost') {
            setError(null);
            fetchNetworkInfo();
        }
    }, [netState, fetchNetworkInfo]);

    // ── Actions ───────────────────────────────────────────────────────────────
    const handleEnable = async (adapterName) => {
        setEnablingName(adapterName);
        setActionState('enabling');
        setError(null);
        try {
            const result = await window.networkMonitor.adapterEnable(adapterName);
            if (result.ok) {
                await fetchNetworkInfo();  // refresh adapter states
                await handleRetry();       // re-probe
            } else {
                setError(result.error || 'Could not enable adapter. Try Network Settings.');
            }
        } catch (e) { setError(e.message); }
        setEnablingName(null);
        setActionState('idle');
    };

    const handleWifiConnect = async (profileName) => {
        setConnectingTo(profileName);
        setActionState('connecting');
        setError(null);
        try {
            const result = await window.networkMonitor.wifiConnect(profileName);
            if (result?.online) {
                await window.networkMonitor.retry(sessionId);
            } else {
                setError(`Couldn't connect to "${profileName}". Try again or open Network Settings.`);
            }
        } catch (e) { setError(e.message); }
        setConnectingTo(null);
        setActionState('idle');
    };

    const handleRetry = async () => {
        setActionState('retrying');
        setError(null);
        try { await window.networkMonitor?.retry(sessionId); } catch {}
        setActionState('idle');
    };

    if (netState === 'online') return null;

    // ── Derive what to show ───────────────────────────────────────────────────
    const adapters        = netInfo?.adapters        || [];
    const wifiProfiles    = netInfo?.savedWifiProfiles || [];
    const disabledAdapters   = adapters.filter(a => a.status === 'Disabled');
    const disconnectedAdapters = adapters.filter(a => a.status === 'Disconnected');
    const connectedAdapters  = adapters.filter(a => a.status === 'Up');
    const wifiAdapter        = adapters.find(a => a.type === 'wifi' && a.status === 'Disconnected');
    const allDisconnected    = adapters.length > 0 && connectedAdapters.length === 0;
    const connectedNoInternet = connectedAdapters.length > 0; // probe failed but adapter is Up

    return (
        <div className="flex flex-col items-center gap-5 w-full max-w-[290px]">

            {/* ── Header ─────────────────────────────────────────────────── */}
            <div className="flex flex-col items-center gap-1.5 text-center">
                {netState === 'checking' ? (
                    <Loader2 size={26} className="animate-spin text-white/30 mb-1" />
                ) : (
                    <WifiOff size={26} className="text-white/30 mb-1" />
                )}
                <p className="text-white font-semibold text-sm tracking-wide">
                    {netState === 'checking' ? 'Checking connection…'
                   : netState === 'lost'     ? 'Connection Lost'
                   :                           'No Internet Connection'}
                </p>
                {netState !== 'checking' && (
                    <p className="text-white/35 text-[11px] leading-relaxed">
                        {netState === 'lost' ? 'Internet dropped mid-session.'
                                             : 'Internet is required to continue.'}
                    </p>
                )}
            </div>

            {/* ── Per-adapter actions (offline / lost) ───────────────────── */}
            {netState !== 'checking' && (
                loading ? (
                    <Loader2 size={13} className="animate-spin text-white/25" />
                ) : (
                    <div className="w-full flex flex-col gap-2">

                        {/* Connected but no internet (captive portal / ISP issue) */}
                        {connectedNoInternet && (
                            <Notice icon={<AlertTriangle size={11} className="text-yellow-400/70 flex-shrink-0 mt-0.5" />}
                                    color="yellow">
                                Connected to a network but internet is unreachable.
                                Check router or try a different network.
                            </Notice>
                        )}

                        {/* Disabled adapters → Enable button for each */}
                        {disabledAdapters.map(a => (
                            <AdapterRow
                                key={a.name}
                                adapter={a}
                                action={
                                    <button
                                        onClick={() => handleEnable(a.name)}
                                        disabled={actionState !== 'idle'}
                                        className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-black text-[11px] font-bold hover:bg-zinc-100 active:scale-95 transition-all disabled:opacity-50"
                                    >
                                        {enablingName === a.name
                                            ? <><Loader2 size={10} className="animate-spin" /> Enabling…</>
                                            : 'Enable'}
                                    </button>
                                }
                            />
                        ))}

                        {/* Disconnected Ethernet / USB / Bluetooth / Cellular → hint + enable if disabled */}
                        {disconnectedAdapters
                            .filter(a => a.type !== 'wifi') // WiFi handled below
                            .map(a => (
                                <AdapterRow
                                    key={a.name}
                                    adapter={a}
                                    hint={adapterHint(a.type)}
                                />
                            ))
                        }

                        {/* Disconnected WiFi → saved profiles */}
                        {wifiAdapter && wifiProfiles.length > 0 && (
                            <div className="w-full flex flex-col gap-1.5">
                                <p className="text-white/30 text-[9px] uppercase tracking-widest text-center pt-1">
                                    Saved Networks
                                </p>
                                <div className="flex flex-col gap-1 max-h-44 overflow-y-auto" style={{ scrollbarWidth: 'none' }}>
                                    {wifiProfiles.map(profile => (
                                        <button
                                            key={profile}
                                            id={`net-gate-wifi-${profile.replace(/\s+/g, '-')}`}
                                            onClick={() => handleWifiConnect(profile)}
                                            disabled={actionState !== 'idle'}
                                            className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-white/8 border border-white/10 hover:bg-white/12 hover:border-white/18 transition-all disabled:opacity-40 text-left"
                                        >
                                            <div className="flex items-center gap-2 min-w-0">
                                                <Wifi size={11} className="text-white/40 flex-shrink-0" />
                                                <span className="text-white/75 text-xs font-medium truncate">{profile}</span>
                                            </div>
                                            {connectingTo === profile
                                                ? <Loader2 size={10} className="animate-spin text-white/35 flex-shrink-0 ml-2" />
                                                : <ChevronRight size={10} className="text-white/25 flex-shrink-0 ml-2" />}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Disconnected WiFi, no saved profiles */}
                        {wifiAdapter && wifiProfiles.length === 0 && (
                            <Notice icon={<Wifi size={11} className="text-white/40 flex-shrink-0 mt-0.5" />} color="neutral">
                                WiFi is on but no saved networks found. Connect manually via Network Settings.
                            </Notice>
                        )}

                        {/* No adapters detected at all */}
                        {adapters.length === 0 && !loading && (
                            <Notice icon={<Network size={11} className="text-white/40 flex-shrink-0 mt-0.5" />} color="neutral">
                                No network adapters detected. Connect a cable or USB adapter.
                            </Notice>
                        )}
                    </div>
                )
            )}

            {/* ── Error ──────────────────────────────────────────────────── */}
            {error && (
                <Notice icon={<AlertTriangle size={11} className="text-red-400/70 flex-shrink-0 mt-0.5" />} color="red">
                    {error}
                </Notice>
            )}

            {/* ── Footer: Retry + Settings ────────────────────────────────── */}
            {netState !== 'checking' && (
                <div className="flex gap-2 w-full">
                    <button
                        id="net-gate-retry-btn"
                        onClick={handleRetry}
                        disabled={actionState !== 'idle'}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/8 border border-white/12 text-white/55 text-xs font-medium hover:bg-white/12 hover:text-white/75 transition-all disabled:opacity-40"
                    >
                        <RefreshCw size={10} className={actionState === 'retrying' ? 'animate-spin' : ''} />
                        Retry
                    </button>
                    <button
                        id="net-gate-settings-btn"
                        onClick={() => window.networkMonitor?.openSettings()}
                        className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl bg-white/8 border border-white/12 text-white/55 text-xs font-medium hover:bg-white/12 hover:text-white/75 transition-all"
                    >
                        <Settings size={10} />
                        Network Settings
                    </button>
                </div>
            )}
        </div>
    );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────

function AdapterRow({ adapter, action, hint }) {
    return (
        <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-white/6 border border-white/10">
            <div className="flex items-center gap-2.5 min-w-0">
                <AdapterIcon type={adapter.type} />
                <div className="flex flex-col min-w-0">
                    <span className="text-white/70 text-xs font-medium truncate">{adapter.name}</span>
                    {hint && <span className="text-white/30 text-[10px] truncate">{hint}</span>}
                </div>
            </div>
            {action && action}
        </div>
    );
}

function AdapterIcon({ type }) {
    const cls = "text-white/35 flex-shrink-0";
    switch (type) {
        case 'wifi':     return <Wifi      size={12} className={cls} />;
        case 'ethernet': return <Cable     size={12} className={cls} />;
        case 'usb':      return <Usb       size={12} className={cls} />;
        case 'bluetooth':return <Bluetooth size={12} className={cls} />;
        case 'cellular': return <Smartphone size={12} className={cls} />;
        default:         return <Network   size={12} className={cls} />;
    }
}

function adapterHint(type) {
    switch (type) {
        case 'ethernet': return 'Check cable connection';
        case 'usb':      return 'Enable USB tethering on your phone';
        case 'bluetooth':return 'Pair your phone via Bluetooth';
        case 'cellular': return 'Check your mobile broadband device';
        default:         return null;
    }
}

function Notice({ icon, color, children }) {
    const colors = {
        yellow:  'bg-yellow-500/8 border-yellow-500/20 text-yellow-300/65',
        red:     'bg-red-500/8 border-red-500/20 text-red-300/65',
        neutral: 'bg-white/5 border-white/10 text-white/40',
    };
    return (
        <div className={`flex items-start gap-2 rounded-xl px-3 py-2.5 border w-full ${colors[color] || colors.neutral}`}>
            {icon}
            <p className="text-[11px] leading-snug">{children}</p>
        </div>
    );
}
