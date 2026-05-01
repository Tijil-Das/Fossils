import React, { useEffect } from 'react';
import { Download, X, FileDown, Clock, Files } from 'lucide-react';
import { publishReadReceipt } from '../lib/nostr/nostrSignaling';

const { shell } = window.require('electron');

/**
 * FileShareToast
 *
 * Renders a stack of dismissible banners (one per unseen incoming share).
 *
 * Props:
 *   shares      — array of unseen fileshare objects from Firestore
 *   userId      — current user's authProfile.id
 *   onDismiss   — callback(docId) to remove a share from the list locally
 */
export default function FileShareToast({ shares, userId, onDismiss }) {
    if (!shares || shares.length === 0) return null;

    const handleDownload = async (share) => {
        // Broadcast the P2P read receipt over Nostr
        publishReadReceipt(share.senderId, share.id, userId).catch(err => {
            console.error('[FileShareToast] Failed to broadcast receipt:', err);
        });

        // Open the first (or only) drive link
        const link = share.driveLinks?.[0] || share.driveLink;
        if (link) shell.openExternal(link);
        onDismiss(share.id);
    };

    const handleDismiss = (share) => {
        onDismiss(share.id);
    };

    return (
        <div className="fixed top-4 right-4 z-[200] flex flex-col gap-3 max-w-sm w-full pointer-events-none">
            {shares.map((share) => {
                const fileNames  = share.fileNames || (share.fileName ? [share.fileName] : []);
                const fileCount  = share.fileCount || fileNames.length || 1;
                const expiresAt  = share.expiresAt;
                const daysLeft   = expiresAt
                    ? Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400000)
                    : null;

                return (
                    <div
                        key={share.id}
                        className="pointer-events-auto flex flex-col gap-3 p-4 rounded-2xl
                                   bg-[#131118]/90 border border-indigo-500/30 backdrop-blur-xl
                                   shadow-2xl shadow-black/40"
                        style={{ animation: 'slideInRight 0.25s ease-out' }}
                    >
                        {/* Header */}
                        <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div className="w-8 h-8 rounded-full bg-indigo-500/15 border border-indigo-500/25 flex flex-shrink-0 items-center justify-center">
                                    <FileDown size={15} className="text-indigo-400" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-xs font-semibold text-gray-300">
                                        Incoming {fileCount > 1 ? `${fileCount} Files` : 'File'}
                                    </p>
                                    <p className="text-[11px] text-gray-500">
                                        {share.senderName
                                            ? `${share.senderName} shared with you`
                                            : 'Someone shared with you'}
                                    </p>
                                </div>
                            </div>

                            {/* Dismiss */}
                            <button
                                onClick={() => handleDismiss(share)}
                                className="flex-shrink-0 p-1 rounded-lg text-gray-500 hover:text-white hover:bg-white/10 transition-all"
                                title="Dismiss"
                            >
                                <X size={14} />
                            </button>
                        </div>

                        {/* File names */}
                        <div className="flex flex-col gap-1">
                            {fileNames.slice(0, 3).map((name, i) => (
                                <div key={i} className="flex items-center gap-1.5 text-[11px] text-gray-400">
                                    <Files size={10} className="flex-shrink-0 text-indigo-400/70" />
                                    <span className="truncate">{name}</span>
                                </div>
                            ))}
                            {fileNames.length > 3 && (
                                <p className="text-[11px] text-gray-600 pl-4">
                                    +{fileNames.length - 3} more file{fileNames.length - 3 !== 1 ? 's' : ''}
                                </p>
                            )}
                        </div>

                        {/* Expiry badge */}
                        {daysLeft !== null && (
                            <div className="flex items-center gap-1.5 text-[11px] text-amber-400/80">
                                <Clock size={10} />
                                {daysLeft > 0
                                    ? `Expires in ${daysLeft} day${daysLeft !== 1 ? 's' : ''}`
                                    : 'Expires today'}
                            </div>
                        )}

                        {/* Download button */}
                        <button
                            onClick={() => handleDownload(share)}
                            className="flex items-center justify-center gap-2 w-full py-2 rounded-xl
                                       bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98]
                                       text-white text-xs font-semibold transition-all
                                       shadow-md shadow-indigo-500/20"
                        >
                            <Download size={13} />
                            Download {fileCount > 1 ? `All (${fileCount})` : ''}
                        </button>
                    </div>
                );
            })}

            <style>{`
                @keyframes slideInRight {
                    from { opacity: 0; transform: translateX(24px); }
                    to   { opacity: 1; transform: translateX(0);    }
                }
            `}</style>
        </div>
    );
}
