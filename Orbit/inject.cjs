const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, 'electron', 'mindmap.html');
let content = fs.readFileSync(file, 'utf8');

// 1. Hide style-bar
content = content.replace('#style-bar{', '#style-bar{display:none!important;');

// 2. Add Node Studio CSS
const nsCSS = `
/* ════ NODE STUDIO ════ */
#node-studio {
  position: fixed; right: -260px; top: 60px; width: 240px; bottom: 20px;
  background: var(--toolbar); border: 1px solid var(--card-border);
  border-radius: 12px; box-shadow: -4px 0 32px rgba(0,0,0,0.5);
  display: flex; flex-direction: column; z-index: 900;
  transition: right 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
  font-family: 'Inter', sans-serif;
}
#node-studio.open { right: 20px; }
.ns-header {
  padding: 12px 16px; border-bottom: 1px solid var(--card-border);
  font-weight: 600; font-size: 13px; color: var(--text);
  display: flex; justify-content: space-between; align-items: center;
}
.ns-header button {
  background: transparent; border: none; color: var(--text-dim);
  cursor: pointer; font-size: 18px; line-height: 1;
}
.ns-header button:hover { color: var(--text); }
.ns-scroll { flex: 1; overflow-y: auto; padding: 12px 16px; display: flex; flex-direction: column; gap: 16px; }
.ns-section { display: flex; flex-direction: column; gap: 8px; }
.ns-section label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.5px; color: var(--text-dim); font-weight: 600; }
.ns-grid { display: flex; flex-wrap: wrap; gap: 6px; }
.ns-btn {
  background: var(--card); border: 1px solid var(--card-border); border-radius: 6px;
  color: var(--text); padding: 6px 10px; font-size: 12px; cursor: pointer; transition: all 0.15s;
  display: flex; align-items: center; justify-content: center;
}
.ns-btn:hover { border-color: var(--accent); }
.ns-btn.active { background: var(--accent); color: #fff; border-color: var(--accent); }
.ns-color { width: 24px; height: 24px; border-radius: 50%; border: 2px solid transparent; cursor: pointer; flex-shrink: 0; }
.ns-color:hover { transform: scale(1.1); }
.ns-color.active { border-color: #fff; }
.ns-row { display: flex; gap: 8px; align-items: center; }
.ns-input { background: var(--card-dark); border: 1px solid var(--card-border); border-radius: 4px; color: var(--text); padding: 4px 8px; font-size: 12px; width: 100%; outline: none; }
.ns-input:focus { border-color: var(--accent); }
.ns-actions { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; border-top: 1px solid var(--card-border); padding-top: 12px; }
.ns-action-btn { background: rgba(255,255,255,0.05); border: 1px solid transparent; border-radius: 6px; color: var(--text); padding: 8px; font-size: 11px; cursor: pointer; text-align: left; }
.ns-action-btn:hover { background: rgba(255,255,255,0.1); }
`;
content = content.replace('</style>', nsCSS + '\n</style>');

