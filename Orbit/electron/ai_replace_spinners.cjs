const fs = require('fs');
const path = require('path');

const filePath = path.join(__dirname, 'mindmap.html');
let code = fs.readFileSync(filePath, 'utf8');

code = code.replace(/showSpinner\('Editing...', 'Applying your changes'\);/g, "showGenerationProgress('Editing Map', [{ id: 'op', label: 'Applying changes...', status: 'generating' }]);");
code = code.replace(/showSpinner\('Retrying...', `Expanding \$\{branch\.text\}`\);/g, "showGenerationProgress('Retrying', [{ id: 'op', label: `Expanding \${branch.text}`, status: 'generating' }]);");
code = code.replace(/showSpinner\('Enriching...','Going deeper on this node'\);/g, "showGenerationProgress('Enriching', [{ id: 'op', label: 'Going deeper...', status: 'generating' }]);");
code = code.replace(/showSpinner\('Analyzing map...','AI is reviewing your mind map'\);/g, "showGenerationProgress('Evaluating', [{ id: 'op', label: 'Reviewing map...', status: 'generating' }]);");
code = code.replace(/showSpinner\('Summarizing...',''\);/g, "showGenerationProgress('Summarizing', [{ id: 'op', label: 'Processing...', status: 'generating' }]);");
code = code.replace(/showSpinner\('Finding gaps...',''\);/g, "showGenerationProgress('Finding Gaps', [{ id: 'op', label: 'Processing...', status: 'generating' }]);");
code = code.replace(/showSpinner\('AI thinking...',''\);/g, "showGenerationProgress('AI', [{ id: 'op', label: 'Thinking...', status: 'generating' }]);");

code = code.replace(/hideSpinner\(\);/g, "hideSpinner(); hideGenerationProgress();"); 

fs.writeFileSync(filePath, code);
console.log('Successfully replaced showSpinner calls in mindmap.html');
