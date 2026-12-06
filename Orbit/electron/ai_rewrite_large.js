const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'mindmap.html');
let code = fs.readFileSync(filePath, 'utf8');

// 1. Add validation rules, hasBannedContent, and applyAIPositions/resolveCollisions at the end of the script tag
const additions = `
const BANNED_LEAF_PATTERNS = [
  /^[A-Z][a-z]+ (is|are|was|were) [a-z]+$/,  // "Macbeth is ambitious"
  /^(Key |Main |Important )?(themes?|motifs?|ideas?|aspects?|elements?)$/i,
  /^.{1,12}$/,  // any node under 12 characters is almost certainly useless
];

function hasBannedContent(nodeText) {
  return BANNED_LEAF_PATTERNS.some(p => p.test(nodeText.trim()));
}

async function validateAndEnrichCompleteness(topic, basePrompt) {
  const leafNodes = nodes.filter(n => !nodes.some(child => child.parentId === n.id));
  const badLeaves = leafNodes.filter(n => hasBannedContent(n.text));
  if (badLeaves.length > leafNodes.length * 0.3) {
    showGenerationProgress(topic, [{ id: 'enrich', label: \`\${badLeaves.length} nodes look vague. Re-enriching...\`, status: 'generating' }]);
    await reEnrichLeaves(badLeaves, topic, basePrompt);
    updateBranchProgress('enrich', 'done');
    setTimeout(hideGenerationProgress, 2000);
  }
}

async function reEnrichLeaves(badLeaves, topic, systemPrompt) {
  const parents = [...new Set(badLeaves.map(n => n.parentId))].filter(Boolean);
  for (const parentId of parents) {
    const parent = nodes.find(n => n.id === parentId);
    if (!parent) continue;
    const pChildren = nodes.filter(n => n.parentId === parentId);
    try {
      const raw = await callAI({
        system: systemPrompt,
        user: \`The following child nodes of "\${parent.text}" in a mind map about "\${topic}" are too vague and useless for exam revision:\\n\${pChildren.map(c => "- " + c.text).join("\\n")}\\n\\nReplace them with specific, examinable content — quotes, act/scene references, examiner keywords, analytical points.\\nReturn ONLY the replacement children array as JSON: { "children": [...] }\`,
        maxTokens: 2000
      });
      const replacement = extractJSON(raw);
      if (replacement && replacement.children) {
        // remove old children
        pChildren.forEach(c => {
          nodes = nodes.filter(n => n.id !== c.id);
          edges = edges.filter(e => e.to !== c.id);
        });
        // add new
        const flatSub = [];
        function traverse(cNode, pId) {
          const id = uid();
          flatSub.push({ id, text: cNode.text || 'Node', parentId: pId, x: cNode.x !== undefined ? cNode.x : 0, y: cNode.y !== undefined ? cNode.y : 0, style: cNode.style||{} });
          if (Array.isArray(cNode.children)) cNode.children.forEach(child => traverse(child, id));
        }
        replacement.children.forEach(c => traverse(c, parentId));
        flatSub.forEach((n, idx) => {
          nodes.push({ id:n.id, text:n.text, parentId:n.parentId, x:n.x, y:n.y, style:n.style, _animDelay:idx*20 });
          edges.push({ id:uid(), from:n.parentId, to:n.id, style:{}, label:'' });
        });
      }
    } catch(e) { console.error('Enrich failed for', parent.text, e); }
  }
}

function applyAIPositions(mapJSON, rootCanvasX, rootCanvasY) {
  function applyRecursive(node, parentAbsX, parentAbsY) {
    node.absX = rootCanvasX + (node.x ?? 0);
    node.absY = rootCanvasY + (node.y ?? 0);
    if (node.children) {
      for (const child of node.children) applyRecursive(child, node.absX, node.absY);
    }
  }
  applyRecursive(mapJSON.root || mapJSON, 0, 0);
}

function resolveCollisions(nodesArr, iterations = 50) {
  const nodeWidth = 180;
  const nodeHeight = 52;
  const minGap = 40;
  for (let iter = 0; iter < iterations; iter++) {
    let moved = false;
    for (let i = 0; i < nodesArr.length; i++) {
      for (let j = i + 1; j < nodesArr.length; j++) {
        const dx = nodesArr[j].absX - nodesArr[i].absX;
        const dy = nodesArr[j].absY - nodesArr[i].absY;
        const minDX = nodeWidth + minGap;
        const minDY = nodeHeight + minGap;
        if (Math.abs(dx) < minDX && Math.abs(dy) < minDY) {
          const pushX = (minDX - Math.abs(dx)) / 2 * Math.sign(dx || 1);
          const pushY = (minDY - Math.abs(dy)) / 2 * Math.sign(dy || 1);
          if (Math.abs(pushX) < Math.abs(pushY)) {
            nodesArr[j].absX += pushX; nodesArr[i].absX -= pushX;
          } else {
            nodesArr[j].absY += pushY; nodesArr[i].absY -= pushY;
          }
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
}
</script>
`;

