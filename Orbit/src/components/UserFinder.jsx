import React, { useState, useEffect, useCallback } from 'react';
import { Search, Hash, ShieldAlert, Loader2, User, Check, AlertCircle, UserPlus, UserMinus, Users } from 'lucide-react';
import { UserFinderService } from '../services/UserFinderService';
import { getUserProfile } from '../utils/store';

const DEFAULT_MAX_SELECTION = 8;

/**
 * UserFinder — pure user picker.
 *
 * Props:
 *   authProfile           – logged-in user's profile (used to self-filter)
 *   onRecipientsSelected  – called with Array<userId> when "Share with N people"
 *                           is clicked; the parent handles the actual share flow.
 *   maxSelection          - Maximum allowed selections (defaults to 8). If 1, selecting replaces instead of toggling.
 *   minSelection          - Minimum required selections before confirm is allowed (defaults to 1).
 */
export default function UserFinder({ authProfile, onRecipientsSelected, maxSelection = DEFAULT_MAX_SELECTION, minSelection = 1 }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isBrowsing, setIsBrowsing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [activeFilter, setActiveFilter] = useState('Name');
  const [manualMode, setManualMode] = useState(null);

  const [friends, setFriends] = useState([]);
  const [activeTab, setActiveTab] = useState('directory'); // 'friends' | 'directory'

  // Selection state
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [maxWarning, setMaxWarning] = useState(false);
  const searchCache = React.useRef(new Map());

  // ── Initial load ────────────────────────────────────────────────────────────
  useEffect(() => {
    async function loadInitial() {
      try {
        if (window.orbit && window.orbit.friends) {
          const storedFriends = await window.orbit.friends.get();
          setFriends(storedFriends || []);
          if (storedFriends && storedFriends.length > 0) {
            setActiveTab('friends');
          }
        }
      } catch (e) {
        console.error("Failed to load friends", e);
      }

      try {
        setLoading(true);
        if (searchCache.current.has('__browse')) {
          setResults(searchCache.current.get('__browse'));
          setIsBrowsing(true);
        } else {
          const data = await UserFinderService.browse();
          searchCache.current.set('__browse', data);
          setResults(data);
          setIsBrowsing(true);
        }
      } catch (err) {
        setError(err.message || 'Failed to connect to directory pipeline.');
      } finally {
        setLoading(false);
      }
    }
    loadInitial();
  }, []);

  // ── Smart search ────────────────────────────────────────────────────────────
  const executeSmartSearch = useCallback(async (searchQuery, overrideMode = null) => {
    const cacheKey = `${searchQuery}_${overrideMode || ''}`;
    if (searchCache.current.has(cacheKey)) {
      setResults(searchCache.current.get(cacheKey));
      setIsBrowsing(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const data = await UserFinderService.search(searchQuery, overrideMode);
      searchCache.current.set(cacheKey, data);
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
    const effectiveMode = manualMode || (/^\d+$/.test(trimmedQuery) ? 'UID' : 'Name');

    if (trimmedQuery === '') {
      if (!isBrowsing) {
        setLoading(true);
        if (searchCache.current.has('__browse')) {
          setResults(searchCache.current.get('__browse'));
          setIsBrowsing(true);
          setLoading(false);
        } else {
          UserFinderService.browse()
            .then(data => { searchCache.current.set('__browse', data); setResults(data); setIsBrowsing(true); })
            .catch(() => {})
            .finally(() => setLoading(false));
        }
      }
      return;
    }

    // UID mode: require exactly 8 digits before firing any query
    if (effectiveMode === 'UID') {
      if (!/^\d{8}$/.test(trimmedQuery)) return; // soft warning shown in UI
      executeSmartSearch(trimmedQuery, 'UID');    // no debounce — fire immediately
      return;
    }

    if (trimmedQuery.length <= 2) return;

    const currentMode = manualMode || null;
    const debounce = setTimeout(() => {
      executeSmartSearch(trimmedQuery, currentMode);
    }, 400);

    return () => clearTimeout(debounce);
  }, [query, isBrowsing, executeSmartSearch, manualMode]);

  // Auto-sniff filter pill
  useEffect(() => {
    if (manualMode) return;
    const t = query.trim();
    if (/^\d+$/.test(t)) setActiveFilter('UID');
    else setActiveFilter('Name');
  }, [query, manualMode]);

  const handleFilterClick = (filter) => {
    setActiveFilter(filter);
    setManualMode(filter);
    setQuery('');
  };

  // ── Card selection ──────────────────────────────────────────────────────────
  const toggleSelect = (userId) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(userId)) {
        next.delete(userId);
        setMaxWarning(false);
        return next;
      }
      
      // Single select mode: replace existing selection
      if (maxSelection === 1) {
        next.clear();
        next.add(userId);
        return next;
      }

      if (next.size >= maxSelection) {
        setMaxWarning(true);
        setTimeout(() => setMaxWarning(false), 2500);
        return prev;
      }
      next.add(userId);
      return next;
    });
  };

  const toggleFriend = async (user, e) => {
    e.stopPropagation(); // prevent selecting the card
    if (!window.orbit || !window.orbit.friends) return;
    
    const isFriend = friends.some(f => f.id === user.id);
    if (isFriend) {
      await window.orbit.friends.remove(user.id);
      setFriends(prev => prev.filter(f => f.id !== user.id));
    } else {
      await window.orbit.friends.add(user);
      setFriends(prev => [...prev, user]);
    }
  };

  // ── Self-filter ─────────────────────────────────────────────────────────────
  const visibleUsers = results.filter(user => {
    if (!authProfile?.id) return true;
    return user.id !== authProfile.id;
  });

  const hasSelection = selectedIds.size > 0;
  
  // Helper to get name of selected user in single-select mode
  const getSingleSelectedName = () => {
    if (selectedIds.size !== 1) return 'User';
    const sId = [...selectedIds][0];
    const user = visibleUsers.find(u => u.id === sId) || friends.find(u => u.id === sId);
    return user?.name || 'User';
  };

  return (
    <div className="flex items-center justify-center w-full h-full min-h-[600px]">

      {/* Portrait Container */}
      <div className="w-full max-w-sm h-[70vh] min-h-[550px] max-h-[800px] flex flex-col bg-[#0a0a0c]/80 border border-white/10 rounded-[2.5rem] shadow-2xl backdrop-blur-2xl overflow-hidden relative">

        {/* Sticky Header */}
        <div className="sticky top-0 z-20 flex flex-col px-6 pt-8 pb-4 bg-gradient-to-b from-[#131118] to-[#131118]/80 backdrop-blur-xl border-b border-white/[0.04]">
          <div className="flex items-center justify-between mb-4">
            <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
              <User size={20} className="text-indigo-400" />
              {onRecipientsSelected ? "Select Users to Share" : "Find Friends"}
            </h1>
            {loading && <Loader2 size={16} className="text-gray-400 animate-spin" />}
          </div>

          {/* Selection count badge */}
          {hasSelection && (
            <div className="flex items-center gap-2 mb-3">
              <span className="text-xs text-indigo-300 font-semibold">
                {selectedIds.size} / {maxSelection} selected
              </span>
              <div className="flex-1 h-1 bg-white/5 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-500 rounded-full transition-all duration-300"
                  style={{ width: `${(selectedIds.size / maxSelection) * 100}%` }}
                />
              </div>
            </div>
          )}

          {/* Max warning */}
          {maxWarning && maxSelection > 1 && (
            <div className="flex items-center gap-2 mb-3 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs font-medium">
              <AlertCircle size={13} className="flex-shrink-0" />
              Maximum {maxSelection} receivers allowed
            </div>
          )}

          {/* Tabs */}
          <div className="flex bg-white/[0.03] p-1 rounded-xl mb-4">
            <button
              onClick={() => setActiveTab('friends')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'friends' ? 'bg-indigo-500/20 text-indigo-300 shadow-sm' : 'text-gray-400 hover:text-gray-200 hover:bg-white/[0.02]'
              }`}
            >
              <Users size={14} /> My Friends
            </button>
            <button
              onClick={() => setActiveTab('directory')}
              className={`flex-1 flex items-center justify-center gap-2 py-2 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'directory' ? 'bg-indigo-500/20 text-indigo-300 shadow-sm' : 'text-gray-400 hover:text-gray-200 hover:bg-white/[0.02]'
              }`}
            >
              <Search size={14} /> Directory Search
            </button>
          </div>

          {activeTab === 'directory' && (
            <>
              <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-2">Search users by:</p>
              <div className="flex gap-2 mb-4">
                {['Name', 'UID'].map(filter => (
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
                  inputMode={activeFilter === 'UID' ? 'numeric' : 'text'}
                  maxLength={activeFilter === 'UID' ? 8 : undefined}
                  className="w-full bg-white/[0.03] border border-white/10 rounded-2xl py-3 pl-10 pr-4 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-white/20 focus:border-white/30 transition-all font-medium text-sm"
                  placeholder={
                    activeFilter === 'UID' ? 'Enter 8-digit UID...' :
                    'Search by name...'
                  }
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              {activeFilter === 'UID' && query.trim().length > 0 && !/^\d{8}$/.test(query.trim()) && (
                <p className="text-[11px] text-amber-400/70 mt-2 pl-1">Please enter 8 digits of the UID</p>
              )}
            </>
          )}
        </div>

        {/* Scrollable Results */}
        <div className="flex-1 overflow-y-auto custom-scrollbar px-6 py-4">

          {error && (
            <div className="w-full p-3 mb-4 rounded-xl bg-red-900/20 border border-red-500/30 flex items-center gap-2 text-red-200">
              <ShieldAlert size={16} className="text-red-400 flex-shrink-0" />
              <p className="text-xs font-medium">{error}</p>
            </div>
          )}

          {activeTab === 'friends' && friends.length === 0 && (
            <div className="w-full py-16 flex flex-col items-center justify-center text-gray-500">
              <Users size={32} className="mb-3 opacity-20" />
              <p className="text-sm font-medium mb-4">Your friend list is empty.</p>
              <button
                onClick={() => setActiveTab('directory')}
                className="px-4 py-2 bg-white/5 hover:bg-white/10 rounded-xl text-sm font-medium text-white transition-colors flex items-center gap-2"
              >
                <UserPlus size={16} /> Add Users to Friend List
              </button>
            </div>
          )}

          {activeTab === 'directory' && !loading && !error && (() => {
            const hasNotFound = visibleUsers.some(u => u.__notFound);
            const realUsers = visibleUsers.filter(u => !u.__notFound);
            if (hasNotFound) return (
              <div className="w-full py-16 flex flex-col items-center justify-center text-gray-500">
                <ShieldAlert size={32} className="mb-3 opacity-20" />
                <p className="text-sm font-medium">No user exists with that UID.</p>
              </div>
            );
            if (realUsers.length === 0 && !isBrowsing) return (
              <div className="w-full py-16 flex flex-col items-center justify-center text-gray-500">
                <Search size={32} className="mb-3 opacity-20" />
                <p className="text-sm font-medium">No users found.</p>
              </div>
            );
            return null;
          })()}

          <div className="flex flex-col gap-3">
            {(activeTab === 'friends' ? friends : visibleUsers.filter(u => !u.__notFound)).map((user) => {
              const isSelected = selectedIds.has(user.id);
              const isFriend = friends.some(f => f.id === user.id);
              
              return (
                <button
                  key={user.id}
                  onClick={(e) => onRecipientsSelected ? toggleSelect(user.id) : toggleFriend(user, e)}
                  className={`flex items-center gap-4 p-3.5 rounded-2xl border transition-all cursor-pointer text-left w-full outline-none focus:ring-2 focus:ring-indigo-500/40 ${
                    isSelected
                      ? 'bg-indigo-500/10 border-indigo-500/30 ring-1 ring-indigo-500/20'
                      : 'bg-white/[0.02] border-white/[0.03] hover:bg-white/[0.04] hover:border-white/10'
                  }`}
                >
                  {/* Avatar with check overlay */}
                  <div className="relative flex-shrink-0">
                    {user.dp ? (
                      <div className="relative">
                        <img src={user.dp} alt={user.name} className="w-10 h-10 rounded-full object-cover border border-white/10" />
                        {isSelected && (
                          <div className="absolute inset-0 bg-indigo-500/50 rounded-full flex items-center justify-center backdrop-blur-[2px]">
                            <Check size={16} className="text-white" />
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className={`w-10 h-10 rounded-full border flex items-center justify-center font-bold text-sm transition-all ${
                        isSelected
                          ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300'
                          : 'bg-indigo-500/10 border-indigo-500/20 text-indigo-300'
                      }`}>
                        {isSelected
                          ? <Check size={16} className="text-indigo-300" />
                          : user.name?.charAt(0).toUpperCase() || '?'
                        }
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col flex-1 min-w-0">
                    <h3 className={`text-[15px] font-bold truncate mb-0.5 transition-colors ${
                      isSelected ? 'text-indigo-100' : 'text-gray-100'
                    }`} title={user.name}>
                      {user.name || 'Unknown User'}
                    </h3>
                    <span className="flex items-center gap-1 font-mono text-[11px] text-gray-500">
                      <Hash size={10} className="flex-shrink-0" />
                      UID: {user.short_code}
                    </span>
                  </div>

                  {/* Friend Toggle Button */}
                  <div
                    onClick={(e) => toggleFriend(user, e)}
                    className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                      isFriend 
                        ? 'bg-indigo-500/20 text-indigo-300 hover:bg-red-500/20 hover:text-red-400' 
                        : 'bg-white/5 text-gray-400 hover:bg-white/10 hover:text-white'
                    }`}
                    title={isFriend ? "Remove from Friends" : "Add to Friends"}
                  >
                    {isFriend ? <UserMinus size={14} /> : <UserPlus size={14} />}
                  </div>

                  {isSelected && (
                    <div className="flex-shrink-0 w-5 h-5 rounded-full bg-indigo-500 flex items-center justify-center ml-2">
                      <Check size={11} className="text-white" />
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sticky Footer — confirm selection */}
        {hasSelection && (
          <div className="px-6 pb-6 pt-3 bg-gradient-to-t from-[#0a0a0c] to-transparent border-t border-white/[0.04]">
            {selectedIds.size < minSelection ? (
              <div className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl font-semibold text-sm transition-all bg-white/10 text-white/50 cursor-not-allowed">
                Select {minSelection - selectedIds.size} more...
              </div>
            ) : (
              <button
                onClick={() => onRecipientsSelected && onRecipientsSelected([...selectedIds])}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl font-semibold text-sm transition-all shadow-lg bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98] text-white shadow-indigo-500/20"
              >
                {maxSelection === 1 
                  ? `Confirm ${getSingleSelectedName()}` 
                  : `Continue with ${selectedIds.size} ${selectedIds.size === 1 ? 'person' : 'people'} →`
                }
              </button>
            )}
          </div>
        )}

      </div>
    </div>
  );
}
