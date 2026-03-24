const fs = require('fs');

let updatedCount = 0;
fs.readdirSync('.').forEach(file => {
    if (file.endsWith('.html')) {
        let content = fs.readFileSync(file, 'utf8');
        if (!content.includes('<li class="nav-profile-container">')) {
            const regex = /(<a[^>]*class="nav-cta"[^>]*>Download<\/a><\/li>)\s*<\/ul>/i;
            if (regex.test(content)) {
                content = content.replace(regex, '$1\n                <li class="nav-profile-container"></li>\n            </ul>');
                fs.writeFileSync(file, content, 'utf8');
                updatedCount++;
            }
        }
    }
});
console.log('Updated HTML files: ' + updatedCount);
