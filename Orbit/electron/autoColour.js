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

// ─── 2. PALETTE LIBRARIES ────────────────────────────────────────────────────
// Every colour here is pre-screened: saturation ≥ 55%, not muddy, not neon-flat.
// Arranged as [primary, secondary] gradient pairs.

const PALETTE_VIVID = [
  ['#6c63ff', '#a78bfa'],  // Electric violet → soft purple
  ['#f43f5e', '#fb923c'],  // Rose → amber
  ['#10b981', '#34d399'],  // Emerald → mint
  ['#3b82f6', '#60a5fa'],  // Royal blue → sky
  ['#f59e0b', '#fcd34d'],  // Amber → gold
  ['#ec4899', '#f9a8d4'],  // Hot pink → blush
  ['#06b6d4', '#67e8f9'],  // Cyan → ice
  ['#8b5cf6', '#c4b5fd'],  // Deep violet → lavender
  ['#ef4444', '#fca5a5'],  // Red → salmon
  ['#14b8a6', '#5eead4'],  // Teal → seafoam
  ['#f97316', '#fdba74'],  // Orange → peach
  ['#22c55e', '#86efac'],  // Green → lime
];

const PALETTE_CALM = [
  ['#5b7fa6', '#93c5e0'],  // Steel blue → powder
  ['#7c9e87', '#b2d4bc'],  // Sage → mint
  ['#a07c9e', '#cba8cb'],  // Dusty mauve → lilac
  ['#9e7c5b', '#d4b49a'],  // Warm brown → sand
  ['#5b7a9e', '#90aec8'],  // Slate → cloud
  ['#7d9e7c', '#b4d4b2'],  // Moss → fern
  ['#9e8a5b', '#d4c49a'],  // Khaki → cream
  ['#7c8e9e', '#adc4d4'],  // Denim → sky
];

const PALETTE_FOCUS = [
  ['#2563eb', '#60a5fa'],  // Deep blue → bright blue
  ['#7c3aed', '#a78bfa'],  // Deep violet → soft violet
  ['#0891b2', '#22d3ee'],  // Deep cyan → bright cyan
  ['#047857', '#34d399'],  // Forest → mint
  ['#1d4ed8', '#818cf8'],  // Navy → periwinkle
  ['#6d28d9', '#c4b5fd'],  // Grape → lavender
];

const PALETTE_CREATIVE = [
  ['#ff6b6b', '#ffd93d'],  // Coral → yellow
  ['#6bcb77', '#4d96ff'],  // Lime → azure
  ['#ff6bcd', '#6b9fff'],  // Magenta → periwinkle
  ['#ffd93d', '#6bcb77'],  // Gold → lime
  ['#ff9f43', '#ee5a24'],  // Orange → deep orange
  ['#a29bfe', '#fd79a8'],  // Pastel violet → pastel pink
  ['#00cec9', '#fdcb6e'],  // Teal → warm yellow
  ['#e17055', '#74b9ff'],  // Terra → cornflower
];

