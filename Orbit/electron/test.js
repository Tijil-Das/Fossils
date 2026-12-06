
'use strict';

// ═══════════════════════════════════════════════════════════════════
//  ELECTRON BRIDGE
// ═══════════════════════════════════════════════════════════════════
if (typeof window !== 'undefined' && window.require) {
  try {
    const { ipcRenderer } = window.require('electron');
    window.electron = { invoke: (...a) => ipcRenderer.invoke(...a), send: (...a) => ipcRenderer.send(...a) };
  } catch(e) {}
}

// ═══════════════════════════════════════════════════════════════════
//  CONSTANTS
// ═══════════════════════════════════════════════════════════════════
const THEMES = [
  { id:'dark',    label:'🌑 Dark',    bg:'#0f1117', toolbar:'#13151f', border:'#1e2130', card:'#1e2130', accent:'#6c63ff', accent2:'#a855f7', text:'#e1e7f6', dim:'#8b92a8', edge:'#3d4270', dot:'rgba(255,255,255,0.04)' },
  { id:'light',   label:'☀️ Light',   bg:'#f0f2f8', toolbar:'#ffffff', border:'#e2e8f0', card:'#ffffff', accent:'#5b50e8', accent2:'#9333ea', text:'#1a1e2e', dim:'#64748b', edge:'#a0aec0', dot:'rgba(0,0,0,0.05)' },
  { id:'forest',  label:'🌿 Forest',  bg:'#0d1f0f', toolbar:'#111e13', border:'#1a2e1c', card:'#1a2e1c', accent:'#4caf50', accent2:'#8bc34a', text:'#e8f5e9', dim:'#81c784', edge:'#2e5c33', dot:'rgba(76,175,80,0.06)' },
  { id:'ocean',   label:'🌊 Ocean',   bg:'#071a2e', toolbar:'#0a2340', border:'#0d2a45', card:'#0d2a45', accent:'#00b4d8', accent2:'#0096c7', text:'#e0f7fa', dim:'#80cbc4', edge:'#145374', dot:'rgba(0,180,216,0.06)' },
  { id:'paper',   label:'📄 Paper',   bg:'#fdf6e3', toolbar:'#fffef0', border:'#e8dcc8', card:'#fffef0', accent:'#b5890a', accent2:'#d4a017', text:'#3d2b00', dim:'#7a6030', edge:'#c8a86a', dot:'rgba(180,140,40,0.07)' },
];

const NODE_COLORS = ['#6c63ff','#a855f7','#ec4899','#f43f5e','#f97316','#eab308','#22c55e','#14b8a6','#06b6d4','#3b82f6','#1e2130','#374151'];
const GRADIENT_PRESETS = [
  { label:'Sunset',      value:'linear-gradient(135deg,#f97316,#ec4899)' },
  { label:'Ocean',       value:'linear-gradient(135deg,#00b4d8,#0096c7)' },
  { label:'Forest',      value:'linear-gradient(135deg,#22c55e,#16a34a)' },
  { label:'Aurora',      value:'linear-gradient(135deg,#6c63ff,#a855f7)' },
  { label:'Candy',       value:'linear-gradient(135deg,#fb7185,#f472b6)' },
  { label:'Gold',        value:'linear-gradient(135deg,#fbbf24,#d97706)' },
];
const SHAPES = ['rounded','pill','diamond','hexagon','circle','rectangle'];
const BADGE_COLORS = { red:'#ef4444', yellow:'#fbbf24', green:'#4ade80', blue:'#60a5fa' };
const EMOJI_LIST = ['💡','🚀','⭐','🎯','🔥','✅','❌','⚠️','🌟','💎','🏆','📌','🔑','🎨','🔬','📊','💰','🌍','🤝','⚡','📝','💪','🎓','🛠️','🔮','🌈','🧠','❤️','🏗️','🎭','🌙','☀️','🌊','🌿','🍀','🦋','🐉','🦁','🎵','🎪','🔭','🎲','🌺','🦊','🦄','🐬','🌵','🏔️','🎡','🎠'];
const ICONS = [
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>`,
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4l3 3"/></svg>`,
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>`,
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>`,
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`,
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg>`,
];

const SYSTEM_PROMPT_GEN = `You are an expert knowledge architect. Return ONLY valid JSON. No markdown fences, no explanation. Follow the user's requested JSON format exactly.`;

const TEMPLATES = [
  {
    category: 'Thinking & Analysis',
    name: 'SWOT Analysis',
    description: 'Evaluate Strengths, Weaknesses, Opportunities, and Threats.',
    layout: 'quadrant',
    theme: 'forest',
    nodes: [
      { id:'r', text:'Project/Idea Name', parentId:null, style:{ shape:'circle', color:'#1e2130', fontSize:18, bold:true } },
      { id:'s', text:'Strengths', parentId:'r', style:{ shape:'rounded', color:'#22c55e', fontSize:16, bold:true } },
      { id:'w', text:'Weaknesses', parentId:'r', style:{ shape:'rounded', color:'#ef4444', fontSize:16, bold:true } },
      { id:'o', text:'Opportunities', parentId:'r', style:{ shape:'rounded', color:'#3b82f6', fontSize:16, bold:true } },
      { id:'t', text:'Threats', parentId:'r', style:{ shape:'rounded', color:'#f59e0b', fontSize:16, bold:true } },
      { id:'s1', text:'What do we do better than anyone else?', parentId:'s' },
      { id:'s2', text:'What unique resources do we have?', parentId:'s' },
      { id:'w1', text:'What could we improve?', parentId:'w' },
      { id:'w2', text:'What resources do we lack?', parentId:'w' },
      { id:'o1', text:'What trends can we take advantage of?', parentId:'o' },
      { id:'o2', text:'What changes in technology or policy help us?', parentId:'o' },
      { id:'t1', text:'What obstacles do we face?', parentId:'t' },
      { id:'t2', text:'What are our competitors doing?', parentId:'t' }
    ]
  },
  {
    category: 'Thinking & Analysis',
    name: 'Problem & Solutions',
    description: 'A fishbone diagram for root cause analysis.',
    layout: 'fishbone',
    theme: 'dark',
    nodes: [
      { id:'r', text:'The Problem Statement', parentId:null, style:{ shape:'rectangle', color:'#ef4444', fontSize:16, bold:true } },
      { id:'p', text:'People', parentId:'r', style:{ shape:'pill', bold:true } },
      { id:'pr', text:'Process', parentId:'r', style:{ shape:'pill', bold:true } },
      { id:'e', text:'Environment', parentId:'r', style:{ shape:'pill', bold:true } },
      { id:'m', text:'Materials', parentId:'r', style:{ shape:'pill', bold:true } },
      { id:'p1', text:'Lack of training', parentId:'p' },
      { id:'p2', text:'Human error', parentId:'p' },
      { id:'pr1', text:'Outdated procedures', parentId:'pr' },
      { id:'pr2', text:'Bottlenecks', parentId:'pr' },
      { id:'e1', text:'Noise/Distractions', parentId:'e' },
      { id:'e2', text:'Workspace setup', parentId:'e' },
      { id:'m1', text:'Faulty equipment', parentId:'m' },
      { id:'m2', text:'Supply chain delays', parentId:'m' }
    ]
  },
  {
    category: 'Thinking & Analysis',
    name: 'Decision Tree',
    description: 'Map out choices and their potential consequences.',
    layout: 'tree-binary',
    theme: 'ocean',
    nodes: [
      { id:'r', text:'Core Decision to Make', parentId:null, style:{ shape:'diamond', color:'#00b4d8', fontSize:14, bold:true } },
      { id:'opt1', text:'Option A', parentId:'r', style:{ shape:'rounded', bold:true }, edgeLabel: 'Choose A' },
      { id:'opt2', text:'Option B', parentId:'r', style:{ shape:'rounded', bold:true }, edgeLabel: 'Choose B' },
      { id:'pro1', text:'Pros of A', parentId:'opt1', style:{ color:'#22c55e' } },
      { id:'con1', text:'Cons of A', parentId:'opt1', style:{ color:'#ef4444' } },
      { id:'pro2', text:'Pros of B', parentId:'opt2', style:{ color:'#22c55e' } },
      { id:'con2', text:'Cons of B', parentId:'opt2', style:{ color:'#ef4444' } }
    ]
  },
  {
    category: 'Planning & Projects',
    name: 'Project Timeline',
    description: 'A horizontal roadmap for phases and milestones.',
    layout: 'tree-horizontal',
    theme: 'dark',
    nodes: [
      { id:'r', text:'Project Name', parentId:null, style:{ shape:'hexagon', color:'#6c63ff', fontSize:16, bold:true } },
      { id:'p1', text:'Phase 1: Discovery', parentId:'r', style:{ shape:'pill', color:'#a855f7', bold:true } },
      { id:'p2', text:'Phase 2: Execution', parentId:'p1', style:{ shape:'pill', color:'#a855f7', bold:true } },
      { id:'p3', text:'Phase 3: Launch', parentId:'p2', style:{ shape:'pill', color:'#a855f7', bold:true } },
      { id:'t1a', text:'Research', parentId:'p1' },
      { id:'t1b', text:'Requirements definition', parentId:'p1' },
      { id:'t2a', text:'Development sprint', parentId:'p2' },
      { id:'t2b', text:'Testing & QA', parentId:'p2' },
      { id:'t3a', text:'Marketing push', parentId:'p3' },
      { id:'t3b', text:'Release to prod', parentId:'p3' }
    ]
  },
  {
    category: 'Planning & Projects',
    name: 'Weekly Goals',
    description: 'A simple vertical list for organizing your week.',
    layout: 'list-vertical',
    theme: 'light',
    nodes: [
      { id:'r', text:'Weekly Priorities', parentId:null, style:{ shape:'rectangle', color:'#5b50e8', fontSize:18, bold:true } },
      { id:'mon', text:'Monday', parentId:'r', style:{ bold:true, color:'#64748b' } },
      { id:'tue', text:'Tuesday', parentId:'r', style:{ bold:true, color:'#64748b' } },
      { id:'wed', text:'Wednesday', parentId:'r', style:{ bold:true, color:'#64748b' } },
      { id:'thu', text:'Thursday', parentId:'r', style:{ bold:true, color:'#64748b' } },
      { id:'fri', text:'Friday', parentId:'r', style:{ bold:true, color:'#64748b' } },
      { id:'m1', text:'Planning session', parentId:'mon' },
      { id:'t1', text:'Deep work focus', parentId:'tue' },
      { id:'w1', text:'Mid-week review', parentId:'wed' },
      { id:'th1', text:'Client meetings', parentId:'thu' },
      { id:'f1', text:'Wrap up & inbox zero', parentId:'fri' }
    ]
  },
  {
    category: 'Learning & Research',
    name: 'Research Overview',
    description: 'Hierarchical breakdown of a topic.',
    layout: 'tree-vertical',
    theme: 'paper',
    nodes: [
      { id:'r', text:'Research Topic', parentId:null, style:{ shape:'rounded', color:'#b5890a', fontSize:16, bold:true } },
      { id:'bg', text:'Background / Context', parentId:'r', style:{ bold:true } },
      { id:'meth', text:'Methodology', parentId:'r', style:{ bold:true } },
      { id:'find', text:'Key Findings', parentId:'r', style:{ bold:true } },
      { id:'gaps', text:'Unanswered Questions', parentId:'r', style:{ bold:true } },
      { id:'b1', text:'History of the field', parentId:'bg' },
      { id:'m1', text:'Data sources used', parentId:'meth' },
      { id:'f1', text:'Surprising result 1', parentId:'find' },
      { id:'f2', text:'Confirming result 2', parentId:'find' },
      { id:'g1', text:'Area for future study', parentId:'gaps' }
    ]
  },
  {
    category: 'Learning & Research',
    name: 'Learning Roadmap',
    description: 'A sequential path for acquiring new skills.',
    layout: 'sequence',
    theme: 'dark',
    nodes: [
      { id:'r', text:'Learning Goal', parentId:null, style:{ shape:'pill', color:'#22c55e', fontSize:16, bold:true } },
      { id:'m1', text:'Milestone 1: Basics', parentId:'r', style:{ shape:'rectangle', bold:true } },
      { id:'m2', text:'Milestone 2: Intermediate', parentId:'m1', style:{ shape:'rectangle', bold:true } },
      { id:'m3', text:'Milestone 3: Advanced', parentId:'m2', style:{ shape:'rectangle', bold:true } },
      { id:'b1', text:'Core concepts', parentId:'m1' },
      { id:'b2', text:'First simple project', parentId:'m1' },
      { id:'i1', text:'Best practices', parentId:'m2' },
      { id:'i2', text:'Building a portfolio piece', parentId:'m2' },
      { id:'a1', text:'Deep dive into theory', parentId:'m3' }
    ]
  },
  {
    category: 'Creative & Narrative',
    name: 'Character Map',
    description: 'Explore relationships and traits in a radial view.',
    layout: 'radial',
    theme: 'ocean',
    nodes: [
      { id:'r', text:'Protagonist Name', parentId:null, style:{ shape:'circle', color:'#00b4d8', fontSize:18, bold:true } },
      { id:'t', text:'Personality Traits', parentId:'r', style:{ shape:'rounded', bold:true } },
      { id:'m', text:'Core Motivations', parentId:'r', style:{ shape:'rounded', bold:true } },
      { id:'rel', text:'Key Relationships', parentId:'r', style:{ shape:'rounded', bold:true } },
      { id:'flaw', text:'Fatal Flaw', parentId:'r', style:{ shape:'rounded', bold:true } },
      { id:'t1', text:'Brave but reckless', parentId:'t' },
      { id:'m1', text:'Seeking redemption', parentId:'m' },
      { id:'r1', text:'Mentor figure', parentId:'rel' },
      { id:'r2', text:'Rival', parentId:'rel' },
      { id:'f1', text:'Cannot trust others easily', parentId:'flaw' }
    ]
  },
  {
    category: 'Blank & Custom',
    name: 'Blank Radial',
    description: 'A fresh start with 3 empty branches.',
    layout: 'radial',
    theme: 'dark',
    nodes: [
      { id:'r', text:'Central Topic', parentId:null, style:{ shape:'rounded', color:'#6c63ff', bold:true } },
      { id:'a', text:'Branch A', parentId:'r' },
      { id:'b', text:'Branch B', parentId:'r' },
      { id:'c', text:'Branch C', parentId:'r' },
      { id:'a1', text:'Idea 1', parentId:'a' },
      { id:'b1', text:'Idea 1', parentId:'b' },
      { id:'c1', text:'Idea 1', parentId:'c' }
    ]
  }
];

