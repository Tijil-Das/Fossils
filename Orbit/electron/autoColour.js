/**
 * autoColour.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Advanced Auto-Colouration Engine for Mind Map Creator
 * Pure colour-theory implementation — zero AI dependency.
 *
 * INTEGRATION:
 *   import { autoColour } from './autoColour.js';
 *
 *   const updatedNodes = autoColour(nodes, edges, {
 *     layout   : 'radial',          // current layout pattern string
 *     theme    : 'dark',            // 'dark' | 'light' | 'forest' | 'ocean' | 'paper'
 *     mode     : 'smart',           // 'smart' | 'recolor-all'
 *     mood     : 'auto',            // 'auto' | 'energetic' | 'calm' | 'focus' | 'creative'
 *   });
 *
 *   // updatedNodes is a NEW array — nodes the user already hand-styled are
 *   // left untouched when mode === 'smart'.
 *   // Replace your nodes array with updatedNodes and re-render.
 * ─────────────────────────────────────────────────────────────────────────────
 */

// ─── 1. COLOUR MATH PRIMITIVES ───────────────────────────────────────────────

/** hex → [r,g,b] 0-255 */
function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3
    ? h.split('').map(c => c + c).join('')
    : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** [r,g,b] 0-255 → hex */
function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
}

/** [r,g,b] → [h 0-360, s 0-1, l 0-1] */
function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  switch (max) {
    case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
    case g: h = ((b - r) / d + 2) / 6; break;
    default: h = ((r - g) / d + 4) / 6;
  }
  return [h * 360, s, l];
}

/** [h 0-360, s 0-1, l 0-1] → [r,g,b] 0-255 */
function hslToRgb([h, s, l]) {
  h /= 360;
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

/** Adjust lightness of a hex colour */
function adjustL(hex, deltaL) {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  return rgbToHex(hslToRgb([h, s, Math.max(0, Math.min(1, l + deltaL))]));
}

/** Adjust saturation of a hex colour */
function adjustS(hex, deltaS) {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  return rgbToHex(hslToRgb([h, Math.max(0, Math.min(1, s + deltaS)), l]));
}

/** Rotate hue by degrees */
function rotateHue(hex, degrees) {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  return rgbToHex(hslToRgb([(h + degrees + 360) % 360, s, l]));
}

/** Mix two hex colours, weight 0-1 towards b */
function mixHex(a, b, t = 0.5) {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex([r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t]);
}

/** Build a CSS linear-gradient from two hex stops */
function makeGradient(hex1, hex2, angleDeg = 135) {
  return `linear-gradient(${angleDeg}deg, ${hex1} 0%, ${hex2} 100%)`;
}

/** Perceived luminance (WCAG) */
function luminance(hex) {
  return hexToRgb(hex).map(v => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }).reduce((acc, c, i) => acc + c * [0.2126, 0.7152, 0.0722][i], 0);
}

