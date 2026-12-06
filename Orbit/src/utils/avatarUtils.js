import { AVATAR_FONT_RATIO } from './values.js';

export function generateAvatarSVG(name, size = 40, isGroup = false) {
    if (typeof name !== 'string' || !name.trim()) {
        name = '';
    }
    
    let initials = '?';
    const cleanName = name.trim();
    
    if (cleanName) {
        if (isGroup) {
            const words = cleanName.split(/\s+/);
            const firstChar = Array.from(words[0])[0];
            initials = 'G' + firstChar.toLowerCase();
        } else {
            const words = cleanName.split(/\s+/);
            if (words.length === 1) {
                // First 2 characters, handling surrogate pairs or non-latin implicitly
                // String iteration correctly handles unicode characters
                const chars = Array.from(words[0]);
                initials = chars[0].toUpperCase() + (chars[1] ? chars[1].toLowerCase() : '');
            } else {
                const firstChar = Array.from(words[0])[0];
                const secondChar = Array.from(words[1])[0];
                if (firstChar.toLowerCase() === secondChar.toLowerCase()) {
                    const chars = Array.from(words[0]);
                    initials = chars[0].toUpperCase() + (chars[1] ? chars[1].toLowerCase() : '');
                } else {
                    initials = (firstChar + secondChar).toUpperCase();
                }
            }
        }
    }

    // Scale font size proportionally using AVATAR_FONT_RATIO from values.js
    const fontSize = Math.floor(size * 0.56); // Bolder and larger
    const center = size / 2;

    return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ${size} ${size}"><circle cx="${center}" cy="${center}" r="${center}" fill="#fef3c7"/><text x="${center}" y="${center}" dominant-baseline="central" text-anchor="middle" font-family="'Times New Roman', Times, Georgia, serif" font-size="${fontSize}" font-weight="900" fill="#92400e" letter-spacing="-0.02em">${initials}</text></svg>`;
}
