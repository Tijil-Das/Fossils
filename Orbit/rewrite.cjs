const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, 'electron', 'mindmap.html');
let content = fs.readFileSync(file, 'utf8');

// Replace doLayout with layoutMap
const doLayoutRegex = /async function doLayout\(layoutType\) \{[\s\S]*?(?=\n    \/\/ ════════════)/;
const layoutMapCode = `function buildLayoutTree(rootId) {
      const node = getNode(rootId);
      if (!node) return null;
      const lNode = { id: node.id, absX: node.x, absY: node.y };
      lNode.children = getChildren(rootId).map(c => buildLayoutTree(c.id)).filter(Boolean);
      return lNode;
    }

    function layoutMap(layoutType) {
      if (!nodes.length) return;
      if (!layoutType || !LAYOUT_CYCLE.includes(layoutType)) {
        layoutType = selectedLayout || 'radial';
      }
      selectedLayout = layoutType;

      const methodMap = {
        'radial': 'radial',
        'tree-horizontal': 'tree',
        'tree-vertical': 'tree',
        'tree-binary': 'tree',
        'fishbone': 'fishbone',
        'quadrant': 'quadrant',
        'list-vertical': 'tree',
        'sequence': 'tree'
      };
      const methodName = methodMap[layoutType] || 'radial';

      const rootNodes = nodes.filter(n => !n.parentId);
      if (!rootNodes.length) return;

      const virtualRoot = buildLayoutTree(rootNodes[0].id);
      const cvs = { width: cWrap.clientWidth || 800, height: cWrap.clientHeight || 600 };

      if (typeof LayoutEngine !== 'undefined' && LayoutEngine[methodName]) {
        LayoutEngine[methodName](virtualRoot, cvs);
        
        const targetPositions = {};
        function flatten(n) {
          targetPositions[n.id] = { x: n.absX, y: n.absY };
          if (n.children) n.children.forEach(flatten);
        }
        flatten(virtualRoot);
        
        animateIntoLayout(targetPositions);
      }
    }

    function animateIntoLayout(targetPositions) {
      const DURATION = 400; // ms
      const startTime = performance.now();
      const startPositions = {};
      nodes.forEach(n => { startPositions[n.id] = { x: n.x, y: n.y }; });

      function step(currentTime) {
        const elapsed = currentTime - startTime;
        let progress = elapsed / DURATION;
        if (progress > 1) progress = 1;
        const ease = 1 - Math.pow(1 - progress, 3); // easeOutCubic
        
        nodes.forEach(n => {
          const target = targetPositions[n.id];
          if (target) {
            n.x = startPositions[n.id].x + (target.x - startPositions[n.id].x) * ease;
            n.y = startPositions[n.id].y + (target.y - startPositions[n.id].y) * ease;
            const el = document.getElementById('node-' + n.id);
            if (el) {
              el.style.left = n.x + 'px';
              el.style.top = n.y + 'px';
            }
          }
        });
        
        renderEdges();
        
        if (progress < 1) {
          requestAnimationFrame(step);
        } else {
          dirtyAll = true;
          scheduleRender();
        }
      }
      requestAnimationFrame(step);
    }`;

content = content.replace(doLayoutRegex, layoutMapCode);

// Replace doLayout() calls with layoutMap()
content = content.replace(/doLayout\(/g, 'layoutMap(');

// Replace the AI schemas
content = content.replace(/"x": 0, "y": 0, /g, '');
content = content.replace(/"x": 200, "y": 100, /g, '');
content = content.replace(/"x": 280, "y": 0, /g, '');
content = content.replace(/"x": 400, "y": -100, /g, '');

content = content.replace(
  /CRITICAL LAYOUT INSTRUCTION: You MUST define exact absolute "x" and "y" coordinates for EVERY node to create a highly aesthetic, visually stunning layout. Ensure nodes do not overlap.\\nNodes MUST include "x" and "y" coordinates, and can optionally include a "style" object:\\n\{ "x": 0, "y": 0,/g,
  `CRITICAL LAYOUT INSTRUCTION: DO NOT INCLUDE ANY X OR Y COORDINATES IN YOUR OUTPUT. Return ONLY the structural content and style. The app will handle the layout.\\nNodes can optionally include a "style" object:\\n{`
);

// Call layoutMap() after addNode, deleteNodes, duplicateSubtree, loadTemplate, doGenerate, generateExhaustiveMap, retryBranchExpansion, aiEnrichNode, reEnrichLeaves, etc.

// We need to inject layoutMap() at the end of node tree mutations.
// In addNode:
content = content.replace(
  /dirtyAll = true; scheduleRender\(\);\n      return id;/g,
  `dirtyAll = true; scheduleRender(); layoutMap();\n      return id;`
);

// In deleteNodes:
content = content.replace(
  /dirtyAll = true; scheduleRender\(\); hideStyleBar\(\);\n    }/g,
  `dirtyAll = true; scheduleRender(); hideStyleBar(); layoutMap();\n    }`
);

// In doGenerate:
content = content.replace(
  /resolveCollisions\(nodes\);/g,
  `layoutMap();`
);

// In applyAIPositions... we don't need it but we can just leave it, since it does nothing if there's no x,y

// In generateExhaustiveMap
// In retryBranchExpansion
// In aiEnrichNode

// Save back
fs.writeFileSync(file, content);
console.log('Rewrite complete!');