/** WCAG contrast ratio between two hex colours */
function contrastRatio(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function ensureContrastForWhiteText(hex) {
  let color = hex;
  for (let i = 0; i < 10; i++) {
    if (contrastRatio(color, '#ffffff') >= 3.2) {
      break;
    }
    color = adjustL(color, -0.05);
  }
  return color;
}

// ─── 2. PALETTE LIBRARIES ────────────────────────────────────────────────────
// Every colour here is pre-screened: saturation ≥ 55%, not muddy, not neon-flat.
// Arranged as [primary, secondary] gradient pairs.

const PALETTE_VIVID = ['#6c63ff', '#f43f5e', '#10b981', '#3b82f6', '#f59e0b', '#ec4899'];
const PALETTE_CALM = ['#5b7fa6', '#7c9e87', '#a07c9e', '#9e7c5b', '#5b7a9e', '#7d9e7c'];
const PALETTE_FOCUS = ['#2563eb', '#7c3aed', '#0891b2', '#047857', '#1d4ed8', '#6d28d9'];
const PALETTE_CREATIVE = ['#ff6b6b', '#6bcb77', '#ff6bcd', '#ffd93d', '#ff9f43', '#a29bfe'];

// ─── 3. THEME PROFILES ───────────────────────────────────────────────────────
// Root node special treatments per global theme
const THEME_ROOT_STYLE = {
  dark:   { color: '#6c63ff', glow: true,  border: '#8b7cf7', borderWidth: 2 },
  light:  { color: '#3b82f6', glow: false, border: '#2563eb', borderWidth: 2 },
  forest: { color: '#10b981', glow: true,  border: '#059669', borderWidth: 2 },
  ocean:  { color: '#0891b2', glow: true,  border: '#0ea5e9', borderWidth: 2 },
  paper:  { color: '#f59e0b', glow: false, border: '#d97706', borderWidth: 2 },
};

// Per-theme: lightness adjustment for deeper depth levels, and text colour
const THEME_DEPTH_CONFIG = {
  dark:   { darkenPerLevel: 0.06, textColor: '#ffffff', borderBase: 'dark' },
  light:  { darkenPerLevel: 0.04, textColor: '#ffffff', borderBase: 'light' },
  forest: { darkenPerLevel: 0.05, textColor: '#ffffff', borderBase: 'dark' },
  ocean:  { darkenPerLevel: 0.05, textColor: '#ffffff', borderBase: 'dark' },
  paper:  { darkenPerLevel: 0.03, textColor: '#ffffff', borderBase: 'light' },
};

// ─── 4. LAYOUT STRATEGY MAP ──────────────────────────────────────────────────
// Each layout gets a named colour strategy and gradient angle preference
const LAYOUT_STRATEGY = {
  'radial':          { strategy: 'subtree-hue-wheel',  angle: 135 },
  'tree-horizontal': { strategy: 'depth-lightness',    angle: 90  },
  'tree-vertical':   { strategy: 'depth-lightness',    angle: 180 },
  'tree-binary':     { strategy: 'binary-split',       angle: 135 },
  'fishbone':        { strategy: 'fishbone-alternate', angle: 160 },
  'quadrant':        { strategy: 'quadrant-fixed',     angle: 135 },
  'list-vertical':   { strategy: 'depth-lightness',    angle: 90  },
  'sequence':        { strategy: 'sequence-timeline',  angle: 90  },
  'smartAutoLayout': { strategy: 'subtree-hue-wheel',  angle: 135 },
};

// ─── 5. MOOD → PALETTE SELECTOR ──────────────────────────────────────────────
function getPaletteForMood(mood, nodes) {
  if (mood === 'auto') mood = detectMoodFromContent(nodes);
  switch (mood) {
    case 'calm':     return PALETTE_CALM;
    case 'focus':    return PALETTE_FOCUS;
    case 'creative': return PALETTE_CREATIVE;
    case 'energetic':
    default:         return PALETTE_VIVID;
  }
}

/**
 * Heuristic mood detection from node text content.
 * Scans keywords across all node texts and votes for a mood.
 */
function detectMoodFromContent(nodes) {
  const allText = nodes.map(n => (n.text || '').toLowerCase()).join(' ');
  const signals = {
    focus:    ['plan', 'goal', 'task', 'deadline', 'sprint', 'priority', 'milestone', 'kpi', 'okr', 'roadmap', 'schedule', 'project'],
    calm:     ['note', 'study', 'learn', 'read', 'review', 'summary', 'outline', 'chapter', 'exam', 'concept', 'definition'],
    creative: ['idea', 'brainstorm', 'create', 'design', 'art', 'story', 'concept', 'vision', 'imagine', 'invent', 'explore'],
    energetic:['product', 'launch', 'market', 'strategy', 'growth', 'sales', 'revenue', 'startup', 'pitch', 'customer'],
  };
  const scores = Object.entries(signals).map(([mood, words]) => ({
    mood,
    score: words.filter(w => allText.includes(w)).length,
  }));
  scores.sort((a, b) => b.score - a.score);
  return scores[0].score > 0 ? scores[0].mood : 'energetic';
}

// ─── 6. TREE ANALYSIS ────────────────────────────────────────────────────────

/** Build a depth map: nodeId → depth (root = 0) */
function buildDepthMap(nodes) {
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));
  const depthMap = {};
  function getDepth(id) {
    if (id in depthMap) return depthMap[id];
    const node = byId[id];
    if (!node) return 0;
    if (!node.parentId) { depthMap[id] = 0; return 0; }
    depthMap[id] = getDepth(node.parentId) + 1;
    return depthMap[id];
  }
  nodes.forEach(n => getDepth(n.id));
  return depthMap;
}

