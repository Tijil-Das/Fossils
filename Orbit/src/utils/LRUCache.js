/**
 * LRUCache - Least Recently Used Cache
 * 
 * Bounded cache with automatic eviction of oldest entries when capacity is reached.
 * Used for caching expensive computations (images, backgrounds, rendered tiles).
 * 
 * Features:
 * - O(1) get/set operations
 * - Configurable max size
 * - Optional eviction callback for cleanup
 * - Memory pressure relief via batch eviction
 */

export class LRUCache {
    constructor(maxSize = 50, onEvict = null) {
        this.cache = new Map();
        this.maxSize = maxSize;
        this.onEvict = onEvict;
        this.hits = 0;
        this.misses = 0;
    }

    /**
     * Get a value from cache, marking it as recently used
     * @param {string} key - Cache key
     * @returns {*} Cached value or undefined
     */
    get(key) {
        if (!this.cache.has(key)) {
            this.misses++;
            return undefined;
        }

        // Move to end (most recently used)
        const value = this.cache.get(key);
        this.cache.delete(key);
        this.cache.set(key, value);
        this.hits++;
        return value;
    }

    /**
     * Set a value in cache, evicting oldest if at capacity
     * @param {string} key - Cache key
     * @param {*} value - Value to cache
     */
    set(key, value) {
        // If key exists, delete first to update position
        if (this.cache.has(key)) {
            this.cache.delete(key);
        }
        // Evict oldest if at capacity
        else if (this.cache.size >= this.maxSize) {
            this.evictOldest(1);
        }

        this.cache.set(key, value);
    }

    /**
     * Check if key exists in cache
     * @param {string} key - Cache key
     * @returns {boolean}
     */
    has(key) {
        return this.cache.has(key);
    }

    /**
     * Delete a specific key from cache
     * @param {string} key - Cache key
     * @returns {boolean} True if key was deleted
     */
    delete(key) {
        if (this.cache.has(key)) {
            const value = this.cache.get(key);
            if (this.onEvict) {
                this.onEvict(key, value);
            }
            this.cache.delete(key);
            return true;
        }
        return false;
    }

    /**
     * Evict the oldest entries from cache
     * @param {number} count - Number of entries to evict
     */
    evictOldest(count = 1) {
        const iterator = this.cache.keys();
        for (let i = 0; i < count && this.cache.size > 0; i++) {
            const oldestKey = iterator.next().value;
            if (oldestKey !== undefined) {
                const value = this.cache.get(oldestKey);
                if (this.onEvict) {
                    this.onEvict(oldestKey, value);
                }
                this.cache.delete(oldestKey);
            }
        }
    }

    /**
     * Evict entries until cache is at target percentage of capacity
     * Used for memory pressure relief
     * @param {number} targetPercent - Target size as percentage (0-1)
     */
    evictToPercent(targetPercent = 0.5) {
        const targetSize = Math.floor(this.maxSize * targetPercent);
        const toEvict = this.cache.size - targetSize;
        if (toEvict > 0) {
            this.evictOldest(toEvict);
        }
    }

    /**
     * Clear entire cache
     */
    clear() {
        if (this.onEvict) {
            for (const [key, value] of this.cache) {
                this.onEvict(key, value);
            }
        }
        this.cache.clear();
        this.hits = 0;
        this.misses = 0;
    }

    /**
     * Get cache statistics
     * @returns {Object} Cache stats
     */
    getStats() {
        const total = this.hits + this.misses;
        return {
            size: this.cache.size,
            maxSize: this.maxSize,
            hits: this.hits,
            misses: this.misses,
            hitRate: total > 0 ? (this.hits / total * 100).toFixed(1) + '%' : '0%'
        };
    }

    /**
     * Get all keys in cache (oldest to newest)
     * @returns {string[]}
     */
    keys() {
        return Array.from(this.cache.keys());
    }

    /**
     * Get current size of cache
     * @returns {number}
     */
    get size() {
        return this.cache.size;
    }
}

export default LRUCache;
