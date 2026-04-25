import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Search, Hash, Mail, ShieldAlert, Loader2, User, Check, Share2, AlertCircle, CheckCircle2 } from 'lucide-react';
import { UserFinderService } from '../services/UserFinderService';
import { getUserProfile } from '../utils/store';
import { connectGoogleDriveCore } from '../utils/driveAuth';
import { supabase } from '../supabaseClient';

const MAX_SELECTION = 8;


export default function UserFinder({ authProfile }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isBrowsing, setIsBrowsing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [activeFilter, setActiveFilter] = useState('Name');
  const [manualMode, setManualMode] = useState(null);

  // Selection state
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [maxWarning, setMaxWarning] = useState(false);

  // Share flow state: 'idle' | 'sharing' | 'done' | 'error'
  const [shareState, setShareState] = useState('idle');
  const [shareError, setShareError] = useState(null);

  const fileInputRef = useRef(null);

  // ── Initial browse ────────────────────────────────────────────────────────
  useEffect(() => {
    async function loadInitial() {
      try {
        setLoading(true);
        const data = await UserFinderService.browse();
        setResults(data);
        setIsBrowsing(true);
      } catch (err) {
        setError(err.message || 'Failed to connect to directory pipeline.');
      } finally {
        setLoading(false);
      }
    }
    loadInitial();
  }, []);

  // ── Smart search ─────────────────────────────────────────────────────────
  const executeSmartSearch = useCallback(async (searchQuery, overrideMode = null) => {
    try {
      setLoading(true);
      setError(null);
      const data = await UserFinderService.search(searchQuery, overrideMode);
      setResults(data);
      setIsBrowsing(false);
    } catch (err) {
      setError('Search securely interrupted: Datastore offline or invalid format.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const trimmedQuery = query.trim();

    if (trimmedQuery === '') {
      if (!isBrowsing) {
        setLoading(true);
        UserFinderService.browse()
          .then(data => { setResults(data); setIsBrowsing(true); })
          .catch(() => {})
          .finally(() => setLoading(false));
      }
      return;
    }

    const isNumberStr = /^\d+$/.test(trimmedQuery);
    if (!isNumberStr && trimmedQuery.length <= 2) return;

    const currentMode = manualMode || null;
    const debounce = setTimeout(() => {
      executeSmartSearch(trimmedQuery, currentMode);
    }, 300);

    return () => clearTimeout(debounce);
  }, [query, isBrowsing, executeSmartSearch, manualMode]);

  // Auto-sniff filter pill
  useEffect(() => {
    if (manualMode) return;
    const t = query.trim();
    if (/^\d+$/.test(t)) setActiveFilter('UID');
    else if (t.includes('@')) setActiveFilter('Email');
    else setActiveFilter('Name');
  }, [query, manualMode]);

  const handleFilterClick = (filter) => {
    setActiveFilter(filter);
    setManualMode(filter);
    setQuery('');
  };

  // ── Card selection ────────────────────────────────────────────────────────
  const toggleSelect = (userId) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(userId)) {
        next.delete(userId);
        setMaxWarning(false);
        return next;
      }
      if (next.size >= MAX_SELECTION) {
        setMaxWarning(true);
        // Auto-hide warning after 2.5s
        setTimeout(() => setMaxWarning(false), 2500);
        return prev; // no change
      }
      next.add(userId);
      return next;
    });
  };

  // ── Share flow ────────────────────────────────────────────────────────────
  const onShareClick = () => {
    setShareState('idle');
    setShareError(null);
    fileInputRef.current?.click();
  };

  const onFileSelected = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    const receiverIds = [...selectedIds];
    const senderId    = authProfile?.id ?? null;

    setShareState('sharing');
    setShareError(null);

    try {
      // 1. Guard: ensure Drive is authorised (same token pool as Publish/Backup)
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user?.id;
      if (uid) {
        const { data: tokenRow } = await supabase
          .from('publisher_tokens')
          .select('user_id')
          .eq('user_id', uid)
          .maybeSingle();

        if (!tokenRow) {
          // Trigger OAuth — same flow as Publish button
          await connectGoogleDriveCore();
          setShareState('idle');
          setShareError('Drive not connected. Please click Share again after authorising.');
          return;
        }
      }

      // 2. Build an absolute file path the main process can read
      //    window.URL.createObjectURL works for preview, but for IPC we need the real FS path.
      //    Electron exposes file.path on the File object in the renderer.
      const filePath = file.path;

      if (!filePath) {
        throw new Error('Cannot read file path. Please try again.');
      }

      // 3. Call the main-process share handler
      const result = await window.electron.shareFile({
        filePath,
        fileName:    file.name,
        fileSize:    file.size,
        senderId,
        receiverIds
      });

      if (!result.success) throw new Error(result.error || 'Upload failed');

      setShareState('done');
      // Auto-reset after 3s
      setTimeout(() => {
        setShareState('idle');
        setSelectedIds(new Set());
      }, 3000);

    } catch (err) {
      console.error('[UserFinder] handleShare error:', err);
      setShareState('error');
      setShareError(err.message || 'Something went wrong.');
    }
  };

  // ── Self-filter ───────────────────────────────────────────────────────────
  const myProfile = getUserProfile();
  const visibleUsers = results.filter(user => {
    if (!myProfile) return true;
    return user.short_code !== myProfile.short_code && user.email !== myProfile.email;
  });

  const hasSelection = selectedIds.size > 0;

  return (
    <div className="flex items-center justify-center w-full h-full min-h-[600px]">
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        onChange={onFileSelected}
      />

      {/* Portrait Container */}
      <div className="w-full max-w-sm h-[70vh] min-h-[550px] max-h-[800px] flex flex-col bg-[#0a0a0c]/80 border border-white/10 rounded-[2.5rem] shadow-2xl backdrop-blur-2xl overflow-hidden relative">

        {/* Sticky Header */}
        <div className="sticky top-0 z-20 flex flex-col px-6 pt-8 pb-4 bg-gradient-to-b from-[#131118] to-[#131118]/80 backdrop-blur-xl border-b border-white/[0.04]">
          <div className="flex items-center justify-between mb-4">
            <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
              <User size={20} className="text-indigo-400" />
              Select Users to Share
            </h1>
            {loading && <Loader2 size={16} className="text-gray-400 animate-spin" />}
          </div>

          {/* Selection count badge */}
          {hasSelection && (
            <div className="flex items-center gap-2 mb-3">
              <span className="text-xs text-indigo-300 font-semibold">
                {selectedIds.size} / {MAX_SELECTION} selected
              </span>
              <div className="flex-1 h-1 bg-white/5 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-500 rounded-full transition-all duration-300"
                  style={{ width: `${(selectedIds.size / MAX_SELECTION) * 100}%` }}
                />
              </div>
            </div>
          )}

          {/* Max warning */}
          {maxWarning && (
            <div className="flex items-center gap-2 mb-3 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs font-medium">
              <AlertCircle size={13} className="flex-shrink-0" />
              Maximum {MAX_SELECTION} receivers allowed
            </div>
          )}

          <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-2">Search users by:</p>
          <div className="flex gap-2 mb-4">
            {['Name', 'Email', 'UID'].map(filter => (
              <button
                key={filter}
                onClick={() => handleFilterClick(filter)}
                className={`px-3 py-1 text-xs font-semibold rounded-full transition-all border cursor-pointer outline-none focus:ring-2 focus:ring-primary/50 ${
                  activeFilter === filter
                    ? 'bg-white/10 border-white/20 text-white'
                    : 'bg-transparent border-white/5 text-gray-500 hover:text-white hover:bg-white/5'
                }`}
              >
                {filter}
              </button>
            ))}
          </div>

          <div className="relative group">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400 group-focus-within:text-white transition-colors">
              <Search size={16} />
            </div>
            <input
              type="text"
              className="w-full bg-white/[0.03] border border-white/10 rounded-2xl py-3 pl-10 pr-4 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-white/20 focus:border-white/30 transition-all font-medium text-sm"
              placeholder={
                activeFilter === 'Email' ? 'Search by email (e.g. user@)...' :
                activeFilter === 'UID' ? 'Search 8-digit short code...' :
                'Search by full name...'
              }
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        {/* Scrollable Results */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-4">

          {error && (
            <div className="w-full p-3 mb-4 rounded-xl bg-red-900/20 border border-red-500/30 flex items-center gap-2 text-red-200">
              <ShieldAlert size={16} className="text-red-400 flex-shrink-0" />
              <p className="text-xs font-medium">{error}</p>
            </div>
          )}

          {visibleUsers.length === 0 && !loading && !error && (
            <div className="w-full py-16 flex flex-col items-center justify-center text-gray-500">
              <Search size={32} className="mb-3 opacity-20" />
              <p className="text-sm font-medium">No users found.</p>
            </div>
          )}

          <div className="flex flex-col gap-3">
            {visibleUsers.map((user) => {
              const isSelected = selectedIds.has(user.id);
              return (
                <button
                  key={user.id}
                  onClick={() => toggleSelect(user.id)}
                  className={`flex items-center gap-4 p-3.5 rounded-2xl border transition-all cursor-pointer text-left w-full outline-none focus:ring-2 focus:ring-indigo-500/40 ${
                    isSelected
                      ? 'bg-indigo-500/10 border-indigo-500/30 ring-1 ring-indigo-500/20'
                      : 'bg-white/[0.02] border-white/[0.03] hover:bg-white/[0.04] hover:border-white/10'
                  }`}
                >
                  {/* Avatar with check overlay */}
                  <div className="relative flex-shrink-0">
                    <div className={`w-10 h-10 rounded-full border flex items-center justify-center font-bold text-sm transition-all ${
                      isSelected
                        ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300'
                        : 'bg-indigo-500/10 border-indigo-500/20 text-indigo-300'
                    }`}>
                      {isSelected
                        ? <Check size={16} className="text-indigo-300" />
                        : user.full_name?.charAt(0).toUpperCase() || '?'
                      }
                    </div>
                  </div>

                  <div className="flex flex-col flex-1 min-w-0">
                    <h3 className={`text-[15px] font-bold truncate mb-0.5 transition-colors ${
                      isSelected ? 'text-indigo-100' : 'text-gray-100'
                    }`} title={user.full_name}>
                      {user.full_name || 'Unknown User'}
                    </h3>
                    <div className="flex items-center gap-2 text-[11px] text-gray-500 truncate">
                      <span className="flex items-center gap-1 min-w-0 truncate" title={user.email}>
                        <Mail size={10} className="flex-shrink-0" />
                        <span className="truncate">{user.email || 'No email provided'}</span>
                      </span>
                      <span className="opacity-40 flex-shrink-0">•</span>
                      <span className="flex items-center gap-0.5 font-mono text-gray-400 flex-shrink-0">
                        <Hash size={10} />
                        {user.short_code}
                      </span>
                    </div>
                  </div>

                  {isSelected && (
                    <div className="flex-shrink-0 w-5 h-5 rounded-full bg-indigo-500 flex items-center justify-center">
                      <Check size={11} className="text-white" />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sticky Share Footer — only when selection is active */}
        {hasSelection && (
          <div className="px-6 pb-6 pt-3 bg-gradient-to-t from-[#0a0a0c] to-transparent border-t border-white/[0.04]">

            {shareError && (
              <div className="flex items-center gap-2 mb-2 text-xs text-amber-300">
                <AlertCircle size={12} className="flex-shrink-0" />
                <span>{shareError}</span>
              </div>
            )}

            <button
              onClick={onShareClick}
              disabled={shareState === 'sharing'}
              className={`w-full flex items-center justify-center gap-2 py-3 rounded-2xl font-semibold text-sm transition-all shadow-lg ${
                shareState === 'done'
                  ? 'bg-emerald-600 shadow-emerald-500/20 text-white'
                  : shareState === 'sharing'
                  ? 'bg-indigo-600/60 shadow-indigo-500/10 text-white/70 cursor-not-allowed'
                  : 'bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98] text-white shadow-indigo-500/20'
              }`}
            >
              {shareState === 'sharing' ? (
                <><Loader2 size={16} className="animate-spin" /> Uploading...</>
              ) : shareState === 'done' ? (
                <><CheckCircle2 size={16} /> Shared successfully!</>
              ) : (
                <><Share2 size={16} /> Share with {selectedIds.size} {selectedIds.size === 1 ? 'person' : 'people'}</>
              )}
            </button>
          </div>
        )}

      </div>
    </div>
  );
}