code = code.replace(/<\/script>\s*$/, additions);

// 2. Modify doGenerate basePrompt
const doGenerateSearch = \`  const basePrompt = \\\`You are an expert tutor and aesthetic layout designer preparing a mind map. Return ONLY valid JSON.
\\\${coverageRule}
\\\${styleRule}
Nodes can optionally include a "style" object:
{ "shape": "rounded|pill|diamond|hexagon|circle|rectangle", "bg": "#hex", "border": "#hex", "borderWidth": 2, "borderStyle": "dashed", "textColor": "#hex", "fontSize": 13, "fontWeight": "bold", "italic": false, "icon": "⚔️", "badge": "important|warning|done", "glow": true, "opacity": 1.0 }\\\`;\`;

const doGenerateReplace = \`  const layoutContext = {
    canvasWidth: canvas.offsetWidth,
    canvasHeight: canvas.offsetHeight,
    rootX: canvas.offsetWidth / 2,
    rootY: canvas.offsetHeight / 2,
    nodeWidth: 180,
    nodeHeight: 52,
    minNodeGap: 40,
    edgeRouting: currentEdgeMode || 'curved',
  };

  const basePrompt = \\\`You are an expert tutor and aesthetic layout designer preparing a mind map. Return ONLY valid JSON.
\\\${coverageRule}
\\\${styleRule}

LAYOUT RULES — you must output x,y coordinates for EVERY node:
- Root node is always at x:0, y:0 (origin)
- All coordinates are OFFSETS from root center
- Canvas is \\\${layoutContext.canvasWidth}×\\\${layoutContext.canvasHeight}px
- Average node size is \\\${layoutContext.nodeWidth}×\\\${layoutContext.nodeHeight}px
- Minimum gap between any two nodes: \\\${layoutContext.minNodeGap}px — NEVER place nodes closer than this
- Never place two nodes such that their bounding boxes overlap: 
  overlap = |x1-x2| < \\\${layoutContext.nodeWidth + layoutContext.minNodeGap} AND |y1-y2| < \\\${layoutContext.nodeHeight + layoutContext.minNodeGap}

AESTHETIC LAYOUT PRINCIPLES — follow these exactly:
1. RADIAL BALANCE: level-1 branches must be distributed around the root at equal angular intervals. For N branches: angle_i = (360/N) * i degrees. Branch radius from root: 280px. Place level-1 node at: x = cos(angle_i) * 280, y = sin(angle_i) * 280
2. SUBTREE CONTAINMENT: all children of a branch must be clustered around their parent — never let a child of Branch A appear closer to Branch B than to Branch A
3. GOLDEN RATIO SPACING: prefer spacing ratios of 1:1.618 between levels. Level 1 radius: 280px. Level 2 radius: 280+180=460px. Level 3: 460+110=570px
4. VISUAL WEIGHT BALANCE: if one branch has more children than others, give it more angular space — weight the angle distribution by child count
5. EDGE CROSSING MINIMIZATION: arrange children of each branch so that edges to them do not cross each other
6. BREATHING ROOM: clusters of nodes should have empty space between them — the human eye needs whitespace to parse a mind map
7. GRAVITY ANCHORING: heavier/more important branches (more children, larger nodes) should sit at natural gravity points — bottom-center or left-right of root. Lighter branches float to top.
8. TEXT CLEARANCE: no node's bounding box should overlap any edge line — maintain 12px clearance between edges and non-connected nodes

Nodes MUST include "x" and "y" coordinates, and can optionally include a "style" object:
{ "x": 0, "y": 0, "shape": "rounded|pill|diamond|hexagon|circle|rectangle", "bg": "#hex", "border": "#hex", "borderWidth": 2, "borderStyle": "dashed", "textColor": "#hex", "fontSize": 13, "fontWeight": "bold", "italic": false, "icon": "⚔️", "badge": "important|warning|done", "glow": true, "opacity": 1.0 }\\\`;\`;

code = code.replace(doGenerateSearch, doGenerateReplace);

// 3. doGenerate raw format replace
const rawSearch = \`const raw = await callAI(\\\`\\\${basePrompt}\\nGenerate a mind map for "\\\${topic}". Format: { "root": { "text": "...", "style": {}, "children": [ { "text": "...", "style": {}, "children": [...] } ] } }\\\`);\`;
const rawReplace = \`const raw = await callAI(\\\`\\\${basePrompt}\\nGenerate a mind map for "\\\${topic}". Format: { "root": { "text": "...", "x": 0, "y": 0, "style": {}, "children": [ { "text": "...", "x": 200, "y": 100, "style": {}, "children": [...] } ] } }\\\`);\`;
code = code.replace(rawSearch, rawReplace);

// 4. doGenerate coordinate logic
const nodeLogicSearch = \`      const parsed = JSON.parse(clean);
      let flatNodes = flattenNestedMap(parsed);
      nodes = flatNodes.map((n,i)=>({ id:n.id, text:n.text, parentId:n.parentId, x:n.x || 0, y:n.y || 0, style:n.style, _animDelay:i*40 }));
      edges = [];
      nodes.forEach(n=>{ if(n.parentId&&nodes.find(p=>p.id===n.parentId)) edges.push({id:uid(),from:n.parentId,to:n.id,style:{},label:''}); });
      selectedLayout = selectedLayoutType;
      
      // Use algorithmic layout to ensure no overlaps
      doLayout(selectedLayout);
      
      showToast(\\\`Generated! \\\${nodes.length} nodes\\\`,'success');\`;

const nodeLogicReplace = \`      const parsed = JSON.parse(clean);
      applyAIPositions(parsed, layoutContext.rootX, layoutContext.rootY);
      
      let flatNodes = flattenNestedMap(parsed);
      nodes = flatNodes.map((n,i)=>({ id:n.id, text:n.text, parentId:n.parentId, x:n.absX || n.x || 0, y:n.absY || n.y || 0, style:n.style, _animDelay:i*40 }));
      edges = [];
      nodes.forEach(n=>{ if(n.parentId&&nodes.find(p=>p.id===n.parentId)) edges.push({id:uid(),from:n.parentId,to:n.id,style:{},label:''}); });
      selectedLayout = selectedLayoutType;
      
      resolveCollisions(nodes);
      
      await validateAndEnrichCompleteness(topic, basePrompt);
      showToast(\\\`Generated! \\\${nodes.length} nodes\\\`,'success');\`;

code = code.replace(nodeLogicSearch, nodeLogicReplace);

// 5. Update generateExhaustiveMap prompt
const exhSearch1 = \`      user: \\\`Generate ONLY the root node and level-1 branch names for: "\\\${topic}".\\nThese are the main categories. No children yet.\\nReturn JSON: { "root": { "text": "...", "style": {}, "children": [{ "text": "Branch 1", "style": {}, "children": [] }] } }\\nGenerate as many level-1 branches as the topic genuinely needs.\\\`,
      maxTokens\`;
const exhReplace1 = \`      user: \\\`Generate ONLY the root node and level-1 branch names for: "\\\${topic}".\\nThese are the main categories. No children yet.\\nReturn JSON: { "root": { "text": "...", "x": 0, "y": 0, "style": {}, "children": [{ "text": "Branch 1", "x": 280, "y": 0, "style": {}, "children": [] }] } }\\nGenerate as many level-1 branches as the topic genuinely needs.\\\`,
      maxTokens\`;
code = code.replace(exhSearch1, exhReplace1);

const exhSearch2 = \`      user: \\\`You are expanding the branch "\\\${branch.text}" in a mind map about "\\\${topic}".\\nOther branches in this map (do NOT duplicate their content): \\n\\\${contextList}\\n\\nGo as deep as the content demands for THIS branch specifically.\\nFor an exam topic every leaf must contain a real fact, quote, example or analysis point — not a vague label.\\nReturn ONLY the children array for this branch as JSON:\\n{ "children": [ { "text": "...", "style": {}, "children": [...] } ] }\\\`,\`;
const exhReplace2 = \`      user: \\\`You are expanding the branch "\\\${branch.text}" in a mind map about "\\\${topic}".\\nOther branches in this map (do NOT duplicate their content): \\n\\\${contextList}\\n\\nGo as deep as the content demands for THIS branch specifically.\\nFor an exam topic every leaf must contain a real fact, quote, example or analysis point — not a vague label.\\nReturn ONLY the children array for this branch as JSON:\\n{ "children": [ { "text": "...", "x": 400, "y": -100, "style": {}, "children": [...] } ] }\\\`,\`;
code = code.replace(exhSearch2, exhReplace2);

const exhSearch3 = \`    const skel = extractJSON(skelRaw);
    let flatNodes = flattenNestedMap(skel);
    nodes = flatNodes.map((n,i)=>({ id:n.id, text:n.text, parentId:n.parentId, x:n.x || 0, y:n.y || 0, style:n.style, _animDelay:i*40 }));\`;
const exhReplace3 = \`    const skel = extractJSON(skelRaw);
    const layoutContext = { rootX: canvas.offsetWidth / 2, rootY: canvas.offsetHeight / 2 };
    applyAIPositions(skel, layoutContext.rootX, layoutContext.rootY);
    let flatNodes = flattenNestedMap(skel);
    nodes = flatNodes.map((n,i)=>({ id:n.id, text:n.text, parentId:n.parentId, x:n.absX || 0, y:n.absY || 0, style:n.style, _animDelay:i*40 }));\`;
code = code.replace(exhSearch3, exhReplace3);

// For exhaust nodes apply positions logic
const exhSearch4 = \`        function traverse(cNode, pId) {
          const id = uid();
          flatSub.push({ id, text: cNode.text || 'Node', parentId: pId, x: cNode.x !== undefined ? cNode.x : 0, y: cNode.y !== undefined ? cNode.y : 0, style: cNode.style||{} });
          if (Array.isArray(cNode.children)) cNode.children.forEach(child => traverse(child, id));
        }
        expansion.children.forEach(c => traverse(c, branch.id));\`;
const exhReplace4 = \`        applyAIPositions(expansion, branch.x, branch.y);
        function traverse(cNode, pId) {
          const id = uid();
          flatSub.push({ id, text: cNode.text || 'Node', parentId: pId, x: cNode.absX || cNode.x || 0, y: cNode.absY || cNode.y || 0, style: cNode.style||{} });
          if (Array.isArray(cNode.children)) cNode.children.forEach(child => traverse(child, id));
        }
        expansion.children.forEach(c => traverse(c, branch.id));\`;
code = code.replace(exhSearch4, exhReplace4);

const exhSearch5 = \`    // Re-layout procedurally now that all nodes are added
    doLayout(selectedLayout);

    validateCompleteness(nodes, coverageMode);\`;
const exhReplace5 = \`    resolveCollisions(nodes);
    await validateAndEnrichCompleteness(topic, basePrompt);
    validateCompleteness(nodes, coverageMode);\`;
code = code.replace(exhSearch5, exhReplace5);

// 6. Rewrite Node updates
const rewriteSearch = \`async function rewriteNode(nId) {
  const node = nodes.find(n=>n.id===nId); if(!node)return;
  try {
    showSpinner('Rewriting...','');
    const raw = await callAI(\\\`Rewrite the following mind map node text to be more concise and professional. Return ONLY the new text. Text: "\\\${node.text}"\\\`);\`;
const rewriteReplace = \`async function rewriteNode(nId) {
  const node = nodes.find(n=>n.id===nId); if(!node)return;
  try {
    const inst = await showCustomPrompt('Rewrite Instructions', 'Enter instructions for AI (e.g., "Make it more professional", "Expand details"):', 'Make it more concise and professional');
    if (inst === null) return;
    showGenerationProgress('Rewriting', [{ id: 'op', label: 'Processing...', status: 'generating' }]);
    
    // Serialize subtree
    function serializeSubtree(rootId) {
      const root = nodes.find(n=>n.id===rootId);
      if (!root) return null;
      const children = nodes.filter(n=>n.parentId===rootId).map(c=>serializeSubtree(c.id));
      const res = { text: root.text };
      if (children.length > 0) res.children = children;
      return res;
    }
    const subtree = serializeSubtree(nId);
    
    const raw = await callAI(\\\`Rewrite the following mind map node based on the user's instructions.
User instructions: "\\\${inst}"
Current node and its subtree context:
\\\${JSON.stringify(subtree, null, 2)}
Return ONLY the new text for the main node itself, do not return JSON, just the raw text.\\\`);\`;
code = code.replace(rewriteSearch, rewriteReplace);

const rewriteEndSearch = \`    node.text = raw.replace(/["']/g,'').trim();
    saveHistory(); renderAll();
  } catch(e) { showToast('Rewrite failed','error'); }
  finally { hideSpinner(); }
}\`;
const rewriteEndReplace = \`    node.text = raw.replace(/["']/g,'').trim();
    saveHistory(); renderAll();
  } catch(e) { showToast('Rewrite failed','error'); }
  finally { hideGenerationProgress(); }
}\`;
code = code.replace(rewriteEndSearch, rewriteEndReplace);

// 7. Remove showSpinner replacements in other AI functions
code = code.replace(/showSpinner\('Editing...', 'Applying your changes'\);/g, "showGenerationProgress('Editing Map', [{ id: 'op', label: 'Applying changes...', status: 'generating' }]);");
code = code.replace(/showSpinner\('Retrying...', \`Expanding \${branch\.text}\`\);/g, "showGenerationProgress('Retrying', [{ id: 'op', label: \`Expanding \${branch.text}\`, status: 'generating' }]);");
code = code.replace(/showSpinner\('Enriching...','Going deeper on this node'\);/g, "showGenerationProgress('Enriching', [{ id: 'op', label: 'Going deeper...', status: 'generating' }]);");
code = code.replace(/showSpinner\('Analyzing map...','AI is reviewing your mind map'\);/g, "showGenerationProgress('Evaluating', [{ id: 'op', label: 'Reviewing map...', status: 'generating' }]);");
code = code.replace(/showSpinner\('Summarizing...',''\);/g, "showGenerationProgress('Summarizing', [{ id: 'op', label: 'Processing...', status: 'generating' }]);");
code = code.replace(/showSpinner\('Finding gaps...',''\);/g, "showGenerationProgress('Finding Gaps', [{ id: 'op', label: 'Processing...', status: 'generating' }]);");

code = code.replace(/hideSpinner\(\);/g, "hideSpinner(); hideGenerationProgress();"); // Safe fallback for generic hides


// 8. Add lerp animation in renderNodes
const renderSearch = \`  // Create or update existing nodes (Smart Diffing)
  nodes.forEach(n => {
      const existing = document.getElementById('node-' + n.id);
      if (existing) {
          buildNodeEl(n, existing);
      } else {
          nodesLayer.appendChild(buildNodeEl(n));
      }
  });\`;
const renderReplace = \`  // Create or update existing nodes (Smart Diffing)
  nodes.forEach(n => {
      const existing = document.getElementById('node-' + n.id);
      if (existing) {
          // Check if we need to animate position
          const oldX = parseFloat(existing.style.left);
          const oldY = parseFloat(existing.style.top);
          if (!isNaN(oldX) && !isNaN(oldY) && (oldX !== n.x || oldY !== n.y)) {
            const start = performance.now();
            const startX = oldX, startY = oldY;
            const endX = n.x, endY = n.y;
            const duration = 400; // ms
            function step(time) {
              const elapsed = time - start;
              const t = Math.min(elapsed / duration, 1);
              // easeOutCubic
              const ease = 1 - Math.pow(1 - t, 3);
              existing.style.left = startX + (endX - startX) * ease + 'px';
              existing.style.top = startY + (endY - startY) * ease + 'px';
              if (t < 1) requestAnimationFrame(step);
              else buildNodeEl(n, existing); // final update
            }
            requestAnimationFrame(step);
            // update non-position properties immediately
            existing.textContent = n.text;
            if (n.style) Object.assign(existing.style, n.style);
          } else {
            buildNodeEl(n, existing);
          }
      } else {
          nodesLayer.appendChild(buildNodeEl(n));
      }
  });\`;
code = code.replace(renderSearch, renderReplace);

fs.writeFileSync(filePath, code);
console.log('Successfully rewrote mindmap.html');
