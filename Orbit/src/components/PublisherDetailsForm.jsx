import React, { useState, useEffect } from 'react';
import { User, ChevronDown, Globe, Check, X, MapPin } from 'lucide-react';
import { getCurrentAccount } from '../utils/store';
import { WORLD_COUNTRIES, getStatesForCountry } from '../data/regionData';

// ── Small sub-components ────────────────────────────────────────────────────

/** Circular avatar with graceful fallback chain */
function Avatar({ src, name, size = 56 }) {
  const [imgSrc, setImgSrc] = useState(src || null);

  useEffect(() => {
    setImgSrc(src || null);
  }, [src]);

  return (
    <div
      className="rounded-full overflow-hidden bg-zinc-800 flex items-center justify-center border-2 border-zinc-700 flex-shrink-0"
      style={{ width: size, height: size }}
    >
      {imgSrc ? (
        <img
          src={imgSrc}
          alt={name}
          className="w-full h-full object-cover"
          onError={() => setImgSrc(null)}
        />
      ) : (
        <User size={Math.round(size * 0.4)} className="text-zinc-500" />
      )}
    </div>
  );
}

/** Styled select wrapper */
function SelectField({ value, onChange, children, icon: Icon, placeholder }) {
  return (
    <div className="relative">
      {Icon && (
        <Icon
          size={14}
          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none z-10"
        />
      )}
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className={`w-full bg-black border border-zinc-800 rounded-lg ${Icon ? 'pl-9' : 'pl-4'} pr-9 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500/60 transition-colors appearance-none`}
      >
        <option value="" disabled>{placeholder}</option>
        {children}
      </select>
      <ChevronDown
        size={14}
        className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none z-10"
      />
    </div>
  );
}

// ── Main Component ──────────────────────────────────────────────────────────

/**
 * PublisherDetailsForm
 *
 * Shown when the user has approved the publisher note but hasn't
 * yet created a publisher_profile row.
 *
 * Props:
 *   isOpen        boolean
 *   isLoading     boolean  — disables Finish while completeForm() runs
 *   error         string   — error message from gate
 *   authSession   object   — supabase session (for email / avatar_url)
 *   authProfile   object   — profiles row (for full_name)
 *   onComplete    fn(data) — calls gate.completeForm({ publisherName, description, region })
 *   onClose       fn       — calls gate.closeGate()
 */