// ═══════════════════════════════════════════════════════════════════
//  STATE
// ═══════════════════════════════════════════════════════════════════
let nodes = [];
let edges = [];
let freeElements = [];
let selectedIds = new Set();
let vp = { x:0, y:0, scale:1 };
let undoStack = [], redoStack = [];
const MAX_UNDO = 50;

let isDraggingCanvas = false, isDraggingNode = false;
let isDraggingEdgeHandle = false, draggingEdgeId = null;
let spaceDown = false;
let dragStart = {}, dragOffsets = {};
let editNodeId = null;
let connectMode = false;
let connectFromId = null;
let isSelBoxing = false, selBoxStart = {};

let availableModels = [], activeModelId = '';
let selectedLayout = 'radial';
let globalEdgeStyle = 'curved';
let isGenerating = false;

let gridSnap = false;
let currentThemeId = 'dark';
let aiHistory = [];
let presentationMode = false;
let presNodeOrder = [], presIndex = 0;

let copiedStyle = null;
let focusModeActive = false;

let searchMatches = [], searchIndex = 0;
let currentNoteNodeId = null;

let mapMeta = { title:'', description:'', author:'', tags:'', created: new Date().toISOString() };

// Dirty flag rendering
let dirtyAll = true;
const dirtyNodeIds = new Set();
let rafId = null;

// ═══════════════════════════════════════════════════════════════════
//  UTILS
// ═══════════════════════════════════════════════════════════════════
function uid() { return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2,6); }
function getNode(id) { return nodes.find(n => n.id === id); }
function getChildren(id) { return nodes.filter(n => n.parentId === id); }
function getDescendants(id) {
  const res = []; const q = [id];
  while(q.length) { const cur = q.shift(); getChildren(cur).forEach(c => { res.push(c.id); q.push(c.id); }); }
  return res;
}
function getPath(id) {
  const path = []; let cur = getNode(id);
  while(cur) { path.unshift(cur.text); cur = cur.parentId ? getNode(cur.parentId) : null; }
  return path;
}
function snapVal(v) { return gridSnap ? Math.round(v/20)*20 : v; }
function showToast(msg, type='', dur=3000) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'show' + (type?' '+type:'');
  clearTimeout(t._t); t._t = setTimeout(() => t.className = '', dur);
}
function showSpinner(label='Processing...', sub='Please wait') {
  document.getElementById('spinner-label').textContent = label;
  document.getElementById('spinner-sub').textContent = sub;
  document.getElementById('spinner').classList.add('visible');
}
function hideSpinner() { document.getElementById('spinner').classList.remove('visible'); }
function closePopover() {
  document.querySelectorAll('.popover').forEach(p => p.classList.remove('visible'));
}
function closeModal(id) {
  document.getElementById(id).classList.remove('visible');
}
function openModal(id) {
  closePopover();
  document.getElementById(id).classList.add('visible');
}

// ═══════════════════════════════════════════════════════════════════
//  UNDO / REDO
// ═══════════════════════════════════════════════════════════════════
function snapshot() { return JSON.parse(JSON.stringify({ nodes, edges, freeElements: freeElements||[]  })); }
function pushUndo() {
  undoStack.push(snapshot());
  if (undoStack.length > MAX_UNDO) undoStack.shift();
  redoStack = [];
}
function undo() {
  if (!undoStack.length) return showToast('Nothing to undo', 'warn');
  redoStack.push(snapshot());
  const s = undoStack.pop(); nodes = s.nodes; edges = s.edges;
  selectedIds = new Set(); dirtyAll = true; scheduleRender();
}
function redo() {
  if (!redoStack.length) return showToast('Nothing to redo', 'warn');
  undoStack.push(snapshot());
  const s = redoStack.pop(); nodes = s.nodes; edges = s.edges;
  selectedIds = new Set(); dirtyAll = true; scheduleRender();
}

// ═══════════════════════════════════════════════════════════════════
//  VIEWPORT
// ═══════════════════════════════════════════════════════════════════
const tRoot = document.getElementById('transform-root');
const cWrap = document.getElementById('canvas-wrap');

function applyVP() {
  tRoot.style.transform = `translate(${vp.x}px,${vp.y}px) scale(${vp.scale})`;
  document.getElementById('zoom-indicator').textContent = Math.round(vp.scale * 100) + '%';
  updateMinimap();
}

function clientToCanvas(cx, cy) {
  const r = cWrap.getBoundingClientRect();
  return { x: (cx - r.left - vp.x) / vp.scale, y: (cy - r.top - vp.y) / vp.scale };
}

function fitToScreen() {
  if (!nodes.length) return;
  const xs = nodes.map(n => n.x), ys = nodes.map(n => n.y);
  const minX = Math.min(...xs)-60, maxX = Math.max(...xs)+260;
  const minY = Math.min(...ys)-60, maxY = Math.max(...ys)+120;
  const w = maxX - minX, h = maxY - minY;
  const cw = cWrap.clientWidth, ch = cWrap.clientHeight;
  vp.scale = Math.min(Math.max(Math.min((cw-80)/w, (ch-80)/h), 0.1), 1.2);
  vp.x = cw/2 - (minX + w/2) * vp.scale;
  vp.y = ch/2 - (minY + h/2) * vp.scale;
  applyVP();
}

// ═══════════════════════════════════════════════════════════════════
//  DIRTY FLAG RENDERING
// ═══════════════════════════════════════════════════════════════════
function scheduleRender() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => { rafId = null; renderAll(); });
}

function markDirty(nodeId) {
  if (nodeId) dirtyNodeIds.add(nodeId);
  else dirtyAll = true;
  scheduleRender();
}

// ═══════════════════════════════════════════════════════════════════
//  RENDER
// ═══════════════════════════════════════════════════════════════════
const nodesLayer = document.getElementById('nodes-layer');
const edgesG = document.getElementById('edges-g');
const edgeLabelsG = document.getElementById('edge-labels-g');
const svgLayer = document.getElementById('svg-layer');
const groupsLayer = document.getElementById('groups-layer');

function renderAll() {
  renderNodes();
  renderEdges();
  updateMinimap();
  dirtyAll = false;
  dirtyNodeIds.clear();
}

function buildNodeEl(n) {
  const st = n.style || {};
  const isRoot = !n.parentId;
  const isSelected = selectedIds.has(n.id);
  const isGhost = n.ghost;

  const el = document.createElement('div');
  el.id = 'node-' + n.id;
  el.className = 'node-card' + ' shape-' + (st.shape || 'rounded') + (isRoot ? ' root-node' : '') + (isSelected ? ' selected' : '') + (isGhost ? ' ghost-node' : '');
  el.style.left = n.x + 'px';
  el.style.top = n.y + 'px';

  // Background
  if (st.gradient) {
    el.style.background = st.gradient;
    el.style.borderColor = 'transparent';
  } else if (st.color) {
    el.style.background = st.color;
    el.style.borderColor = 'transparent';
  }

  if (n._animDelay !== undefined) {
    el.classList.add('node-animating');
    el.style.animationDelay = n._animDelay + 'ms';
  }

  const inner = document.createElement('div');
  inner.className = 'node-inner';

  if (st.image) {
    const imgEl = document.createElement('img');
    imgEl.src = st.image;
    imgEl.style.width = '100%';
    imgEl.style.borderRadius = '4px';
    imgEl.style.marginBottom = '6px';
    inner.appendChild(imgEl);
  }

  // Icon
  if (st.icon !== undefined) {
    const iconEl = document.createElement('div');
    iconEl.className = 'node-icon';
    iconEl.innerHTML = ICONS[st.icon];
    inner.appendChild(iconEl);
  }

  // Text row
  const textRow = document.createElement('div');
  textRow.style.display = 'flex'; textRow.style.alignItems = 'center'; textRow.style.justifyContent = 'center'; textRow.style.gap = '5px';

  if (st.emoji) {
    const em = document.createElement('span');
    em.className = 'node-emoji'; em.textContent = st.emoji;
    textRow.appendChild(em);
  }

  const txt = document.createElement('div');
  txt.className = 'node-text';
  txt.textContent = n.text;
  if (st.fontSize) txt.style.fontSize = st.fontSize + 'px';
  if (st.bold) txt.style.fontWeight = '700';
  if (st.italic) txt.style.fontStyle = 'italic';
  // auto contrast text
  if (st.color || st.gradient) txt.style.color = '#fff';

  // Inline editing events on the text element itself
  txt.addEventListener('mousedown', e => {
    e.stopPropagation();
    if (e.button !== 0 || spaceDown) return;
    if (!selectedIds.has(n.id)) {
      if (!e.shiftKey && !e.ctrlKey) selectedIds = new Set([n.id]);
      else selectedIds.add(n.id);
      updateSelectionUI();
    }
  });

  txt.addEventListener('click', e => {
    e.stopPropagation();
    startEdit(n.id);
  });

  txt.addEventListener('keydown', e => {
    e.stopPropagation(); // prevent window shortcut listener from triggering
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      commitEdit();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      cancelEdit();
    }
  });

  txt.addEventListener('blur', () => {
    commitEdit();
  });

  textRow.appendChild(txt);
  inner.appendChild(textRow);
  el.appendChild(inner);

  // Badge
  if (st.badge) {
    const badge = document.createElement('div');
    badge.className = 'node-badge';
    badge.style.background = BADGE_COLORS[st.badge] || st.badge;
    el.appendChild(badge);
  }
  // Link icon
  if (st.link) {
    const li = document.createElement('span');
    li.className = 'node-link-icon'; li.textContent = '🔗'; li.title = st.link;
    li.onclick = e => { e.stopPropagation(); window.open(st.link, '_blank'); };
    el.appendChild(li);
  }
  // Note icon
  if (st.note) {
    const ni = document.createElement('span');
    ni.className = 'node-note-icon'; ni.textContent = '📎';
    ni.title = st.note.substring(0,60) + (st.note.length>60?'…':'');
    ni.onclick = e => { e.stopPropagation(); openNotePanel(n.id); };
    el.appendChild(ni);
  }

  // Events
  el.addEventListener('mousedown', e => { if(e.button!==0||spaceDown) return; e.stopPropagation(); onNodeMouseDown(n.id, e); });
  el.addEventListener('dblclick', e => { e.stopPropagation(); startEdit(n.id); });
  el.addEventListener('contextmenu', e => { e.preventDefault(); showNodeCtx(n.id, e.clientX, e.clientY); });

  // AI Enrich button
  const enrich = document.createElement('div');
  enrich.className = 'node-enrich-btn';
  enrich.textContent = '✦';
  enrich.title = 'AI Enrich: Go deeper';
  enrich.onclick = e => { e.stopPropagation(); aiEnrichNode(n.id); };
  el.appendChild(enrich);

  return el;
}


