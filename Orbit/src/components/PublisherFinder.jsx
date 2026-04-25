import React, { useState, useEffect, useCallback } from 'react';
import { Search, Hash, Mail, ShieldAlert, Loader2, BookOpen } from 'lucide-react';
import { PublisherFinderService } from '../services/PublisherFinderService';

export default function PublisherFinder() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isBrowsing, setIsBrowsing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeFilter, setActiveFilter] = useState('Name');
  const [manualMode, setManualMode] = useState(null);

  // Initial Load — Browse mode
  useEffect(() => {
    async function loadInitial() {
      try {
        setLoading(true);
        const data = await PublisherFinderService.browse();
        setResults(data);
        setIsBrowsing(true);
      } catch (err) {
        setError(err.message || 'Failed to connect to publisher directory.');
      } finally {
        setLoading(false);
      }
    }
    loadInitial();
  }, []);

  const executeSmartSearch = useCallback(async (searchQuery, overrideMode = null) => {
    try {
      setLoading(true);
      setError(null);
      const data = await PublisherFinderService.search(searchQuery, overrideMode);
      setResults(data);
      setIsBrowsing(false);
    } catch (err) {
      setError('Search interrupted: Datastore offline or invalid format.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Debounced search trigger
  useEffect(() => {
    const trimmedQuery = query.trim();

    if (trimmedQuery === '') {
      if (!isBrowsing) {
        setLoading(true);
        PublisherFinderService.browse()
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

  // Auto-sniff filter pill (unless manually overridden)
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

  return (
    <div className="flex items-center justify-center w-full h-full min-h-[600px]">
      {/* Mobile-Inspired Portrait Container — matches UserFinder layout */}
      <div className="w-full max-w-sm h-[70vh] min-h-[550px] max-h-[800px] flex flex-col bg-[#0a0a0c]/80 border border-white/10 rounded-[2.5rem] shadow-2xl backdrop-blur-2xl overflow-hidden relative">

        {/* Sticky Header */}
        <div className="sticky top-0 z-20 flex flex-col px-6 pt-8 pb-4 bg-gradient-to-b from-[#131118] to-[#131118]/80 backdrop-blur-xl border-b border-white/[0.04]">
          <div className="flex items-center justify-between mb-4">
            <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
              <BookOpen size={20} className="text-violet-400" />
              Publisher Finder
            </h1>
            {loading && <Loader2 size={16} className="text-gray-400 animate-spin" />}
          </div>

          <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-2">Search publishers by:</p>
          <div className="flex gap-2 mb-4">
            {['Name', 'Email', 'UID'].map(filter => (
              <button
                key={filter}
                onClick={() => handleFilterClick(filter)}
                className={`px-3 py-1 text-xs font-semibold rounded-full transition-all border cursor-pointer outline-none focus:ring-2 focus:ring-violet-500/50 ${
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
                activeFilter === 'Email' ? 'Search by email (e.g. pub@)...' :
                activeFilter === 'UID' ? 'Search 8-digit short code...' :
                'Search by publisher name...'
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

          {results.length === 0 && !loading && !error && (
            <div className="w-full py-16 flex flex-col items-center justify-center text-gray-500">
              <Search size={32} className="mb-3 opacity-20" />
              <p className="text-sm font-medium">No publishers found.</p>
            </div>
          )}

          <div className="flex flex-col gap-3">
            {results.map((publisher) => (
              <div
                key={publisher.publisher_id}
                className="flex items-center gap-4 p-3.5 rounded-2xl bg-white/[0.02] border border-white/[0.03] hover:bg-white/[0.04] hover:border-white/10 transition-all cursor-default"
              >
                <div className="w-10 h-10 rounded-full bg-violet-500/10 border border-violet-500/20 flex flex-shrink-0 items-center justify-center text-violet-300 font-bold text-sm">
                  {publisher.full_name?.charAt(0).toUpperCase() || '?'}
                </div>

                <div className="flex flex-col flex-1 min-w-0">
                  <h3 className="text-[15px] font-bold text-gray-100 truncate mb-0.5" title={publisher.full_name}>
                    {publisher.full_name || 'Unknown Publisher'}
                  </h3>
                  <div className="flex items-center gap-2 text-[11px] text-gray-500 truncate">
                    <span className="flex items-center gap-1 min-w-0 truncate" title={publisher.email}>
                      <Mail size={10} className="flex-shrink-0" />
                      <span className="truncate">{publisher.email || 'No email'}</span>
                    </span>
                    <span className="opacity-40 flex-shrink-0">•</span>
                    <span className="flex items-center gap-0.5 font-mono text-gray-400 flex-shrink-0">
                      <Hash size={10} />
                      {publisher.short_code}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>

        </div>
      </div>
    </div>
  );
}
