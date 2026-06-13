const fs = require('fs');

const path = 'C:/Users/tijil/.gemini/antigravity-ide/scratch/Orbit/electron/mindmap.html';
let html = fs.readFileSync(path, 'utf8');

// 1. Remove UI for style select
const styleSelectHTML = `      <div style="display:flex; gap:10px; margin-bottom:12px;">
        <div style="flex:1">
          <div class="field-label">Style</div>
          <select class="ai-select" id="ai-style-select">
            <option value="brainstorm" selected>Brainstorm</option>
            <option value="educator">Educator</option>
            <option value="analytical">Analytical</option>
            <option value="creative">Creative</option>
            <option value="exam">🎓 Exam / Board Notes</option>
          </select>
        </div>
      </div>`;
if (html.includes(styleSelectHTML)) {
  html = html.replace(styleSelectHTML, '');
} else {
    // try looser replace
    html = html.replace(/<div style="display:flex; gap:10px; margin-bottom:12px;">[\s\S]*?<\/select>[\s\S]*?<\/div>[\s\S]*?<\/div>/, '');
}

// 2. Remove STYLE_PROMPTS
const stylePromptsRegex = /const STYLE_PROMPTS = \{[\s\S]*?\n    \};\n/g;
html = html.replace(stylePromptsRegex, '');

// 3. Remove style logic from doGenerate
const doGenOld = `      let styleMode = document.getElementById('ai-style-select')?.value || 'brainstorm';
      const selectedLayoutType = document.getElementById('ai-layout-select')?.value || 'radial';

      const EXAM_KEYWORDS = ["exam", "isc", "cbse", "icse", "revision", "study", "notes", "test", "board", "syllabus", "chapter", "class"];
      if (EXAM_KEYWORDS.some(k => topic.toLowerCase().includes(k))) {
        styleMode = 'exam';
        const sSel = document.getElementById('ai-style-select');
        if (sSel) sSel.value = 'exam';
        showToast('📚 Exam topic detected — switched to Exam style', 'info');
      }

      document.getElementById('ai-panel').classList.remove('open');

      const maxNodes = MAP_MAX_NODES;
      const coverageRule = MAP_INSTRUCTION + \`\\n\\nCRITICAL SYSTEM DIRECTIVE — NODE BUDGET:\\nYou are strictly capped at \${maxNodes} nodes total across the ENTIRE map. A "node" = every single JSON object. Plan carefully: use rich, multi-sentence text inside fewer nodes rather than splitting ideas into many shallow nodes. DO NOT EXCEED \${maxNodes} NODES TOTAL.\`;
      const styleRule = STYLE_PROMPTS[styleMode] || STYLE_PROMPTS['brainstorm'];`;

const doGenNew = `      const selectedLayoutType = document.getElementById('ai-layout-select')?.value || 'radial';

      document.getElementById('ai-panel').classList.remove('open');

      const maxNodes = MAP_MAX_NODES;
      const coverageRule = MAP_INSTRUCTION + \`\\n\\nCRITICAL SYSTEM DIRECTIVE — NODE BUDGET:\\nYou are strictly capped at \${maxNodes} nodes total across the ENTIRE map. A "node" = every single JSON object. Plan carefully: use rich, multi-sentence text inside fewer nodes rather than splitting ideas into many shallow nodes. DO NOT EXCEED \${maxNodes} NODES TOTAL.\`;`;

if (html.includes(doGenOld)) html = html.replace(doGenOld, doGenNew);


// 4. Update basePrompt in doGenerate
const basePromptOld = `      const basePrompt = \`You are an expert tutor and aesthetic layout designer preparing a mind map. Return ONLY valid JSON.
\${coverageRule}
\${styleRule}

CRITICAL LAYOUT INSTRUCTION: DO NOT INCLUDE ANY X OR Y COORDINATES IN YOUR OUTPUT. Return ONLY the structural content and style. The app will handle the layout.`;

