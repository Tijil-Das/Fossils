import { AVATAR_FONT_RATIO } from './values.js';

export function generateAvatarSVG(name, size = 40) {
    if (typeof name !== 'string' || !name.trim()) {
        name = '';
    }
    
    let initials = '?';
    const cleanName = name.trim();
    
    if (cleanName) {
        const words = cleanName.split(/\s+/);
        if (words.length === 1) {
            // First 2 characters, handling surrogate pairs or non-latin implicitly
            // String iteration correctly handles unicode characters
            const chars = Array.from(words[0]);
            initials = (chars[0] + (chars[1] || '')).toUpperCase();
        } else {
            const firstChar = Array.from(words[0])[0];
            const secondChar = Array.from(words[1])[0];
            initials = (firstChar + secondChar).toUpperCase();
        }
    }

    // Scale font size proportionally using AVATAR_FONT_RATIO from values.js
    const fontSize = Math.floor(size * AVATAR_FONT_RATIO);
    const center = size / 2;

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <circle cx="${center}" cy="${center}" r="${center}" fill="#fef3c7"/>
  <text x="${center}" y="${center}" text-anchor="middle" dominant-baseline="central"
    font-family="system-ui, sans-serif" font-size="${fontSize}" font-weight="500" fill="#92400e">
    ${initials}
  </text>
</svg>`;
}