/** Build children map: parentId → [childId, ...] */
function buildChildrenMap(nodes) {
  const map = {};
  nodes.forEach(n => {
    if (n.parentId) {
      if (!map[n.parentId]) map[n.parentId] = [];
      map[n.parentId].push(n.id);
    }
  });
  return map;
}

/** Get all root nodes (no parentId) */
function getRoots(nodes) {
  return nodes.filter(n => !n.parentId);
}

/** Get level-1 subtree root for a node (its ancestor at depth=1) */
function getSubtreeRoot(nodeId, depthMap, nodes) {
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));
  let cur = byId[nodeId];
  while (cur && cur.parentId) {
    const parent = byId[cur.parentId];
    if (!parent || !parent.parentId) return cur.id; // cur is at depth 1
    cur = parent;
  }
  return cur ? cur.id : nodeId;
}

/** Check whether a node was manually styled by the user */
function isUserStyled(node) {
  const s = node.style || {};
  return !!(s.color || s.gradient || s.bg);
}

// ─── 7. COLOURATION STRATEGIES ───────────────────────────────────────────────

function getBranchColor(nodeId, byId) {
  let cur = byId[nodeId];
  while(cur) {
     if(cur.branchColor) return cur.branchColor;
     cur = byId[cur.parentId];
  }
  return null;
}

/**
 * STRATEGY: subtree-hue-wheel
 */
function strategySubtreeHueWheel(nodes, depthMap, childrenMap, palette, themeConfig, angle) {
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));

  return nodes.map(node => {
    const depth = depthMap[node.id] ?? 0;

    // Root node — special treatment
    if (depth === 0) {
      const branchOverride = getBranchColor(node.id, byId);
      if (branchOverride) {
         return { ...node, _computedStyle: { type: 'root', border: branchOverride } };
      }
      return { ...node, _computedStyle: { type: 'root' } };
    }

    const branchOverride = getBranchColor(node.id, byId);
    let baseHex;

    if (branchOverride) {
      baseHex = branchOverride;
    } else {
      const paletteIdx = (depth - 1) % palette.length;
      baseHex = palette[paletteIdx];
    }

    const darken = branchOverride ? ((depth - 1) * themeConfig.darkenPerLevel) : 0;
    let c = adjustL(baseHex, -darken);
    c = ensureContrastForWhiteText(c);

    return {
      ...node,
      _computedStyle: {
        type: 'plain',
        color: c,
        border: adjustL(c, -0.1),
        borderWidth: Math.max(1, 2 - Math.floor(depth / 2)),
        textColor: '#ffffff',
        glow: depth === 1,
      }
    };
  });
}

/**
 * STRATEGY: depth-lightness
 */
