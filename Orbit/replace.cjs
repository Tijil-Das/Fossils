const fs = require('fs');
let data = fs.readFileSync('src/data/defaults.js', 'utf8');
data = data.replace(/status:\s*\{\s*theory:\s*false,\s*problems:\s*false,\s*pyqs:\s*false,\s*revision:\s*0\s*\},\s*confidence:\s*0/g, "status: 'untouched', revisitUrgency: 1, confidence: 1, revisions: 0");
fs.writeFileSync('src/data/defaults.js', data);
