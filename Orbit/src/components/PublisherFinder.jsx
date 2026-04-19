import React, { useState, useEffect, useCallback } from 'react';
import { Search, Hash, Mail, ShieldAlert, Loader2 } from 'lucide-react';
import { PublisherFinderService } from '../services/PublisherFinderService';

export default function PublisherFinder() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isBrowsing, setIsBrowsing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Initial Load - Browse mode (fetch exactly 50)
  useEffect(() => {
    async function loadInitial() {
      try {
        setLoading(true);
        const data = await PublisherFinderService.browse();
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

  // Smart Search Trigger
  const executeSmartSearch = useCallback(async (searchQuery) => {
    try {
      setLoading(true);
      setError(null);
      const data = await PublisherFinderService.search(searchQuery);
      setResults(data);
      setIsBrowsing(false);
    } catch (err) {
      setError('Search securely interrupted: Datastore offline or invalid format.');
    } finally {
      setLoading(false);
    }
  }, []);

  // 300ms Debounce + Min Length Evaluator
  useEffect(() => {
    const trimmedQuery = query.trim();
    
    // Automatic fallback to default Browse state when erased
    if (trimmedQuery === '') {
      if (!isBrowsing) {
        setLoading(true);
        PublisherFinderService.browse()
          .then(data => { setResults(data); setIsBrowsing(true); })
          .catch()
          .finally(() => setLoading(false));
      }
      return;
    }

    // Validation: Require > 2 chars unless it's a numeric mapping (like 8, 4829 for UID prefix search)
    const isNumberStr = /^\d+$/.test(trimmedQuery);
    if (!isNumberStr && trimmedQuery.length <= 2) {
      return; // Do nothing, wait for more chars
    }

    // Arm the 300ms Debounce
    const debounceTrigger = setTimeout(() => {
      executeSmartSearch(trimmedQuery);
    }, 300);

    return () => clearTimeout(debounceTrigger);
  }, [query, isBrowsing, executeSmartSearch]);

  return (
    <div className="w-full h-full min-h-[600px] flex flex-col p-8 bg-[#0a0a0c] text-white">
      {/* Search Header Container (Glassmorphism) */}
      <div className="flex flex-col gap-6 mb-8 sticky top-0 z-10 p-6 rounded-2xl bg-white/[0.02] border border-white/[0.05] shadow-2xl backdrop-blur-xl">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Platform Identity Resolver</h1>
          <p className="text-sm text-gray-400">Secure Smart Search: Enter a Name, Email, or 8-Digit UID.</p>
        </div>

        <div className="relative group">
          <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400 group-focus-within:text-white transition-colors">
            <Search size={20} />
          </div>
          <input
            type="text"
            className="w-full bg-[#131316] border border-white/10 rounded-xl py-4 pl-12 pr-4 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-white/20 focus:border-white/30 transition-all font-medium text-lg leading-none"
            placeholder="Search publishers securely via IPC bridge..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      {error && (
        <div className="w-full p-4 mb-6 rounded-xl bg-red-900/20 border border-red-500/30 flex items-center gap-3 text-red-200">
          <ShieldAlert size={20} className="text-red-400" />
          <p className="text-sm font-medium">{error}</p>
        </div>
      )}

      {/* Main Content Render */}
      <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
        <div className="flex items-center justify-between mb-4 px-2 tracking-widest text-gray-500">
          <h2 className="text-xs font-bold uppercase tracking-widest text-gray-500">
            {isBrowsing ? 'Global Registry Cache (50)' : 'Smart Search Resolution (Strict 6)'}
          </h2>
          {loading && <Loader2 size={16} className="text-gray-400 animate-spin" />}
        </div>

        {results.length === 0 && !loading && !error && (
          <div className="w-full py-20 flex flex-col items-center justify-center text-gray-500">
            <Search size={48} className="mb-4 opacity-20" />
            <p className="text-lg font-medium">No valid publisher payloads resolved.</p>
          </div>
        )}

        {/* 6-Card Strict Render */}
        <div className={`grid gap-4 ${isBrowsing ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1 md:grid-cols-2'}`}>
          {results.map((publisher) => (
            <div 
              key={publisher.publisher_id} 
              className="flex flex-col p-6 rounded-2xl bg-[#131118]/50 border border-white/[0.04] hover:bg-[#1a1721] hover:border-white/10 transition-all cursor-default group relative overflow-hidden"
            >
              <div className="absolute inset-0 bg-gradient-to-br from-white/[0.03] to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />

              <div className="flex items-center justify-between mb-4">
                <div className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-white/50 font-bold group-hover:text-white group-hover:border-white/20 transition-all">
                  {publisher.full_name?.charAt(0).toUpperCase() || '?'}
                </div>
                {/* Visual UID Focus as requested */}
                <div className="px-3 py-1 bg-white/[0.05] rounded-lg border border-white/10 font-mono text-sm tracking-widest text-white group-hover:bg-white/10 transition-colors flex items-center gap-1.5 shadow-[0_0_10px_rgba(255,255,255,0.05)]">
                  <Hash size={12} className="opacity-70" />
                  <span className="font-semibold">{publisher.short_code}</span>
                </div>
              </div>

              <h3 className="text-lg font-semibold text-gray-100 mb-1 truncate clamp-1" title={publisher.full_name}>
                {publisher.full_name}
              </h3>
              <p className="text-sm text-gray-500 flex items-center gap-2 truncate" title={publisher.email}>
                <Mail size={14} />
                {publisher.email}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