// ════ FREE-FORM ELEMENTS ════
document.getElementById('btn-fab').onclick = () => {
  const opts = document.getElementById('fab-options');
  const btn = document.getElementById('btn-fab');
  if (opts.style.display === 'none') {
    opts.style.display = 'flex';
    btn.style.transform = 'rotate(45deg)';
  } else {
    opts.style.display = 'none';
    btn.style.transform = 'rotate(0deg)';
  }
};

function addFreeElement(type) {
  document.getElementById('btn-fab').click(); // close
  const id = 'free-' + uid();
  const cx = -vp.x/vp.scale + window.innerWidth/2/vp.scale;
  const cy = -vp.y/vp.scale + window.innerHeight/2/vp.scale;
  
  let el = { id, type, x: cx, y: cy, w: 100, h: type==='line'?2:100, text: type==='text'?'Label':'' };
  if(type==='text') { el.w = 120; el.h = 40; }
  
  freeElements.push(el);
  dirtyAll = true; scheduleRender();
}

function renderFreeElements() {
  const layer = document.getElementById('free-layer');
  layer.innerHTML = '';
  freeElements.forEach(fe => {
    const d = document.createElement('div');
    d.id = fe.id;
    d.style.position = 'absolute';
    d.style.left = fe.x + 'px';
    d.style.top = fe.y + 'px';
    d.style.width = fe.w + 'px';
    d.style.height = fe.h + 'px';
    d.style.pointerEvents = 'all';
    d.style.cursor = 'move';
    
    if (fe.type === 'text') {
      d.textContent = fe.text;
      d.style.color = 'var(--text)';
      d.style.fontSize = '16px';
      d.style.fontWeight = 'bold';
      d.style.display = 'flex'; d.style.alignItems = 'center'; d.style.justifyContent = 'center';
      d.ondblclick = (e) => {
        e.stopPropagation();
        const nw = prompt('Enter text:', fe.text);
        if(nw!==null){ fe.text = nw; dirtyAll = true; scheduleRender(); }
      };
    } else if (fe.type === 'rect') {
      d.style.border = '2px solid var(--text-dim)';
      d.style.background = 'rgba(255,255,255,0.05)';
      d.style.borderRadius = '8px';
    } else if (fe.type === 'circle') {
      d.style.border = '2px solid var(--text-dim)';
      d.style.background = 'rgba(255,255,255,0.05)';
      d.style.borderRadius = '50%';
    } else if (fe.type === 'line') {
      d.style.background = 'var(--text-dim)';
    }

    // Drag logic for free elements
    d.onmousedown = (e) => {
      e.stopPropagation();
      let startX = e.clientX, startY = e.clientY;
      let initX = fe.x, initY = fe.y;
      function onMove(ev) {
        fe.x = initX + (ev.clientX - startX) / vp.scale;
        fe.y = initY + (ev.clientY - startY) / vp.scale;
        d.style.left = fe.x + 'px';
        d.style.top = fe.y + 'px';
      }
      function onUp() {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        dirtyAll = true; scheduleRender();
      }
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };

    layer.appendChild(d);
  });
}

function renderNodes() {
  renderFreeElements();
  if (dirtyAll) {
    nodesLayer.innerHTML = '';
    nodes.forEach(n => nodesLayer.appendChild(buildNodeEl(n)));
  } else {
    dirtyNodeIds.forEach(id => {
      const old = document.getElementById('node-' + id);
      const n = getNode(id);
      if (!n && old) { old.remove(); return; }
      if (n) {
        const fresh = buildNodeEl(n);
        if (old) old.replaceWith(fresh); else nodesLayer.appendChild(fresh);
      }
    });
  }
}

function getOrthogonalPath(fx, fy, tx, ty, breakOffset = 0.5) {
  const r = 6;
  const mx = fx + (tx - fx) * breakOffset;
  const dx1 = Math.sign(mx - fx);
  const dy = Math.sign(ty - fy);
  const dx2 = Math.sign(tx - mx);

  if (Math.abs(mx - fx) < r * 2 || Math.abs(tx - mx) < r * 2 || Math.abs(ty - fy) < r * 2) {
    return { path: `M${fx},${fy} L${mx},${fy} L${mx},${ty} L${tx},${ty}`, dots: [{x: mx, y: fy}, {x: mx, y: ty}] };
  }

  const x1_stop = mx - r * dx1;
  const y1_start = fy + r * dy;
  const turn1 = `L${x1_stop},${fy} Q${mx},${fy} ${mx},${y1_start}`;

  const y2_stop = ty - r * dy;
  const x2_start = mx + r * dx2;
  const turn2 = `L${mx},${y2_stop} Q${mx},${ty} ${x2_start},${ty}`;

  const path = `M${fx},${fy} ${turn1} ${turn2} L${tx},${ty}`;
  return { path, dots: [{x: mx, y: fy}, {x: mx, y: ty}] };
}

function renderEdges() {
  edgesG.innerHTML = '';
  edgeLabelsG.innerHTML = '';
  svgLayer.setAttribute('width', '1');
  svgLayer.setAttribute('height', '1');

  edges.forEach(e => {
    const fromEl = document.getElementById('node-' + e.from);
    const toEl = document.getElementById('node-' + e.to);
    if (!fromEl || !toEl) return;

    const fx = fromEl.offsetLeft + fromEl.offsetWidth/2;
    const fy = fromEl.offsetTop + fromEl.offsetHeight/2;
    const tx = toEl.offsetLeft + toEl.offsetWidth/2;
    const ty = toEl.offsetTop + toEl.offsetHeight/2;

    const eSt = e.style || {};
    const type = eSt.type || (globalEdgeStyle === 'curved' ? 'bezier' : globalEdgeStyle);
    const color = eSt.color || (e.crossLink ? '#a855f7' : (type === 'sharp' ? '#4a5080' : '#3d4270'));
    const thick = eSt.thickness === 'thick' ? 3 : eSt.thickness === 'thin' ? 1 : 2;

    let d, dots = [];
    const bOffset = e.breakOffset !== undefined ? e.breakOffset : 0.5;
    if (type === 'straight') {
      d = `M${fx},${fy} L${tx},${ty}`;
    } else if (type === 'sharp') {
      const ortho = getOrthogonalPath(fx, fy, tx, ty, bOffset);
      d = ortho.path;
      dots = ortho.dots;
    } else if (type === 'elbow') {
      const mx = fx + (tx - fx) * bOffset;
      d = `M${fx},${fy} L${mx},${fy} L${mx},${ty} L${tx},${ty}`;
    } else {
      const cp1x = fx + (tx-fx)*0.5, cp2x = tx - (tx-fx)*0.5;
      d = `M${fx},${fy} C${cp1x},${fy} ${cp2x},${ty} ${tx},${ty}`;
    }

    // Invisible hit area
    const hit = document.createElementNS('http://www.w3.org/2000/svg','path');
    hit.setAttribute('d', d); hit.setAttribute('fill','none');
    hit.setAttribute('stroke','transparent'); hit.setAttribute('stroke-width','12');
    hit.classList.add('edge-hit');
    hit.style.cursor = 'pointer';
    hit.addEventListener('dblclick', ev => { ev.stopPropagation(); promptEdgeLabel(e); });
    hit.addEventListener('contextmenu', ev => { ev.preventDefault(); showEdgeCtx(e, ev.clientX, ev.clientY); });
    edgesG.appendChild(hit);

    const path = document.createElementNS('http://www.w3.org/2000/svg','path');
    path.setAttribute('d', d); path.setAttribute('fill','none');
    path.setAttribute('stroke', color); path.setAttribute('stroke-width', thick);
    if (e.crossLink) path.setAttribute('stroke-dasharray','6 3');
    if (eSt.type === 'animated') { path.classList.add('animated-edge'); path.setAttribute('stroke', color); }
    path.setAttribute('marker-end', 'url(#arr-end)');
    if (eSt.bidirectional) path.setAttribute('marker-start', 'url(#arr-start)');
    edgesG.appendChild(path);

    if (type === 'sharp' || type === 'elbow') {
      if (type === 'sharp') {
        dots.forEach(pt => {
          const c = document.createElementNS('http://www.w3.org/2000/svg','circle');
          c.setAttribute('cx', pt.x); c.setAttribute('cy', pt.y);
          c.setAttribute('r', '3'); c.setAttribute('fill', color);
          edgesG.appendChild(c);
        });
      }

      // Draggable connector segment handle
      const hx = fx + (tx - fx) * bOffset;
      const hy = (fy + ty) / 2;

      const handle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      handle.setAttribute('cx', hx);
      handle.setAttribute('cy', hy);
      handle.setAttribute('r', '6');
      handle.setAttribute('fill', color);
      handle.setAttribute('stroke', '#ffffff');
      handle.setAttribute('stroke-width', '1.5');
      handle.setAttribute('class', 'edge-drag-handle');
      handle.style.cursor = 'ew-resize';
      handle.style.pointerEvents = 'all';

      handle.addEventListener('mousedown', ev => {
        ev.stopPropagation();
        ev.preventDefault();
        isDraggingEdgeHandle = true;
        draggingEdgeId = e.id;
        pushUndo();
      });

      edgesG.appendChild(handle);
    }

    // Label
    if (e.label) {
      const mx = (fx + tx)/2, my = (fy + ty)/2;
      const fo = document.createElementNS('http://www.w3.org/2000/svg','foreignObject');
      fo.setAttribute('x', mx - 40); fo.setAttribute('y', my - 12);
      fo.setAttribute('width', 80); fo.setAttribute('height', 24);
      fo.innerHTML = `<div xmlns="http://www.w3.org/1999/xhtml" class="edge-label">${e.label}</div>`;
      edgeLabelsG.appendChild(fo);
    }
  });
}

// ═══════════════════════════════════════════════════════════════════
//  NODE OPERATIONS
// ═══════════════════════════════════════════════════════════════════
function shiftLightness(hex, percent) {
  if(!hex || !hex.startsWith('#')) return hex;
  let r = parseInt(hex.slice(1,3), 16), g = parseInt(hex.slice(3,5), 16), b = parseInt(hex.slice(5,7), 16);
  r = Math.min(255, Math.floor(r + (255-r)*percent));
  g = Math.min(255, Math.floor(g + (255-g)*percent));
  b = Math.min(255, Math.floor(b + (255-b)*percent));
  return '#' + [r,g,b].map(x => x.toString(16).padStart(2,'0')).join('');
}