function strategyDepthLightness(nodes, depthMap, childrenMap, palette, themeConfig, angle) {
  const roots = getRoots(nodes);
  const paletteAssignments = {};
  roots.forEach(root => {
    (childrenMap[root.id] || []).forEach((childId, i) => {
      paletteAssignments[childId] = i % palette.length;
    });
  });

  return nodes.map(node => {
    const depth = depthMap[node.id] ?? 0;
    if (depth === 0) return { ...node, _computedStyle: { type: 'root' } };

    const subtreeRootId = getSubtreeRoot(node.id, depthMap, nodes);
    const paletteIdx = paletteAssignments[subtreeRootId] ?? 0;
    const base = palette[paletteIdx];

    const lightenStep = (depth - 1) * 0.08;
    let c = adjustL(base, lightenStep * 0.5);
    c = ensureContrastForWhiteText(c);

    return {
      ...node,
      _computedStyle: {
        type: 'plain',
        color: c,
        border: adjustL(base, -0.05),
        borderWidth: depth === 1 ? 2 : 1,
        textColor: '#ffffff',
        glow: false,
      }
    };
  });
}

/**
 * STRATEGY: binary-split
 */
function strategyBinarySplit(nodes, depthMap, childrenMap, palette, themeConfig, angle) {
  const roots = getRoots(nodes);
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));

  function getSide(nodeId) {
    const node = byId[nodeId];
    if (!node || !node.parentId) return 'left';
    const parent = byId[node.parentId];
    if (!parent || !parent.parentId) {
      return node.x < parent.x ? 'left' : 'right';
    }
    return getSide(node.parentId);
  }

  const paletteAssignments = {};
  roots.forEach(root => {
    (childrenMap[root.id] || []).forEach((childId, i) => {
      paletteAssignments[childId] = i % palette.length;
    });
  });

  return nodes.map(node => {
    const depth = depthMap[node.id] ?? 0;
    if (depth === 0) return { ...node, _computedStyle: { type: 'root' } };

    const subtreeRootId = getSubtreeRoot(node.id, depthMap, nodes);
    const paletteIdx = paletteAssignments[subtreeRootId] ?? 0;
    const base = palette[paletteIdx];

    const darken = (depth - 1) * themeConfig.darkenPerLevel;
    let c = adjustL(base, -darken);
    c = ensureContrastForWhiteText(c);

    return {
      ...node,
      _computedStyle: {
        type: 'plain',
        color: c,
        border: adjustL(c, -0.12),
        borderWidth: depth === 1 ? 2 : 1,
        textColor: '#ffffff',
        glow: depth === 1,
      }
    };
  });
}

/**
 * STRATEGY: fishbone-alternate
 */
function strategyFishboneAlternate(nodes, depthMap, childrenMap, palette, themeConfig, angle) {
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));
  const roots = getRoots(nodes);
  const spineColor = palette[0];
  const ribPalettes = [
    palette[1] || palette[0],
    palette[2] || palette[0],
    palette[3] || palette[0],
    palette[4] || palette[0],
    palette[5] || palette[0]
  ];
  
  const paletteAssignments = {};
  roots.forEach(root => {
    (childrenMap[root.id] || []).forEach((childId, i) => {
      paletteAssignments[childId] = i % ribPalettes.length;
    });
  });

  return nodes.map(node => {
    const depth = depthMap[node.id] ?? 0;
    if (depth === 0) return { ...node, _computedStyle: { type: 'root' } };

    const subtreeRootId = getSubtreeRoot(node.id, depthMap, nodes);

    if (depth === 1) {
      let c = ensureContrastForWhiteText(spineColor);
      return {
        ...node,
        _computedStyle: {
          type: 'plain',
          color: c,
          border: adjustL(c, -0.1),
          borderWidth: 2,
          textColor: '#ffffff',
          glow: true,
        }
      };
    }

    const paletteIdx = paletteAssignments[subtreeRootId] ?? 0;
    const base = ribPalettes[paletteIdx];
    const lighten = (depth - 2) * 0.07;
    let c = adjustL(base, lighten);
    c = ensureContrastForWhiteText(c);

    return {
      ...node,
      _computedStyle: {
        type: 'plain',
        color: c,
        border: adjustL(base, -0.05),
        borderWidth: 1,
        textColor: '#ffffff',
        glow: false,
      }
    };
  });
}

