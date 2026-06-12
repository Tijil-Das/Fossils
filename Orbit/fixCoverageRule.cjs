const fs = require('fs');
let c = fs.readFileSync('electron/mindmap.html', 'utf8');

c = c.replace(/const coverageRule = COVERAGE_MODES\[coverageMode\]\.instruction \+ `\\nHard limit:[^`]+`;/g, 
"const maxNodes = COVERAGE_CAPS[coverageMode]?.maxNodes || 90;\n      const coverageRule = COVERAGE_MODES[coverageMode].instruction + `\\nHARD LIMIT: Generate a MAXIMUM of ${maxNodes} nodes total across the entire map. You MUST NOT exceed this limit under any circumstances. Plan the actual content thoroughly to fit the best information within this exact cap. Each block has no character limit, so use detailed text inside nodes rather than creating too many nodes. Quality over quantity - fewer excellent, detailed nodes are better than a sprawling map of vague ones.`;");

fs.writeFileSync('electron/mindmap.html', c);
console.log("Replaced successfully!");