const basePromptNew = `      const basePrompt = \`You are an expert tutor and aesthetic layout designer preparing a mind map. Return ONLY valid JSON.
\${coverageRule}

CRITICAL INSTRUCTION: Solely stick to what the user has instructed in their own prompt. 

CRITICAL LAYOUT INSTRUCTION: DO NOT INCLUDE ANY X OR Y COORDINATES IN YOUR OUTPUT. Return ONLY the structural content and style. The app will handle the layout.`;

if (html.includes(basePromptOld)) html = html.replace(basePromptOld, basePromptNew);


// 5. Update retryBranchExpansion
const retryOld = `      let styleMode = document.getElementById('ai-style-select')?.value || 'brainstorm';
      const EXAM_KEYWORDS = ["exam", "isc", "cbse", "icse", "revision", "study", "notes", "test", "board", "syllabus", "chapter", "class"];
      if (EXAM_KEYWORDS.some(k => topic.toLowerCase().includes(k))) { styleMode = 'exam'; }
      const maxNodes = MAP_MAX_NODES;
      const coverageRule = MAP_INSTRUCTION + \`\\n\\nCRITICAL SYSTEM DIRECTIVE — NODE BUDGET:\\nYou are strictly capped at \${maxNodes} nodes total across the ENTIRE map. A "node" = every single JSON object. Plan carefully: use rich, multi-sentence text inside fewer nodes. DO NOT EXCEED \${maxNodes} NODES TOTAL.\`;
      const styleRule = STYLE_PROMPTS[styleMode] || STYLE_PROMPTS['brainstorm'];
      const basePrompt = \`You are an expert tutor and aesthetic layout designer preparing a mind map. Return ONLY valid JSON.\\n\${coverageRule}\\n\${styleRule}\\nCRITICAL LAYOUT INSTRUCTION: DO NOT INCLUDE ANY X OR Y COORDINATES IN YOUR OUTPUT. Return ONLY the structural content and style. The app will handle the layout.\\nNodes can optionally include a "style" object:\\n{ "shape": "rounded|pill|diamond|hexagon|circle|rectangle", "bg": "#hex", "border": "#hex", "borderWidth": 2, "borderStyle": "dashed", "textColor": "#hex", "fontSize": 13, "fontWeight": "bold", "italic": false, "icon": "⚔️", "badge": "important|warning|done", "glow": true, "opacity": 1.0 }\`;`;

const retryNew = `      const maxNodes = MAP_MAX_NODES;
      const coverageRule = MAP_INSTRUCTION + \`\\n\\nCRITICAL SYSTEM DIRECTIVE — NODE BUDGET:\\nYou are strictly capped at \${maxNodes} nodes total across the ENTIRE map. A "node" = every single JSON object. Plan carefully: use rich, multi-sentence text inside fewer nodes. DO NOT EXCEED \${maxNodes} NODES TOTAL.\`;
      const basePrompt = \`You are an expert tutor and aesthetic layout designer preparing a mind map. Return ONLY valid JSON.\\n\${coverageRule}\\n\\nCRITICAL INSTRUCTION: Solely stick to what the user has instructed in their own prompt.\\n\\nCRITICAL LAYOUT INSTRUCTION: DO NOT INCLUDE ANY X OR Y COORDINATES IN YOUR OUTPUT. Return ONLY the structural content and style. The app will handle the layout.\\nNodes can optionally include a "style" object:\\n{ "shape": "rounded|pill|diamond|hexagon|circle|rectangle", "bg": "#hex", "border": "#hex", "borderWidth": 2, "borderStyle": "dashed", "textColor": "#hex", "fontSize": 13, "fontWeight": "bold", "italic": false, "icon": "⚔️", "badge": "important|warning|done", "glow": true, "opacity": 1.0 }\`;`;

if (html.includes(retryOld)) html = html.replace(retryOld, retryNew);


fs.writeFileSync(path, html, 'utf8');
console.log('Done rewriting mindmap.html');
