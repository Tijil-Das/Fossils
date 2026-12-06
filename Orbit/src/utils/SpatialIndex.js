/**
 * SpatialIndex - Hierarchical R-tree based spatial indexing for fast object queries
 * 
 * Enables efficient querying of objects by location:
 * - Fast viewport culling (which objects are visible)
 * - Fast hit-testing (what object is at this point)
 * - Fast range queries (objects in selection area)
 * 
 * PERFORMANCE ENHANCEMENTS:
 * - Hierarchical grid (mega-cells + fine cells) for multi-scale queries
 * - Adaptive cell sizing based on object density
 * - LRU cache for viewport queries
 * - Optimized bulk operations
 * 
 * Uses a two-tier grid structure:
 * - Level 1: Mega-cells (4096px) for coarse culling at zoom-out
 * - Level 2: Fine cells (adaptive 256-1024px) for precise queries
 */

import { LRUCache } from './LRUCache.js';

export class SpatialIndex {
    constructor(options = {}) {
        // Adaptive fine grid - starts at 512px, adjusts based on density
        this.fineCellSize = options.initialCellSize || 512;
        this.minCellSize = options.minCellSize || 256;
        this.maxCellSize = options.maxCellSize || 1024;
        this.densityThreshold = options.densityThreshold || 50; // Objects per cell before resize

        // Hierarchical grids
        this.megaCellSize = 4096; // Coarse grid for fast zoom-out
        this.megaGrid = new Map(); // "x,y" -> Set<objectId>
        this.fineGrid = new Map(); // "x,y" -> Set<objectId>

        // Object storage
        this.objects = new Map(); // objectId -> { bounds, fineCells, megaCells, item }

        // Query result caching (LRU)
        this.queryCache = new LRUCache(100); // Cache last 100 viewport queries
        this.cacheEnabled = options.enableQueryCache !== false;

        // Bulk operation mode (suspend index updates)
        this.isSuspended = false;
        this.pendingUpdates = [];

        // Performance stats
        this.stats = {
            objectCount: 0,
            fineCellCount: 0,
            megaCellCount: 0,
            cacheHits: 0,
            cacheMisses: 0,
            adaptiveResizes: 0
        };
    }

    /**
     * Get grid cell key for a point
     * @private
     */
    getCellKey(x, y, cellSize) {
        const cx = Math.floor(x / cellSize);
        const cy = Math.floor(y / cellSize);
        return `${cx},${cy}`;
    }

    /**
     * Get all cell keys that overlap a bounding box
     * @private
     */
    getCellsForBounds(bounds, cellSize) {
        const cells = [];
        const minCX = Math.floor(bounds.x / cellSize);
        const minCY = Math.floor(bounds.y / cellSize);
        const maxCX = Math.floor((bounds.x + bounds.width) / cellSize);
        const maxCY = Math.floor((bounds.y + bounds.height) / cellSize);

        for (let cx = minCX; cx <= maxCX; cx++) {
            for (let cy = minCY; cy <= maxCY; cy++) {
                cells.push(`${cx},${cy}`);
            }
        }
        return cells;
    }

    /**
     * Insert an object into the index
     * @param {string} id - Object ID
     * @param {Object} bounds - { x, y, width, height }
     * @param {any} item - The object itself (optional, avoids lookup)
     */
    insert(id, bounds, item = null) {
        if (this.isSuspended) {
            this.pendingUpdates.push({ op: 'insert', id, bounds, item });
            return;
        }

        // Remove existing entry if present
        if (this.objects.has(id)) {
            this.remove(id);
        }

        if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
            return;
        }

        // Calculate cell memberships
        const fineCells = this.getCellsForBounds(bounds, this.fineCellSize);
        const megaCells = this.getCellsForBounds(bounds, this.megaCellSize);

        // Add to fine grid
        for (const cellKey of fineCells) {
            if (!this.fineGrid.has(cellKey)) {
                this.fineGrid.set(cellKey, new Set());
            }
            this.fineGrid.get(cellKey).add(id);
        }

