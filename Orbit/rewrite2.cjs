const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, 'electron', 'mindmap.html');
let content = fs.readFileSync(file, 'utf8');

const coverageModesRegex = /const COVERAGE_MODES = \{[\s\S]*?\};/;
const coverageCapsStr = `const COVERAGE_MODES = {
      micro: "micro", brief: "brief", quick: "quick", standard: "standard", complete: "complete", exhaustive: "exhaustive"
    };
    
    const COVERAGE_CAPS = {
      micro: { maxNodes: 35 },
      brief: { maxNodes: 40 },
      quick: { maxNodes: 60 },
      standard: { maxNodes: 75 },
      complete: { maxNodes: 90 },
      exhaustive: { maxNodes: 90 },
    };`;
content = content.replace(coverageModesRegex, coverageCapsStr);

const newFunctions = `
    function enforceCap(maxNodes) {
      if (nodes.length <= maxNodes) return;
      
      const leaves = nodes.filter(n => !nodes.some(c => c.parentId === n.id))
        .sort((a, b) => ((a.text || '').length - (b.text || '').length));
      
      const toRemove = nodes.length - maxNodes;
      const removedIds = leaves.slice(0, toRemove).map(n => n.id);
      
      nodes = nodes.filter(n => !removedIds.includes(n.id));
      edges = edges.filter(e => !removedIds.includes(e.from) && !removedIds.includes(e.to));
      
      showToast(\`Map trimmed to \${maxNodes} nodes for readability. Use "Expand" on any branch to go deeper.\`, 'warning');
    }

    function selectBestLayout(userPreference) {
      const nodeCount = nodes.length;
      const rootNode = nodes.find(r => !r.parentId);
      const level1Count = rootNode ? nodes.filter(n => n.parentId === rootNode.id).length : 0;

      if (nodeCount > 80) {
        if (userPreference === "radial") {
          showToast("⚠ Map too large for Radial — switched to Tree layout for readability", "warning");
        }
        return "tree-horizontal";
      }

      if (level1Count > 7) {
        return "tree-horizontal";
      }

      return userPreference;
    }
`;

content = content.replace('function buildLayoutTree', newFunctions + '\n    function buildLayoutTree');

content = content.replace(
  /layoutType = selectedLayout \|\| 'radial';\s*\}/g,
  `layoutType = selectedLayout || 'radial';\n      }\n      layoutType = selectBestLayout(layoutType);`
);

content = content.replace(
  /const coverageRule = `(.*?)`;/g,
  `const coverageRule = \`$1\\nHard limit: generate a maximum of \${COVERAGE_CAPS[coverageMode]?.maxNodes || 90} nodes total across the entire map.\\nIf you are approaching the limit, prioritize depth on the most important branches and stop adding new level-1 branches.\\nQuality over quantity — 80 excellent specific nodes beats 280 vague ones every time.\`;`
);

content = content.replace(/layoutMap\(\);\s*\} catch \(e\)/g, `enforceCap(COVERAGE_CAPS[coverageMode]?.maxNodes || 90);\n          layoutMap();\n          } catch (e)`);

content = content.replace(/layoutMap\(\);\s*return \{ nodes, edges \}/g, `enforceCap(COVERAGE_CAPS[coverageMode]?.maxNodes || 90);\n        layoutMap();\n\n        return { nodes, edges }`);

content = content.replace(
  `CRITICAL LAYOUT INSTRUCTION: You MUST define exact absolute "x" and "y" coordinates for EVERY node to create a highly aesthetic, visually stunning layout. Ensure nodes do not overlap.\\nNodes MUST include "x" and "y" coordinates, and can optionally include a "style" object:\\n{`,
  `CRITICAL LAYOUT INSTRUCTION: DO NOT INCLUDE ANY X OR Y COORDINATES IN YOUR OUTPUT. Return ONLY the structural content and style. The app will handle the layout.\\nNodes can optionally include a "style" object:\\n{`
);

fs.writeFileSync(file, content);
console.log('Rewrite 2 complete!');