function addNode(text, parentId, x, y, style) {
  pushUndo();
  const id = uid();
  const pos = { x: snapVal(x || 0), y: snapVal(y || 0) };
  
  let finalStyle = style || {};
  if (!style && parentId) {
    const parentNode = getNode(parentId);
    if (parentNode && parentNode.style) {
      finalStyle = JSON.parse(JSON.stringify(parentNode.style));
      if (finalStyle.bg) finalStyle.bg = shiftLightness(finalStyle.bg, 0.15);
      if (finalStyle.color) finalStyle.color = shiftLightness(finalStyle.color, 0.15);
      if (finalStyle.border) finalStyle.border = shiftLightness(finalStyle.border, 0.15);
    }
  }

  nodes.push({ id, text: text || 'New Idea', x: pos.x, y: pos.y, parentId: parentId || null, style: finalStyle });
  if (parentId) edges.push({ id: uid(), from: parentId, to: id, style: {}, label: '' });
  selectedIds = new Set([id]);
  dirtyAll = true; scheduleRender();
  return id;
}

function deleteNodes(ids) {
  const toDelete = new Set(ids);
  ids.forEach(id => getDescendants(id).forEach(d => toDelete.add(d)));
  const hasChildren = ids.some(id => getChildren(id).length > 0);
  if (hasChildren && !confirm('Delete selected node(s) and their children?')) return;
  pushUndo();
  nodes = nodes.filter(n => !toDelete.has(n.id));
  edges = edges.filter(e => !toDelete.has(e.from) && !toDelete.has(e.to));
  toDelete.forEach(id => { if (selectedIds.has(id)) selectedIds.delete(id); });
  dirtyAll = true; scheduleRender(); hideStyleBar();
}

function duplicateSubtree(id) {
  pushUndo();
  const map = {};
  const queue = [{ orig: id, parentId: null }];
  while (queue.length) {
    const { orig, parentId } = queue.shift();
    const origNode = getNode(orig);
    if (!origNode) continue;
    const newId = uid();
    map[orig] = newId;
    const pId = parentId === null ? origNode.parentId : parentId;
    nodes.push({ ...JSON.parse(JSON.stringify(origNode)), id: newId, parentId: pId, x: origNode.x + 30, y: origNode.y + 30 });
    if (pId) edges.push({ id: uid(), from: pId, to: newId, style: {}, label: '' });
    getChildren(orig).forEach(c => queue.push({ orig: c.id, parentId: newId }));
  }
  selectedIds = new Set([map[id]]);
  dirtyAll = true; scheduleRender();
}

function addSibling(above=false) {
  if (!selectedIds.size) return;
  const selId = [...selectedIds][0];
  const n = getNode(selId);
  if (!n) return;
  const id = addNode('New Idea', n.parentId, n.x, n.y + (above ? -80 : 80));
  setTimeout(() => startEdit(id), 60);
}

// ═══════════════════════════════════════════════════════════════════
//  NODE MOUSE HANDLING
// ═══════════════════════════════════════════════════════════════════
function onNodeMouseDown(id, e) {
  if (!selectedIds.has(id)) {
    if (!e.shiftKey && !e.ctrlKey) selectedIds = new Set([id]);
    else selectedIds.add(id);
    updateSelectionUI();
  }
  isDraggingNode = true;
  const cv = clientToCanvas(e.clientX, e.clientY);
  nodes.forEach(n => {
    if (selectedIds.has(n.id)) dragOffsets[n.id] = { dx: n.x - cv.x, dy: n.y - cv.y };
  });
}

function updateSelectionUI() {
  document.querySelectorAll('.node-card').forEach(el => {
    const id = el.id.replace('node-', '');
    el.classList.toggle('selected', selectedIds.has(id));
  });
  if (selectedIds.size === 1) {
    showStyleBar([...selectedIds][0]);
    updateBreadcrumb([...selectedIds][0]);
  } else { hideStyleBar(); document.getElementById('breadcrumb').classList.remove('visible'); }
  document.getElementById('align-bar').classList.toggle('visible', selectedIds.size > 1);
}

// ═══════════════════════════════════════════════════════════════════
//  INLINE EDITOR
// ═══════════════════════════════════════════════════════════════════
function startEdit(id) {
  if (editNodeId === id) return;
  commitEdit();
  const n = getNode(id); if (!n) return;
  const el = document.getElementById('node-' + id);
  if (!el) return;
  const txt = el.querySelector('.node-text');
  if (!txt) return;

  editNodeId = id;
  txt.contentEditable = "true";
  txt.classList.add('editing');
  txt.focus();

  // Select all text in the contenteditable div
  try {
    const range = document.createRange();
    range.selectNodeContents(txt);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  } catch (e) {
    console.error("Selection range selection failed: ", e);
  }
}

function commitEdit() {
  if (!editNodeId) return;
  const id = editNodeId;
  const n = getNode(id);
  const el = document.getElementById('node-' + id);
  editNodeId = null; // reset state first to avoid potential blur recurrence loops

  if (el && n) {
    const txt = el.querySelector('.node-text');
    if (txt) {
      txt.contentEditable = "false";
      txt.classList.remove('editing');
      const val = txt.textContent.trim();
      if (val && n.text !== val) {
        pushUndo();
        n.text = val;
        markDirty(id);
      } else {
        txt.textContent = n.text; // restore original text if empty
      }
    }
  }
}

function cancelEdit() {
  if (!editNodeId) return;
  const id = editNodeId;
  const n = getNode(id);
  const el = document.getElementById('node-' + id);
  editNodeId = null;

  if (el && n) {
    const txt = el.querySelector('.node-text');
    if (txt) {
      txt.contentEditable = "false";
      txt.classList.remove('editing');
      txt.textContent = n.text; // restore original text
    }
  }
}

// ═══════════════════════════════════════════════════════════════════
//  STYLE BAR
// ═══════════════════════════════════════════════════════════════════
function showStyleBar(nodeId) {
  const n = getNode(nodeId); if (!n) return;
  const el = document.getElementById('node-' + nodeId);
  if (!el) return;
  const bar = document.getElementById('style-bar');
  const r = cWrap.getBoundingClientRect();
  const nx = r.left + (n.x + el.offsetWidth/2) * vp.scale + vp.x;
  const ny = r.top + n.y * vp.scale + vp.y - 50;
  bar.style.left = Math.max(10, nx - bar.offsetWidth/2) + 'px';
  bar.style.top = Math.max(r.top + 10, ny) + 'px';
  bar.classList.add('visible');
  updateStyleBarState(n.style || {});
}
function hideStyleBar() { document.getElementById('style-bar').classList.remove('visible'); }
function updateStyleBarState(st) {
  document.getElementById('sb-bold').classList.toggle('active', !!st.bold);
  document.getElementById('sb-italic').classList.toggle('active', !!st.italic);
  ['s','m','l','xl'].forEach((sz, i) => {
    document.getElementById('sb-font-'+sz).classList.toggle('active', st.fontSize === [12,14,18,24][i]);
  });
}

function getSelectedStyle() {
  if (!selectedIds.size) return null;
  const n = getNode([...selectedIds][0]); return n;
}

function applyStyle(patch) {
  if (!selectedIds.size) return;
  pushUndo();
  selectedIds.forEach(id => {
    const n = getNode(id); if(!n) return;
    if (!n.style) n.style = {};
    Object.assign(n.style, patch);
    markDirty(id);
  });
}

function applyBadge(color) {
  applyStyle({ badge: color }); closePopover();
}
function applyNodeLink() {
  const val = document.getElementById('link-input').value.trim();
  applyStyle({ link: val || null }); closePopover(); showToast('Link saved', 'success');
}

// Colors
const colorGrid = document.getElementById('color-swatches');
NODE_COLORS.forEach(c => {
  const sw = document.createElement('div'); sw.className = 'color-swatch';
  sw.style.background = c; sw.style.width = '24px'; sw.style.height = '24px';
  sw.style.borderRadius = '50%';
  sw.onclick = () => { applyStyle({ color: c, gradient: null }); closePopover(); };
  colorGrid.appendChild(sw);
});
document.getElementById('color-hex').addEventListener('change', e => {
  const v = e.target.value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(v)) { applyStyle({ color: v, gradient: null }); }
});

// Gradients
const gradGrid = document.getElementById('gradient-presets');
GRADIENT_PRESETS.forEach(g => {
  const el = document.createElement('div'); el.className = 'gradient-item';
  el.style.background = g.value; el.title = g.label;
  el.onclick = () => { applyStyle({ gradient: g.value, color: null }); closePopover(); };
  gradGrid.appendChild(el);
});

// Shapes
const shapeGrid = document.getElementById('shape-options');
SHAPES.forEach(s => {
  const btn = document.createElement('button'); btn.className = 'shape-item';
  btn.textContent = s.charAt(0).toUpperCase() + s.slice(1);
  btn.onclick = () => { applyStyle({ shape: s }); closePopover(); dirtyAll = true; scheduleRender(); };
  shapeGrid.appendChild(btn);
});

// Emoji
function buildEmojiGrid(filter='') {
  const grid = document.getElementById('emoji-grid'); grid.innerHTML = '';
  EMOJI_LIST.filter(em => !filter || em.includes(filter)).forEach(em => {
    const el = document.createElement('div'); el.className = 'emoji-item'; el.textContent = em;
    el.onclick = () => { applyStyle({ emoji: em }); closePopover(); };
    grid.appendChild(el);
  });
}
document.getElementById('emoji-search').addEventListener('input', e => buildEmojiGrid(e.target.value));
buildEmojiGrid();

// Icons
const iconGrid = document.getElementById('icon-grid');
ICONS.forEach((svg, i) => {
  const el = document.createElement('div'); el.className = 'icon-item'; el.innerHTML = svg;
  el.onclick = () => { applyStyle({ icon: i }); closePopover(); };
  iconGrid.appendChild(el);
});

// Style bar buttons
function togglePopover(popId, btnId) {
  const pop = document.getElementById(popId);
  const btn = document.getElementById(btnId);
  const r = btn.getBoundingClientRect();
  const wasVis = pop.classList.contains('visible');
  closePopover();
  if (!wasVis) {
    pop.style.top = (r.bottom + 6) + 'px';
    pop.style.left = Math.max(6, r.left - pop.offsetWidth/2 + r.width/2) + 'px';
    pop.classList.add('visible');
  }
}

document.getElementById('sb-color').onclick = () => togglePopover('pop-color','sb-color');
document.getElementById('sb-gradient').onclick = () => togglePopover('pop-gradient','sb-gradient');
document.getElementById('sb-shape').onclick = () => togglePopover('pop-shape','sb-shape');
document.getElementById('sb-emoji').onclick = () => togglePopover('pop-emoji','sb-emoji');
document.getElementById('sb-icon').onclick = () => togglePopover('pop-icon','sb-icon');
document.getElementById('sb-badge').onclick = () => togglePopover('pop-badge','sb-badge');
document.getElementById('sb-link').onclick = () => {
  const n = getSelectedStyle();
  if (n) document.getElementById('link-input').value = n.style?.link || '';
  togglePopover('pop-link','sb-link');
};
document.getElementById('sb-note').onclick = () => {
  if (selectedIds.size) openNotePanel([...selectedIds][0]);
};
document.getElementById('sb-bold').onclick = () => {
  const n = getSelectedStyle(); if (!n) return;
  applyStyle({ bold: !n.style?.bold });
  document.getElementById('sb-bold').classList.toggle('active');
};
document.getElementById('sb-italic').onclick = () => {
  const n = getSelectedStyle(); if (!n) return;
  applyStyle({ italic: !n.style?.italic });
  document.getElementById('sb-italic').classList.toggle('active');
};
['s','m','l','xl'].forEach((sz, i) => {
  document.getElementById('sb-font-'+sz).onclick = () => { applyStyle({ fontSize: [12,14,18,24][i] }); };
});

