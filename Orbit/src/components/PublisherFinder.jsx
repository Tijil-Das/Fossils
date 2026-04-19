import React, { useState, useEffect, useCallback } from 'react';
import { Search, Hash, Mail, User, ShieldAlert, Loader2 } from 'lucide-react';
import { PublisherFinderService } from '../services/PublisherFinderService';

export default function PublisherFinder() {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('name'); // 'name', 'email', 'uid'
  const [results, setResults] = useState([]);
  const [isBrowsing, setIsBrowsing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Initial Load - Browse mode
  useEffect(() => {
    async function loadInitial() {
      try {
        setLoading(true);
        const data = await PublisherFinderService.getInitialBrowse(0);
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

  // Search trigger
  const handleSearch = useCallback(async (searchQuery, searchMode) => {
    if (!searchQuery || searchQuery.trim() === '') {
      // Revert to browse mode if erased
      try {
        setLoading(true);
        const data = await PublisherFinderService.getInitialBrowse(0);
        setResults(data);
        setIsBrowsing(true);
      } catch(err) {} finally { setLoading(false); }
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const data = await PublisherFinderService.searchPublishers(searchQuery, searchMode);
      setResults(data);
      setIsBrowsing(false);
    } catch (err) {
      setError('Search strictly interrupted: Datastore offline or invalid format.');
    } finally {
      setLoading(false);
    }
  }, []);

  // Debounced input detection
  useEffect(() => {
    const handler = setTimeout(() => {
      if (query.trim() !== '') {
        handleSearch(query, mode);
      } else if (!isBrowsing && query.trim() === '') {
        handleSearch('', mode);
      }
    }, 400);

    return () => clearTimeout(handler);
  }, [query, mode, handleSearch]);

  const ModeToggleButton = ({ activeMode, icon: Icon, label }) => (
    <button
      onClick={() => setMode(activeMode)}
      className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all duration-300 backdrop-blur-sm ${
        mode === activeMode 
          ? 'bg-white/10 text-white shadow-[0_0_15px_rgba(255,255,255,0.1)] border border-white/20' 
          : 'bg-transparent text-gray-400 hover:bg-white/5 hover:text-gray-200 border border-transparent'
      }`}
    >
      <Icon size={16} />
      {label}
    </button>
  );

  return (
    <div className="w-full h-full min-h-[600px] flex flex-col p-8 bg-[#0a0a0c] text-white">
      {/* Header section with Glassmorphism */}
      <div className="flex flex-col gap-6 mb-8 sticky top-0 z-10 p-6 rounded-2xl bg-white/[0.02] border border-white/[0.05] shadow-2xl backdrop-blur-xl">
        <div className="flex justify-between items-end">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-white mb-2">Publisher Directory</h1>
            <p className="text-sm text-gray-400">Zero-latency global identity resolution.</p>
          </div>
          
          <div className="flex gap-2">
            <ModeToggleButton activeMode="name" icon={User} label="Name" />
            <ModeToggleButton activeMode="email" icon={Mail} label="Email" />
            <ModeToggleButton activeMode="uid" icon={Hash} label="UID Code" />
          </div>
        </div>

        <div className="relative group">
          <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-gray-400 group-focus-within:text-white transition-colors">
            <Search size={20} />
          </div>
          <input
            type="text"
            className="w-full bg-[#131316] border border-white/10 rounded-xl py-4 pl-12 pr-4 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-white/20 focus:border-white/30 transition-all font-medium text-lg leading-none"
            placeholder={`Search identity payload by ${mode.toUpperCase()}...`}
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

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
        <div className="flex items-center justify-between mb-4 px-2">
          <h2 className="text-xs font-bold uppercase tracking-widest text-gray-500">
            {isBrowsing ? 'Global Browse (Top 50)' : 'Search Results (Strict Top 6)'}
          </h2>
          {loading && <Loader2 size={16} className="text-gray-400 animate-spin" />}
        </div>

        {results.length === 0 && !loading && !error && (
          <div className="w-full py-20 flex flex-col items-center justify-center text-gray-500">
            <Search size={48} className="mb-4 opacity-20" />
            <p className="text-lg font-medium">No identities resolved for parameters.</p>
          </div>
        )}

        {/* Results Grid - Strict 6 cards OR list flow, dynamically gridded */}
        <div className={`grid gap-4 ${isBrowsing ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1 md:grid-cols-2'}`}>
          {results.map((publisher) => (
            <div 
              key={publisher.publisher_id} 
              className="flex flex-col p-6 rounded-2xl bg-[#131118]/50 border border-white/[0.04] hover:bg-[#1a1721] hover:border-white/10 transition-all cursor-default group relative overflow-hidden"
            >
              {/* Subtle glass lighting effect on hover */}
              <div className="absolute inset-0 bg-gradient-to-br from-white/[0.03] to-transparent opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />

              <div className="flex items-center justify-between mb-4">
                <div className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-white/50 font-bold group-hover:text-white group-hover:border-white/20 transition-all">
                  {publisher.full_name?.charAt(0).toUpperCase() || '?'}
                </div>
                {/* 8 Digit Uniform ID strictly preserved mapping */}
                <div className="px-3 py-1 bg-black/40 rounded-lg border border-white/5 font-mono text-sm tracking-wider text-gray-300 group-hover:text-white transition-colors flex items-center gap-1.5">
                  <Hash size={12} className="opacity-50" />
                  {publisher.short_code}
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