        // Add to mega grid
        for (const cellKey of megaCells) {
            if (!this.megaGrid.has(cellKey)) {
                this.megaGrid.set(cellKey, new Set());
            }
            this.megaGrid.get(cellKey).add(id);
        }

        // Store object data
        this.objects.set(id, { bounds: { ...bounds }, fineCells, megaCells, item });
        this.stats.objectCount++;

        // Invalidate query cache (object added)
        if (this.cacheEnabled) {
            this.queryCache.clear();
        }

        // Check if we need to adapt cell size (too dense)
        this.checkAdaptiveresize();
    }

    /**
     * Bulk insert multiple objects (Optimized - suspends index updates)
     * @param {Array<{id, bounds, item}>} items 
     */
    bulkInsert(items) {
        this.suspendUpdates();

        for (const record of items) {
            const { id, bounds, item } = record;
            if (!id || !bounds || bounds.width <= 0 || bounds.height <= 0) continue;

            const entry = { bounds: { ...bounds }, fineCells: [], megaCells: [], item };
            this.objects.set(id, entry);

            // Calculate cells
            const minFCX = Math.floor(bounds.x / this.fineCellSize);
            const minFCY = Math.floor(bounds.y / this.fineCellSize);
            const maxFCX = Math.floor((bounds.x + bounds.width) / this.fineCellSize);
            const maxFCY = Math.floor((bounds.y + bounds.height) / this.fineCellSize);

            const minMCX = Math.floor(bounds.x / this.megaCellSize);
            const minMCY = Math.floor(bounds.y / this.megaCellSize);
            const maxMCX = Math.floor((bounds.x + bounds.width) / this.megaCellSize);
            const maxMCY = Math.floor((bounds.y + bounds.height) / this.megaCellSize);

            // Add to fine grid
            for (let cx = minFCX; cx <= maxFCX; cx++) {
                for (let cy = minFCY; cy <= maxFCY; cy++) {
                    const cellKey = `${cx},${cy}`;
                    entry.fineCells.push(cellKey);

                    let cell = this.fineGrid.get(cellKey);
                    if (!cell) {
                        cell = new Set();
                        this.fineGrid.set(cellKey, cell);
                    }
                    cell.add(id);
                }
            }

            // Add to mega grid
            for (let cx = minMCX; cx <= maxMCX; cx++) {
                for (let cy = minMCY; cy <= maxMCY; cy++) {
                    const cellKey = `${cx},${cy}`;
                    entry.megaCells.push(cellKey);

                    let cell = this.megaGrid.get(cellKey);
                    if (!cell) {
                        cell = new Set();
                        this.megaGrid.set(cellKey, cell);
                    }
                    cell.add(id);
                }
            }
        }

        this.resumeUpdates();
        this.stats.objectCount = this.objects.size;

        // Invalidate cache
        if (this.cacheEnabled) {
            this.queryCache.clear();
        }
    }

    /**
     * Remove an object from the index
     * @param {string} id - Object ID
     */
    remove(id) {
        if (this.isSuspended) {
            this.pendingUpdates.push({ op: 'remove', id });
            return;
        }

        const data = this.objects.get(id);
        if (!data) return;

        // Remove from fine grid
        for (const cellKey of data.fineCells) {
            const cell = this.fineGrid.get(cellKey);
            if (cell) {
                cell.delete(id);
                if (cell.size === 0) {
                    this.fineGrid.delete(cellKey);
                }
            }
        }

        // Remove from mega grid
        for (const cellKey of data.megaCells) {
            const cell = this.megaGrid.get(cellKey);
            if (cell) {
                cell.delete(id);
                if (cell.size === 0) {
                    this.megaGrid.delete(cellKey);
                }
            }
        }

        this.objects.delete(id);
        this.stats.objectCount--;

        // Invalidate cache
        if (this.cacheEnabled) {
            this.queryCache.clear();
        }
    }

    /**
     * Update an object's bounds
     * @param {string} id - Object ID
     * @param {Object} bounds - New bounds { x, y, width, height }
     * @param {any} item - Updated item reference
     */
    update(id, bounds, item = null) {
        this.insert(id, bounds, item);
    }

    /**
     * Query objects that intersect with a viewport (with caching)
     * @param {Object} viewport - { x, y, width, height }
     * @param {number} zoom - Zoom level (affects cache key)
     * @returns {Array<any>} Array of items (if stored) or IDs
     */
    queryViewport(viewport, zoom = 1.0) {
        // Check cache first
        if (this.cacheEnabled) {
            const cacheKey = `${viewport.x.toFixed(0)},${viewport.y.toFixed(0)},${viewport.width.toFixed(0)},${viewport.height.toFixed(0)},${zoom.toFixed(2)}`;
            const cached = this.queryCache.get(cacheKey);
            if (cached) {
                this.stats.cacheHits++;
                return [...cached]; // Return copy
            }
            this.stats.cacheMisses++;
        }

        const resultIds = new Set();
        const results = [];

        // OPTIMIZATION: Use mega-grid for large viewports (zoom out)
        // Use fine-grid for small viewports (zoom in)
        const viewportArea = viewport.width * viewport.height;
        const useMegaGrid = viewportArea > (this.megaCellSize * this.megaCellSize);

        const grid = useMegaGrid ? this.megaGrid : this.fineGrid;
        const cellSize = useMegaGrid ? this.megaCellSize : this.fineCellSize;

        const minCX = Math.floor(viewport.x / cellSize);
        const minCY = Math.floor(viewport.y / cellSize);
        const maxCX = Math.floor((viewport.x + viewport.width) / cellSize);
        const maxCY = Math.floor((viewport.y + viewport.height) / cellSize);

        for (let cx = minCX; cx <= maxCX; cx++) {
            for (let cy = minCY; cy <= maxCY; cy++) {
                const cellKey = `${cx},${cy}`;
                const cell = grid.get(cellKey);
                if (cell) {
                    for (const id of cell) {
                        if (resultIds.has(id)) continue;

                        const obj = this.objects.get(id);
                        if (obj && this.boundsIntersect(obj.bounds, viewport)) {
                            resultIds.add(id);
                            results.push(obj.item || id);
                        }
                    }
                }
            }
        }

        // Cache the result
        if (this.cacheEnabled) {
            const cacheKey = `${viewport.x.toFixed(0)},${viewport.y.toFixed(0)},${viewport.width.toFixed(0)},${viewport.height.toFixed(0)},${zoom.toFixed(2)}`;
            this.queryCache.set(cacheKey, results);
        }

        return results;
    }

    /**
     * Query visible objects with buffer zone for preloading
     * Optimized for rendering - includes buffer region around viewport
     * @param {Object} viewport - { x, y, width, height }
     * @param {number} zoom - Zoom level
     * @param {number} bufferMultiplier - Buffer size as multiplier of viewport (default 0.2 = 20%)
     * @returns {Object} { visible: [...], buffer: [...] }
     */
    queryVisibleObjects(viewport, zoom = 1.0, bufferMultiplier = 0.2) {
        // Query strict viewport
        const visibleResults = this.queryViewport(viewport, zoom);

        // Query expanded viewport with buffer
        const bufferX = viewport.width * bufferMultiplier;
        const bufferY = viewport.height * bufferMultiplier;

        const expandedViewport = {
            x: viewport.x - bufferX,
            y: viewport.y - bufferY,
            width: viewport.width + (bufferX * 2),
            height: viewport.height + (bufferY * 2),
        };

        const allResults = this.queryViewport(expandedViewport, zoom);

        // Separate buffer objects (in expanded but not in strict viewport)
        const visibleSet = new Set(visibleResults.map(item =>
            typeof item === 'object' ? item.obj?.id || item.id : item
        ));

        const bufferResults = allResults.filter(item => {
            const id = typeof item === 'object' ? item.obj?.id || item.id : item;
            return !visibleSet.has(id);
        });

        return {
            visible: visibleResults,
            buffer: bufferResults,
        };
    }

    /**
     * Query objects at a specific point
     * @param {number} x - X coordinate
     * @param {number} y - Y coordinate
     * @returns {Array<any>}
     */
    queryPoint(x, y) {
        const result = [];
        const cellKey = this.getCellKey(x, y, this.fineCellSize);
        const cell = this.fineGrid.get(cellKey);

        if (cell) {
            for (const id of cell) {
                const obj = this.objects.get(id);
                if (obj && this.pointInBounds(x, y, obj.bounds)) {
                    result.push(obj.item || id);
                }
            }
        }

        return result;
    }

    /**
     * Query objects that intersect with a rectangular selection
     * @param {Object} selection - { x, y, width, height }
     * @param {number} minOverlap - Minimum overlap ratio (0-1) to include
     * @returns {Array<any>}
     */
    querySelection(selection, minOverlap = 0) {
        const resultIds = new Set();
        const finalResults = [];

        const minCX = Math.floor(selection.x / this.fineCellSize);
        const minCY = Math.floor(selection.y / this.fineCellSize);
        const maxCX = Math.floor((selection.x + selection.width) / this.fineCellSize);
        const maxCY = Math.floor((selection.y + selection.height) / this.fineCellSize);

        for (let cx = minCX; cx <= maxCX; cx++) {
            for (let cy = minCY; cy <= maxCY; cy++) {
                const cell = this.fineGrid.get(`${cx},${cy}`);
                if (cell) {
                    for (const id of cell) {
                        if (resultIds.has(id)) continue;
                        resultIds.add(id);

                        const obj = this.objects.get(id);
                        if (!obj) continue;

                        if (minOverlap === 0) {
                            if (this.boundsIntersect(obj.bounds, selection)) {
                                finalResults.push(obj.item || id);
                            }
                        } else {
                            if (this.calculateOverlap(obj.bounds, selection) >= minOverlap) {
                                finalResults.push(obj.item || id);
                            }
                        }
                    }
                }
            }
        }
        return finalResults;
    }

    /**
     * Check if two bounding boxes intersect
     * @private
     */
    boundsIntersect(a, b) {
        return !(
            a.x + a.width < b.x ||
            b.x + b.width < a.x ||
            a.y + a.height < b.y ||
            b.y + b.height < a.y
        );
    }

    /**
     * Check if a point is inside bounds
     * @private
     */
    pointInBounds(x, y, bounds) {
        return (
            x >= bounds.x &&
            x <= bounds.x + bounds.width &&
            y >= bounds.y &&
            y <= bounds.y + bounds.height
        );
    }

    /**
     * Calculate overlap ratio of object bounds with selection
     * @private
     */
    calculateOverlap(objBounds, selection) {
        const overlapX = Math.max(0,
            Math.min(objBounds.x + objBounds.width, selection.x + selection.width) -
            Math.max(objBounds.x, selection.x)
        );
        const overlapY = Math.max(0,
            Math.min(objBounds.y + objBounds.height, selection.y + selection.height) -
            Math.max(objBounds.y, selection.y)
        );

        const overlapArea = overlapX * overlapY;
        const objArea = objBounds.width * objBounds.height;

        return objArea > 0 ? overlapArea / objArea : 0;
    }

    /**
     * Check object density and adapt cell size if needed
     * @private
     */
    checkAdaptiveresize() {
        // Sample a few cells to check density
        const sample = Array.from(this.fineGrid.values()).slice(0, 10);
        if (sample.length === 0) return;

        const avgDensity = sample.reduce((sum, cell) => sum + cell.size, 0) / sample.length;

        // Too dense - increase cell size (up to max)
        if (avgDensity > this.densityThreshold && this.fineCellSize < this.maxCellSize) {
            this.fineCellSize = Math.min(this.maxCellSize, this.fineCellSize * 2);
            this.stats.adaptiveResizes++;
            // Note: Full rebuild would be expensive, so we just adjust for future inserts
        }
        // Too sparse - decrease cell size (down to min)
        else if (avgDensity < this.densityThreshold / 4 && this.fineCellSize > this.minCellSize) {
            this.fineCellSize = Math.max(this.minCellSize, this.fineCellSize / 2);
            this.stats.adaptiveResizes++;
        }
    }

    /**
     * Suspend index updates for bulk operations
     */
    suspendUpdates() {
        this.isSuspended = true;
        this.pendingUpdates = [];
    }

    /**
     * Resume index updates and process pending operations
     */
    resumeUpdates() {
        this.isSuspended = false;

        // Process pending updates
        for (const update of this.pendingUpdates) {
            if (update.op === 'insert') {
                this.insert(update.id, update.bounds, update.item);
            } else if (update.op === 'remove') {
                this.remove(update.id);
            }
        }

        this.pendingUpdates = [];
    }

    /**
     * Rebuild index from scratch with new objects
     * @param {Array<Object>} objects - Array of { id, ... } source objects
     * @param {Function} getBoundsFn - Function to get bounds from object
     */
    rebuild(objects, getBoundsFn) {
        this.clear();
        const items = [];
        for (let i = 0; i < objects.length; i++) {
            const obj = objects[i];
            const bounds = getBoundsFn(obj);
            if (bounds) {
                items.push({ id: obj.id, bounds, item: { obj, index: i } });
            }
        }
        this.bulkInsert(items);
    }

    /**
     * Clear the entire index
     */
    clear() {
        this.fineGrid.clear();
        this.megaGrid.clear();
        this.objects.clear();
        this.queryCache.clear();
        this.stats.objectCount = 0;
        this.stats.fineCellCount = 0;
        this.stats.megaCellCount = 0;
    }

    /**
     * Get index statistics
     * @returns {Object}
     */
    getStats() {
        this.stats.fineCellCount = this.fineGrid.size;
        this.stats.megaCellCount = this.megaGrid.size;

        return {
            ...this.stats,
            fineCellSize: this.fineCellSize,
            averageObjectsPerFineCell: this.fineGrid.size > 0
                ? (Array.from(this.fineGrid.values()).reduce((sum, cell) => sum + cell.size, 0) / this.fineGrid.size).toFixed(2)
                : 0,
            cacheHitRate: this.stats.cacheHits + this.stats.cacheMisses > 0
                ? ((this.stats.cacheHits / (this.stats.cacheHits + this.stats.cacheMisses)) * 100).toFixed(1) + '%'
                : '0%'
        };
    }

    /**
     * Compact the index by removing empty or sparse internal structures
     * Call this periodically during long sessions or after bulk deletes
     * @param {boolean} aggressive - If true, also resize cells and clear cache
     */
    compact(aggressive = false) {
        if (this.isSuspended) return;

        let removed = 0;

        // 1. Remove empty sets from Fine Grid
        for (const [key, set] of this.fineGrid) {
            if (set.size === 0) {
                this.fineGrid.delete(key);
                removed++;
            }
        }

        // 2. Remove empty sets from Mega Grid
        for (const [key, set] of this.megaGrid) {
            if (set.size === 0) {
                this.megaGrid.delete(key);
                removed++;
            }
        }

        // 3. Clear query cache
        if (this.cacheEnabled) {
            this.queryCache.clear();
        }

        // 4. Aggressive cleanup
        if (aggressive) {
            // Reset adaptive cell size to default if it's grown too large
            const avgDensity = this.fineGrid.size > 0
                ? (Array.from(this.fineGrid.values()).reduce((sum, cell) => sum + cell.size, 0) / this.fineGrid.size)
                : 0;

            // If cells are very sparse, reduce cell size
            if (avgDensity < this.densityThreshold / 8) {
                const oldSize = this.fineCellSize;
                this.fineCellSize = Math.max(this.minCellSize, this.fineCellSize / 2);
                if (oldSize !== this.fineCellSize) {
                    console.log(`[SpatialIndex] Aggressive compact: reduced cell size from ${oldSize} to ${this.fineCellSize}`);
                }
            }
        }

        return { removed, aggressive };
    }

    /**
     * Get bounds for an object
     * @param {string} id - Object ID
     * @returns {Object|null} Bounds or null
     */
    getBounds(id) {
        const obj = this.objects.get(id);
        return obj ? { ...obj.bounds } : null;
    }
}

export default SpatialIndex;
