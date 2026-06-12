const fs = require('fs');
const path = require('path');

// ----------------------------------------------------
// 1. REWRITE layoutEngine.js
// ----------------------------------------------------
const leFile = path.join(__dirname, 'electron', 'layoutEngine.js');
let leContent = fs.readFileSync(leFile, 'utf8');

// Replace ALGORITHM 2: TREE completely
const treeStartRegex = /\/\/ ── ALGORITHM 2: TREE \(left-to-right\) ───────────────────[\s\S]*?(?=\/\/ ── ALGORITHM 3: FISHBONE)/;
const newTreeLogic = `// ── ALGORITHM 2: TREE (left-to-right) ───────────────────
  tree(tree, canvas) {
    const H_GAP = 90;
    
    function getVerticalGap(depth) {
      const gaps = [80, 40, 24, 16, 12];
      return gaps[Math.min(depth, gaps.length - 1)];
    }

    function computeSubtreeHeight(node, depth = 0) {
      node._depth = depth;
      const vGap = getVerticalGap(depth);
      const h = node.height || 52;
      if (!node.children || !node.children.length) {
        node._subtreeH = h;
        return node._subtreeH;
      }
      const childrenH = node.children.reduce((sum, c) => sum + computeSubtreeHeight(c, depth + 1) + vGap, 0) - vGap;
      node._subtreeH = Math.max(h, childrenH);
      return node._subtreeH;
    }

    function assignPositions(node, depth, centerY) {
      const w = node.width || 185;
      node.absX = canvas.width * 0.06 + depth * (185 + H_GAP);
      node.absY = centerY;

      if (!node.children || !node.children.length) return;

      const vGap = getVerticalGap(depth);
      const totalH = node.children.reduce((s, c) => s + c._subtreeH + vGap, 0) - vGap;
      let currentY = centerY - totalH / 2;

      node.children.forEach(child => {
        const childCenterY = currentY + child._subtreeH / 2;
        assignPositions(child, depth + 1, childCenterY);
        currentY += child._subtreeH + vGap;
      });
    }

    computeSubtreeHeight(tree);
    assignPositions(tree, 0, canvas.height / 2);

    // Apply beautification
    LayoutEngine.beautifyPass(flattenTree(tree));
  },

  beautifyPass(nodes, iterations = 30) {
    const ANCHOR_STRENGTH = 0.4;
    const REPEL_STRENGTH = 1.2;

    nodes.forEach(n => { n._anchorX = n.absX; n._anchorY = n.absY; });

    for (let i = 0; i < iterations; i++) {
      for (let a = 0; a < nodes.length; a++) {
        for (let b = a + 1; b < nodes.length; b++) {
          const na = nodes[a]; const nb = nodes[b];
          const dx = nb.absX - na.absX;
          const dy = nb.absY - na.absY;
          const minDX = ((na.width||185) + (nb.width||185)) / 2 + 30;
          const minDY = ((na.height||52) + (nb.height||52)) / 2 + 18;

          if (Math.abs(dx) < minDX && Math.abs(dy) < minDY) {
            const fx = (minDX - Math.abs(dx)) * 0.5 * Math.sign(dx || 1) * REPEL_STRENGTH;
            const fy = (minDY - Math.abs(dy)) * 0.5 * Math.sign(dy || 1) * REPEL_STRENGTH;
            if (Math.abs(fy) < Math.abs(fx)) {
              na.absY -= fy; nb.absY += fy;
            } else {
              na.absX -= fx * 0.3; nb.absX += fx * 0.3; 
            }
          }
        }
      }
      nodes.forEach(n => {
        n.absX += (n._anchorX - n.absX) * ANCHOR_STRENGTH;
        n.absY += (n._anchorY - n.absY) * ANCHOR_STRENGTH;
      });
    }
  },

  `;

leContent = leContent.replace(treeStartRegex, newTreeLogic);

// Add beautifyPass to radial
leContent = leContent.replace(
  /LayoutEngine\.resolveCollisionsSubtreeAware\(tree, NODE_W, NODE_H\);/g,
  `LayoutEngine.resolveCollisionsSubtreeAware(tree, NODE_W, NODE_H);\n    LayoutEngine.beautifyPass(flattenTree(tree));`
);

fs.writeFileSync(leFile, leContent);


