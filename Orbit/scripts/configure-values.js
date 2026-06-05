import fs from 'fs';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BACKEND_VALUES_PATH = path.resolve(__dirname, '../electron/values.cjs');
const FRONTEND_VALUES_PATH = path.resolve(__dirname, '../src/utils/values.js');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function askQuestion(query) {
  return new Promise((resolve) => rl.question(query, resolve));
}

// Helper: Read and parse backend values.cjs
function loadConstants() {
  if (!fs.existsSync(BACKEND_VALUES_PATH)) {
    throw new Error(`Backend values file not found at ${BACKEND_VALUES_PATH}`);
  }
  const content = fs.readFileSync(BACKEND_VALUES_PATH, 'utf8');
  const lines = content.split(/\r?\n/);
  const constants = [];
  let currentComment = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('/**')) {
      currentComment = [line];
      while (i < lines.length && !lines[i].trim().endsWith('*/')) {
        i++;
        currentComment.push(lines[i]);
      }
    } else if (line.startsWith('//')) {
      currentComment.push(line);
    } else if (line.startsWith('const ') && !line.includes('require')) {
      // Find normal constant declarations
      const match = line.match(/^const\s+([A-Z0-9_]+)\s*=\s*(.+?);/);
      if (match) {
        const name = match[1];
        const value = match[2];
        
        // Find category if possible
        let category = 'Uncategorized';
        // Look backwards for a comment header like // ── Category ──
        for (let j = i - 1; j >= 0; j--) {
          const prevLine = lines[j].trim();
          if (prevLine.startsWith('// ──') || prevLine.startsWith('// ───')) {
            category = prevLine.replace(/[\/\s─]/g, '').trim();
            break;
          }
          if (lines[j].trim().startsWith('const ') && j < i - 3) {
            // Stop looking back if we pass multiple other constants
            break;
          }
        }

        constants.push({
          name,
          value,
          comment: currentComment.map(c => c.trim().replace(/^\/\*\*?\s*/, '').replace(/\s*\*\/$/, '').replace(/^\*\s?/, '')).join(' ').trim(),
          category,
          lineIndex: i
        });
      }
      currentComment = [];
    } else if (line !== '' && !line.startsWith('const ')) {
      currentComment = [];
    }
  }
  return { content, constants };
}

// Helper: Save updated constant value
function saveConstant(constantName, newValue) {
  const backendContent = fs.readFileSync(BACKEND_VALUES_PATH, 'utf8');
  const regexBackend = new RegExp(`(const\\s+${constantName}\\s*=\\s*)(.+?)(;)`);
  
  if (!regexBackend.test(backendContent)) {
    throw new Error(`Constant ${constantName} not found in backend values.`);
  }

  // Update backend
  const updatedBackend = backendContent.replace(regexBackend, `$1${newValue}$3`);
  fs.writeFileSync(BACKEND_VALUES_PATH, updatedBackend, 'utf8');

  // Update frontend mirror if it exists
  if (fs.existsSync(FRONTEND_VALUES_PATH)) {
    const frontendContent = fs.readFileSync(FRONTEND_VALUES_PATH, 'utf8');
    const regexFrontend = new RegExp(`(export\\s+const\\s+${constantName}\\s*=\\s*)(.+?)(;)`);
    if (regexFrontend.test(frontendContent)) {
      const updatedFrontend = frontendContent.replace(regexFrontend, `$1${newValue}$3`);
      fs.writeFileSync(FRONTEND_VALUES_PATH, updatedFrontend, 'utf8');
      return true; // synced
    }
  }
  return false; // not shared or frontend missing
}