// ═══════════════════════════════════════════════════════════════════
//  NOTE PANEL
// ═══════════════════════════════════════════════════════════════════
function openNotePanel(nodeId) {
  currentNoteNodeId = nodeId;
  const n = getNode(nodeId); if (!n) return;
  document.getElementById('note-text').value = n.style?.note || '';
  document.getElementById('note-panel').classList.add('open');
}
document.getElementById('btn-close-note').onclick = () => {
  if (currentNoteNodeId) {
    const val = document.getElementById('note-text').value;
    applyStyle({ note: val });
    currentNoteNodeId = null;
  }
  document.getElementById('note-panel').classList.remove('open');
};

// ═══════════════════════════════════════════════════════════════════
//  LAYOUT ENGINE
// ═══════════════════════════════════════════════════════════════════
const LAYOUT_CYCLE = ['radial', 'tree-horizontal', 'tree-binary', 'fishbone', 'tree-vertical', 'list-vertical', 'sequence', 'quadrant'];
let layoutCycleIdx = 0;

function doLayout(type) {
  if (!nodes.length) return;
  pushUndo();
  
  if (!type || !LAYOUT_CYCLE.includes(type)) {
    type = selectedLayout || 'radial';
  }
  selectedLayout = type;

  const roots = nodes.filter(n => !n.parentId);
  let offsetX = 0;
  
  roots.forEach(root => {
    if (type === 'tree-vertical') layoutTreeVertical(root.id, offsetX, 0);
    else if (type === 'tree-horizontal') layoutTreeHorizontal(root.id, offsetX, 0);
    else if (type === 'tree-binary') layoutTreeBinary(root.id, offsetX, 0);
    else if (type === 'fishbone') layoutFishbone(root.id, offsetX, 0);
    else if (type === 'quadrant') layoutQuadrant(root.id, offsetX, 0);
    else if (type === 'list-vertical') layoutListVertical(root.id, offsetX, 0);
    else if (type === 'sequence') layoutSequence(root.id, offsetX, 0);
    else layoutRadial(root.id, offsetX, 0);
    
    const allInTree = [root.id, ...getDescendants(root.id)];
    const maxX = Math.max(...allInTree.map(id => getNode(id)?.x || 0));
    offsetX = maxX + 400;
  });
  
  dirtyAll = true; scheduleRender();
  setTimeout(fitToScreen, 60);
}

function layoutTreeVertical(rootId, baseX, baseY) {
  const H_GAP = 60, V_GAP = 120, NODE_W = 220;
  const widths = {};
  function measure(id) {
    const ch = getChildren(id);
    if (!ch.length) return widths[id] = NODE_W;
    let w = 0; ch.forEach((c,i) => { w += measure(c.id); if(i<ch.length-1) w += H_GAP; });
    return widths[id] = Math.max(NODE_W, w);
  }
  measure(rootId);
  function assign(id, cx, yl) {
    const n = getNode(id); if(n) { n.x = cx - 100 + baseX; n.y = yl + baseY; }
    const ch = getChildren(id);
    let sx = cx - widths[id]/2;
    ch.forEach(c => { assign(c.id, sx + widths[c.id]/2, yl + V_GAP); sx += widths[c.id] + H_GAP; });
  }
  assign(rootId, 0, 0);
}

function layoutTreeHorizontal(rootId, baseX, baseY) {
  const H_GAP = 280, V_GAP = 30, NODE_H = 60;
  const heights = {};
  function measure(id) {
    const ch = getChildren(id);
    if (!ch.length) return heights[id] = NODE_H;
    let h = 0; ch.forEach((c,i) => { h += measure(c.id); if(i<ch.length-1) h += V_GAP; });
    return heights[id] = Math.max(NODE_H, h);
  }
  measure(rootId);
  function assign(id, xl, cy) {
    const n = getNode(id); if(n) { n.x = xl + baseX; n.y = cy - 30 + baseY; }
    const ch = getChildren(id);
    let sy = cy - heights[id]/2;
    ch.forEach(c => { assign(c.id, xl + H_GAP, sy + heights[c.id]/2); sy += heights[c.id] + V_GAP; });
  }
  assign(rootId, 0, 0);
}

function layoutTreeBinary(rootId, baseX, baseY) {
  const H_GAP = 120, V_GAP = 140, NODE_W = 200;
  const widths = {};
  function measure(id) {
    const ch = getChildren(id).slice(0, 2);
    if (!ch.length) return widths[id] = NODE_W;
    let w = 0; ch.forEach((c,i) => { w += measure(c.id); if(i<ch.length-1) w += H_GAP; });
    return widths[id] = Math.max(NODE_W, w);
  }
  measure(rootId);
  function assign(id, cx, yl) {
    const n = getNode(id); if(n) { n.x = cx - 100 + baseX; n.y = yl + baseY; }
    const ch = getChildren(id).slice(0, 2);
    let sx = cx - widths[id]/2;
    ch.forEach(c => { assign(c.id, sx + widths[c.id]/2, yl + V_GAP); sx += widths[c.id] + H_GAP; });
  }
  assign(rootId, 0, 0);
}

function layoutListVertical(rootId, baseX, baseY) {
  let cy = baseY;
  function assign(id, indent) {
    const n = getNode(id);
    if(n) { n.x = baseX + indent * 40; n.y = cy; cy += 80; }
    getChildren(id).forEach(c => assign(c.id, indent + 1));
  }
  assign(rootId, 0);
}

function layoutSequence(rootId, baseX, baseY) {
  let cx = baseX;
  function assign(id) {
    const n = getNode(id);
    if(n) { n.x = cx; n.y = baseY; cx += 280; }
    const ch = getChildren(id);
    if(ch.length > 0) {
      assign(ch[0].id);
      let cy = baseY + 120;
      for(let i=1; i<ch.length; i++) {
        const cn = getNode(ch[i].id);
        if(cn) { cn.x = n.x; cn.y = cy; cy += 90; }
      }
    }
  }
  assign(rootId);
}

function layoutQuadrant(rootId, baseX, baseY) {
  const n = getNode(rootId);
  if (n) { n.x = baseX; n.y = baseY; }
  const ch = getChildren(rootId);
  const positions = [
    { dx: -350, dy: -250, sigX: -1, sigY: -1 },
    { dx: 350,  dy: -250, sigX: 1,  sigY: -1 },
    { dx: -350, dy: 250,  sigX: -1, sigY: 1 },
    { dx: 350,  dy: 250,  sigX: 1,  sigY: 1 }
  ];
  
  ch.forEach((c, i) => {
    const pos = positions[i % 4];
    c.x = baseX + pos.dx;
    c.y = baseY + pos.dy;
    
    const subCh = getChildren(c.id);
    subCh.forEach((sc, j) => {
      sc.x = c.x + (pos.sigX * 40);
      sc.y = c.y + (pos.sigY * 70) + (j * 70 * pos.sigY);
    });
  });
}

function layoutFishbone(rootId, baseX, baseY) {
  const n = getNode(rootId);
  if (n) { n.x = baseX + 800; n.y = baseY; }
  const causes = getChildren(rootId);
  
  causes.forEach((c, i) => {
    const isTop = i % 2 === 0;
    const distance = 250 + Math.floor(i / 2) * 250;
    c.x = baseX + 800 - distance;
    c.y = baseY + (isTop ? -200 : 200);
    
    const sub = getChildren(c.id);
    sub.forEach((sc, j) => {
      sc.x = c.x - 40 - (j * 40);
      sc.y = c.y + (isTop ? -60 : 60) + (j * (isTop ? -60 : 60));
    });
  });
}

function layoutRadial(rootId, cx, cy) {
  const n = getNode(rootId); if(n) { n.x = cx - 100; n.y = cy - 20; }
  const L1 = getChildren(rootId);
  if (!L1.length) return;
  const R1 = 300;
  const aStep1 = (Math.PI * 2) / L1.length;
  L1.forEach((c1, i) => {
    const a1 = i * aStep1 - Math.PI/2;
    c1.x = cx + R1*Math.cos(a1) - 100; c1.y = cy + R1*Math.sin(a1) - 20;
    const L2 = getChildren(c1.id);
    if (!L2.length) return;
    const R2 = 560; const wedge = Math.min(Math.PI*0.85, aStep1 * 0.9);
    const aStep2 = L2.length > 1 ? wedge/(L2.length-1) : 0;
    L2.forEach((c2, j) => {
      const a2 = L2.length===1 ? a1 : a1 - wedge/2 + j*aStep2;
      c2.x = cx + R2*Math.cos(a2) - 100; c2.y = cy + R2*Math.sin(a2) - 20;
      const L3 = getChildren(c2.id);
      if (!L3.length) return;
      const R3 = 800; const w3 = Math.min(Math.PI*0.5, aStep2 * 0.9);
      const aStep3 = L3.length > 1 ? w3/(L3.length-1) : 0;
      L3.forEach((c3, k) => {
        const a3 = L3.length===1 ? a2 : a2 - w3/2 + k*aStep3;
        c3.x = cx + R3*Math.cos(a3) - 100; c3.y = cy + R3*Math.sin(a3) - 20;
      });
    });
  });
}

// ═══════════════════════════════════════════════════════════════════
//  ALIGNMENT
// ═══════════════════════════════════════════════════════════════════
function alignNodes(mode) {
  if (selectedIds.size < 2) return;
  pushUndo();
  const sel = [...selectedIds].map(id => getNode(id)).filter(Boolean);
  const xs = sel.map(n=>n.x), ys = sel.map(n=>n.y);
  const minX=Math.min(...xs), maxX=Math.max(...xs);
  const minY=Math.min(...ys), maxY=Math.max(...ys);

  if (mode==='left') sel.forEach(n=>n.x=minX);
  else if (mode==='right') sel.forEach(n=>n.x=maxX);
  else if (mode==='center-h') { const cx=(minX+maxX)/2; sel.forEach(n=>n.x=cx); }
  else if (mode==='top') sel.forEach(n=>n.y=minY);
  else if (mode==='bottom') sel.forEach(n=>n.y=maxY);
  else if (mode==='center-v') { const cy=(minY+maxY)/2; sel.forEach(n=>n.y=cy); }
  else if (mode==='dist-h') {
    const sorted = [...sel].sort((a,b)=>a.x-b.x);
    const gap = (maxX-minX)/(sorted.length-1);
    sorted.forEach((n,i) => n.x = minX + i*gap);
  } else if (mode==='dist-v') {
    const sorted = [...sel].sort((a,b)=>a.y-b.y);
    const gap = (maxY-minY)/(sorted.length-1);
    sorted.forEach((n,i) => n.y = minY + i*gap);
  }
  dirtyAll = true; scheduleRender();
}

// ═══════════════════════════════════════════════════════════════════
//  CANVAS EVENTS
// ═══════════════════════════════════════════════════════════════════
cWrap.addEventListener('wheel', e => {
  e.preventDefault();
  const delta = e.ctrlKey ? -e.deltaY*0.01 : -e.deltaY*0.001;
  const ns = Math.min(Math.max(vp.scale*(1+delta), 0.05), 4);
  const r = cWrap.getBoundingClientRect();
  const cx = e.clientX - r.left, cy = e.clientY - r.top;
  vp.x = cx - (cx-vp.x)*(ns/vp.scale);
  vp.y = cy - (cy-vp.y)*(ns/vp.scale);
  vp.scale = ns;
  applyVP();
}, { passive: false });

cWrap.addEventListener('mousedown', e => {
  if (e.button !== 0) return;
  closePopover();
  if (spaceDown || e.target === cWrap || e.target === document.getElementById('svg-layer') || e.target === document.getElementById('nodes-layer') || e.target.id === 'transform-root') {
    if (!spaceDown && !e.ctrlKey) {
      isDraggingCanvas = true;
      dragStart = { x: e.clientX - vp.x, y: e.clientY - vp.y };
      cWrap.classList.add('panning');
      // Start selection box if not space
      if (!spaceDown && !isDraggingNode) {
        selectedIds = new Set(); updateSelectionUI(); hideStyleBar();
      }
    } else if (spaceDown) {
      isDraggingCanvas = true;
      dragStart = { x: e.clientX - vp.x, y: e.clientY - vp.y };
      cWrap.classList.add('panning');
    }
  }
});

