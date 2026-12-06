/**
 * AutoColourPanel.jsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Drop-in "Auto-colour" panel for the Mind Map Creator.
 *
 * INTEGRATION — three steps:
 *
 *  1. Copy autoColour.js and AutoColourPanel.jsx into your project.
 *
 *  2. In your main canvas / toolbar component, mount this panel:
 *
 *       import AutoColourPanel from './AutoColourPanel';
 *
 *       <AutoColourPanel
 *         nodes={nodes}
 *         edges={edges}
 *         layout={currentLayout}        // e.g. 'radial'
 *         theme={currentThemeId}        // e.g. 'dark'
 *         onApply={(newNodes, newEdges) => {
 *           setNodes(newNodes);
 *           setEdges(newEdges);
 *         }}
 *       />
 *
 *  3. The component is fully self-contained. It renders a floating panel
 *     with an Auto-colour button, mood selector, and mode toggle.
 *     No external CSS dependencies beyond what's inline.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { useState, useCallback } from "react";
import { autoColour, MOODS, MODES } from "./autoColour.js";

// ─── Inline styles (glass-dark aesthetic, matches app visual language) ────────
const css = {
  panel: {
    position: 'absolute',
    bottom: '80px',
    right: '20px',
    width: '260px',
    background: 'rgba(19, 21, 31, 0.94)',
    backdropFilter: 'blur(12px)',
    WebkitBackdropFilter: 'blur(12px)',
    border: '1px solid rgba(255,255,255,0.10)',
    borderRadius: '16px',
    padding: '16px',
    boxShadow: '0 8px 32px rgba(0,0,0,0.48), 0 1px 0 rgba(255,255,255,0.06) inset',
    color: '#e2e8f0',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    fontSize: '13px',
    zIndex: 9999,
    userSelect: 'none',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    marginBottom: '14px',
  },
  headerIcon: {
    width: '28px',
    height: '28px',
    borderRadius: '8px',
    background: 'linear-gradient(135deg, #6c63ff, #a78bfa)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '14px',
    boxShadow: '0 0 10px rgba(108,99,255,0.5)',
    flexShrink: 0,
  },
  headerText: {
    fontWeight: '600',
    fontSize: '14px',
    color: '#f1f5f9',
    letterSpacing: '0.01em',
  },
  label: {
    fontSize: '11px',
    fontWeight: '600',
    letterSpacing: '0.06em',
    textTransform: 'uppercase',
    color: '#64748b',
    marginBottom: '6px',
    marginTop: '12px',
  },
  chipGroup: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '5px',
  },
  chip: (selected) => ({
    padding: '4px 10px',
    borderRadius: '20px',
    border: `1px solid ${selected ? 'rgba(108,99,255,0.7)' : 'rgba(255,255,255,0.1)'}`,
    background: selected ? 'rgba(108,99,255,0.25)' : 'rgba(255,255,255,0.04)',
    color: selected ? '#a78bfa' : '#94a3b8',
    fontSize: '12px',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
    fontWeight: selected ? '600' : '400',
  }),
  divider: {
    height: '1px',
    background: 'rgba(255,255,255,0.07)',
    margin: '14px 0',
  },
  toggleRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: '12px',
  },
  toggleLabel: {
    fontSize: '12px',
    color: '#94a3b8',
    lineHeight: 1.4,
  },
  toggle: (active) => ({
    width: '34px',
    height: '18px',
    borderRadius: '9px',
    background: active ? '#6c63ff' : 'rgba(255,255,255,0.12)',
    position: 'relative',
    cursor: 'pointer',
    transition: 'background 0.2s ease',
    flexShrink: 0,
    border: 'none',
    outline: 'none',
  }),
  toggleKnob: (active) => ({
    position: 'absolute',
    top: '2px',
    left: active ? '18px' : '2px',
    width: '14px',
    height: '14px',
    borderRadius: '50%',
    background: '#fff',
    transition: 'left 0.2s ease',
    boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
  }),
  applyBtn: (running) => ({
    width: '100%',
    marginTop: '14px',
    padding: '10px 0',
    borderRadius: '10px',
    border: 'none',
    background: running
      ? 'rgba(108,99,255,0.3)'
      : 'linear-gradient(135deg, #6c63ff 0%, #a78bfa 100%)',
    color: '#fff',
    fontWeight: '700',
    fontSize: '13px',
    letterSpacing: '0.02em',
    cursor: running ? 'not-allowed' : 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '7px',
    boxShadow: running ? 'none' : '0 0 18px rgba(108,99,255,0.4)',
    transition: 'all 0.2s ease',
    outline: 'none',
  }),
  toast: (visible) => ({
    position: 'fixed',
    bottom: '30px',
    left: '50%',
    transform: `translateX(-50%) translateY(${visible ? '0' : '12px'})`,
    opacity: visible ? 1 : 0,
    background: 'rgba(19,21,31,0.96)',
    border: '1px solid rgba(108,99,255,0.4)',
    borderRadius: '10px',
    padding: '9px 18px',
    color: '#a78bfa',
    fontWeight: '600',
    fontSize: '13px',
    pointerEvents: 'none',
    transition: 'all 0.25s ease',
    zIndex: 99999,
    whiteSpace: 'nowrap',
    backdropFilter: 'blur(8px)',
  }),
  preview: {
    display: 'flex',
    gap: '4px',
    marginTop: '10px',
    height: '6px',
    borderRadius: '3px',
    overflow: 'hidden',
  },
};

// Palette preview swatches per mood
const MOOD_PREVIEW_COLORS = {
  auto:      ['#6c63ff','#f43f5e','#10b981','#3b82f6','#f59e0b','#ec4899'],
  energetic: ['#6c63ff','#f43f5e','#10b981','#3b82f6','#f59e0b','#ec4899'],
  calm:      ['#5b7fa6','#7c9e87','#a07c9e','#9e7c5b','#5b7a9e','#7d9e7c'],
  focus:     ['#2563eb','#7c3aed','#0891b2','#047857','#1d4ed8','#6d28d9'],
  creative:  ['#ff6b6b','#6bcb77','#ff6bcd','#ffd93d','#ff9f43','#a29bfe'],
};

// ─── Component ────────────────────────────────────────────────────────────────
export default function AutoColourPanel({ nodes = [], edges = [], layout = 'radial', theme = 'dark', onApply }) {
  const [mood, setMood]             = useState('auto');
  const [preserveCustom, setPreserveCustom] = useState(true);
  const [running, setRunning]       = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMsg, setToastMsg]     = useState('');

  const showToast = (msg) => {
    setToastMsg(msg);
    setToastVisible(true);
    setTimeout(() => setToastVisible(false), 2200);
  };

  const handleApply = useCallback(() => {
    if (running || !nodes.length) return;
    setRunning(true);

    // Yield to paint before heavy computation
    requestAnimationFrame(() => {
      try {
        const { nodes: newNodes, edges: newEdges } = autoColour(nodes, edges, {
          layout,
          theme,
          mode: preserveCustom ? 'smart' : 'recolor-all',
          mood,
        });
        onApply(newNodes, newEdges);

        const changed = newNodes.filter((n, i) => {
          const oldStyle = JSON.stringify(nodes[i]?.style ?? {});
          const newStyle = JSON.stringify(n.style ?? {});
          return oldStyle !== newStyle;
        }).length;

        showToast(`✦ Coloured ${changed} node${changed !== 1 ? 's' : ''}`);
      } catch (err) {
        console.error('[AutoColour] Error:', err);
        showToast('Something went wrong');
      } finally {
        setRunning(false);
      }
    });
  }, [nodes, edges, layout, theme, mood, preserveCustom, onApply, running]);

  const previewColors = MOOD_PREVIEW_COLORS[mood] || MOOD_PREVIEW_COLORS.auto;

  return (
    <>
      <div style={css.panel}>

        {/* Header */}
        <div style={css.header}>
          <div style={css.headerIcon}>✦</div>
          <span style={css.headerText}>Auto-colour</span>
        </div>

        {/* Mood selector */}
        <div style={css.label}>Mood</div>
        <div style={css.chipGroup}>
          {MOODS.map(m => (
            <button
              key={m.id}
              title={m.description}
              style={css.chip(mood === m.id)}
              onClick={() => setMood(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Palette preview */}
        <div style={css.preview}>
          {previewColors.map((c, i) => (
            <div key={i} style={{ flex: 1, background: c, borderRadius: '2px' }} />
          ))}
        </div>

        <div style={css.divider} />

        {/* Preserve custom styles toggle */}
        <div style={css.toggleRow}>
          <span style={css.toggleLabel}>
            Preserve manually styled nodes
          </span>
          <button
            style={css.toggle(preserveCustom)}
            onClick={() => setPreserveCustom(p => !p)}
            aria-pressed={preserveCustom}
            aria-label="Preserve custom styles"
          >
            <div style={css.toggleKnob(preserveCustom)} />
          </button>
        </div>

        {/* Apply button */}
        <button
          style={css.applyBtn(running)}
          onClick={handleApply}
          disabled={running}
        >
          {running ? (
            <>
              <SpinnerIcon />
              Colouring…
            </>
          ) : (
            <>
              ✦ Auto-colour
            </>
          )}
        </button>

      </div>

      {/* Toast */}
      <div style={css.toast(toastVisible)} aria-live="polite">
        {toastMsg}
      </div>
    </>
  );
}

function SpinnerIcon() {
  return (
    <svg
      width="14" height="14" viewBox="0 0 14 14"
      style={{ animation: 'autoColourSpin 0.7s linear infinite' }}
    >
      <style>{`@keyframes autoColourSpin { to { transform: rotate(360deg); } }`}</style>
      <circle cx="7" cy="7" r="5.5" fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="2"/>
      <path d="M7 1.5 A5.5 5.5 0 0 1 12.5 7" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round"/>
    </svg>
  );
}