// Helper: Append a new constant
function addNewConstant(name, value, description, shared) {
  let backendContent = fs.readFileSync(BACKEND_VALUES_PATH, 'utf8');
  
  // Format the constant declaration
  const formattedComment = `\n/**\n * ${description}\n */\nconst ${name} = ${value};\n`;
  
  // Find a good place to insert (before exports)
  const exportsIndex = backendContent.indexOf('// ── Exports');
  if (exportsIndex === -1) {
    throw new Error("Could not find the Exports section in values.cjs");
  }
  
  backendContent = backendContent.slice(0, exportsIndex) + formattedComment + '\n' + backendContent.slice(exportsIndex);
  
  // Insert into module.exports
  const exportsListMatch = backendContent.match(/(module\.exports\s*=\s*\{)([\s\S]*?)(\};)/);
  if (!exportsListMatch) {
    throw new Error("Could not find the module.exports block in values.cjs");
  }
  
  const currentExports = exportsListMatch[2];
  const updatedExports = `${currentExports}    ${name},\n`;
  backendContent = backendContent.replace(/(module\.exports\s*=\s*\{)([\s\S]*?)(\};)/, `$1${updatedExports}$3`);
  
  fs.writeFileSync(BACKEND_VALUES_PATH, backendContent, 'utf8');
  
  if (shared && fs.existsSync(FRONTEND_VALUES_PATH)) {
    let frontendContent = fs.readFileSync(FRONTEND_VALUES_PATH, 'utf8');
    const formattedFrontend = `\n/**\n * ${description}\n */\nexport const ${name} = ${value};\n`;
    frontendContent += formattedFrontend;
    fs.writeFileSync(FRONTEND_VALUES_PATH, frontendContent, 'utf8');
  }
}

// Codebase Scanner
async function scanCodebase() {
  const rootDir = path.resolve(__dirname, '..');
  const searchDirs = ['src', 'electron'];
  const excludeFolders = ['node_modules', 'dist', '.git', 'public', 'scratch', 'scripts'];
  const extensions = ['.js', '.jsx', '.cjs', '.ts', '.tsx'];
  
  const results = [];
  
  function walkDir(dir) {
    const list = fs.readdirSync(dir);
    for (const file of list) {
      const filePath = path.join(dir, file);
      const stat = fs.statSync(filePath);
      
      if (stat.isDirectory()) {
        if (excludeFolders.includes(file)) continue;
        walkDir(filePath);
      } else {
        const ext = path.extname(file);
        if (extensions.includes(ext)) {
          analyzeFile(filePath);
        }
      }
    }
  }

  function analyzeFile(filePath) {
    const relativePath = path.relative(rootDir, filePath);
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);
    
    for (let lineNum = 0; lineNum < lines.length; lineNum++) {
      const line = lines[lineNum];
      
      // Skip imports/requires
      if (line.trim().startsWith('import') || line.includes('require(')) continue;
      // Skip comments
      if (line.trim().startsWith('*') || line.trim().startsWith('//') || line.trim().startsWith('/*')) continue;
      
      // 1. Match numeric literals of length 3 or more (timeouts, sizes)
      const numMatch = line.match(/\b(\d{3,})\b/g);
      if (numMatch) {
        for (const num of numMatch) {
          // Avoid matching year numbers (like 2026) or common standard sizes in loops if they are indexes
          if (num === '2026') continue; 
          results.push({
            type: 'Number',
            value: num,
            file: relativePath,
            absPath: filePath,
            line: lineNum + 1,
            content: line.trim()
          });
        }
      }

      // 2. Match URLs / Endpoints
      const urlMatch = line.match(/https?:\/\/[a-zA-Z0-9.\-_]+(?::\d+)?(?:\/[a-zA-Z0-9.\-_/]*)/g);
      if (urlMatch) {
        for (const url of urlMatch) {
          if (url.includes('google.com/recaptcha')) continue; // skip common API integrations if standard
          results.push({
            type: 'URL/Endpoint',
            value: url,
            file: relativePath,
            absPath: filePath,
            line: lineNum + 1,
            content: line.trim()
          });
        }
      }
    }
  }

  for (const dir of searchDirs) {
    const fullPath = path.join(rootDir, dir);
    if (fs.existsSync(fullPath)) {
      walkDir(fullPath);
    }
  }
  
  return results;
}

