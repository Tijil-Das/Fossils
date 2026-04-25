import React, { useState, useCallback } from 'react';
import { Download, X, FileDown } from 'lucide-react';
import { markShareSeen } from '../hooks/useFileShareNotifications';

const { shell } = window.require('electron');

/**
 * FileShareToast
 *
 * Renders a stack of dismissible banners (one per unseen incoming share).
 * Placed at the top-right of the screen, above all other UI.
 *
 * Props:
 *   shares      — array of unseen fileshare objects from Firestore
 *   userId      — current user's authProfile.id
 *   onDismiss   — callback(docId) to remove a share from the list locally
 */
export default function FileShareToast({ shares, userId, onDismiss }) {
    if (!shares || shares.length === 0) return null;

    const handleDownload = async (share) => {
        // 1. Open Drive link in the user's system browser
        if (share.driveLink) {
            shell.openExternal(share.driveLink);
        }
        // 2. Mark as seen in Firestore
        await markShareSeen(share.id, userId);
        // 3. Remove from local banner list immediately
        onDismiss(share.id);
    };

    const handleDismiss = async (share) => {
        await markShareSeen(share.id, userId);
        onDismiss(share.id);
    };

    return (
        <div className="fixed top-4 right-4 z-[200] flex flex-col gap-3 max-w-sm w-full pointer-events-none">
            {shares.map((share) => (
                <div
                    key={share.id}
                    className="pointer-events-auto flex flex-col gap-3 p-4 rounded-2xl
                               bg-[#131118]/90 border border-indigo-500/30 backdrop-blur-xl
                               shadow-2xl shadow-black/40
                               animate-[slideInRight_0.25s_ease-out]"
                    style={{
                        animation: 'slideInRight 0.25s ease-out'
                    }}
                >
                    {/* Header */}
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-full bg-indigo-500/15 border border-indigo-500/25 flex flex-shrink-0 items-center justify-center">
                                <FileDown size={15} className="text-indigo-400" />
                            </div>
                            <div className="min-w-0">
                                <p className="text-xs font-semibold text-gray-300 truncate">
                                    Incoming File
                                </p>
                                <p className="text-[11px] text-gray-500 truncate" title={share.fileName}>
                                    {share.fileName || 'Unknown file'}
                                    {share.fileSize ? ` · ${formatBytes(share.fileSize)}` : ''}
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

                    {/* Body */}
                    <p className="text-xs text-gray-400 leading-relaxed">
                        {share.senderName ? `${share.senderName} shared a file with you.` : 'Someone shared a file with you.'}
                    </p>

                    {/* Download button */}
                    <button
                        onClick={() => handleDownload(share)}
                        className="flex items-center justify-center gap-2 w-full py-2 rounded-xl
                                   bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98]
                                   text-white text-xs font-semibold transition-all
                                   shadow-md shadow-indigo-500/20"
                    >
                        <Download size={13} />
                        Download
                    </button>
                </div>
            ))}

            {/* Keyframe style injected inline for portability */}
            <style>{`
                @keyframes slideInRight {
                    from { opacity: 0; transform: translateX(24px); }
                    to   { opacity: 1; transform: translateX(0);    }
                }
            `}</style>
        </div>
    );
}

function formatBytes(bytes) {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}
