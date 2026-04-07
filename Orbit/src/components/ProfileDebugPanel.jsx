import React, { useState, useEffect } from 'react';
import { fetchRawProfile } from '../utils/feedLoader';
import { getResolvedUserId } from '../utils/resourceLibrarySession';
import { flushSync } from '../utils/interestSyncScheduler';

// Simple relative time helper
function relativeTime(epochMs) {
  if (!epochMs) return 'Never';
  // convert unix epoch in seconds if it looks like seconds, else ms
  const ms = epochMs < 1e12 ? epochMs * 1000 : epochMs;
  const diffInSeconds = Math.floor((Date.now() - ms) / 1000);
  
  if (diffInSeconds < 60) return `${diffInSeconds} sec ago`;
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) return `${diffInMinutes} min ago`;
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) return `${diffInHours} hours ago`;
  return `${Math.floor(diffInHours / 24)} days ago`;
}

function ProgressBar({ label, value }) {
  // Value is expected to be [0, 1]
  const pct = Math.max(0, Math.min(value || 0, 1)) * 100;
  return (
    <div style={{ marginBottom: '8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '2px', color: '#9ca3af' }}>
        <span>{label}</span>
        <span>{value?.toFixed(2)}</span>
      </div>
      <div style={{ width: '100%', height: '6px', backgroundColor: '#374151', borderRadius: '3px', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', backgroundColor: '#60a5fa' }} />
      </div>
    </div>
  );
}

function ProfileContent({ profile }) {
  if (!profile) {
    return <div style={{ color: '#9ca3af', fontSize: '12px', padding: '12px 0' }}>No profile synced yet</div>;
  }

  // Tags
  const tagsPairs = Object.entries(profile.tag_weights || {}).sort((a, b) => b[1] - a[1]);
  const tagsToDisplay = tagsPairs.slice(0, 15);
  const extraTags = tagsPairs.length - 15;

  const maxTagWeight = tagsPairs.length ? tagsPairs[0][1] : 1;

  // Pubs
  const pubsPairs = Object.entries(profile.pub_affinity || {}).sort((a, b) => b[1] - a[1]);
  const pubsToDisplay = pubsPairs.slice(0, 10);
  const maxPubWeight = pubsPairs.length ? pubsPairs[0][1] : 1;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Timestamps */}
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#9ca3af' }}>
        <span>Synced: {relativeTime(profile.last_synced_at)}</span>
        <span>Updated: {relativeTime(profile.updated_at)}</span>
      </div>

      {/* Tags */}
      <div>
        <h4 style={{ margin: '0 0 6px 0', fontSize: '12px', color: '#d1d5db', borderBottom: '1px solid #374151', paddingBottom: '4px' }}>Top Tags ({tagsPairs.length})</h4>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
          {tagsToDisplay.map(([t, w]) => (
            <div key={t} style={{ fontSize: '10px', backgroundColor: '#374151', padding: '2px 6px', borderRadius: '4px', display: 'flex', alignItems: 'center', gap: '4px', color: '#e5e7eb' }}>
              <span>{t}</span>
              <div style={{ width: '20px', height: '4px', backgroundColor: '#1f2937', borderRadius: '2px' }}>
                <div style={{ height: '100%', backgroundColor: '#34d399', borderRadius: '2px', width: `${Math.min((w / maxTagWeight) * 100, 100)}%` }} />
              </div>
            </div>
          ))}
          {extraTags > 0 && <span style={{ fontSize: '10px', color: '#6b7280', alignSelf: 'center' }}>+{extraTags} more</span>}
        </div>
      </div>

      {/* Pubs */}
      <div>
        <h4 style={{ margin: '0 0 6px 0', fontSize: '12px', color: '#d1d5db', borderBottom: '1px solid #374151', paddingBottom: '4px' }}>Top Publishers ({pubsPairs.length})</h4>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
          {pubsToDisplay.map(([p, w]) => (
            <div key={p} style={{ fontSize: '10px', backgroundColor: '#374151', padding: '2px 6px', borderRadius: '4px', display: 'flex', alignItems: 'center', gap: '4px', color: '#e5e7eb' }}>
              <span style={{ maxWidth: '80px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p}</span>
              <div style={{ width: '20px', height: '4px', backgroundColor: '#1f2937', borderRadius: '2px' }}>
                <div style={{ height: '100%', backgroundColor: '#f472b6', borderRadius: '2px', width: `${Math.min((w / maxPubWeight) * 100, 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Scalars */}
      <div>
        <h4 style={{ margin: '0 0 6px 0', fontSize: '12px', color: '#d1d5db', borderBottom: '1px solid #374151', paddingBottom: '4px' }}>Derived Preferences</h4>
        <ProgressBar label="Quality Preference" value={profile.pref_quality} />
        <ProgressBar label="Freshness Preference" value={profile.pref_freshness} />
        <ProgressBar label="Engagement Depth" value={profile.engagement_depth} />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginTop: '6px' }}>
          <span style={{ color: '#9ca3af' }}>Session Type:</span>
          <span style={{ backgroundColor: '#4b5563', padding: '1px 6px', borderRadius: '4px', color: '#f3f4f6' }}>{profile.session_type}</span>
        </div>
      </div>
    </div>
  );
}

export default function ProfileDebugPanel() {
  // Hard return null in production. Using process.env natively if available, or Vite's.
  // We use typeof safety to prevent crashes if process doesn't exist.
  const isDev = (typeof process !== 'undefined' && process.env && process.env.NODE_ENV === 'development') 
             || (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.MODE === 'development');
             
  if (!isDev) {
    return null;
  }

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const uid = await getResolvedUserId();
      if (uid) {
        const raw = await fetchRawProfile(uid);
        setProfile(raw);
        setLastRefreshed(Date.now());
      }
    } catch (err) {
      console.warn("ProfileDebugPanel failed to load", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRefresh = () => {
    loadData();
  };

  const handleFlushSync = async () => {
    setLoading(true);
    await flushSync();
    setTimeout(() => {
      loadData();
    }, 800);
  };

  const panelStyle = {
    position: 'fixed',
    bottom: '20px',
    right: '20px',
    width: '320px',
    maxHeight: '80vh',
    overflowY: 'auto',
    backgroundColor: '#111827',
    border: '1px solid #374151',
    borderRadius: '8px',
    zIndex: 9999,
    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.5)',
    color: '#f9fafb',
    fontFamily: 'ui-sans-serif, system-ui, sans-serif',
    padding: '16px',
    userSelect: 'none'
  };

  return (
    <div style={panelStyle}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', borderBottom: '1px solid #374151', paddingBottom: '8px' }}>
        <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
          Interest Profile
          {loading && <span style={{ fontSize: '10px', color: '#10b981', fontStyle: 'italic', fontWeight: 'normal' }}>Refreshing...</span>}
        </h3>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button 
            onClick={handleFlushSync}
            disabled={loading}
            style={{ fontSize: '10px', padding: '4px 8px', backgroundColor: '#dc2626', color: 'white', border: 'none', borderRadius: '4px', cursor: loading ? 'not-allowed' : 'pointer' }}
          >
            Flush Sync
          </button>
          <button 
            onClick={handleRefresh}
            disabled={loading}
            style={{ fontSize: '10px', padding: '4px 8px', backgroundColor: '#4b5563', color: 'white', border: 'none', borderRadius: '4px', cursor: loading ? 'not-allowed' : 'pointer' }}
          >
            Refresh
          </button>
        </div>
      </div>

      <ProfileContent profile={profile} />
    </div>
  );
}
