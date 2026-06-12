const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, 'electron', 'mindmap.html');
let content = fs.readFileSync(file, 'utf8');

// 1. Add freeElements to state
content = content.replace('let nodes = [];\nlet edges = [];', 'let nodes = [];\nlet edges = [];\nlet freeElements = [];');

// 2. Add freeLayer to DOM
content = content.replace('<div id="nodes-layer"></div>', '<div id="free-layer" style="position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:1.5;"></div>\n      <div id="nodes-layer"></div>');

// 3. Add FAB UI
const fabHTML = `
<!-- FAB -->
<div id="fab-wrap" style="position:fixed; bottom:20px; left:20px; z-index:900;">
  <div id="fab-options" style="display:none; flex-direction:column; gap:8px; position:absolute; bottom:60px; left:0;">
    <button class="ns-btn" onclick="addFreeElement('text')" style="width:80px;box-shadow:0 4px 12px rgba(0,0,0,0.3)">📝 Text</button>
    <button class="ns-btn" onclick="addFreeElement('rect')" style="width:80px;box-shadow:0 4px 12px rgba(0,0,0,0.3)">▭ Rect</button>
    <button class="ns-btn" onclick="addFreeElement('circle')" style="width:80px;box-shadow:0 4px 12px rgba(0,0,0,0.3)">○ Circle</button>
    <button class="ns-btn" onclick="addFreeElement('line')" style="width:80px;box-shadow:0 4px 12px rgba(0,0,0,0.3)">— Line</button>
  </div>
  <button id="btn-fab" style="width:50px;height:50px;border-radius:25px;background:var(--accent);color:#fff;font-size:28px;border:none;box-shadow:0 4px 12px rgba(0,0,0,0.4);cursor:pointer;display:flex;align-items:center;justify-content:center;transition:transform 0.2s;">+</button>
</div>
`;
content = content.replace('<!-- CANVAS -->', fabHTML + '\n<!-- CANVAS -->');

// 4. Add logic
const freeJS = `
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
`;
content = content.replace('function renderNodes() {', freeJS + '\nfunction renderNodes() {\n  renderFreeElements();');

// 5. Serialize
content = content.replace('JSON.stringify({ nodes, edges', 'JSON.stringify({ nodes, edges, freeElements: freeElements||[] ');
content = content.replace('edges = data.edges || [];', 'edges = data.edges || [];\n    freeElements = data.freeElements || [];');

fs.writeFileSync(file, content, 'utf8');
console.log('Injected Free-form Canvas Elements!');