export default function PublisherDetailsForm({
  isOpen,
  isLoading,
  error,
  authSession,
  authProfile,
  onComplete,
  onClose,
}) {
  const [pubName,     setPubName]     = useState('');
  const [description, setDescription] = useState('');
  const [country,     setCountry]     = useState('');
  const [state,       setState]       = useState('');
  const [stateInput,  setStateInput]  = useState('');
  const [avatarSrc,   setAvatarSrc]   = useState(null);

  // ── Initialise fields when modal opens ───────────────────────────────────
  useEffect(() => {
    if (!isOpen) return;

    // Name: prefer profile row, then auth metadata
    const initialName =
      authProfile?.full_name ||
      authSession?.user?.user_metadata?.full_name ||
      '';
    setPubName(initialName);
    setDescription('');
    setCountry('');
    setState('');
    setStateInput('');

    // Load avatar — local Electron store first, then Google URL, then default
    const loadAvatar = async () => {
      try {
        const accountName = getCurrentAccount();
        const pic = await window.electron?.invoke('get-profile-picture', accountName);
        if (pic) { setAvatarSrc(pic); return; }
      } catch { /* ignore */ }

      const googleAvatar = authSession?.user?.user_metadata?.avatar_url;
      if (googleAvatar) { setAvatarSrc(googleAvatar); return; }

      setAvatarSrc('./Student.png');
    };

    loadAvatar();
  }, [isOpen, authProfile, authSession]);

  // ── Reset state selection when country changes ────────────────────────────
  useEffect(() => {
    setState('');
    setStateInput('');
  }, [country]);

  if (!isOpen) return null;

  // Derived
  const stateList   = country ? getStatesForCountry(country) : null;
  const displayName = pubName.trim() || authProfile?.full_name || 'Publisher';
  const email       = authProfile?.email || authSession?.user?.email || '';

  // Validation: name + country required
  const canFinish = pubName.trim() && country;

  const handleFinish = () => {
    const regionState = stateList ? state : stateInput.trim();
    const region = regionState ? `${regionState}, ${country}` : country;
    onComplete({ publisherName: pubName.trim(), description: description.trim(), region });
  };

  return (
    <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-[#0f0f0f] border border-zinc-800 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">

        {/* ── Header ── */}
        <div className="px-6 pt-6 pb-4 border-b border-zinc-800/80 flex-shrink-0 flex items-start justify-between">
          <div>
            <h2 className="text-xl font-bold text-white">Publisher Profile</h2>
            <p className="text-zinc-500 text-sm mt-0.5">Set up your public publisher identity</p>
          </div>
          <button
            onClick={onClose}
            disabled={isLoading}
            className="p-1.5 text-zinc-600 hover:text-zinc-300 rounded-lg hover:bg-zinc-800/60 transition-all mt-0.5 flex-shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* ── Scrollable Body ── */}
        <div className="overflow-y-auto flex-1 px-6 py-5 space-y-5">

          {/* Orbit Account card — live-updates as pubName changes */}
          <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-4 flex items-center gap-4">
            <Avatar src={avatarSrc} name={displayName} size={54} />
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-white truncate text-base leading-tight">
                {displayName}
              </p>
              <p className="text-zinc-500 text-sm truncate mt-0.5">{email}</p>
              <span className="inline-block text-[10px] font-semibold text-blue-400/70 tracking-wider uppercase mt-1 bg-blue-500/10 px-2 py-0.5 rounded-full">
                Orbit Account
              </span>
            </div>
          </div>

          {/* ── Publisher Name ── */}
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">
              Publisher Name{' '}
              <span className="text-red-400">*</span>
              <span className="text-zinc-600 font-normal ml-1.5 text-xs">(Same as Orbit Account)</span>
            </label>
            <input
              type="text"
              value={pubName}
              onChange={e => setPubName(e.target.value)}
              placeholder="Your publisher name"
              className="w-full bg-black border border-zinc-800 rounded-lg px-4 py-2.5 text-white placeholder-zinc-600 focus:outline-none focus:border-blue-500/60 transition-colors text-sm"
            />
          </div>

          {/* ── Publisher Description ── */}
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">
              Publisher Description
              <span className="text-zinc-600 font-normal ml-1.5 text-xs">(optional)</span>
            </label>
            <textarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="Describe yourself as a Publisher"
              rows={3}
              className="w-full bg-black border border-zinc-800 rounded-lg px-4 py-2.5 text-white placeholder-zinc-600/60 resize-none focus:outline-none focus:border-blue-500/60 transition-colors text-sm"
            />
          </div>

          {/* ── Region ── */}
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">
              Region{' '}
              <span className="text-red-400">*</span>
            </label>

            <div className="space-y-2">
              {/* Country */}
              <SelectField
                value={country}
                onChange={setCountry}
                icon={Globe}
                placeholder="Select Country"
              >
                {WORLD_COUNTRIES.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </SelectField>

              {/* State / Province */}
              {country && (
                stateList ? (
                  <SelectField
                    value={state}
                    onChange={setState}
                    icon={MapPin}
                    placeholder="Select State / Province"
                  >
                    {stateList.map(s => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </SelectField>
                ) : (
                  <div className="relative">
                    <MapPin
                      size={14}
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none"
                    />
                    <input
                      type="text"
                      value={stateInput}
                      onChange={e => setStateInput(e.target.value)}
                      placeholder="State / Province (optional)"
                      className="w-full bg-black border border-zinc-800 rounded-lg pl-9 pr-4 py-2.5 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-blue-500/60 transition-colors"
                    />
                  </div>
                )
              )}
            </div>
          </div>

          {/* Error message */}
          {error && (
            <div className="px-4 py-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">
              {error}
            </div>
          )}
        </div>

        {/* ── Footer ── */}
        <div className="px-6 pb-6 pt-4 border-t border-zinc-800/80 flex-shrink-0 flex flex-col gap-2">
          <button
            onClick={handleFinish}
            disabled={!canFinish || isLoading}
            className="w-full py-3 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-500 hover:to-blue-400 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold rounded-xl transition-all active:scale-[0.98] shadow-lg shadow-blue-500/20 flex items-center justify-center gap-2 text-sm"
          >
            {isLoading ? (
              <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <Check size={16} />
            )}
            Finish
          </button>

          <button
            onClick={onClose}
            disabled={isLoading}
            className="w-full py-2.5 text-zinc-600 hover:text-zinc-300 font-medium text-sm transition-colors rounded-xl hover:bg-zinc-900/50"
          >
            Cancel
          </button>
        </div>

      </div>
    </div>
  );
}