// ----------------------------------------------------
// 2. REWRITE mindmap.html
// ----------------------------------------------------
const mmFile = path.join(__dirname, 'electron', 'mindmap.html');
let mmContent = fs.readFileSync(mmFile, 'utf8');

// A. Inject DEPTH_STYLES and dynamic fallback measurement
const depthStylesLogic = `const DEPTH_STYLES = {
  0: { fontSize: 16, fontWeight: "bold", paddingX: 24, paddingY: 16, borderRadius: 12, bg: "#6c63ff", textColor: "#ffffff", borderWidth: 0, glow: true, minWidth: 160 },
  1: { fontSize: 14, fontWeight: "600", paddingX: 18, paddingY: 12, borderRadius: 10, bg: "#1e2340", textColor: "#c8c6ff", borderWidth: 2, borderColor: "#4a46a0", glow: false, minWidth: 140 },
  2: { fontSize: 13, fontWeight: "normal", paddingX: 14, paddingY: 10, borderRadius: 8, bg: "#161824", textColor: "#a0a8c0", borderWidth: 1, borderColor: "#2e3250", glow: false, minWidth: 120 },
  3: { fontSize: 12, fontWeight: "normal", paddingX: 12, paddingY: 8, borderRadius: 6, bg: "#11131e", textColor: "#8890a8", borderWidth: 1, borderColor: "#222640", glow: false, minWidth: 100 },
  4: { fontSize: 11, fontWeight: "normal", paddingX: 10, paddingY: 7, borderRadius: 5, bg: "#0e1018", textColor: "#707888", borderWidth: 1, borderColor: "#1c1e2e", glow: false, minWidth: 90 }
};

function computeNodeWidth(text, fontSize = 13) {
  const words = (text||'').split(" ");
  const longestWord = Math.max(...words.map(w => w.length), 1);
  const estimatedWidth = Math.min(
    Math.max( longestWord * (fontSize * 0.62), (text||'').length * (fontSize * 0.38), 120 ),
    240
  );
  return Math.round(estimatedWidth / 10) * 10;
}

function computeNodeHeight(text, width, fontSize = 13) {
  const charsPerLine = Math.floor(width / (fontSize * 0.58));
  const lines = Math.ceil((text||'').length / Math.max(charsPerLine, 1));
  return Math.max(44, lines * (fontSize * 1.6) + 20);
}

function getNodeDepth(id, currentDepth = 0) {
  const n = getNode(id);
  if (!n || !n.parentId) return currentDepth;
  return getNodeDepth(n.parentId, currentDepth + 1);
}
`;

mmContent = mmContent.replace(/const LAYOUT_CYCLE =/g, depthStylesLogic + '\n    const LAYOUT_CYCLE =');

// B. Modify measureNodes to use organic fallback
const measureFallbackRegex = /node\.width = Math\.max\(120, \(node\.text \|\| ''\)\.length \* 8\);\s*node\.height = 50;/g;
const organicFallback = `const d = getNodeDepth(node.id);
          const fs = DEPTH_STYLES[Math.min(d, 4)]?.fontSize || 13;
          node.width = computeNodeWidth(node.text, fs);
          node.height = computeNodeHeight(node.text, node.width, fs);`;
mmContent = mmContent.replace(measureFallbackRegex, organicFallback);

// C. Modify renderNodes to apply DEPTH_STYLES implicitly
// Find where node style strings are built inside renderNodes
const elStyleRegex = /el\.style\.left = n\.x \+ 'px';\s*el\.style\.top = n\.y \+ 'px';/g;
const dynamicElStyles = `el.style.left = n.x + 'px';
        el.style.top = n.y + 'px';
        
        const d = getNodeDepth(n.id);
        const ds = DEPTH_STYLES[Math.min(d, 4)] || DEPTH_STYLES[4];
        el.style.fontSize = (n.style?.fontSize || ds.fontSize) + 'px';
        el.style.fontWeight = n.style?.fontWeight || ds.fontWeight;
        el.style.padding = \`\${ds.paddingY}px \${ds.paddingX}px\`;
        el.style.borderRadius = (n.style?.shape === 'circle' ? 50 : (ds.borderRadius)) + (n.style?.shape === 'circle' ? '%' : 'px');
        if (!n.style?.bg) el.style.background = ds.bg;
        if (!n.style?.textColor) el.style.color = ds.textColor;
        if (!n.style?.borderWidth) {
          el.style.border = \`\${ds.borderWidth}px solid \${ds.borderColor || 'transparent'}\`;
        }
        el.style.minWidth = ds.minWidth + 'px';
        if (ds.glow && !n.style?.glow) el.style.boxShadow = '0 0 15px rgba(108, 99, 255, 0.4)';
        `;