/**
 * STRATEGY: quadrant-fixed
 */
function strategyQuadrantFixed(nodes, depthMap, childrenMap, palette, themeConfig, angle) {
  const baseHex = palette[0];
  const [baseH] = rgbToHsl(hexToRgb(baseHex));

  const quadrantBases = [0, 90, 180, 270].map(offset => {
    const h = (baseH + offset) % 360;
    const [,s, l] = rgbToHsl(hexToRgb(baseHex));
    return rgbToHex(hslToRgb([h, Math.min(s + 0.1, 1), Math.max(l, 0.48)]));
  });

  const roots = getRoots(nodes);
  const paletteAssignments = {};
  roots.forEach(root => {
    (childrenMap[root.id] || []).forEach((childId, i) => {
      paletteAssignments[childId] = i % 4;
    });
  });

  return nodes.map(node => {
    const depth = depthMap[node.id] ?? 0;
    if (depth === 0) return { ...node, _computedStyle: { type: 'root' } };

    const subtreeRootId = getSubtreeRoot(node.id, depthMap, nodes);
    const quadrant = paletteAssignments[subtreeRootId] ?? 0;
    const base = quadrantBases[quadrant];

    const darken = (depth - 1) * themeConfig.darkenPerLevel;
    let c = adjustL(base, -darken);
    c = ensureContrastForWhiteText(c);

    return {
      ...node,
      _computedStyle: {
        type: 'plain',
        color: c,
        border: adjustL(base, -0.1),
        borderWidth: depth === 1 ? 2 : 1,
        textColor: '#ffffff',
        glow: depth === 1,
      }
    };
  });
}

/**
 * STRATEGY: sequence-timeline
 */
function strategySequenceTimeline(nodes, depthMap, childrenMap, palette, themeConfig, angle) {
  const level1 = nodes.filter(n => (depthMap[n.id] ?? 0) === 1);
  const minX = Math.min(...level1.map(n => n.x));
  const maxX = Math.max(...level1.map(n => n.x));
  const range = maxX - minX || 1;

  // Timeline hue gradient: cool blue (left) → warm amber (right)
  const startHex = palette[3] || palette[0];
  const endHex   = palette[1] || palette[0];

  // Precompute timeline node colours by X position
  const timelineColors = {};
  level1.forEach(n => {
    const t = (n.x - minX) / range;
    const mixed = mixHex(endHex, startHex, t);
    timelineColors[n.id] = mixed;
  });

  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));

  return nodes.map(node => {
    const depth = depthMap[node.id] ?? 0;
    if (depth === 0) return { ...node, _computedStyle: { type: 'root' } };

    const subtreeRootId = getSubtreeRoot(node.id, depthMap, nodes);

    if (depth === 1) {
      const base = timelineColors[node.id] || palette[0];
      let c = ensureContrastForWhiteText(base);
      return {
        ...node,
        _computedStyle: {
          type: 'plain',
          color: c,
          border: adjustL(c, -0.1),
          borderWidth: 2,
          textColor: '#ffffff',
          glow: true,
        }
      };
    }

    // Sub-branches: desaturated version of timeline parent
    const base = timelineColors[subtreeRootId] || palette[0];
    const desaturated = adjustS(base, -0.3);
    const darken = (depth - 2) * themeConfig.darkenPerLevel;
    let c = adjustL(desaturated, -darken);
    c = ensureContrastForWhiteText(c);

    return {
      ...node,
      _computedStyle: {
        type: 'plain',
        color: c,
        border: adjustL(c, -0.08),
        borderWidth: 1,
        textColor: '#ffffff',
        glow: false,
      }
    };
  });
}

