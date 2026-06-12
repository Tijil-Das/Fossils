const fs = require('fs');
const file = 'electron/mindmap.html';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
  /const coverageRule = COVERAGE_MODES\[coverageMode\]\.instruction;/g,
  `const coverageRule = COVERAGE_MODES[coverageMode].instruction + \`\\nHard limit: generate a maximum of \${COVERAGE_CAPS[coverageMode]?.maxNodes || 90} nodes total across the entire map.\\nIf you are approaching the limit, prioritize depth on the most important branches and stop adding new level-1 branches.\\nQuality over quantity — 80 excellent specific nodes beats 280 vague ones every time.\`;`
);

fs.writeFileSync(file, content);
console.log('Rewrite 3 complete!');