// Try to auto-replace hardcoded value with new constant
function injectConstantImport(filePath, constantName) {
  const content = fs.readFileSync(filePath, 'utf8');
  const isCjs = filePath.endsWith('.cjs') || filePath.includes('electron');
  
  if (isCjs) {
    // Look for existing require of values.cjs
    const requireRegex = /(const\s*\{\s*)([\s\S]*?)(\s*\}\s*=\s*require\(\s*['"].*?values\.cjs['"]\s*\)\s*;?)/;
    const match = content.match(requireRegex);
    if (match) {
      const currentList = match[2].split(',').map(s => s.trim()).filter(Boolean);
      if (!currentList.includes(constantName)) {
        currentList.push(constantName);
        const updatedRequire = `${match[1]}${currentList.join(', ')}${match[3]}`;
        fs.writeFileSync(filePath, content.replace(requireRegex, updatedRequire), 'utf8');
      }
    } else {
      // Prepend require to top of file
      let relPath = path.relative(path.dirname(filePath), BACKEND_VALUES_PATH).replace(/\\/g, '/');
      if (!relPath.startsWith('.') && !relPath.startsWith('/')) {
        relPath = './' + relPath;
      }
      const newRequire = `const { ${constantName} } = require('${relPath}');\n`;
      fs.writeFileSync(filePath, newRequire + content, 'utf8');
    }
  } else {
    // Look for existing import of values.js
    const importRegex = /(import\s*\{\s*)([\s\S]*?)(\s*\}\s*from\s*['"].*?values\.js['"]\s*;?)/;
    const match = content.match(importRegex);
    if (match) {
      const currentList = match[2].split(',').map(s => s.trim()).filter(Boolean);
      if (!currentList.includes(constantName)) {
        currentList.push(constantName);
        const updatedImport = `${match[1]}${currentList.join(', ')}${match[3]}`;
        fs.writeFileSync(filePath, content.replace(importRegex, updatedImport), 'utf8');
      }
    } else {
      // Prepend import to top of file
      let relPath = path.relative(path.dirname(filePath), FRONTEND_VALUES_PATH).replace(/\\/g, '/');
      if (!relPath.startsWith('.') && !relPath.startsWith('/')) {
        relPath = './' + relPath;
      }
      const newImport = `import { ${constantName} } from '${relPath}';\n`;
      fs.writeFileSync(filePath, newImport + content, 'utf8');
    }
  }
}

// CLI Wizard Menu Flow
async function main() {
  while (true) {
    console.log('\x1b[35m%s\x1b[0m', '\n======================================================');
    console.log('\x1b[35m%s\x1b[0m', '      Orbit Global Values Configuration Wizard        ');
    console.log('\x1b[35m%s\x1b[0m', '======================================================\n');
    console.log('Select an option:');
    console.log('  \x1b[33m[1]\x1b[0m Search & Edit Existing Constants');
    console.log('  \x1b[33m[2]\x1b[0m Scan Codebase for Hardcoded Magic Values');
    console.log('  \x1b[33m[3]\x1b[0m Add a New Constant to Config');
    console.log('  \x1b[33m[4]\x1b[0m List All Constants & Values');
    console.log('  \x1b[33m[5]\x1b[0m Exit\n');

    const choice = await askQuestion('Option: ');
    if (choice.trim() === '1') {
      await menuSearchEdit();
    } else if (choice.trim() === '2') {
      await menuScanCodebase();
    } else if (choice.trim() === '3') {
      await menuAddNewConstant();
    } else if (choice.trim() === '4') {
      await menuListAll();
    } else if (choice.trim() === '5') {
      console.log('\nGoodbye!');
      rl.close();
      break;
    } else {
      console.log('\x1b[31m%s\x1b[0m', 'Invalid choice. Please enter 1, 2, 3, or 4.');
    }
  }
}

function drawSearchScreen(constants, query, cursorIndex) {
  // Clear console and move cursor to top using standard Node API
  console.clear();
  console.log('\x1b[35m%s\x1b[0m', '======================================================');
  console.log('\x1b[35m%s\x1b[0m', '      Orbit Constants Search & Edit Dashboard          ');
  console.log('\x1b[35m%s\x1b[0m', '======================================================');
  console.log('Instructions: Type to search. Use UP/DOWN arrows to highlight a parameter.');
  console.log('              Press ENTER to select, ESC to exit.\n');
  console.log(`Search Query: \x1b[36m${query || '(type to filter...)'}\x1b[0m\n`);

  // Filter and prioritize constants based on query using a heuristic scoring matrix
  let filtered = [];
  if (query.trim() !== '') {
    const qLower = query.toLowerCase();

    // Map each constant to its matching score and filter out non-matches
    const scored = constants.map(c => {
      const nameLower = c.name.toLowerCase();
      const commentLower = c.comment.toLowerCase();
      const catLower = c.category.toLowerCase();

      let score = 0;

      if (nameLower === qLower) {
        score = 100; // Exact name match
      } else if (nameLower.startsWith(qLower)) {
        score = 80;  // Name prefix match
      } else if (nameLower.includes(qLower)) {
        score = 60;  // Name substring match
      } else if (catLower.includes(qLower)) {
        score = 40;  // Category match
      } else if (commentLower.includes(qLower)) {
        // For comment matches, if the query is very short, only match on word boundaries
        // to avoid matching noisy fragments (e.g. 'fu' inside 'successful')
        if (qLower.length < 3) {
          const wordRegex = new RegExp('\\b' + qLower.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&') + '\\b');
          if (wordRegex.test(commentLower)) {
            score = 20; // Word-boundary comment match
          }
        } else {
          score = 20; // Standard comment match
        }
      }

      return { constant: c, score };
    }).filter(item => item.score > 0);

    // Sort by score (descending), then alphabetically by name if scores are equal
    scored.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.constant.name.localeCompare(b.constant.name);
    });

    filtered = scored.map(item => item.constant);
  }

  console.log(`Matching Constants (${filtered.length}):`);
  console.log('------------------------------------------------------');
  
  const limit = 10;
  const displayCount = Math.min(filtered.length, limit);

  // Keep cursor within bounds
  if (cursorIndex >= displayCount) cursorIndex = Math.max(0, displayCount - 1);
  if (cursorIndex < 0) cursorIndex = 0;

  for (let i = 0; i < displayCount; i++) {
    const c = filtered[i];
    const isHighlighted = i === cursorIndex;
    
    if (isHighlighted) {
      console.log(` \x1b[32m➔\x1b[0m \x1b[1m\x1b[36m${c.name}\x1b[0m = \x1b[1m\x1b[32m${c.value}\x1b[0m  (${c.category})`);
    } else {
      console.log(`   \x1b[90m${c.name}\x1b[0m = ${c.value}  (${c.category})`);
    }
  }
  if (filtered.length > limit) {
    console.log(`  ... and ${filtered.length - limit} more match(es).`);
  }
  console.log('------------------------------------------------------');

  // Display description/notes of ONLY the highlighted specific parameter
  if (filtered.length > 0 && cursorIndex < filtered.length) {
    const selected = filtered[cursorIndex];
    console.log('\x1b[33m%s\x1b[0m', '💡 Highlighted Parameter Description & Notes:');
    if (selected.comment) {
      const commentLines = selected.comment.split('\n');
      for (const line of commentLines) {
        console.log(`   \x1b[37m${line.trim()}\x1b[0m`);
      }
    } else {
      console.log('   \x1b[90mNo description or notes available.\x1b[0m');
    }
    console.log('------------------------------------------------------');
  }

  return filtered;
}

function searchAsYouType(constants) {
  return new Promise((resolve) => {
    let query = '';
    let filtered = [];
    let cursorIndex = 0;
    
    // Cooldown timer to discard the trailing 'enter' keypress from the main menu selection
    const startTime = Date.now();
    
    // Emit keypress events
    readline.emitKeypressEvents(process.stdin);
    const oldRawMode = process.stdin.isRawMode;
    if (typeof process.stdin.setRawMode === 'function') {
      process.stdin.setRawMode(true);
    }
    
    // Clear any initially buffered inputs in stdin stream
    try {
      while (process.stdin.read() !== null) {}
    } catch (e) {}
    
    filtered = drawSearchScreen(constants, query, cursorIndex);
    
    const onKeypress = (str, key) => {
      if (key.ctrl && key.name === 'c') {
        cleanup();
        process.exit(0);
      } else if (key.name === 'escape') {
        cleanup();
        resolve(null);
      } else if (key.name === 'up') {
        if (cursorIndex > 0) {
          cursorIndex--;
          filtered = drawSearchScreen(constants, query, cursorIndex);
        }
      } else if (key.name === 'down') {
        if (cursorIndex < Math.min(filtered.length, 10) - 1) {
          cursorIndex++;
          filtered = drawSearchScreen(constants, query, cursorIndex);
        }
      } else if (key.name === 'return' || key.name === 'enter') {
        // Discard if pressed within 100ms of entering search-as-you-type mode
        if (Date.now() - startTime < 100) {
          return;
        }
        cleanup();
        resolve({ selected: filtered[cursorIndex] });
      } else if (key.name === 'backspace') {
        query = query.slice(0, -1);
        cursorIndex = 0; // reset cursor on new search
        filtered = drawSearchScreen(constants, query, cursorIndex);
      } else if (str && str.length === 1 && !key.ctrl && !key.meta) {
        // Filter out carriage returns or newlines that get sent as raw character strings
        if (str === '\r' || str === '\n') {
          return;
        }
        query += str;
        cursorIndex = 0; // reset cursor on new search
        filtered = drawSearchScreen(constants, query, cursorIndex);
      }
    };
    
    function cleanup() {
      process.stdin.removeListener('keypress', onKeypress);
      if (typeof process.stdin.setRawMode === 'function') {
        process.stdin.setRawMode(oldRawMode);
      }
      // Consume and discard any trailing keys left in the buffer on exit
      try {
        while (process.stdin.read() !== null) {}
      } catch (e) {}
    }
    
    process.stdin.on('keypress', onKeypress);
  });
}

async function menuSearchEdit() {
  const { constants } = loadConstants();
  
  let selected = null;

  if (typeof process.stdin.setRawMode === 'function') {
    const result = await searchAsYouType(constants);
    if (!result) return; // cancelled or ESC
    selected = result.selected;
  } else {
    // Fallback for environments without raw mode support (e.g. non-interactive or redirected stdin)
    console.log('\n--- Search existing constants ---');
    const q = await askQuestion('Enter search keyword (or leave empty to view all): ');
    const query = q.trim();
    
    // In fallback mode, empty query displays all constants
    const filtered = query === '' ? constants : constants.filter(c => 
      c.name.toLowerCase().includes(query.toLowerCase()) || 
      c.comment.toLowerCase().includes(query.toLowerCase()) ||
      c.category.toLowerCase().includes(query.toLowerCase())
    );

    if (filtered.length === 0) {
      console.log('\x1b[31m%s\x1b[0m', 'No constants found matching that query.');
      return;
    }

    console.log(`\nMatching Constants (${filtered.length}):`);
    filtered.forEach((c, idx) => {
      console.log(`  \x1b[33m[${idx + 1}]\x1b[0m \x1b[36m${c.name}\x1b[0m = \x1b[32m${c.value}\x1b[0m  (${c.category})`);
    });

    const select = await askQuestion('\nSelect a constant number to view/edit (or press Enter to return): ');
    if (!select.trim()) return;

    const selectedIdx = parseInt(select.trim(), 10) - 1;
    if (isNaN(selectedIdx) || selectedIdx < 0 || selectedIdx >= filtered.length) {
      console.log('\x1b[31m%s\x1b[0m', 'Invalid selection.');
      return;
    }
    selected = filtered[selectedIdx];
  }

  if (!selected) return;

  // Clear console once to focus on selection edit
  if (typeof process.stdin.setRawMode === 'function') {
    console.clear();
  }

  console.log('\x1b[34m%s\x1b[0m', '\n------------------------------------------------------');
  console.log(`Constant:      \x1b[36m${selected.name}\x1b[0m`);
  console.log(`Current Value: \x1b[32m${selected.value}\x1b[0m`);
  console.log(`Category:      ${selected.category}`);
  console.log(`Description:   ${selected.comment || 'None'}`);
  console.log('\x1b[34m%s\x1b[0m', '------------------------------------------------------');

  const editChoice = await askQuestion('Do you want to edit this value? (y/N): ');
  if (editChoice.toLowerCase() === 'y' || editChoice.toLowerCase() === 'yes') {
    const newValue = await askQuestion(`Enter new value for ${selected.name}: `);
    if (!newValue.trim()) {
      console.log('\x1b[31m%s\x1b[0m', 'Value cannot be empty.');
      return;
    }
    
    try {
      const synced = saveConstant(selected.name, newValue.trim());
      console.log('\x1b[32m%s\x1b[0m', `\n✔ Successfully updated ${selected.name} to ${newValue.trim()} in values.cjs`);
      if (synced) {
        console.log('\x1b[32m%s\x1b[0m', `✔ Propagated change to frontend values.js`);
      } else {
        console.log('  (This constant is only used in backend files)');
      }
    } catch (err) {
      console.log('\x1b[31m%s\x1b[0m', `Failed to update: ${err.message}`);
    }
  }
}

async function menuScanCodebase() {
  console.log('\nScanning codebase for hardcoded magic values...');
  const results = await scanCodebase();
  
  if (results.length === 0) {
    console.log('\x1b[32m%s\x1b[0m', 'No hardcoded values detected!');
    return;
  }

  // Paginate scan results
  const PAGE_SIZE = 15;
  let page = 0;

  while (true) {
    const totalPages = Math.ceil(results.length / PAGE_SIZE);
    const startIdx = page * PAGE_SIZE;
    const endIdx = Math.min(startIdx + PAGE_SIZE, results.length);
    
    console.log(`\n--- Hardcoded Scan Results (Page ${page + 1} of ${totalPages}) ---`);
    for (let i = startIdx; i < endIdx; i++) {
      const r = results[i];
      console.log(`  \x1b[33m[${i + 1}]\x1b[0m [${r.type}] \x1b[31m${r.value}\x1b[0m in \x1b[36m${r.file}:${r.line}\x1b[0m`);
      console.log(`      Context: "${r.content}"`);
    }

    console.log('\nOptions:');
    console.log('  Enter a number [1-N] to extract a value into central values file');
    if (page > 0) console.log('  \x1b[33m[P]\x1b[0m Previous Page');
    if (page < totalPages - 1) console.log('  \x1b[33m[N]\x1b[0m Next Page');
    console.log('  \x1b[33m[R]\x1b[0m Return to Main Menu');

    const opt = await askQuestion('\nChoice: ');
    if (opt.toLowerCase() === 'r') {
      break;
    } else if (opt.toLowerCase() === 'p' && page > 0) {
      page--;
    } else if (opt.toLowerCase() === 'n' && page < totalPages - 1) {
      page++;
    } else {
      const idx = parseInt(opt.trim(), 10) - 1;
      if (!isNaN(idx) && idx >= 0 && idx < results.length) {
        await extractHardcodedValue(results[idx]);
        break; // break loop to return or refresh
      } else {
        console.log('\x1b[31m%s\x1b[0m', 'Invalid option.');
      }
    }
  }
}

async function extractHardcodedValue(scanItem) {
  console.log('\n--- Extracting Hardcoded Value ---');
  console.log(`Selected value: \x1b[31m${scanItem.value}\x1b[0m`);
  console.log(`Found in:       \x1b[36m${scanItem.file}:${scanItem.line}\x1b[0m`);
  console.log(`Code context:   "${scanItem.content}"`);

  const name = await askQuestion('\nEnter a variable name for this constant (UPPERCASE_ONLY): ');
  if (!name.trim() || !/^[A-Z0-9_]+$/.test(name.trim())) {
    console.log('\x1b[31m%s\x1b[0m', 'Invalid name. Must contain only uppercase letters, numbers, and underscores.');
    return;
  }

  const desc = await askQuestion('Enter description / comment: ');
  const share = await askQuestion('Share with frontend (Vite/React)? (y/N): ');
  const isShared = share.toLowerCase() === 'y' || share.toLowerCase() === 'yes';

  try {
    // 1. Add new constant
    const finalVal = isNaN(scanItem.value) ? `'${scanItem.value}'` : scanItem.value;
    addNewConstant(name, finalVal, desc, isShared);
    console.log('\x1b[32m%s\x1b[0m', `✔ Added constant ${name} to values config file(s).`);

    // 2. Auto replace in source code
    const replaceChoice = await askQuestion(`Do you want to automatically replace this in ${scanItem.file}? (y/N): `);
    if (replaceChoice.toLowerCase() === 'y' || replaceChoice.toLowerCase() === 'yes') {
      const fileContent = fs.readFileSync(scanItem.absPath, 'utf8');
      const lines = fileContent.split(/\r?\n/);
      const targetLine = lines[scanItem.line - 1];

      // Exact replacement of matched hardcoded value on the line
      let updatedLine = '';
      if (isNaN(scanItem.value)) {
        // String literal replacement: replace raw string and quotes to make it a variable reference
        const singleQuoteOption = `'${scanItem.value}'`;
        const doubleQuoteOption = `"${scanItem.value}"`;
        const backtickOption = `\`${scanItem.value}\``;
        
        if (targetLine.includes(singleQuoteOption)) {
          updatedLine = targetLine.replace(singleQuoteOption, name);
        } else if (targetLine.includes(doubleQuoteOption)) {
          updatedLine = targetLine.replace(doubleQuoteOption, name);
        } else if (targetLine.includes(backtickOption)) {
          updatedLine = targetLine.replace(backtickOption, name);
        } else {
          updatedLine = targetLine.replace(scanItem.value, name);
        }
      } else {
        // Numeric literal replacement (use word boundaries to avoid partial index matches)
        const numRegex = new RegExp(`\\b${scanItem.value}\\b`);
        updatedLine = targetLine.replace(numRegex, name);
      }

      if (updatedLine !== targetLine) {
        lines[scanItem.line - 1] = updatedLine;
        fs.writeFileSync(scanItem.absPath, lines.join('\n'), 'utf8');
        injectConstantImport(scanItem.absPath, name);
        console.log('\x1b[32m%s\x1b[0m', `✔ Replaced value and added/updated imports in ${scanItem.file}!`);
      } else {
        console.log('\x1b[31m%s\x1b[0m', 'Warning: Automated line match replacement failed. Please edit manually.');
      }
    }
  } catch (err) {
    console.log('\x1b[31m%s\x1b[0m', `Failed extraction: ${err.message}`);
  }
}

async function menuAddNewConstant() {
  console.log('\n--- Register a New Constant ---');
  const name = await askQuestion('Enter constant name (UPPERCASE_ONLY): ');
  if (!name.trim() || !/^[A-Z0-9_]+$/.test(name.trim())) {
    console.log('\x1b[31m%s\x1b[0m', 'Invalid name. Must contain only uppercase letters, numbers, and underscores.');
    return;
  }

  const value = await askQuestion('Enter constant value: ');
  if (!value.trim()) {
    console.log('\x1b[31m%s\x1b[0m', 'Value cannot be empty.');
    return;
  }

  const desc = await askQuestion('Enter description / comment: ');
  const share = await askQuestion('Share with frontend (Vite/React)? (y/N): ');
  const isShared = share.toLowerCase() === 'y' || share.toLowerCase() === 'yes';

  try {
    addNewConstant(name.trim(), value.trim(), desc.trim(), isShared);
    console.log('\x1b[32m%s\x1b[0m', `\n✔ Successfully added ${name.trim()} to global config!`);
  } catch (err) {
    console.log('\x1b[31m%s\x1b[0m', `Failed to add: ${err.message}`);
  }
}

function drawListAllScreen(constants, cursorIndex) {
  console.clear();
  console.log('\x1b[35m%s\x1b[0m', '======================================================');
  console.log('\x1b[35m%s\x1b[0m', '      Orbit Global Constants Browser Dashboard         ');
  console.log('\x1b[35m%s\x1b[0m', '======================================================');
  console.log('Instructions: Use UP/DOWN arrow keys to scroll through all values.');
  console.log('              Press ENTER to select, ESC to return.\n');

  const total = constants.length;
  console.log(`All Registered Constants (${total}):`);
  console.log('------------------------------------------------------');

  const limit = 10;
  
  // Calculate viewport start and end indices
  let startIdx = 0;
  if (cursorIndex >= limit / 2) {
    startIdx = Math.floor(cursorIndex - limit / 2);
    if (startIdx + limit > total) {
      startIdx = Math.max(0, total - limit);
    }
  }
  const endIdx = Math.min(startIdx + limit, total);

  // Keep cursor within bounds
  if (cursorIndex >= total) cursorIndex = Math.max(0, total - 1);
  if (cursorIndex < 0) cursorIndex = 0;

  for (let i = startIdx; i < endIdx; i++) {
    const c = constants[i];
    const isHighlighted = i === cursorIndex;
    
    if (isHighlighted) {
      console.log(` \x1b[32m➔\x1b[0m \x1b[1m\x1b[36m${c.name}\x1b[0m = \x1b[1m\x1b[32m${c.value}\x1b[0m  (${c.category})`);
    } else {
      console.log(`   \x1b[90m${c.name}\x1b[0m = ${c.value}  (${c.category})`);
    }
  }
  console.log('------------------------------------------------------');

  // Display description/notes of ONLY the highlighted specific parameter
  if (total > 0 && cursorIndex < total) {
    const selected = constants[cursorIndex];
    console.log('\x1b[33m%s\x1b[0m', `💡 Highlighted Parameter Description & Notes (${cursorIndex + 1} of ${total}):`);
    if (selected.comment) {
      const commentLines = selected.comment.split('\n');
      for (const line of commentLines) {
        console.log(`   \x1b[37m${line.trim()}\x1b[0m`);
      }
    } else {
      console.log('   \x1b[90mNo description or notes available.\x1b[0m');
    }
    console.log('------------------------------------------------------');
  }
}

function listAllInteractive(constants) {
  return new Promise((resolve) => {
    let cursorIndex = 0;
    const startTime = Date.now();
    
    readline.emitKeypressEvents(process.stdin);
    const oldRawMode = process.stdin.isRawMode;
    if (typeof process.stdin.setRawMode === 'function') {
      process.stdin.setRawMode(true);
    }
    
    // Clear buffer
    try {
      while (process.stdin.read() !== null) {}
    } catch (e) {}

    drawListAllScreen(constants, cursorIndex);
    
    const onKeypress = (str, key) => {
      if (key.ctrl && key.name === 'c') {
        cleanup();
        process.exit(0);
      } else if (key.name === 'escape') {
        cleanup();
        resolve(null);
      } else if (key.name === 'up') {
        if (cursorIndex > 0) {
          cursorIndex--;
          drawListAllScreen(constants, cursorIndex);
        }
      } else if (key.name === 'down') {
        if (cursorIndex < constants.length - 1) {
          cursorIndex++;
          drawListAllScreen(constants, cursorIndex);
        }
      } else if (key.name === 'return' || key.name === 'enter') {
        if (Date.now() - startTime < 100) {
          return;
        }
        cleanup();
        resolve({ selected: constants[cursorIndex] });
      }
    };
    
    function cleanup() {
      process.stdin.removeListener('keypress', onKeypress);
      if (typeof process.stdin.setRawMode === 'function') {
        process.stdin.setRawMode(oldRawMode);
      }
      try {
        while (process.stdin.read() !== null) {}
      } catch (e) {}
    }
    
    process.stdin.on('keypress', onKeypress);
  });
}

async function menuListAll() {
  const { constants } = loadConstants();
  
  let selected = null;

  if (typeof process.stdin.setRawMode === 'function') {
    const result = await listAllInteractive(constants);
    if (!result) return;
    selected = result.selected;
  } else {
    // Fallback: list all sequentially
    console.log('\n--- All Configured Constants ---');
    constants.forEach((c, idx) => {
      console.log(`  [${idx + 1}] ${c.name} = ${c.value} (${c.category})`);
    });
    const select = await askQuestion('\nSelect a constant number to view/edit (or press Enter to return): ');
    if (!select.trim()) return;
    const selectedIdx = parseInt(select.trim(), 10) - 1;
    if (!isNaN(selectedIdx) && selectedIdx >= 0 && selectedIdx < constants.length) {
      selected = constants[selectedIdx];
    }
  }

  if (!selected) return;

  // Clear console once to focus on selection edit
  if (typeof process.stdin.setRawMode === 'function') {
    console.clear();
  }

  console.log('\x1b[34m%s\x1b[0m', '\n------------------------------------------------------');
  console.log(`Constant:      \x1b[36m${selected.name}\x1b[0m`);
  console.log(`Current Value: \x1b[32m${selected.value}\x1b[0m`);
  console.log(`Category:      ${selected.category}`);
  console.log(`Description:   ${selected.comment || 'None'}`);
  console.log('\x1b[34m%s\x1b[0m', '------------------------------------------------------');

  const editChoice = await askQuestion('Do you want to edit this value? (y/N): ');
  if (editChoice.toLowerCase() === 'y' || editChoice.toLowerCase() === 'yes') {
    const newValue = await askQuestion(`Enter new value for ${selected.name}: `);
    if (!newValue.trim()) {
      console.log('\x1b[31m%s\x1b[0m', 'Value cannot be empty.');
      return;
    }
    
    try {
      const synced = saveConstant(selected.name, newValue.trim());
      console.log('\x1b[32m%s\x1b[0m', `\n✔ Successfully updated ${selected.name} to ${newValue.trim()} in values.cjs`);
      if (synced) {
        console.log('\x1b[32m%s\x1b[0m', `✔ Propagated change to frontend values.js`);
      } else {
        console.log('  (This constant is only used in backend files)');
      }
    } catch (err) {
      console.log('\x1b[31m%s\x1b[0m', `Failed to update: ${err.message}`);
    }
  }
}

main().catch(console.error);