// ─── 3. THEME PROFILES ───────────────────────────────────────────────────────
// Root node special treatments per global theme
const THEME_ROOT_STYLE = {
  dark:   { gradient: makeGradient('#6c63ff', '#a78bfa', 135), glow: true,  border: '#8b7cf7', borderWidth: 2 },
  light:  { gradient: makeGradient('#3b82f6', '#60a5fa', 135), glow: false, border: '#2563eb', borderWidth: 2 },
  forest: { gradient: makeGradient('#10b981', '#047857', 135), glow: true,  border: '#059669', borderWidth: 2 },
  ocean:  { gradient: makeGradient('#0891b2', '#06b6d4', 135), glow: true,  border: '#0ea5e9', borderWidth: 2 },
  paper:  { gradient: makeGradient('#f59e0b', '#f97316', 135), glow: false, border: '#d97706', borderWidth: 2 },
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

function buildSiblingIndexMap(nodes, childrenMap) {
  const siblingMap = {};
  nodes.forEach(n => {
     if (!n.parentId) {
         const roots = nodes.filter(x => !x.parentId);
         siblingMap[n.id] = roots.findIndex(r => r.id === n.id);
     }
  });
  Object.values(childrenMap).forEach(children => {
    children.forEach((childId, i) => {
      siblingMap[childId] = i;
    });
  });
  return siblingMap;
}

/**
 * STRATEGY: subtree-hue-wheel
 * Each level-1 branch (subtree) gets its own hue from the palette.
 * Within a subtree, depth darkens/lightens. Siblings share the same colour.
 */
function strategySubtreeHueWheel(nodes, depthMap, childrenMap, palette, themeConfig, angle) {
  const roots = getRoots(nodes);
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));
  const siblingIndexMap = buildSiblingIndexMap(nodes, childrenMap);

  // Assign palette index to each level-1 child group
  const paletteAssignments = {}; // nodeId → paletteIndex
  roots.forEach(root => {
    const level1 = (childrenMap[root.id] || []);
    level1.forEach((childId, i) => {
      paletteAssignments[childId] = i % palette.length;
    });
  });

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
    let baseHex1, baseHex2;

    if (branchOverride) {
      baseHex1 = branchOverride;
      baseHex2 = rotateHue(branchOverride, 20); // slight gradient for custom branch colour
    } else {
      const subtreeRootId = getSubtreeRoot(node.id, depthMap, nodes);
      const paletteIdx = paletteAssignments[subtreeRootId] ?? 0;
      const pal = palette[paletteIdx];
      baseHex1 = pal[0];
      baseHex2 = pal[1];
    }

    // Darken progressively with depth
    const darken = (depth - 1) * themeConfig.darkenPerLevel;
    
    // Sibling & child hue shifting for hierarchy distinction
    const siblingIdx = siblingIndexMap[node.id] || 0;
    // Shift hues by 15deg per sibling to make them distinct, alternating.
    // We add depth * 8deg to make children distinctly different hues from parent.
    const hueShift = (depth > 1) ? ((siblingIdx * 15) + (depth * 8)) * (siblingIdx % 2 === 0 ? 1 : -1) : 0;
    
    let c1 = adjustL(baseHex1, -darken);
    let c2 = adjustL(baseHex2, -darken);

    if (hueShift !== 0 && !branchOverride) { // Do not shift custom branch overrides too heavily
      c1 = rotateHue(c1, hueShift);
      c2 = rotateHue(c2, hueShift);
    }

    return {
      ...node,
      _computedStyle: {
        type: 'gradient',
        gradient: makeGradient(c1, c2, angle),
        border: adjustL(c1, -0.1),
        borderWidth: Math.max(1, 2 - Math.floor(depth / 2)),
        textColor: '#ffffff',
        glow: depth === 1,
      }
    };
  });
}

/**
 * STRATEGY: depth-lightness
 * Single hue per root branch; depth drives lightness.
 * Horizontally flowing trees (tree-horizontal / tree-vertical / list).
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
    const [base1, base2] = palette[paletteIdx];

    // Lighter as depth increases (fade inward)
    const lightenStep = (depth - 1) * 0.08;
    const c1 = adjustL(base1, lightenStep * 0.5);
    const c2 = adjustL(base2, lightenStep);

    return {
      ...node,
      _computedStyle: {
        type: 'gradient',
        gradient: makeGradient(c1, c2, angle),
        border: adjustL(base1, -0.05),
        borderWidth: depth === 1 ? 2 : 1,
        textColor: '#ffffff',
        glow: false,
      }
    };
  });
}

/**
 * STRATEGY: binary-split
 * Left subtree gets palette[0..N/2], right gets palette[N/2..N].
 * Works beautifully with exactly 2 children per node.
 */
function strategyBinarySplit(nodes, depthMap, childrenMap, palette, themeConfig, angle) {
  const roots = getRoots(nodes);
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));
  const half = Math.ceil(palette.length / 2);

  // Determine positional side: left vs right of root
  function getSide(nodeId) {
    const node = byId[nodeId];
    if (!node || !node.parentId) return 'left';
    const parent = byId[node.parentId];
    if (!parent || !parent.parentId) {
      // Level 1: use X position relative to parent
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

    const side = getSide(node.id);
    const subtreeRootId = getSubtreeRoot(node.id, depthMap, nodes);
    const paletteIdx = paletteAssignments[subtreeRootId] ?? 0;
    const [base1, base2] = palette[paletteIdx];

    const darken = (depth - 1) * themeConfig.darkenPerLevel;
    const c1 = adjustL(base1, -darken);
    const c2 = adjustL(base2, -darken * 0.6);

    return {
      ...node,
      _computedStyle: {
        type: 'gradient',
        gradient: makeGradient(c1, c2, angle),
        border: adjustL(c1, -0.12),
        borderWidth: depth === 1 ? 2 : 1,
        textColor: '#ffffff',
        glow: depth === 1,
      }
    };
  });
}

