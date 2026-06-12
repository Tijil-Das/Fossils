const fs = require('fs');
let code = fs.readFileSync('C:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/mindmap.html', 'utf8');

// 1. Remove incorrectly inserted block from the beginning/middle
code = code.replace(/const COVERAGE_MODES = \{\s*micro:[\s\S]*?standard:.*\}\n\};\n?/g, '');

// 2. Replace the actual old block
code = code.replace(/const COVERAGE_MODES = \{\s*quick:[\s\S]*?exhaustive:.*\}\n\};/, 
`const COVERAGE_MODES = {
  micro:      { max_tokens: 300,  instruction: "Cover only the 2-3 most absolute core concepts." },
  brief:      { max_tokens: 500,  instruction: "Cover the top 3-4 aspects briefly." },
  quick:      { max_tokens: 800,  instruction: "Cover only the 4-5 most essential aspects. Prioritize what matters most." },
  standard:   { max_tokens: 1800, instruction: "Cover all major aspects with 2-3 levels of detail each." }
};`);

fs.writeFileSync('C:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/mindmap.html', code);
console.log('Fixed COVERAGE_MODES perfectly!');
