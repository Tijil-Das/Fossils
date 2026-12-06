/**
 * BackgroundCache - Pre-rendered background caching system
 * 
 * Caches gradient and pattern backgrounds as OffscreenCanvas (or regular Canvas)
 * to avoid expensive regeneration on every frame.
 * 
 * Features:
 * - Hash-based cache keys from background settings
 * - Separate caches for gradients and patterns
 * - Per-page pattern tile caching
 * - Automatic invalidation on settings change
 * - Memory-efficient tile-based pattern storage
 */

import { LRUCache } from './LRUCache.js';

export class BackgroundCache {
    // Reduced cache sizes for 100+ page notes during extended sessions (50+ hours)
    // Optimized to prevent memory exhaustion
    constructor(maxGradients = 50, maxPatterns = 100) {
        // Cache for full page gradient renders
        this.gradientCache = new LRUCache(maxGradients, this.cleanupCanvas);
        // Cache for pattern tiles (smaller, more numerous)
        this.patternTileCache = new LRUCache(maxPatterns, this.cleanupCanvas);
        // Cache for complete pattern pages (one per visible page)
        // Reduced to 30 to keep memory under control (approx 250MB for 30 FHD canvases)
        this.patternPageCache = new LRUCache(30, this.cleanupCanvas);
    }

    /**
     * Cleanup callback for evicted canvases
     * @private
     */
    cleanupCanvas(key, canvas) {
        // Allow garbage collection
        if (canvas && canvas.width) {
            canvas.width = 0;
            canvas.height = 0;
        }
    }

    /**
     * Generate hash key from gradient settings
     * @param {Object} settings - Gradient settings
     * @returns {string} Hash key
     */
    getGradientHash(settings) {
        const parts = [
            'gradient',
            settings.pageWidth || 0,
            settings.pageHeight || 0,
            settings.gradientPreset || 'simple',
            settings.gradientStart || '',
            settings.gradientEnd || '',
            settings.gradientAngle || 0,
            settings.gradientTheme || '',
            settings.bgOpacity ?? 1.0
        ];
        return parts.join('|');
    }

    /**
     * Generate hash key from pattern settings
     * @param {Object} settings - Pattern settings
     * @returns {string} Hash key
     */
    getPatternHash(settings) {
        const parts = [
            'pattern',
            settings.patternType || 'dots',
            settings.patternSpacingMM || 5,
            settings.patternSpacingVMM || 0,
            settings.patternColor || '',
            settings.patternSecondaryColor || '',
            settings.patternStrokeWidth || 1,
            settings.patternDotRadius || 1,
            settings.patternAngle || 0,
            settings.lineHeight || 27
        ];
        return parts.join('|');
    }

    /**
     * Get or create cached gradient background
     * @param {number} pageWidth - Width of page
     * @param {number} pageHeight - Height of page  
     * @param {Object} settings - Gradient settings
     * @param {Function} renderFn - Function to render gradient (receives canvas, ctx)
     * @returns {HTMLCanvasElement|OffscreenCanvas}
     */
    getGradient(pageWidth, pageHeight, settings, renderFn) {
        const hash = this.getGradientHash({ ...settings, pageWidth, pageHeight });

        let canvas = this.gradientCache.get(hash);
        if (canvas) {
            return canvas;
        }

        // Create new canvas and render
        canvas = this.createCanvas(pageWidth, pageHeight);
        const ctx = canvas.getContext('2d');

        renderFn(canvas, ctx, settings);

        this.gradientCache.set(hash, canvas);
        return canvas;
    }

    /**
     * Get or create cached pattern tile
     * @param {number} tileWidth - Width of tile
     * @param {number} tileHeight - Height of tile
     * @param {Object} settings - Pattern settings
     * @param {Function} renderFn - Function to render pattern (receives canvas, ctx)
     * @returns {HTMLCanvasElement|OffscreenCanvas}
     */
    getPatternTile(tileWidth, tileHeight, settings, renderFn) {
        const hash = this.getPatternHash(settings) + `|${tileWidth}x${tileHeight}`;

        let canvas = this.patternTileCache.get(hash);
        if (canvas) {
            return canvas;
        }

        canvas = this.createCanvas(tileWidth, tileHeight);
        const ctx = canvas.getContext('2d');

        renderFn(canvas, ctx, settings);

        this.patternTileCache.set(hash, canvas);
        return canvas;
    }