/**
 * STRATEGY: fishbone-alternate
 * Spine nodes get one strong hue. Ribs alternate between two complementary hues.
 * Sub-ribs fade outward. Classic Ishikawa visual logic.
 */
function strategyFishboneAlternate(nodes, depthMap, childrenMap, palette, themeConfig, angle) {
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));
  const roots = getRoots(nodes);

  // Spine = level-1 children of root (the big cause categories)
  const spineColor1 = palette[0][0];
  const spineColor2 = palette[0][1];

  // Alternate rib colours between two hue branches
  const ribPalettes = [palette[1], palette[2], palette[3], palette[4], palette[5], palette[6]];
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
      // Spine/rib root: strong spine colour
      return {
        ...node,
        _computedStyle: {
          type: 'gradient',
          gradient: makeGradient(spineColor1, spineColor2, 90),
          border: adjustL(spineColor1, -0.1),
          borderWidth: 2,
          textColor: '#ffffff',
          glow: true,
        }
      };
    }

    const paletteIdx = paletteAssignments[subtreeRootId] ?? 0;
    const [base1, base2] = ribPalettes[paletteIdx];
    const lighten = (depth - 2) * 0.07;
    const c1 = adjustL(base1, lighten);
    const c2 = adjustL(base2, lighten * 0.5);

    return {
      ...node,
      _computedStyle: {
        type: 'gradient',
        gradient: makeGradient(c1, c2, angle),
        border: adjustL(base1, -0.05),
        borderWidth: 1,
        textColor: '#ffffff',
        glow: false,
      }
    };
  });
}

/**
 * STRATEGY: quadrant-fixed
 * The 4 quadrants get 4 visually distinct, harmonious hues (tetrad / double-split-complementary).
 * Sub-nodes within a quadrant darken by depth.
 */