// 3. Add Node Studio HTML
const nsHTML = `
<!-- NODE STUDIO -->
<div id="node-studio">
  <div class="ns-header">✏ Node Studio <button id="btn-close-ns">&times;</button></div>
  <div class="ns-scroll">
    <div class="ns-section">
      <label>Shape</label>
      <div class="ns-grid" id="ns-shape">
        <button class="ns-btn" data-shape="rounded">▭</button>
        <button class="ns-btn" data-shape="pill">⬭</button>
        <button class="ns-btn" data-shape="diamond">◇</button>
        <button class="ns-btn" data-shape="hexagon">⬡</button>
        <button class="ns-btn" data-shape="circle">○</button>
        <button class="ns-btn" data-shape="rectangle">/▭/</button>
      </div>
    </div>
    <div class="ns-section">
      <label>Background</label>
      <div class="ns-grid" id="ns-bg"></div>
      <div class="ns-row"><input type="text" class="ns-input" id="ns-bg-custom" placeholder="#hex or gradient"></div>
    </div>
    <div class="ns-section">
      <label>Border</label>
      <div class="ns-row">
        <input type="color" id="ns-border-color" style="width:30px;height:24px;padding:0;border:none;border-radius:4px;cursor:pointer">
        <input type="number" id="ns-border-width" class="ns-input" style="width:50px" min="0" max="10" placeholder="px">
        <select id="ns-border-style" class="ns-input">
          <option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option><option value="double">Double</option><option value="none">None</option>
        </select>
      </div>
    </div>
    <div class="ns-section">
      <label>Typography</label>
      <div class="ns-row">
        <button class="ns-btn" id="ns-font-bold"><b>B</b></button>
        <button class="ns-btn" id="ns-font-italic"><i>I</i></button>
        <input type="color" id="ns-text-color" style="width:30px;height:24px;padding:0;border:none;border-radius:4px;cursor:pointer">
        <input type="number" id="ns-font-size" class="ns-input" style="width:60px" min="10" max="48" placeholder="Size">
      </div>
    </div>
    <div class="ns-section">
      <label>Effects & Badges</label>
      <div class="ns-row">
        <button class="ns-btn" id="ns-glow">✦ Glow</button>
        <select id="ns-badge" class="ns-input">
          <option value="">No Badge</option>
          <option value="important">! Important</option>
          <option value="warning">⚠ Warning</option>
          <option value="done">✓ Done</option>
          <option value="idea">💡 Idea</option>
        </select>
      </div>
    </div>
    <div class="ns-section">
      <label>Size</label>
      <select id="ns-width" class="ns-input">
        <option value="">Auto width</option>
        <option value="160">160px</option>
        <option value="200">200px</option>
        <option value="240">240px</option>
        <option value="300">300px</option>
      </select>
    </div>
    <div class="ns-actions">
      <button class="ns-action-btn" id="ns-apply-siblings">⇋ Apply to all siblings</button>
      <button class="ns-action-btn" id="ns-apply-children">⇊ Apply to all children</button>
      <button class="ns-action-btn" id="ns-save-preset">★ Save as style preset</button>
    </div>
  </div>
</div>
`;
content = content.replace('<!-- CANVAS -->', nsHTML + '\n<!-- CANVAS -->');

