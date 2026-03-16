/**
 * FontMeasureCache - High-performance text measurement cache for canvas rendering.
 * 
 * Canvas ctx.measureText() is expensive because it triggers font shaping internals.
 * This module caches character widths by font string, providing O(1) lookups
 * for previously measured characters.
 * 
 * Design decisions:
 * - Per-font Map<char, width> avoids key concatenation overhead
 * - LRU eviction by font age prevents unbounded growth
 * - Exposed as singleton for use across frames
 */

const MAX_FONTS = 50;       // Max distinct font strings to cache
const MAX_CHARS_PER_FONT = 256; // Max distinct characters per font

class FontMeasureCache {
    constructor() {
        // Map<fontString, { charWidths: Map<char, width>, lastAccess: number }>
        this._cache = new Map();
        this._accessCounter = 0;
    }

    /**
     * Get the width of a character, using cache if available.
     * @param {CanvasRenderingContext2D} ctx - The canvas context (font must already be set)
     * @param {string} char - Single character to measure
     * @param {string} fontString - The ctx.font value
     * @returns {number} Character width in pixels
     */
    measureChar(ctx, char, fontString) {
        let fontEntry = this._cache.get(fontString);

        if (fontEntry) {
            const cachedWidth = fontEntry.charWidths.get(char);
            if (cachedWidth !== undefined) {
                fontEntry.lastAccess = ++this._accessCounter;
                return cachedWidth;
            }
        } else {
            // Create new font entry, evict oldest if at capacity
            if (this._cache.size >= MAX_FONTS) {
                this._evictOldest();
            }
            fontEntry = { charWidths: new Map(), lastAccess: ++this._accessCounter };
            this._cache.set(fontString, fontEntry);
        }

        // Measure and cache
        const width = ctx.measureText(char).width;

        if (fontEntry.charWidths.size < MAX_CHARS_PER_FONT) {
            fontEntry.charWidths.set(char, width);
        }
        fontEntry.lastAccess = this._accessCounter;

        return width;
    }

    /**
     * Measure a string by summing cached character widths.
     * More efficient than ctx.measureText(str) when characters are already cached.
     * @param {CanvasRenderingContext2D} ctx
     * @param {string} str
     * @param {string} fontString
     * @returns {number} Total width
     */
    measureString(ctx, str, fontString) {
        let total = 0;
        for (let i = 0; i < str.length; i++) {
            total += this.measureChar(ctx, str[i], fontString);
        }
        return total;
    }

    /**
     * Clear the entire cache (e.g. on zoom change or font reload).
     */
    clear() {
        this._cache.clear();
        this._accessCounter = 0;
    }

    /**
     * Evict the least recently accessed font entry.
     */
    _evictOldest() {
        let oldestKey = null;
        let oldestAccess = Infinity;

        for (const [key, entry] of this._cache) {
            if (entry.lastAccess < oldestAccess) {
                oldestAccess = entry.lastAccess;
                oldestKey = key;
            }
        }

        if (oldestKey) {
            this._cache.delete(oldestKey);
        }
    }

    /**
     * Get cache statistics for debugging.
     */
    getStats() {
        let totalChars = 0;
        for (const entry of this._cache.values()) {
            totalChars += entry.charWidths.size;
        }
        return {
            fonts: this._cache.size,
            totalChars,
            accessCount: this._accessCounter
        };
    }
}

// Singleton instance
const fontMeasureCache = new FontMeasureCache();
export default fontMeasureCache;
export { FontMeasureCache };
