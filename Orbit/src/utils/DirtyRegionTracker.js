/**
 * DirtyRegionTracker - Track regions that need redrawing
 * 
 * Instead of redrawing the entire canvas on every change, this tracks
 * which regions have changed and only redraws those areas.
 * 
 * Features:
 * - Mark rectangular regions as dirty
 * - Merge overlapping regions for efficiency
 * - Full redraw fallback when too many regions
 * - Integration with canvas clipping for partial redraws
 */

export class DirtyRegionTracker {
    constructor(mergeThreshold = 20, maxRegions = 10) {
        this.regions = [];
        this.fullRedrawNeeded = true;
        this.mergeThreshold = mergeThreshold; // Pixels of gap to still merge
        this.maxRegions = maxRegions; // After this many regions, do full redraw
    }

    /**
     * Mark a rectangular region as needing redraw
     * @param {number} x - Left edge
     * @param {number} y - Top edge
     * @param {number} width - Width of region
     * @param {number} height - Height of region
     * @param {number} padding - Optional padding to add around region
     */
    markDirty(x, y, width, height, padding = 5) {
        if (this.fullRedrawNeeded) return; // Already doing full redraw

        // Add padding for anti-aliasing edges
        const region = {
            x: x - padding,
            y: y - padding,
            width: width + padding * 2,
            height: height + padding * 2
        };

        // Validate region
        if (region.width <= 0 || region.height <= 0) return;

        this.regions.push(region);

        // If too many regions, switch to full redraw
        if (this.regions.length > this.maxRegions) {
            this.requestFullRedraw();
        }
    }

    /**
     * Mark object bounds as dirty using bounds object
     * @param {Object} bounds - { x, y, width, height }
     * @param {number} padding - Optional padding
     */
    markBoundsDirty(bounds, padding = 5) {
        if (bounds && bounds.width > 0 && bounds.height > 0) {
            this.markDirty(bounds.x, bounds.y, bounds.width, bounds.height, padding);
        }
    }

    /**
     * Request a full canvas redraw
     */
    requestFullRedraw() {
        this.fullRedrawNeeded = true;
        this.regions = [];
    }

    /**
     * Check if full redraw is needed
     * @returns {boolean}
     */
    needsFullRedraw() {
        return this.fullRedrawNeeded;
    }

    /**
     * Check if any regions need redrawing
     * @returns {boolean}
     */
    hasDirtyRegions() {
        return this.fullRedrawNeeded || this.regions.length > 0;
    }

    /**
     * Get merged dirty regions (combines overlapping/adjacent regions)
     * @returns {Array<{x, y, width, height}>}
     */
    getMergedRegions() {
        if (this.fullRedrawNeeded || this.regions.length === 0) {
            return [];
        }

        // Sort by Y then X for efficient merging
        const sorted = [...this.regions].sort((a, b) => {
            if (a.y !== b.y) return a.y - b.y;
            return a.x - b.x;
        });

        const merged = [];
        let current = { ...sorted[0] };

        for (let i = 1; i < sorted.length; i++) {
            const region = sorted[i];

            // Check if regions overlap or are close enough to merge
            if (this.regionsOverlap(current, region)) {
                // Merge into current
                current = this.mergeRegions(current, region);
            } else {
                // Push current and start new
                merged.push(current);
                current = { ...region };
            }
        }

        merged.push(current);
        return merged;
    }

    /**
     * Check if two regions overlap or are within merge threshold
     * @private
     */
    regionsOverlap(a, b) {
        const threshold = this.mergeThreshold;
        return !(
            b.x > a.x + a.width + threshold ||
            b.x + b.width < a.x - threshold ||
            b.y > a.y + a.height + threshold ||
            b.y + b.height < a.y - threshold
        );
    }

    /**
     * Merge two regions into one bounding box
     * @private
     */
    mergeRegions(a, b) {
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const right = Math.max(a.x + a.width, b.x + b.width);
        const bottom = Math.max(a.y + a.height, b.y + b.height);
        return {
            x,
            y,
            width: right - x,
            height: bottom - y
        };
    }

    /**
     * Apply clipping path to canvas context for dirty regions
     * @param {CanvasRenderingContext2D} ctx - Canvas context
     */
    applyClip(ctx) {
        const regions = this.getMergedRegions();
        if (regions.length === 0) return false;

        ctx.save();
        ctx.beginPath();
        regions.forEach(region => {
            ctx.rect(region.x, region.y, region.width, region.height);
        });
        ctx.clip();
        return true;
    }

    /**
     * Clear all dirty regions and full redraw flag
     * Call this after completing a redraw
     */
    clear() {
        this.regions = [];
        this.fullRedrawNeeded = false;
    }

    /**
     * Reset to initial state (full redraw needed)
     */
    reset() {
        this.regions = [];
        this.fullRedrawNeeded = true;
    }

    /**
     * Get statistics about dirty regions
     * @returns {Object}
     */
    getStats() {
        return {
            regionCount: this.regions.length,
            fullRedrawNeeded: this.fullRedrawNeeded,
            mergedCount: this.getMergedRegions().length
        };
    }
}

export default DirtyRegionTracker;