mmContent = mmContent.replace(elStyleRegex, dynamicElStyles);

// D. Modify renderEdges to use organic paths and colors
// Find the SVG d generation logic.
const edgeGenRegex = /const direction = Math\.abs\(tx - fx\) > Math\.abs\(ty - fy\) \? 'horizontal' : 'vertical';[\s\S]*?d = `M \$\{fx\} \$\{fy\} C \$\{fx\} \$\{cy\}, \$\{tx\} \$\{cy\}, \$\{tx\} \$\{ty\}`;[\s\S]*?\}/;

const organicEdges = `const childDepth = getNodeDepth(e.to);
        const edgeColors = ["#6c63ff", "#4a5080", "#323660", "#242840", "#1a1e30"];
        const dColor = edgeColors[Math.min(childDepth, edgeColors.length - 1)];
        const dThick = Math.max(0.8, 2.5 - childDepth * 0.5);
        const finalColor = eSt.color || dColor;

        if (type === 'sharp') {
          const midX = fx + (tx - fx) * 0.5;
          const r = 8;
          let path = \`M\${fx},\${fy} L\${midX - r * Math.sign(tx-fx||1)},\${fy}\`;
          path += \` Q\${midX},\${fy} \${midX},\${fy + r * Math.sign(ty-fy||1)}\`;
          path += \` L\${midX},\${ty - r * Math.sign(ty-fy||1)}\`;
          path += \` Q\${midX},\${ty} \${midX + r * Math.sign(tx-fx||1)},\${ty}\`;
          path += \` L\${tx},\${ty}\`;
          d = path;
        } else {
          // Curved organic S-curve bezier
          const cpX = fx + (tx - fx) * 0.5;
          d = \`M \${fx} \${fy} C \${cpX} \${fy}, \${cpX} \${ty}, \${tx} \${ty}\`;
        }`;

mmContent = mmContent.replace(edgeGenRegex, organicEdges);

// Also apply the thickness to the visible edge path
const edgeStrokeRegex = /path\.setAttribute\('stroke', color\);\s*path\.setAttribute\('stroke-width', thick\);/g;
mmContent = mmContent.replace(edgeStrokeRegex, `path.setAttribute('stroke', finalColor);\n        path.setAttribute('stroke-width', dThick);`);

// E. Viewport Fitting: update fitToScreen or replace setTimeout(fitToScreen) with fitMapToViewport
const fitViewportLogic = `
    function fitMapToViewport(padding = 60) {
      if (!nodes.length) return;
      const minX = Math.min(...nodes.map(n => n.x));
      const maxX = Math.max(...nodes.map(n => n.x + (n.width || 120)));
      const minY = Math.min(...nodes.map(n => n.y));
      const maxY = Math.max(...nodes.map(n => n.y + (n.height || 50)));

      const mapW = maxX - minX;
      const mapH = maxY - minY;

      const scaleX = (cWrap.offsetWidth - padding * 2) / Math.max(mapW, 1);
      const scaleY = (cWrap.offsetHeight - padding * 2) / Math.max(mapH, 1);
      const scale = Math.min(scaleX, scaleY, 1.2); 

      const offsetX = padding - minX * scale + (cWrap.offsetWidth - padding * 2 - mapW * scale) / 2;
      const offsetY = padding - minY * scale + (cWrap.offsetHeight - padding * 2 - mapH * scale) / 2;

      vp.x = offsetX;
      vp.y = offsetY;
      vp.scale = scale;
      applyVP();
    }
`;

mmContent = mmContent.replace('function fitToScreen() {', fitViewportLogic + '\n    function fitToScreen() {');

// Replace setTimeout(fitToScreen) with setTimeout(fitMapToViewport) in layoutMap
mmContent = mmContent.replace(/setTimeout\(fitToScreen/g, 'setTimeout(fitMapToViewport');


fs.writeFileSync(mmFile, mmContent);
console.log('Aesthetics Rewrite complete!');