// ─── 8. ROOT NODE FINALIZER ───────────────────────────────────────────────────
function applyRootStyle(node, theme, computed) {
  const rootStyle = { ...(THEME_ROOT_STYLE[theme] || THEME_ROOT_STYLE.dark) };
  if (computed && computed.border) {
    // If the root has a branch override colour, apply it here
    rootStyle.border = computed.border;
    rootStyle.color = ensureContrastForWhiteText(computed.border);
  } else {
    rootStyle.color = ensureContrastForWhiteText(rootStyle.color);
  }
  delete rootStyle.gradient;
  return {
    ...node.style,
    ...rootStyle,
    gradient: null,
    textColor: '#ffffff',
    fontSize: (node.style?.fontSize) || 18,
    bold: true,
  };
}

// ─── 9. EDGE COLOUR SYNC ─────────────────────────────────────────────────────
/**
 * Recolour edges to match the source node's computed colour.
 * Edges become slightly lighter/transparent versions of the source node hue.
 */
function recolourEdges(edges, nodes, computedStyleMap, theme) {
  const edgeAlpha = theme === 'light' ? 'cc' : '99';
  return edges.map(edge => {
    const sourceNode = nodes.find(n => n.id === edge.from);
    if (!sourceNode) return edge;

    const computed = computedStyleMap[edge.from];
    if (!computed) return edge;

    let edgeColor;
    if (computed.type === 'root') {
      const rootStyle = THEME_ROOT_STYLE[theme] || THEME_ROOT_STYLE.dark;
      const baseHex = rootStyle.border || '#8b7cf7';
      edgeColor = baseHex + edgeAlpha;
    } else if (computed.border) {
      edgeColor = computed.border + edgeAlpha;
    } else if (computed.color) {
      edgeColor = computed.color + edgeAlpha;
    } else {
      edgeColor = '#ffffff55';
    }

    return {
      ...edge,
      style: { ...(edge.style || {}), color: edgeColor }
    };
  });
}

// ─── 10. MAIN EXPORT ─────────────────────────────────────────────────────────

/**
 * autoColour(nodes, edges, options) → { nodes, edges }
 *
 * @param {Array}  nodes   - Full node array from the mind map JSON
 * @param {Array}  edges   - Full edge array from the mind map JSON
 * @param {Object} options
 *   @param {string} options.mode    - 'smart' (preserve user styles) | 'recolor-all'
 * @returns {{ nodes: Array, edges: Array }}
 */
