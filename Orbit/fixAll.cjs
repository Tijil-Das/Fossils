const fs = require('fs');
let c = fs.readFileSync('electron/mindmap.html', 'utf8');

// Fix 1: aiAbortController
c = c.split("let availableModels = [], activeModelId = '';").join("let availableModels = [], activeModelId = '';\n    let aiAbortController = null;");

// Fix 2: #nodes-layer CSS
c = c.split("    #nodes-layer {\n      position: absolute;\n      top: 0;\n      left: 0;\n      z-index: 3\n    }").join("    #nodes-layer {\n      position: absolute;\n      top: 0;\n      left: 0;\n      width: 0;\n      height: 0;\n      overflow: visible;\n      z-index: 3\n    }");

// Fix 3: requestAnimationFrame for layoutMap
c = c.replace(/const virtualRoot = buildLayoutTree\(rootNodes\[0\]\.id\);\s+const cvs = \{ width: cWrap\.clientWidth \|\| 800, height: cWrap\.clientHeight \|\| 600 \};\s+if \(typeof LayoutEngine !== 'undefined' && LayoutEngine\[methodName\]\) \{\s+LayoutEngine\[methodName\]\(virtualRoot, cvs\);\s+const targetPositions = \{\};\s+function flatten\(n\) \{\s+targetPositions\[n\.id\] = \{ x: n\.absX, y: n\.absY \};\s+if \(n\.children\) n\.children\.forEach\(flatten\);\s+\}\s+flatten\(virtualRoot\);\s+animateIntoLayout\(targetPositions\);\s+\}/, 
`requestAnimationFrame(() => {
        requestAnimationFrame(() => {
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
        });
      });`);

// Fix 4: COVERAGE_MODES
c = c.replace(/const COVERAGE_MODES = \{\s+micro: "micro", brief: "brief", quick: "quick", standard: "standard", complete: "complete", exhaustive: "exhaustive"\s+\};/, 
`const COVERAGE_MODES = {
      micro: { instruction: "Create a very tiny, minimalist mind map." },
      brief: { instruction: "Create a brief and concise mind map." },
      quick: { instruction: "Create a quick overview mind map." },
      standard: { instruction: "Create a standard, well-structured mind map." },
      complete: { instruction: "Create a complete and detailed mind map." },
      exhaustive: { instruction: "Create an exhaustive and extremely detailed mind map." }
    };`);

// Fix 5: coverageRule
c = c.replace(/const coverageRule = COVERAGE_MODES\[coverageMode\]\.instruction \+ `\\nHard limit:[^`]+`;/g, 
"const maxNodes = COVERAGE_CAPS[coverageMode]?.maxNodes || 90;\n      const coverageRule = COVERAGE_MODES[coverageMode].instruction + `\\nHARD LIMIT: Generate a MAXIMUM of ${maxNodes} nodes total across the entire map. You MUST NOT exceed this limit under any circumstances. Plan the actual content thoroughly to fit the best information within this exact cap. Each block has no character limit, so use detailed text inside nodes rather than creating too many nodes. Quality over quantity - fewer excellent, detailed nodes are better than a sprawling map of vague ones.`;");

// Fix 6: basePrompt 
c = c.replace(/Nodes can optionally include a "style" object:/, `CRITICAL LAYOUT INSTRUCTION: DO NOT INCLUDE ANY X OR Y COORDINATES IN YOUR OUTPUT. Return ONLY the structural content and style. The app will handle the layout.\n\nNodes can optionally include a "style" object:`);

fs.writeFileSync('electron/mindmap.html', c);
console.log("All fixes applied successfully.");