window.addEventListener('mousemove', e => {
  if (isDraggingCanvas) {
    vp.x = e.clientX - dragStart.x; vp.y = e.clientY - dragStart.y; applyVP(); return;
  }
  if (isDraggingEdgeHandle && draggingEdgeId) {
    const eObj = edges.find(ed => ed.id === draggingEdgeId);
    if (eObj) {
      const fromEl = document.getElementById('node-' + eObj.from);
      const toEl = document.getElementById('node-' + eObj.to);
      if (fromEl && toEl) {
        const fx = fromEl.offsetLeft + fromEl.offsetWidth/2;
        const tx = toEl.offsetLeft + toEl.offsetWidth/2;
        const dx = tx - fx;
        if (Math.abs(dx) > 1) {
          const cv = clientToCanvas(e.clientX, e.clientY);
          let offset = (cv.x - fx) / dx;
          offset = Math.max(0.05, Math.min(0.95, offset));
          eObj.breakOffset = offset;
          requestAnimationFrame(renderEdges);
        }
      }
    }
    return;
  }
  if (isDraggingNode && selectedIds.size) {
    const cv = clientToCanvas(e.clientX, e.clientY);
    selectedIds.forEach(id => {
      const n = getNode(id); if(!n) return;
      const off = dragOffsets[id]; if(!off) return;
      n.x = snapVal(cv.x + off.dx); n.y = snapVal(cv.y + off.dy);
      const el = document.getElementById('node-' + id);
      if (el) { el.style.left = n.x+'px'; el.style.top = n.y+'px'; }
    });
    // Live edge redraw via RAF
    requestAnimationFrame(renderEdges);
    if (selectedIds.size === 1) {
      const n = getNode([...selectedIds][0]);
      if (n) {
        const el = document.getElementById('node-' + n.id);
        if (el) showStyleBar(n.id);
      }
    }
  }
});

window.addEventListener('mouseup', e => {
  if (isDraggingNode && selectedIds.size) {
    pushUndo();
    dirtyAll = true; scheduleRender();
  }
  if (isDraggingEdgeHandle) {
    isDraggingEdgeHandle = false;
    draggingEdgeId = null;
    dirtyAll = true;
    scheduleRender();
  }
  isDraggingNode = false; isDraggingCanvas = false;
  cWrap.classList.remove('panning');
});

cWrap.addEventListener('contextmenu', e => {
  if (e.target === cWrap || e.target === tRoot) {
    e.preventDefault();
    showCanvasCtx(e.clientX, e.clientY);
  }
});

// Drop image
cWrap.addEventListener('dragover', e => e.preventDefault());
cWrap.addEventListener('drop', e => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = ev => {
    const cv = clientToCanvas(e.clientX, e.clientY);
    const id = addNode('Image', null, cv.x, cv.y, { color: null, gradient: null, image: ev.target.result });
    const el = document.getElementById('node-'+id);
    if (el) {
      el.style.background = `url("${ev.target.result}") center/cover no-repeat`;
      el.style.minHeight = '80px'; el.style.minWidth = '120px';
    }
  };
  reader.readAsDataURL(file);
});

// ═══════════════════════════════════════════════════════════════════
//  KEYBOARD SHORTCUTS
// ═══════════════════════════════════════════════════════════════════
window.addEventListener('keydown', e => {
  if (editNodeId) return;
  if (
    document.activeElement && (
      document.activeElement.tagName === 'INPUT' ||
      document.activeElement.tagName === 'TEXTAREA' ||
      document.activeElement.isContentEditable ||
      document.activeElement.getAttribute('contenteditable') === 'true'
    )
  ) {
    return;
  }
  const key = e.key; const ctrl = e.ctrlKey; const shift = e.shiftKey; const alt = e.altKey;

  if (e.code === 'Space' && !spaceDown && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
    spaceDown = true; cWrap.classList.add('panning'); e.preventDefault(); return;
  }

  if (ctrl && key === 'z') { e.preventDefault(); undo(); return; }
  if (ctrl && key === 'y') { e.preventDefault(); redo(); return; }
  if (ctrl && key === 's') { e.preventDefault(); doSave(); return; }
  if (ctrl && key === 'a') { e.preventDefault(); selectedIds = new Set(nodes.map(n=>n.id)); updateSelectionUI(); return; }
  if (ctrl && key === 'f') { e.preventDefault(); toggleSearch(); return; }
  if (ctrl && key === 'p') { e.preventDefault(); openCmdPalette(); return; }
  if (ctrl && key === 'l') { e.preventDefault(); layoutCycleIdx=(layoutCycleIdx+1)%LAYOUT_CYCLE.length; selectedLayout=LAYOUT_CYCLE[layoutCycleIdx]; doLayout(selectedLayout); showToast('Layout: '+selectedLayout,'info'); return; }
  if (ctrl && key === 'i') { e.preventDefault(); openMeta(); return; }
  if (ctrl && key === 'k') { e.preventDefault(); if(selectedIds.size){ document.getElementById('link-input').value = getNode([...selectedIds][0])?.style?.link||''; togglePopover('pop-link','sb-link'); } return; }
  if (ctrl && key === 'd') { e.preventDefault(); if(selectedIds.size) duplicateSubtree([...selectedIds][0]); return; }
  if (ctrl && shift && key === 'F') { e.preventDefault(); fitToScreen(); return; }
  if (ctrl && shift && key === 'P') { e.preventDefault(); togglePresentation(); return; }
  if (ctrl && key === ']') { e.preventDefault(); const n=getSelectedStyle(); if(n){ const sz=n.style?.fontSize||13; applyStyle({fontSize:Math.min(sz+2,32)}); } return; }
  if (ctrl && key === '[') { e.preventDefault(); const n=getSelectedStyle(); if(n){ const sz=n.style?.fontSize||13; applyStyle({fontSize:Math.max(sz-2,10)}); } return; }
  if (ctrl && key === 'ArrowLeft') { e.preventDefault(); if(selectedIds.size) { pushUndo(); selectedIds.forEach(id=>{const n=getNode(id);if(n)n.x-=10;}); dirtyAll=true; scheduleRender(); } return; }
  if (ctrl && key === 'ArrowRight') { e.preventDefault(); if(selectedIds.size) { pushUndo(); selectedIds.forEach(id=>{const n=getNode(id);if(n)n.x+=10;}); dirtyAll=true; scheduleRender(); } return; }
  if (ctrl && key === 'ArrowUp') { e.preventDefault(); if(selectedIds.size) { pushUndo(); selectedIds.forEach(id=>{const n=getNode(id);if(n)n.y-=10;}); dirtyAll=true; scheduleRender(); } return; }
  if (ctrl && key === 'ArrowDown') { e.preventDefault(); if(selectedIds.size) { pushUndo(); selectedIds.forEach(id=>{const n=getNode(id);if(n)n.y+=10;}); dirtyAll=true; scheduleRender(); } return; }

  if (key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
    e.preventDefault(); document.getElementById('ai-panel').classList.add('open'); document.getElementById('ai-topic').focus(); return;
  }
  if (key === '?') { e.preventDefault(); openModal('shortcuts-modal'); return; }

  if (key === 'Tab') {
    e.preventDefault();
    if (selectedIds.size) {
      const pid = [...selectedIds][0];
      const p = getNode(pid); if(!p) return;
      const id = addNode('New Idea', pid, p.x + 220, p.y);
      setTimeout(()=>startEdit(id),60);
    }
    return;
  }
  if (key === 'Enter' && !shift) { e.preventDefault(); addSibling(false); return; }
  if (key === 'Enter' && shift) { e.preventDefault(); addSibling(true); return; }
  if ((key === 'Delete' || key === 'Backspace') && selectedIds.size) {
    e.preventDefault(); deleteNodes([...selectedIds]); return;
  }
  if (key === 'F2' && selectedIds.size) { e.preventDefault(); startEdit([...selectedIds][0]); return; }
  if (key === 'Escape') {
    selectedIds = new Set(); updateSelectionUI(); hideStyleBar();
    closeSearch(); closeCmdPalette(); closePopover();
    document.querySelectorAll('.modal-overlay').forEach(m=>m.classList.remove('visible'));
    if (focusModeActive) toggleFocusMode();
    return;
  }
});

window.addEventListener('keyup', e => {
  if (e.code === 'Space') { spaceDown = false; cWrap.classList.remove('panning'); }
});

// ═══════════════════════════════════════════════════════════════════
//  CONTEXT MENUS
// ═══════════════════════════════════════════════════════════════════
const ctxMenu = document.getElementById('ctx-menu');
function showCtx(items, x, y) {
  ctxMenu.innerHTML = '';
  items.forEach(item => {
    if (item === '-') { const s=document.createElement('div');s.className='ctx-sep';ctxMenu.appendChild(s); return; }
    const el = document.createElement('div'); el.className = 'ctx-item'+(item.danger?' danger':'');
    el.innerHTML = `<span>${item.icon||''}</span><span>${item.label}</span>${item.kb?`<kbd>${item.kb}</kbd>`:''}`;
    el.onclick = () => { ctxMenu.style.display='none'; item.action(); };
    ctxMenu.appendChild(el);
  });
  ctxMenu.style.cssText = `display:block;left:${Math.min(x,window.innerWidth-200)}px;top:${Math.min(y,window.innerHeight-300)}px`;
}
window.addEventListener('click', () => ctxMenu.style.display='none');

function showNodeCtx(nodeId, x, y) {
  if (!selectedIds.has(nodeId)) { selectedIds = new Set([nodeId]); updateSelectionUI(); }
  const n = getNode(nodeId);
  
  const menu = [
    { icon:'✏️', label:'Edit text', kb:'F2', action:()=>startEdit(nodeId) },
    { icon:'➕', label:'Add child', kb:'Tab', action:()=>{ const p=getNode(nodeId); const id=addNode('New Idea',nodeId,p.x+220,p.y); setTimeout(()=>startEdit(id),60); } },
    { icon:'⬌', label:'Add sibling', kb:'Enter', action:()=>addSibling(false) },
    { icon:'📋', label:'Duplicate subtree', kb:'Ctrl+D', action:()=>duplicateSubtree(nodeId) },
    '-',
  ];

  // If this node has a parent, add options to style its incoming connector!
  if (n && n.parentId) {
    const edge = edges.find(e => e.to === nodeId);
    if (edge) {
      menu.push(
        { icon:'∿', label:'Connector: Curved (Bezier)', action:()=>{ pushUndo(); if(!edge.style)edge.style={}; edge.style.type='bezier'; dirtyAll=true; scheduleRender(); } },
        { icon:'⌐', label:'Connector: Sharp (Right-Angle)', action:()=>{ pushUndo(); if(!edge.style)edge.style={}; edge.style.type='sharp'; dirtyAll=true; scheduleRender(); } },
        { icon:'—', label:'Connector: Straight', action:()=>{ pushUndo(); if(!edge.style)edge.style={}; edge.style.type='straight'; dirtyAll=true; scheduleRender(); } },
        { icon:'⊏', label:'Connector: Elbow', action:()=>{ pushUndo(); if(!edge.style)edge.style={}; edge.style.type='elbow'; dirtyAll=true; scheduleRender(); } },
        '-'
      );
    }
  }

  menu.push(
    { icon:'✦', label:'Rewrite with AI', action:()=>aiRewriteNode(nodeId) },
    { icon:'📎', label:'Add note', action:()=>openNotePanel(nodeId) },
    { icon:'🔗', label:'Add/edit link', kb:'Ctrl+K', action:()=>{ document.getElementById('link-input').value=n?.style?.link||''; togglePopover('pop-link','sb-link'); } },
    '-',
    { icon:'🗑️', label:'Delete', kb:'Del', danger:true, action:()=>deleteNodes([nodeId]) },
  );

  showCtx(menu, x, y);
}