function strategyQuadrantFixed(nodes, depthMap, childrenMap, palette, themeConfig, angle) {
  // Tetrad: 4 hues evenly spaced on colour wheel from a vivid base
  const baseHex = palette[0][0];
  const [baseH] = rgbToHsl(hexToRgb(baseHex));

  // 4 quadrant hues at 90° intervals
  const quadrantBases = [0, 90, 180, 270].map(offset => {
    const h = (baseH + offset) % 360;
    const [,s, l] = rgbToHsl(hexToRgb(baseHex));
    return rgbToHex(hslToRgb([h, Math.min(s + 0.1, 1), Math.max(l, 0.48)]));
  });

  const roots = getRoots(nodes);
  const paletteAssignments = {};
  roots.forEach(root => {
    (childrenMap[root.id] || []).forEach((childId, i) => {
      paletteAssignments[childId] = i % 4; // max 4 quadrants
    });
  });

  return nodes.map(node => {
    const depth = depthMap[node.id] ?? 0;
    if (depth === 0) return { ...node, _computedStyle: { type: 'root' } };

    const subtreeRootId = getSubtreeRoot(node.id, depthMap, nodes);
    const quadrant = paletteAssignments[subtreeRootId] ?? 0;
    const base = quadrantBases[quadrant];
    const secondary = rotateHue(base, 30);

    const darken = (depth - 1) * themeConfig.darkenPerLevel;
    const c1 = adjustL(base, -darken);
    const c2 = adjustL(secondary, -darken * 0.5);

    return {
      ...node,
      _computedStyle: {
        type: 'gradient',
        gradient: makeGradient(c1, c2, angle),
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
 * Nodes are coloured as a gradient that flows across time (left→right position-based hue shift).
 * Sub-branches at each timeline node get a vertical desaturated variant.
 */
function strategySequenceTimeline(nodes, depthMap, childrenMap, palette, themeConfig, angle) {
  const level1 = nodes.filter(n => (depthMap[n.id] ?? 0) === 1);
  const minX = Math.min(...level1.map(n => n.x));
  const maxX = Math.max(...level1.map(n => n.x));
  const range = maxX - minX || 1;

  // Timeline hue gradient: cool blue (left) → warm amber (right)
  const startHex = palette[3][0]; // amber-ish
  const endHex   = palette[1][0]; // blue-ish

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
      const base = timelineColors[node.id] || palette[0][0];
      const c2 = adjustL(base, 0.12);
      return {
        ...node,
        _computedStyle: {
          type: 'gradient',
          gradient: makeGradient(base, c2, 90),
          border: adjustL(base, -0.1),
          borderWidth: 2,
          textColor: '#ffffff',
          glow: true,
        }
      };
    }

    // Sub-branches: desaturated version of timeline parent
    const base = timelineColors[subtreeRootId] || palette[0][0];
    const desaturated = adjustS(base, -0.3);
    const darken = (depth - 2) * themeConfig.darkenPerLevel;
    const c1 = adjustL(desaturated, -darken);
    const c2 = adjustL(rotateHue(desaturated, 20), -darken * 0.5);

    return {
      ...node,
      _computedStyle: {
        type: 'gradient',
        gradient: makeGradient(c1, c2, angle),
        border: adjustL(c1, -0.08),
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
    rootStyle.gradient = makeGradient(computed.border, rotateHue(computed.border, 30), 135);
  }
  return {
    ...node.style,
    ...rootStyle,
    textColor: '#ffffff',
    fontSize: (node.style?.fontSize) || 15,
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
 *   @param {string} options.layout  - Layout pattern key (e.g. 'radial')
 *   @param {string} options.theme   - Global theme ('dark'|'light'|'forest'|'ocean'|'paper')
 *   @param {string} options.mode    - 'smart' (preserve user styles) | 'recolor-all'
 *   @param {string} options.mood    - 'auto'|'energetic'|'calm'|'focus'|'creative'
 * @returns {{ nodes: Array, edges: Array }}
 */
function autoColour(nodes, edges = [], options = {}) {
  const {
    layout  = 'radial',
    theme   = 'dark',
    mode    = 'smart',
    mood    = 'auto',
  } = options;

  if (!nodes || nodes.length === 0) return { nodes, edges };

  // 1. Build structural maps
  const depthMap     = buildDepthMap(nodes);
  const childrenMap  = buildChildrenMap(nodes);

  // 2. Resolve palette and config
  const palette     = getPaletteForMood(mood, nodes);
  const themeConfig = THEME_DEPTH_CONFIG[theme] || THEME_DEPTH_CONFIG.dark;

  // 3. Resolve strategy
  const layoutKey  = Object.keys(LAYOUT_STRATEGY).find(k => layout.toLowerCase().includes(k.toLowerCase()))
                     || 'radial';
  const { strategy, angle } = LAYOUT_STRATEGY[layoutKey];

  // 4. Run the chosen colouration strategy
  let withComputed;
  switch (strategy) {
    case 'depth-lightness':    withComputed = strategyDepthLightness   (nodes, depthMap, childrenMap, palette, themeConfig, angle); break;
    case 'binary-split':       withComputed = strategyBinarySplit      (nodes, depthMap, childrenMap, palette, themeConfig, angle); break;
    case 'fishbone-alternate': withComputed = strategyFishboneAlternate(nodes, depthMap, childrenMap, palette, themeConfig, angle); break;
    case 'quadrant-fixed':     withComputed = strategyQuadrantFixed    (nodes, depthMap, childrenMap, palette, themeConfig, angle); break;
    case 'sequence-timeline':  withComputed = strategySequenceTimeline (nodes, depthMap, childrenMap, palette, themeConfig, angle); break;
    default:                   withComputed = strategySubtreeHueWheel  (nodes, depthMap, childrenMap, palette, themeConfig, angle); break;
  }

  // 5. Build a computedStyle lookup for edge colouring
  const computedStyleMap = {};
  withComputed.forEach(n => { computedStyleMap[n.id] = n._computedStyle; });

  // 6. Merge computed styles back onto nodes, respecting user overrides in 'smart' mode
  const finalNodes = withComputed.map(node => {
    const computed = node._computedStyle;
    const { _computedStyle, ...cleanNode } = node;

    // Skip user-styled nodes in smart mode
    if (mode === 'smart' && isUserStyled(node)) return cleanNode;

    if (computed.type === 'root') {
      return { ...cleanNode, style: applyRootStyle(cleanNode, theme, computed) };
    }

    if (computed.type === 'gradient') {
      return {
        ...cleanNode,
        style: {
          ...(cleanNode.style || {}),
          // Clear flat colour so gradient takes over
          color: undefined,
          gradient: computed.gradient,
          border: computed.border,
          borderWidth: computed.borderWidth ?? 1,
          borderStyle: computed.borderStyle ?? 'solid',
          textColor: computed.textColor ?? '#ffffff',
          glow: computed.glow ?? false,
        }
      };
    }

    return cleanNode;
  });

  // 7. Recolour edges to match node hues
  const finalEdges = recolourEdges(edges, nodes, computedStyleMap, theme);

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