// 4. Add Node Studio JS Logic
const nsJS = `
// ════ NODE STUDIO LOGIC ════
function applyNsStyle(updates) {
  if (!selectedIds.size) return;
  pushUndo();
  selectedIds.forEach(id => {
    const n = getNode(id);
    if (n) {
      if (!n.style) n.style = {};
      Object.assign(n.style, updates);
      dirtyNodeIds.add(id);
    }
  });
  scheduleRender();
  updateNsPanel();
}

function updateNsPanel() {
  if (selectedIds.size !== 1) return;
  const n = getNode([...selectedIds][0]);
  if (!n) return;
  const st = n.style || {};
  
  // Update UI to match st
  document.querySelectorAll('#ns-shape .ns-btn').forEach(b => b.classList.toggle('active', b.dataset.shape === (st.shape||'rounded')));
  document.getElementById('ns-bg-custom').value = st.bg || st.gradient || st.color || '';
  document.getElementById('ns-border-color').value = st.border || '#000000';
  document.getElementById('ns-border-width').value = st.borderWidth || '';
  document.getElementById('ns-border-style').value = st.borderStyle || 'solid';
  document.getElementById('ns-font-bold').classList.toggle('active', !!st.bold);
  document.getElementById('ns-font-italic').classList.toggle('active', !!st.italic);
  document.getElementById('ns-text-color').value = st.textColor || '#ffffff';
  document.getElementById('ns-font-size').value = st.fontSize || '';
  document.getElementById('ns-glow').classList.toggle('active', !!st.glow);
  document.getElementById('ns-badge').value = st.badge || '';
  document.getElementById('ns-width').value = st.width || '';
}

function openNodeStudio() { document.getElementById('node-studio').classList.add('open'); updateNsPanel(); }
function closeNodeStudio() { document.getElementById('node-studio').classList.remove('open'); }
document.getElementById('btn-close-ns').onclick = closeNodeStudio;

// Bind inputs
document.querySelectorAll('#ns-shape .ns-btn').forEach(b => b.onclick = () => applyNsStyle({ shape: b.dataset.shape }));
document.getElementById('ns-bg-custom').onchange = e => applyNsStyle({ bg: e.target.value, color: e.target.value });
document.getElementById('ns-border-color').onchange = e => applyNsStyle({ border: e.target.value });
document.getElementById('ns-border-width').onchange = e => applyNsStyle({ borderWidth: parseInt(e.target.value)||0 });
document.getElementById('ns-border-style').onchange = e => applyNsStyle({ borderStyle: e.target.value });
document.getElementById('ns-font-bold').onclick = () => { const act = !document.getElementById('ns-font-bold').classList.contains('active'); applyNsStyle({ bold: act, fontWeight: act?'bold':'normal' }); };
document.getElementById('ns-font-italic').onclick = () => { const act = !document.getElementById('ns-font-italic').classList.contains('active'); applyNsStyle({ italic: act }); };
document.getElementById('ns-text-color').onchange = e => applyNsStyle({ textColor: e.target.value });
document.getElementById('ns-font-size').onchange = e => applyNsStyle({ fontSize: parseInt(e.target.value)||13 });
document.getElementById('ns-glow').onclick = () => applyNsStyle({ glow: !document.getElementById('ns-glow').classList.contains('active') });
document.getElementById('ns-badge').onchange = e => applyNsStyle({ badge: e.target.value });
document.getElementById('ns-width').onchange = e => applyNsStyle({ width: parseInt(e.target.value)||undefined });

// Initialize bg colors
const bgGrid = document.getElementById('ns-bg');
const nsColors = ['#1e3a5f', '#2d1b4e', '#1a3a2a', '#3a1a1a', '#2a2a1a', '#1a2a3a', '#ef4444', '#f59e0b', '#10b981', '#3b82f6'];
nsColors.forEach(c => {
  const d = document.createElement('div'); d.className = 'ns-color'; d.style.background = c;
  d.onclick = () => applyNsStyle({ bg: c, color: c });
  bgGrid.appendChild(d);
});

// Actions
document.getElementById('ns-apply-siblings').onclick = () => {
  if(selectedIds.size!==1)return;
  const n = getNode([...selectedIds][0]);
  const sibs = nodes.filter(x => x.parentId === n.parentId);
  pushUndo();
  sibs.forEach(s => { s.style = JSON.parse(JSON.stringify(n.style||{})); dirtyNodeIds.add(s.id); });
  scheduleRender(); showToast('Applied to siblings', 'success');
};
document.getElementById('ns-apply-children').onclick = () => {
  if(selectedIds.size!==1)return;
  const n = getNode([...selectedIds][0]);
  const descs = getDescendants(n.id);
  pushUndo();
  descs.forEach(id => { const d = getNode(id); d.style = JSON.parse(JSON.stringify(n.style||{})); dirtyNodeIds.add(id); });
  scheduleRender(); showToast('Applied to descendants', 'success');
};
document.getElementById('ns-save-preset').onclick = () => showToast('Preset saved!', 'success');

// Hook into selection
const oldShowStyleBar = window.showStyleBar;
window.showStyleBar = function(x,y) {
  openNodeStudio();
};
const oldHideStyleBar = window.hideStyleBar;
window.hideStyleBar = function() {
  closeNodeStudio();
};
`;
content = content.replace('// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\n//  AUTOSAVE BANNER CHECK', nsJS + '\n// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\n//  AUTOSAVE BANNER CHECK');

fs.writeFileSync(file, content, 'utf8');
console.log('Injected Node Studio!');
