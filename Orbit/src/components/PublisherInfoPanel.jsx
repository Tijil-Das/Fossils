import React, { useState, useEffect } from 'react';
import { X, Loader2, MapPin, User, Info } from 'lucide-react';
import { supabaseWithJwt } from '../utils/supabaseWithJwt';
import { CustomAuth } from '../utils/CustomAuth';

export default function PublisherInfoPanel({ publisherId, publisherName, onClose }) {
    const [loading, setLoading] = useState(true);
    const [profile, setProfile] = useState(null);
    const [error, setError] = useState(null);

    useEffect(() => {
        let isMounted = true;
        async function fetchProfile() {
            setLoading(true);
            try {
                // Guard: reject expired or missing session before DB call
                const session = await CustomAuth.getValidSession();
                if (!session || CustomAuth.isExpired()) {
                    if (isMounted) setError('Session expired. Please sign in again.');
                    return;
                }
                const db = supabaseWithJwt(session.access_token);

                const { data, error } = await db
                    .from('publisher_profile')
                    .select('description, region')
                    .eq('publisher_id', publisherId)
                    .maybeSingle();

                if (error) throw error;
                if (isMounted) setProfile(data || {});
            } catch (err) {
                if (isMounted) setError(err.message);
            } finally {
                if (isMounted) setLoading(false);
            }
        }
        fetchProfile();
        return () => { isMounted = false; };
    }, [publisherId]);

    return (
        <div 
            className="absolute inset-y-0 right-0 w-80 bg-[#12121a] border-l border-white/10 shadow-2xl flex flex-col z-50 transform transition-transform"
            style={{ animation: 'slideInRight 0.3s cubic-bezier(0.16, 1, 0.3, 1)' }}
        >
            <style>{`
                @keyframes slideInRight {
                    from { transform: translateX(100%); }
                    to { transform: translateX(0); }
                }
            `}</style>
            
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-white/5 bg-white/5">
                <div className="flex items-center gap-2">
                    <User size={16} className="text-indigo-400" />
                    <h3 className="text-[14px] font-semibold text-white">Publisher Info</h3>
                </div>
                <button 
                    onClick={onClose}
                    className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                >
                    <X size={16} />
                </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-5">
                <div className="mb-6">
                    <h2 className="text-lg font-bold text-white mb-1">{publisherName || 'Unknown Publisher'}</h2>
                    {profile?.region && (
                        <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                            <MapPin size={12} />
                            <span>{profile.region}</span>
                        </div>
                    )}
                </div>

                {loading ? (
                    <div className="flex flex-col items-center justify-center py-10 gap-3 text-zinc-500">
                        <Loader2 size={24} className="animate-spin text-indigo-500" />
                        <span className="text-xs">Loading profile...</span>
                    </div>
                ) : error ? (
                    <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg text-xs text-red-400">
                        Failed to load publisher info: {error}
                    </div>
                ) : (
                    <div className="space-y-4">
                        <div>
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-2">
                                <Info size={12} />
                                About
                            </div>
                            <p className="text-sm text-zinc-400 leading-relaxed whitespace-pre-wrap">
                                {profile?.description || 'No description provided by this publisher.'}
                            </p>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