function autoColour(nodes, edges = [], options = {}) {
  const { mode = 'smart' } = options;
  if (!nodes || nodes.length === 0) return { nodes, edges };

  const COLORS = ['#FF6B6B', '#6BCB77', '#FF6BCD', '#FFD93D', '#FF9F43', '#A29BFE'];

  // 1. Build structural maps
  const depthMap = buildDepthMap(nodes);
  const childrenMap = buildChildrenMap(nodes);
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));

  // 2. Find root node
  const root = nodes.find(n => !n.parentId);
  if (!root) return { nodes, edges };

  // 3. Select a random color for the root node
  const rootColorIdx = Math.floor(Math.random() * COLORS.length);
  const rootColor = COLORS[rootColorIdx];
  const remainingColors = COLORS.filter((_, idx) => idx !== rootColorIdx);

  // 4. Find Level-1 nodes (children of root)
  const level1 = nodes.filter(n => n.parentId === root.id);
  const n1 = level1.length;

  // Find max depth of each Level-1 cluster (max relative depth, where Level-1 node is depth 1)
  function getClusterMaxDepth(level1Node) {
    let maxD = 1;
    function traverse(nodeId, d) {
      if (d > maxD) maxD = d;
      const kids = childrenMap[nodeId] || [];
      kids.forEach(kidId => {
        traverse(kidId, d + 1);
      });
    }
    traverse(level1Node.id, 1);
    return maxD;
  }

  // 5. Generate colorings for each Level-1 cluster
  const lastColors = [];
  const clusterColorings = [];

  for (let k = 0; k < n1; k++) {
    const child = level1[k];
    const maxD = getClusterMaxDepth(child);

    // Adjacent cluster constraints
    const forbidden = [];
    if (k > 0) forbidden.push(lastColors[k - 1]);
    if (k === n1 - 1 && n1 > 1) forbidden.push(lastColors[0]);

    let sequence = null;
    for (let attempt = 0; attempt < 200; attempt++) {
      // Pick a random permutation of remainingColors
      let shuffled = [...remainingColors].sort(() => Math.random() - 0.5);
      let candidate = shuffled.slice(0, Math.min(maxD, remainingColors.length));
      let lastColor = candidate[candidate.length - 1];
      if (!forbidden.includes(lastColor)) {
        sequence = candidate;
        break;
      }
    }
    if (!sequence) {
      // Fallback
      sequence = remainingColors.slice(0, Math.min(maxD, remainingColors.length));
    }
    clusterColorings.push(sequence);
    lastColors.push(sequence[sequence.length - 1]);
  }

  // Helper to find Level-1 ancestor index for any node
  function getClusterIndex(node) {
    let curr = node;
    while (curr && curr.parentId && curr.parentId !== root.id) {
      curr = byId[curr.parentId];
    }
    if (!curr || !curr.parentId) return -1;
    return level1.findIndex(l1 => l1.id === curr.id);
  }

  // 6. Apply styles to nodes
  const finalNodes = nodes.map(node => {
    // If smart mode and user has already manually styled this node, keep it
    if (mode === 'smart' && isUserStyled(node)) {
      return node;
    }

    const depth = depthMap[node.id] ?? 0;
    let bg;

    if (depth === 0) {
      bg = rootColor;
    } else {
      const k = getClusterIndex(node);
      if (k !== -1 && clusterColorings[k] && clusterColorings[k].length > 0) {
        const seq = clusterColorings[k];
        bg = seq[(depth - 1) % seq.length];
      } else {
        bg = COLORS[0]; // fallback
      }
    }

    // Determine high contrast text color (either white or dark slate)
    const textColor = contrastRatio(bg, '#ffffff') >= contrastRatio(bg, '#1a1e2e') ? '#ffffff' : '#1a1e2e';

    return {
      ...node,
      style: {
        ...(node.style || {}),
        color: bg,
        gradient: null,
        border: adjustL(bg, -0.12),
        textColor: textColor,
        borderWidth: depth === 0 ? 2 : (depth === 1 ? 2 : 1),
        borderStyle: 'solid',
        glow: depth === 1,
      }
    };
  });

  // 7. Recolour edges to match node colors
  const finalEdges = edges.map(edge => {
    const sourceNode = finalNodes.find(n => n.id === edge.from);
    const bg = sourceNode?.style?.color || '#ffffff';
    const edgeColor = bg + '99'; // with transparency
    return {
      ...edge,
      style: { ...(edge.style || {}), color: edgeColor }
    };
  });

  return { nodes: finalNodes, edges: finalEdges };
}

// ─── 11. UTILITY: Get available moods for UI display ─────────────────────────
const MOODS = [
  { id: 'auto',      label: 'Auto-detect',  description: 'Reads your content and picks a mood' },
  { id: 'energetic', label: 'Energetic',    description: 'Bold, vivid, high-contrast palette' },
  { id: 'calm',      label: 'Calm',         description: 'Muted, harmonious, low-fatigue tones' },
  { id: 'focus',     label: 'Focus',        description: 'Cool blues and purples for deep work' },
  { id: 'creative',  label: 'Creative',     description: 'Playful multi-hue contrasts' },
];

const MODES = [
  { id: 'smart',       label: 'Smart',       description: 'Preserve nodes you already styled manually' },
  { id: 'recolor-all', label: 'Recolor All', description: 'Full fresh pass, overrides everything' },
];

if (typeof window !== 'undefined') {
  window.autoColour = autoColour;
  window.MOODS = MOODS;
  window.MODES = MODES;
}
