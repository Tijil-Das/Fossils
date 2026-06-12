const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, 'electron', 'mindmap.html');
let content = fs.readFileSync(file, 'utf8');

// 1. Remove the legacy LAYOUT RULES from basePrompt definitions
const layoutRulesRegex = /LAYOUT RULES — you must output x,y coordinates for EVERY node:[\s\S]*?Nodes MUST include "x" and "y" coordinates, and can optionally include a "style" object:/g;

content = content.replace(layoutRulesRegex, 'Nodes can optionally include a "style" object:');

// 2. Add Stop Button to UI
// Find `<div class="progress-box">` and add the button inside it.
content = content.replace(
  /<div class="progress-box">/g,
  `<div class="progress-box">\n      <button id="btn-stop-ai" class="sb-btn" style="margin-bottom:10px; display:none; background:var(--accent-color); color:#fff; width:100%; border:none; border-radius:4px; padding:6px; cursor:pointer;">🛑 Stop Generation</button>`
);

// 3. Inject global abort controller and hook up the button
// We can just add it inside the <script> block early on, e.g. after let activeModelId = 'gemini';
content = content.replace(
  /let activeModelId = 'gemini';/,
  `let activeModelId = 'gemini';\n    let aiAbortController = null;`
);

content = content.replace(
  /document.getElementById\('btn-generate'\).onclick = doGenerate;/,
  `document.getElementById('btn-generate').onclick = doGenerate;\n    document.getElementById('btn-stop-ai').onclick = () => { if (aiAbortController) aiAbortController.abort(); };`
);

// 4. Modify callAI to accept and use 'signal'
// Add signal to options destructuring
content = content.replace(
  /const \{ system = SYSTEM_PROMPT_GEN, user, maxTokens = null \} = options;/,
  `const { system = SYSTEM_PROMPT_GEN, user, maxTokens = null, signal = null } = options;`
);

// Add signal to fetch options for gemini, openrouter, etc.
content = content.replace(
  /body: JSON\.stringify\(bodyObj\)/g,
  `body: JSON.stringify(bodyObj),\n            signal: signal`
);

// 5. Update generation logic to use aiAbortController
// Inside doGenerate and generateExhaustiveMap, initialize and use the signal.
// doGenerate (for standard generation)
content = content.replace(
  /showGenerationProgress\(topic, \[\{ id: 'core', label: 'Generating core concepts', status: 'generating' \}\]\);/,
  `aiAbortController = new AbortController();\n          document.getElementById('btn-stop-ai').style.display = 'block';\n          showGenerationProgress(topic, [{ id: 'core', label: 'Generating core concepts', status: 'generating' }]);`
);
content = content.replace(
  /const raw = await callAI\(`\$\{basePrompt\}\\nGenerate a mind map for "\$\{topic\}". Format: \{ "root": \{ "text": "...", "style": \{\}, "children": \[ \{ "text": "...", "style": \{\}, "children": \[\.\.\.\] \} \] \} \}`\);/,
  `const raw = await callAI({ user: \`\${basePrompt}\\nGenerate a mind map for "\${topic}". Format: { "root": { "text": "...", "style": {}, "children": [ { "text": "...", "style": {}, "children": [...] } ] } }\`, signal: aiAbortController.signal });`
);

// generateExhaustiveMap
content = content.replace(
  /showGenerationProgress\(topic, \[\]\);/,
  `aiAbortController = new AbortController();\n      document.getElementById('btn-stop-ai').style.display = 'block';\n      showGenerationProgress(topic, []);`
);

// Update calls to callAI in generateExhaustiveMap
content = content.replace(
  /maxTokens\n\s*\}\);/g,
  `maxTokens,\n              signal: aiAbortController.signal\n            });`
);

// Catch AbortError in loop and break
content = content.replace(
  /\} catch \(err\) \{/g,
  `} catch (err) {\n            if (err.name === 'AbortError') {\n              updateBranchProgress(branch.id, "stopped");\n              showToast('Generation stopped by user', 'info');\n              break;\n            }`
);

// Hide stop button in finally blocks
content = content.replace(
  /hideSpinner\(\); hideGenerationProgress\(\);/g,
  `hideSpinner(); hideGenerationProgress();\n        document.getElementById('btn-stop-ai').style.display = 'none';`
);

// 6. Progressive layout updating
// In generateExhaustiveMap, call layoutMap() inside the loop.
content = content.replace(
  /updateBranchProgress\(branch\.id, "done"\);/g,
  `updateBranchProgress(branch.id, "done");\n            layoutMap(); // Progressive rendering live update`
);

// Remove .error class styling that makes it entirely red, just keep it neutral.
// Replace `.progress-item.error { color: #f44336; }` to neutral or skip it.
// Also the progress box border.
content = content.replace(
  /border: 1px solid var\(--border-color\);/g,
  `border: 1px solid var(--border-color); border-color: var(--border-color) !important;`
);

fs.writeFileSync(file, content);
console.log('Rewrite 4 complete!');