function showEdgeCtx(edge, x, y) {
  showCtx([
    { icon:'📝', label:'Edit label', action:()=>promptEdgeLabel(edge) },
    { icon:'↔', label:'Toggle bidirectional', action:()=>{ pushUndo(); if(!edge.style)edge.style={}; edge.style.bidirectional=!edge.style.bidirectional; dirtyAll=true; scheduleRender(); } },
    { icon:'〰', label:'Style: Bezier', action:()=>{ pushUndo(); if(!edge.style)edge.style={}; edge.style.type='bezier'; dirtyAll=true; scheduleRender(); } },
    { icon:'—', label:'Style: Straight', action:()=>{ pushUndo(); if(!edge.style)edge.style={}; edge.style.type='straight'; dirtyAll=true; scheduleRender(); } },
    { icon:'⊏', label:'Style: Elbow', action:()=>{ pushUndo(); if(!edge.style)edge.style={}; edge.style.type='elbow'; dirtyAll=true; scheduleRender(); } },
    { icon:'🌊', label:'Style: Animated', action:()=>{ pushUndo(); if(!edge.style)edge.style={}; edge.style.type='animated'; dirtyAll=true; scheduleRender(); } },
  ], x, y);
}

function showCanvasCtx(x, y) {
  const cv = clientToCanvas(x, y);
  showCtx([
    { icon:'➕', label:'Add root node here', action:()=>{ const id=addNode('New Idea',null,cv.x,cv.y); setTimeout(()=>startEdit(id),60); } },
    { icon:'📝', label:'Add floating text', action:()=>addFloatingText(cv.x, cv.y) },
    { icon:'🟡', label:'Add sticky note', action:()=>addSticky(cv.x, cv.y) },
    '-',
    { icon:'⊞', label:'Toggle grid snap', action:()=>{ gridSnap=!gridSnap; showToast('Grid snap '+(gridSnap?'on':'off'),'info'); } },
    { icon:'🎯', label:'Fit to screen', kb:'Ctrl+Shift+F', action:fitToScreen },
    { icon:'📋', label:'Templates', action:()=>openTemplatesModal() },
  ], x, y);
}

function promptEdgeLabel(edge) {
  const cur = edge.label || '';
  const val = prompt('Edge label (leave empty to remove):', cur);
  if (val === null) return;
  pushUndo(); edge.label = val.trim();
  dirtyAll = true; scheduleRender();
}

// ═══════════════════════════════════════════════════════════════════
//  FLOATING ELEMENTS
// ═══════════════════════════════════════════════════════════════════
let floatingElements = [];
const floatsLayer = document.getElementById('floats-layer');

function addFloatingText(x, y) {
  const div = document.createElement('div');
  div.className = 'float-text'; div.contentEditable = true;
  div.style.left = x+'px'; div.style.top = y+'px';
  div.textContent = 'Label';
  makeDraggable(div);
  floatsLayer.appendChild(div);
  div.focus(); selectAll(div);
}

function addSticky(x, y) {
  const div = document.createElement('div');
  div.className = 'float-sticky'; div.contentEditable = true;
  div.style.left = x+'px'; div.style.top = y+'px';
  div.textContent = 'Note...';
  makeDraggable(div);
  floatsLayer.appendChild(div);
  div.focus();
}

function selectAll(el) {
  const range = document.createRange(); range.selectNodeContents(el);
  const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
}

function makeDraggable(el) {
  let dx=0,dy=0,mx=0,my=0;
  el.addEventListener('mousedown', e => {
    if (e.target.contentEditable === 'true' && e.detail > 1) return;
    mx=e.clientX; my=e.clientY;
    dx=parseFloat(el.style.left||0); dy=parseFloat(el.style.top||0);
    const mm = ev => { el.style.left=(dx+ev.clientX-mx)+'px'; el.style.top=(dy+ev.clientY-my)+'px'; };
    const mu = () => { window.removeEventListener('mousemove',mm); window.removeEventListener('mouseup',mu); };
    window.addEventListener('mousemove',mm); window.addEventListener('mouseup',mu);
    e.stopPropagation();
  });
}

// ═══════════════════════════════════════════════════════════════════
//  MINIMAP
// ═══════════════════════════════════════════════════════════════════
const minimapCanvas = document.getElementById('minimap-canvas');
const minimapCtx = minimapCanvas.getContext('2d');
const minimapVp = document.getElementById('minimap-vp');

function updateMinimap() {
  if (!nodes.length) return;
  const W=150, H=96;
  minimapCanvas.width=W; minimapCanvas.height=H;
  minimapCtx.clearRect(0,0,W,H);
  const xs=nodes.map(n=>n.x), ys=nodes.map(n=>n.y);
  const minX=Math.min(...xs)-50, maxX=Math.max(...xs)+250;
  const minY=Math.min(...ys)-50, maxY=Math.max(...ys)+120;
  const bW=maxX-minX||1, bH=maxY-minY||1;
  const sc=Math.min(W/bW, H/bH);
  const ox=(W-bW*sc)/2-minX*sc, oy=(H-bH*sc)/2-minY*sc;
  nodes.forEach(n => {
    minimapCtx.fillStyle = selectedIds.has(n.id) ? '#6c63ff' : '#3d4270';
    minimapCtx.fillRect(ox+n.x*sc, oy+n.y*sc, Math.max(6,20*sc), Math.max(3,8*sc));
  });
  const vpW=cWrap.clientWidth/vp.scale, vpH=cWrap.clientHeight/vp.scale;
  const vpX=ox+(-vp.x/vp.scale)*sc, vpY=oy+(-vp.y/vp.scale)*sc;
  minimapVp.style.cssText=`left:${vpX}px;top:${vpY}px;width:${vpW*sc}px;height:${vpH*sc}px`;
}

// ═══════════════════════════════════════════════════════════════════
//  BREADCRUMB
// ═══════════════════════════════════════════════════════════════════
function updateBreadcrumb(nodeId) {
  const bc = document.getElementById('breadcrumb');
  const path = getPath(nodeId);
  if (path.length > 1) {
    bc.textContent = path.join(' → ');
    bc.classList.add('visible');
  } else bc.classList.remove('visible');
}

// ═══════════════════════════════════════════════════════════════════
//  SEARCH
// ═══════════════════════════════════════════════════════════════════
function toggleSearch() {
  const bar = document.getElementById('search-bar');
  bar.classList.toggle('visible');
  if (bar.classList.contains('visible')) document.getElementById('search-input').focus();
  else closeSearch();
}
function closeSearch() {
  document.getElementById('search-bar').classList.remove('visible');
  document.getElementById('search-input').value = '';
  searchMatches = []; searchIndex = 0;
  document.querySelectorAll('.node-highlighted').forEach(el=>el.classList.remove('node-highlighted'));
  document.getElementById('search-count').textContent = '';
}

document.getElementById('search-input').addEventListener('input', e => {
  const q = e.target.value.toLowerCase().trim();
  document.querySelectorAll('.node-highlighted').forEach(el=>el.classList.remove('node-highlighted'));
  if (!q) { searchMatches=[]; document.getElementById('search-count').textContent=''; return; }
  searchMatches = nodes.filter(n=>n.text.toLowerCase().includes(q)).map(n=>n.id);
  searchIndex = 0;
  updateSearchHighlight();
});
document.getElementById('search-prev').onclick = () => { searchIndex=(searchIndex-1+searchMatches.length)%searchMatches.length; updateSearchHighlight(); };
document.getElementById('search-next').onclick = () => { searchIndex=(searchIndex+1)%searchMatches.length; updateSearchHighlight(); };

function updateSearchHighlight() {
  document.querySelectorAll('.node-highlighted').forEach(el=>el.classList.remove('node-highlighted'));
  if (!searchMatches.length) { document.getElementById('search-count').textContent='No results'; return; }
  document.getElementById('search-count').textContent = `${searchIndex+1}/${searchMatches.length}`;
  searchMatches.forEach(id=>{ const el=document.getElementById('node-'+id); if(el) el.classList.add('node-highlighted'); });
  flyToNode(searchMatches[searchIndex]);
}

function flyToNode(id) {
  const n = getNode(id); if(!n) return;
  const cw=cWrap.clientWidth, ch=cWrap.clientHeight;
  vp.x = cw/2 - (n.x+100)*vp.scale;
  vp.y = ch/2 - (n.y+20)*vp.scale;
  applyVP();
}

// ═══════════════════════════════════════════════════════════════════
//  COMMAND PALETTE
// ═══════════════════════════════════════════════════════════════════
let cmdActive = 0;
function openCmdPalette() {
  document.getElementById('cmd-palette').classList.add('visible');
  document.getElementById('cmd-input').value = '';
  document.getElementById('cmd-input').focus();
  buildCmdList('');
}
function closeCmdPalette() {
  document.getElementById('cmd-palette').classList.remove('visible');
}
function buildCmdList(q) {
  const list = document.getElementById('cmd-list'); list.innerHTML = '';
  const items = nodes.filter(n => !q || n.text.toLowerCase().includes(q.toLowerCase())).slice(0,30);
  items.forEach((n,i) => {
    const el = document.createElement('div'); el.className = 'cmd-item' + (i===cmdActive?' cmd-active':'');
    const path = getPath(n.id);
    el.innerHTML = `<span>📍</span><span>${n.text}</span><span class="cmd-item-path">${path.slice(0,-1).join(' → ')}</span>`;
    el.onclick = () => { flyToNode(n.id); selectedIds=new Set([n.id]); updateSelectionUI(); closeCmdPalette(); };
    list.appendChild(el);
  });
}
document.getElementById('cmd-input').addEventListener('input', e => { cmdActive=0; buildCmdList(e.target.value); });
document.getElementById('cmd-input').addEventListener('keydown', e => {
  const items = document.querySelectorAll('.cmd-item');
  if (e.key==='ArrowDown') { cmdActive=Math.min(cmdActive+1,items.length-1); items.forEach((el,i)=>el.classList.toggle('cmd-active',i===cmdActive)); }
  else if (e.key==='ArrowUp') { cmdActive=Math.max(cmdActive-1,0); items.forEach((el,i)=>el.classList.toggle('cmd-active',i===cmdActive)); }
  else if (e.key==='Enter') { items[cmdActive]?.click(); }
  else if (e.key==='Escape') closeCmdPalette();
});

// ═══════════════════════════════════════════════════════════════════
//  THEMES
// ═══════════════════════════════════════════════════════════════════
function applyTheme(id) {
  const t = THEMES.find(th=>th.id===id); if(!t) return;
  currentThemeId = id;
  const r = document.documentElement.style;
  r.setProperty('--bg', t.bg);
  r.setProperty('--toolbar', t.toolbar);
  r.setProperty('--toolbar-border', t.border);
  r.setProperty('--card', t.card);
  r.setProperty('--card-border', t.border);
  r.setProperty('--card-dark', t.card);
  r.setProperty('--accent', t.accent);
  r.setProperty('--accent2', t.accent2);
  r.setProperty('--text', t.text);
  r.setProperty('--text-dim', t.dim);
  r.setProperty('--edge', t.edge);
  r.setProperty('--dot', t.dot);
  document.querySelectorAll('.theme-card').forEach(el => el.classList.toggle('active', el.dataset.theme===id));
  document.querySelector('#minimap').style.background = 'rgba(0,0,0,0.2)';
}

function buildThemeModal() {
  const grid = document.getElementById('theme-grid'); grid.innerHTML = '';
  THEMES.forEach(t => {
    const card = document.createElement('div'); card.className = 'theme-card'+(t.id===currentThemeId?' active':'');
    card.dataset.theme = t.id;
    card.innerHTML = `<div class="theme-swatch" style="background:${t.card};border-color:${t.accent}"></div><div class="theme-name">${t.label}</div>`;
    card.onclick = () => { applyTheme(t.id); };
    grid.appendChild(card);
  });
}