    /**
     * Get or create cached pattern with background
     * Combines background color/gradient with pattern overlay
     * @param {number} pageWidth - Page width
     * @param {number} pageHeight - Page height
     * @param {Object} settings - Full pattern settings including background
     * @param {Function} renderBgFn - Function to render background
     * @param {Function} renderPatternFn - Function to render pattern
     * @returns {HTMLCanvasElement|OffscreenCanvas}
     */
    getPatternPage(pageWidth, pageHeight, settings, renderBgFn, renderPatternFn) {
        const bgHash = settings.patternBgType === 'gradient'
            ? this.getGradientHash({
                ...settings,
                gradientPreset: settings.patternGradientPreset,
                gradientStart: settings.patternGradientStart,
                gradientEnd: settings.patternGradientEnd,
                gradientAngle: settings.patternGradientAngle,
                gradientTheme: settings.patternGradientTheme,
                pageWidth,
                pageHeight
            })
            : `solid|${settings.patternBgColor}`;

        const fullHash = bgHash + '||' + this.getPatternHash(settings) + `|${pageWidth}x${pageHeight}`;

        let canvas = this.patternPageCache.get(fullHash);
        if (canvas) {
            return canvas;
        }

        canvas = this.createCanvas(pageWidth, pageHeight);
        const ctx = canvas.getContext('2d');

        // Render background first
        renderBgFn(canvas, ctx, settings);

        // Then overlay pattern
        renderPatternFn(canvas, ctx, settings);

        this.patternPageCache.set(fullHash, canvas);
        return canvas;
    }

    /**
     * Get or create cached pattern layer (transparent background)
     * @param {number} pageWidth
     * @param {number} pageHeight
     * @param {Object} settings
     * @param {Function} renderPatternFn
     * @returns {HTMLCanvasElement|OffscreenCanvas}
     */
    getPatternLayer(pageWidth, pageHeight, settings, renderPatternFn) {
        const hash = 'layer|' + this.getPatternHash(settings) + `|${pageWidth}x${pageHeight}`;

        let canvas = this.patternPageCache.get(hash);
        if (canvas) return canvas;

        canvas = this.createCanvas(pageWidth, pageHeight);
        const ctx = canvas.getContext('2d');

        renderPatternFn(canvas, ctx, settings); // Draw pattern on transparent bg

        this.patternPageCache.set(hash, canvas);
        return canvas;
    }

    /**
     * Create a canvas (OffscreenCanvas if available, regular Canvas otherwise)
     * @param {number} width
     * @param {number} height
     * @returns {HTMLCanvasElement|OffscreenCanvas}
     */
    createCanvas(width, height) {
        if (typeof OffscreenCanvas !== 'undefined') {
            return new OffscreenCanvas(width, height);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        return canvas;
    }

    /**
     * Invalidate all caches (call when settings change significantly)
     */
    invalidateAll() {
        this.gradientCache.clear();
        this.patternTileCache.clear();
        this.patternPageCache.clear();
    }

    /**
     * Invalidate only gradient cache
     */
    invalidateGradients() {
        this.gradientCache.clear();
    }

    /**
     * Invalidate only pattern caches
     */
    invalidatePatterns() {
        this.patternTileCache.clear();
        this.patternPageCache.clear();
    }

    /**
     * Reduce cache size to relieve memory pressure
     * @param {number} percent - Target cache fill (0-1)
     */
    relieveMemoryPressure(percent = 0.5) {
        this.gradientCache.evictToPercent(percent);
        this.patternTileCache.evictToPercent(percent);
        this.patternPageCache.evictToPercent(percent);
    }

    /**
     * Get cache statistics
     * @returns {Object}
     */
    getStats() {
        return {
            gradients: this.gradientCache.getStats(),
            patternTiles: this.patternTileCache.getStats(),
            patternPages: this.patternPageCache.getStats()
        };
    }
}

export default BackgroundCache;
