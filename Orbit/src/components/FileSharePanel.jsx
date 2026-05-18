import React, { useState, useCallback } from 'react';
import {
  X, FileText, Plus, Trash2, Share2, Loader2,
  CheckCircle2, AlertCircle, CalendarClock
} from 'lucide-react';
import { connectGoogleDriveCore } from '../utils/driveAuth';
import { supabase } from '../supabaseClient';
import { CustomAuth } from '../utils/CustomAuth';

/**
 * FileSharePanel
 *
 * Full share flow: multi-file pick + "Add more files" + "Keep for N days" + send.
 * Rendered next to / below UserFinder after the user has confirmed recipients.
 *
 * Props:
 *   authProfile   – logged-in user's profile
 *   recipientIds  – Array<userId> chosen by UserFinder
 *   onClose       – called when user cancels or share completes
 */
export default function FileSharePanel({ authProfile, recipientIds, onClose }) {
  const [files, setFiles] = useState([]);        // [{ filePath, fileName, fileSize }]
  const [keepDays, setKeepDays] = useState(30);
  const [shareState, setShareState] = useState('idle'); // idle | sharing | done | error
  const [shareError, setShareError] = useState(null);
  const [deviceCount, setDeviceCount] = useState(null);

  // ── Pre-flight Discovery ───────────────────────────────────────────────────
  React.useEffect(() => {
    if (recipientIds.length === 1) {
      window.require('electron').ipcRenderer.invoke('get-user-devices', recipientIds[0])
        .then(res => {
          if (res && res.success && res.devices) {
             setDeviceCount(res.devices.length);
          }
        });
    }
  }, [recipientIds]);

  // ── Pick files ──────────────────────────────────────────────────────────────
  const pickFiles = useCallback(async () => {
    const result = await window.electron.pickFiles();
    if (result.canceled) return;
    setFiles(prev => {
      // Merge, dedup by filePath
      const existingPaths = new Set(prev.map(f => f.filePath));
      const newOnes = result.files.filter(f => !existingPaths.has(f.filePath));
      return [...prev, ...newOnes];
    });
  }, []);

  const removeFile = (filePath) => {
    setFiles(prev => prev.filter(f => f.filePath !== filePath));
  };

  // ── Send ────────────────────────────────────────────────────────────────────
  const onShareClick = async () => {
    if (files.length === 0) {
      setShareError('Please add at least one file.');
      return;
    }

    setShareState('sharing');
    setShareError(null);

    try {
      // Guard: reject expired or missing session before any DB call
      const session = await CustomAuth.getValidSession();
      if (!session) {
        setShareState('idle');
        setShareError('Session expired. Please sign in to Orbit again to share files.');
        return;
      }

      const uid = session.user.id;
      const db  = supabase.setAuth(session.access_token);

      const { data: tokenRow } = await db
        .from('publisher_tokens')
        .select('user_id')
        .eq('user_id', uid)
        .maybeSingle();

      if (!tokenRow) {
        await connectGoogleDriveCore();
        setShareState('idle');
        setShareError('Drive not connected. Please click Share again after authorising.');
        return;
      }

      const result = await window.electron.shareFile({
        files,
        keepDays,
        senderId:    authProfile?.id ?? null,
        senderName:  authProfile?.full_name ?? 'Someone',
        receiverIds: recipientIds,
      });

      if (!result.success) throw new Error(result.error || 'Upload failed');

      setShareState('done');
      setTimeout(() => {
        onClose && onClose();
      }, 2500);

    } catch (err) {
      console.error('[FileSharePanel] share error:', err);
      
      // If the Drive client is missing tokens or the refresh token failed
      if (err.message && (
          err.message.includes('No access, refresh token') || 
          err.message.includes('refresh handler') || 
          err.message.includes('No API key') || 
          err.message.includes('Drive session expired')
      )) {
        setShareState('idle');
        setShareError('Drive access required. Please authorize Google Drive in the popup window, then click Share again.');
        await connectGoogleDriveCore();
        return;
      }

      setShareState('error');
      setShareError(err.message || 'Something went wrong.');
    }
  };

  // ── Helpers ─────────────────────────────────────────────────────────────────
  const totalSize = files.reduce((sum, f) => sum + (f.fileSize || 0), 0);

  return (
    <div className="w-full max-w-sm flex flex-col bg-[#0a0a0c]/80 border border-white/10 rounded-[2.5rem] shadow-2xl backdrop-blur-2xl overflow-hidden">

      {/* Header */}
      <div className="flex items-center justify-between px-6 pt-7 pb-4 border-b border-white/[0.04]">
        <div>
          <h2 className="text-lg font-bold text-white tracking-tight">Share Files</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Sending to {recipientIds.length} {recipientIds.length === 1 ? 'person' : 'people'}
            {recipientIds.length === 1 && deviceCount !== null && ` (${deviceCount} device${deviceCount !== 1 ? 's' : ''})`}
          </p>
        </div>
        <button
          onClick={onClose}
          className="p-2 rounded-xl text-gray-500 hover:text-white hover:bg-white/10 transition-all"
        >
          <X size={16} />
        </button>
      </div>

      {/* File list */}
      <div className="flex-1 px-6 py-4 space-y-2 overflow-y-auto custom-scrollbar min-h-[160px] max-h-[280px]">
        {files.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-gray-600">
            <FileText size={32} className="mb-2 opacity-30" />
            <p className="text-sm">No files selected yet.</p>
          </div>
        ) : (
          files.map(f => (
            <div key={f.filePath} className="flex items-center gap-3 p-3 rounded-2xl bg-white/[0.03] border border-white/[0.06] group">
              <FileText size={16} className="text-indigo-400 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-200 font-medium truncate">{f.fileName}</p>
                <p className="text-[11px] text-gray-600">{formatBytes(f.fileSize)}</p>
              </div>
              <button
                onClick={() => removeFile(f.filePath)}
                className="opacity-0 group-hover:opacity-100 p-1 rounded-lg text-gray-500 hover:text-red-400 transition-all"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))
        )}
      </div>

      {/* Total size */}
      {files.length > 0 && (
        <div className="px-6 pb-1 text-[11px] text-gray-600 text-right">
          {files.length} file{files.length !== 1 ? 's' : ''} · {formatBytes(totalSize)} total
        </div>
      )}

      {/* Add more files button */}
      <div className="px-6 pb-4">
        <button
          onClick={pickFiles}
          className="w-full flex items-center justify-center gap-2 py-2.5 rounded-2xl border border-dashed border-white/15 text-gray-400 hover:text-white hover:border-white/30 text-sm font-medium transition-all"
        >
          <Plus size={15} />
          {files.length === 0 ? 'Add files' : 'Add more files'}
        </button>
      </div>

      {/* Keep for N days */}
      <div className="px-6 pb-5">
        <div className="flex items-center gap-3 p-4 rounded-2xl bg-white/[0.03] border border-white/[0.06]">
          <CalendarClock size={16} className="text-indigo-400 flex-shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-gray-300">Keep files for</p>
            <p className="text-[11px] text-gray-600">Files deleted from Drive after this period</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setKeepDays(d => Math.max(14, d - 1))}
              className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 text-lg font-bold flex items-center justify-center transition-all"
            >−</button>
            <span className="text-white font-bold text-base w-8 text-center">{keepDays}</span>
            <button
              onClick={() => setKeepDays(d => Math.min(90, d + 1))}
              className="w-7 h-7 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 text-lg font-bold flex items-center justify-center transition-all"
            >+</button>
          </div>
        </div>
        <p className="text-[11px] text-gray-600 text-center mt-1.5">
          Expires {new Date(Date.now() + keepDays * 86400000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
        </p>
      </div>

      {/* Error banner */}
      {shareError && (
        <div className="mx-6 mb-4 flex items-center gap-2 px-3 py-2 rounded-xl bg-red-900/20 border border-red-500/20 text-red-300 text-xs">
          <AlertCircle size={13} className="flex-shrink-0" />
          {shareError}
        </div>
      )}

      {/* Send button */}
      <div className="px-6 pb-7">
        <button
          onClick={onShareClick}
          disabled={shareState === 'sharing' || files.length === 0}
          className={`w-full flex items-center justify-center gap-2 py-3 rounded-2xl font-semibold text-sm transition-all shadow-lg ${
            shareState === 'done'
              ? 'bg-emerald-600 shadow-emerald-500/20 text-white'
              : shareState === 'sharing'
              ? 'bg-indigo-600/50 text-white/60 cursor-not-allowed'
              : files.length === 0
              ? 'bg-white/5 text-gray-600 cursor-not-allowed'
              : 'bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98] text-white shadow-indigo-500/20'
          }`}
        >
          {shareState === 'sharing' ? (
            <><Loader2 size={16} className="animate-spin" /> Uploading & sharing...</>
          ) : shareState === 'done' ? (
            <><CheckCircle2 size={16} /> Shared successfully!</>
          ) : (
            <><Share2 size={16} /> Share {files.length > 0 ? `${files.length} file${files.length !== 1 ? 's' : ''}` : 'files'}</>
          )}
        </button>
      </div>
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