// ═══════════════════════════════════════════════════════════════════
//  TEMPLATES
// ═══════════════════════════════════════════════════════════════════
const LAYOUT_SVGS = {
  'quadrant': `<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="4" fill="currentColor"/><circle cx="12" cy="12" r="3" fill="currentColor"/><circle cx="36" cy="12" r="3" fill="currentColor"/><circle cx="12" cy="36" r="3" fill="currentColor"/><circle cx="36" cy="36" r="3" fill="currentColor"/><line x1="24" y1="24" x2="12" y2="12" stroke="currentColor" stroke-width="2"/><line x1="24" y1="24" x2="36" y2="12" stroke="currentColor" stroke-width="2"/><line x1="24" y1="24" x2="12" y2="36" stroke="currentColor" stroke-width="2"/><line x1="24" y1="24" x2="36" y2="36" stroke="currentColor" stroke-width="2"/></svg>`,
  'tree-horizontal': `<svg viewBox="0 0 48 48"><circle cx="10" cy="24" r="4" fill="currentColor"/><circle cx="24" cy="12" r="3" fill="currentColor"/><circle cx="24" cy="24" r="3" fill="currentColor"/><circle cx="24" cy="36" r="3" fill="currentColor"/><circle cx="38" cy="12" r="3" fill="currentColor"/><circle cx="38" cy="24" r="3" fill="currentColor"/><circle cx="38" cy="36" r="3" fill="currentColor"/><path d="M10 24 H17 M17 12 V36 M17 12 H24 M17 24 H24 M17 36 H24 M24 12 H38 M24 24 H38 M24 36 H38" stroke="currentColor" stroke-width="2" fill="none"/></svg>`,
  'tree-binary': `<svg viewBox="0 0 48 48"><circle cx="24" cy="10" r="4" fill="currentColor"/><circle cx="14" cy="24" r="3" fill="currentColor"/><circle cx="34" cy="24" r="3" fill="currentColor"/><circle cx="8" cy="38" r="3" fill="currentColor"/><circle cx="20" cy="38" r="3" fill="currentColor"/><circle cx="28" cy="38" r="3" fill="currentColor"/><circle cx="40" cy="38" r="3" fill="currentColor"/><line x1="24" y1="10" x2="14" y2="24" stroke="currentColor" stroke-width="2"/><line x1="24" y1="10" x2="34" y2="24" stroke="currentColor" stroke-width="2"/><line x1="14" y1="24" x2="8" y2="38" stroke="currentColor" stroke-width="2"/><line x1="14" y1="24" x2="20" y2="38" stroke="currentColor" stroke-width="2"/><line x1="34" y1="24" x2="28" y2="38" stroke="currentColor" stroke-width="2"/><line x1="34" y1="24" x2="40" y2="38" stroke="currentColor" stroke-width="2"/></svg>`,
  'fishbone': `<svg viewBox="0 0 48 48"><circle cx="42" cy="24" r="4" fill="currentColor"/><line x1="6" y1="24" x2="42" y2="24" stroke="currentColor" stroke-width="2"/><line x1="14" y1="10" x2="24" y2="24" stroke="currentColor" stroke-width="2"/><circle cx="14" cy="10" r="3" fill="currentColor"/><line x1="24" y1="38" x2="34" y2="24" stroke="currentColor" stroke-width="2"/><circle cx="24" cy="38" r="3" fill="currentColor"/></svg>`,
  'tree-vertical': `<svg viewBox="0 0 48 48"><circle cx="24" cy="10" r="4" fill="currentColor"/><circle cx="12" cy="24" r="3" fill="currentColor"/><circle cx="24" cy="24" r="3" fill="currentColor"/><circle cx="36" cy="24" r="3" fill="currentColor"/><circle cx="12" cy="38" r="3" fill="currentColor"/><circle cx="24" cy="38" r="3" fill="currentColor"/><circle cx="36" cy="38" r="3" fill="currentColor"/><path d="M24 10 V17 M12 17 H36 M12 17 V24 M24 17 V24 M36 17 V24 M12 24 V38 M24 24 V38 M36 24 V38" stroke="currentColor" stroke-width="2" fill="none"/></svg>`,
  'list-vertical': `<svg viewBox="0 0 48 48"><rect x="10" y="8" width="28" height="6" rx="2" fill="currentColor"/><rect x="10" y="21" width="28" height="6" rx="2" fill="currentColor"/><rect x="10" y="34" width="28" height="6" rx="2" fill="currentColor"/></svg>`,
  'sequence': `<svg viewBox="0 0 48 48"><circle cx="10" cy="24" r="4" fill="currentColor"/><circle cx="24" cy="24" r="4" fill="currentColor"/><circle cx="38" cy="24" r="4" fill="currentColor"/><line x1="10" y1="24" x2="24" y2="24" stroke="currentColor" stroke-width="2"/><line x1="24" y1="24" x2="38" y2="24" stroke="currentColor" stroke-width="2"/></svg>`,
  'radial': `<svg viewBox="0 0 48 48"><circle cx="24" cy="24" r="4" fill="currentColor"/><circle cx="24" cy="8" r="3" fill="currentColor"/><circle cx="38" cy="16" r="3" fill="currentColor"/><circle cx="38" cy="32" r="3" fill="currentColor"/><circle cx="24" cy="40" r="3" fill="currentColor"/><circle cx="10" cy="32" r="3" fill="currentColor"/><circle cx="10" cy="16" r="3" fill="currentColor"/><line x1="24" y1="24" x2="24" y2="8" stroke="currentColor" stroke-width="2"/><line x1="24" y1="24" x2="38" y2="16" stroke="currentColor" stroke-width="2"/><line x1="24" y1="24" x2="38" y2="32" stroke="currentColor" stroke-width="2"/><line x1="24" y1="24" x2="24" y2="40" stroke="currentColor" stroke-width="2"/><line x1="24" y1="24" x2="10" y2="32" stroke="currentColor" stroke-width="2"/><line x1="24" y1="24" x2="10" y2="16" stroke="currentColor" stroke-width="2"/></svg>`
};

function openTemplatesModal() {
  const grid = document.getElementById('template-grid'); grid.innerHTML = '';
  const byCategory = {};
  TEMPLATES.forEach(t => {
    if (!byCategory[t.category]) byCategory[t.category] = [];
    byCategory[t.category].push(t);
  });
  
  Object.keys(byCategory).forEach(cat => {
    const catEl = document.createElement('div');
    catEl.className = 'template-category';
    catEl.textContent = cat;
    grid.appendChild(catEl);
    
    byCategory[cat].forEach(t => {
      const card = document.createElement('div'); card.className = 'template-card';
      const svg = LAYOUT_SVGS[t.layout] || LAYOUT_SVGS['radial'];
      card.innerHTML = `<div class="t-icon">${svg}</div><div class="t-name">${t.name}</div><div class="t-desc">${t.description}</div>`;
      card.onclick = () => { loadTemplate(t); closeModal('templates-modal'); };
      grid.appendChild(card);
    });
  });
  openModal('templates-modal');
}

function loadTemplate(t) {
  if (nodes.length && !confirm('Replace current map with template?')) return;
  pushUndo();
  
  nodes = t.nodes.map(n => ({ id:n.id, text:n.text, parentId:n.parentId||null, x:0, y:0, style:n.style||{} }));
  edges = [];
  t.nodes.forEach(n => {
    if(n.parentId) {
      edges.push({id:uid(), from:n.parentId, to:n.id, style:n.edgeStyle||{}, label:n.edgeLabel||''});
    }
  });
  
  if (t.theme) applyTheme(t.theme);
  
  selectedLayout = t.layout || 'radial';
  doLayout(selectedLayout);
  
  const root = nodes.find(n => !n.parentId);
  if (root) {
    selectedIds = new Set([root.id]);
    updateSelectionUI();
  }
  
  showToast('Template loaded: '+t.name, 'success');
}

// ═══════════════════════════════════════════════════════════════════
//  METADATA
// ═══════════════════════════════════════════════════════════════════
function openMeta() {
  document.getElementById('meta-title').value = mapMeta.title;
  document.getElementById('meta-desc').value = mapMeta.description;
  document.getElementById('meta-author').value = mapMeta.author;
  document.getElementById('meta-tags').value = mapMeta.tags;
  const words = nodes.reduce((acc,n)=>acc+n.text.split(' ').length,0);
  document.getElementById('meta-stats').textContent = `${nodes.length} nodes • ${edges.length} connections • ~${words} words • Created: ${new Date(mapMeta.created).toLocaleDateString()}`;
  openModal('meta-panel');
}

document.querySelectorAll('.meta-input').forEach(inp => {
  inp.addEventListener('input', () => {
    mapMeta.title = document.getElementById('meta-title').value;
    mapMeta.description = document.getElementById('meta-desc').value;
    mapMeta.author = document.getElementById('meta-author').value;
    mapMeta.tags = document.getElementById('meta-tags').value;
  });
});

// ═══════════════════════════════════════════════════════════════════
//  PRESENTATION MODE
// ═══════════════════════════════════════════════════════════════════
function togglePresentation() {
  presentationMode = !presentationMode;
  document.body.classList.toggle('presentation', presentationMode);
  if (presentationMode) {
    presNodeOrder = buildDFSOrder();
    presIndex = 0;
    flyToPresNode();
  }
  if (!presentationMode) fitToScreen();
}

function buildDFSOrder() {
  const order = [];
  function dfs(id) { order.push(id); getChildren(id).forEach(c=>dfs(c.id)); }
  const roots = nodes.filter(n=>!n.parentId);
  roots.forEach(r=>dfs(r.id));
  return order;
}

function flyToPresNode() {
  if (!presNodeOrder.length) return;
  const id = presNodeOrder[presIndex];
  const n = getNode(id); if(!n) return;
  selectedIds = new Set([id]); updateSelectionUI();
  const cw=cWrap.clientWidth, ch=cWrap.clientHeight;
  vp.scale = 1.2;
  vp.x = cw/2 - (n.x+100)*vp.scale;
  vp.y = ch/2 - (n.y+20)*vp.scale;
  applyVP();
  const el = document.getElementById('node-'+id);
  if (el) {
    const r = cWrap.getBoundingClientRect();
    const ex = r.left + (n.x + el.offsetWidth/2)*vp.scale + vp.x;
    const ey = r.top + (n.y + el.offsetHeight/2)*vp.scale + vp.y;
    const pct_x = ex/window.innerWidth*100, pct_y = ey/window.innerHeight*100;
    document.querySelector('.pres-spotlight').style.setProperty('--cx', pct_x+'%');
    document.querySelector('.pres-spotlight').style.setProperty('--cy', pct_y+'%');
  }
  // Dim others
  if (focusModeActive) toggleFocusMode();
}

document.getElementById('pres-prev').onclick = () => { presIndex=Math.max(0,presIndex-1); flyToPresNode(); };
document.getElementById('pres-next').onclick = () => { presIndex=Math.min(presNodeOrder.length-1,presIndex+1); flyToPresNode(); };
document.getElementById('pres-exit').onclick = togglePresentation;

// ═══════════════════════════════════════════════════════════════════
//  FOCUS MODE
// ═══════════════════════════════════════════════════════════════════
function toggleFocusMode() {
  focusModeActive = !focusModeActive;
  document.querySelectorAll('.node-card').forEach(el => {
    const id = el.id.replace('node-','');
    if (!selectedIds.has(id)) el.classList.toggle('node-dimmed', focusModeActive);
  });
}

// ═══════════════════════════════════════════════════════════════════
//  SAVE / LOAD / AUTOSAVE
// ═══════════════════════════════════════════════════════════════════
async function doSave() {
  const saveData = { nodes, edges, meta: mapMeta, theme: currentThemeId };
  const dataStr = JSON.stringify(saveData);
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${mapMeta.title||'MindForge'}</title>
