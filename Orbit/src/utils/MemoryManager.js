/**
 * MemoryManager - Long-session memory management system
 *
 * ENHANCEMENTS FOR 40+ HOUR SESSIONS:
 * - Generational cleanup (separate young/old cache generations)
 * - Memory leak detection and prevention
 * - Cache health validation
 * - Adaptive thresholds based on heap limit
 * - Integration with SpatialIndex, BackgroundCache
 * 
 * Features:
 * - Automatic memory pressure detection
 * - Tiered cleanup (light, moderate, aggressive)
 * - Session-aware cleanup scheduling
 * - Leak detection via growth rate monitoring
 */

import { LRUCache } from './LRUCache.js';

export class MemoryManager {
    constructor(options = {}) {
        // Track registered caches for coordinated cleanup
        this.caches = new Map();

        // Event listeners for memory pressure
        this.listeners = new Set();

        // Adaptive memory thresholds (percentage of heap limit)
        const heapLimit = this.getHeapLimit();
        this.thresholds = {
            warning: heapLimit * 0.6,   // 60% - start light cleanup
            critical: heapLimit * 0.75,  // 75% - moderate cleanup
            emergency: heapLimit * 0.85  // 85% - aggressive cleanup
        };

        // Cleanup state
        this.lastCleanupTime = Date.now();
        this.cleanupIntervalId = null;
        this.generationalIntervalId = null;
        this.sessionStartTime = Date.now();

        // Stats
        this.cleanupCount = 0;
        this.totalBytesFreed = 0;

        // Memory leak detection
        this.memoryHistory = [];
        this.maxHistorySize = 100; // Keep last 100 samples
        this.leakDetectionEnabled = options.leakDetection !== false;

        // Cache health tracking
        this.cacheHealthChecks = new Map();
        this.healthCheckInterval = options.healthCheckInterval || 600000; // 10 minutes
    }

    /**
     * Subscribe to memory pressure events
     * @param {Function} callback - (level) => void
     * @returns {Function} Unsubscribe function
     */
    subscribe(callback) {
        this.listeners.add(callback);
        return () => this.listeners.delete(callback);
    }

    /**
     * Notify listeners of memory pressure
     * @param {'warning'|'critical'|'emergency'} level 
     */
    notifyListeners(level) {
        for (const listener of this.listeners) {
            try {
                listener(level);
            } catch (e) {
                console.warn('[MemoryManager] Listener failed:', e);
            }
        }
    }

    /**
     * Get heap limit (with fallback)
     */
    getHeapLimit() {
        if (performance.memory) {
            return performance.memory.jsHeapSizeLimit;
        }
        // Fallback: assume 2GB limit for most browsers
        return 2 * 1024 * 1024 * 1024;
    }

    /**
     * Register a cache for coordinated memory management
     * @param {string} name - Cache identifier
     * @param {LRUCache} cache - Cache instance
     * @param {number} priority - Cleanup priority (lower = cleaned first)
     */
    registerCache(name, cache, priority = 5) {
        this.caches.set(name, { cache, priority });
    }

    /**
     * Unregister a cache
     * @param {string} name - Cache identifier
     */
    unregisterCache(name) {
        this.caches.delete(name);
    }

    /**
     * Get current memory usage (if available)
     * @returns {Object|null} Memory info or null if unavailable
     */
    getMemoryUsage() {
        if (performance.memory) {
            return {
                usedHeap: performance.memory.usedJSHeapSize,
                totalHeap: performance.memory.totalJSHeapSize,
                heapLimit: performance.memory.jsHeapSizeLimit,
                usagePercent: (performance.memory.usedJSHeapSize / performance.memory.jsHeapSizeLimit * 100).toFixed(1)
            };
        }
        return null;
    }

    /**
     * Check current memory pressure level
     * @returns {'normal'|'warning'|'critical'|'emergency'}
     */
    checkPressureLevel() {
        const memory = this.getMemoryUsage();

        // If we can't measure, use time-based heuristic for long sessions
        if (!memory) {
            const sessionDuration = Date.now() - this.sessionStartTime;
            const hours = sessionDuration / 3600000;

            // Assume pressure increases with time if we can't measure it
            if (hours > 40) return 'emergency';
            if (hours > 24) return 'critical';
            if (hours > 8) return 'warning';

            return 'normal';
        }

        const used = memory.usedHeap;

        if (used >= this.thresholds.emergency) return 'emergency';
        if (used >= this.thresholds.critical) return 'critical';
        if (used >= this.thresholds.warning) return 'warning';
        return 'normal';
    }

    /**
     * Perform cleanup based on current memory pressure
     * @returns {Object} Cleanup results
     */
    checkAndRelieve() {
        const level = this.checkPressureLevel();
        const startMemory = this.getMemoryUsage()?.usedHeap || 0;

        if (level === 'normal') {
            return { level, action: 'none', bytesFreed: 0 };
        }

        // Notify app components to release non-essential resources
        this.notifyListeners(level);

        let targetPercent;
        switch (level) {
            case 'warning':
                targetPercent = 0.7; // Reduce caches to 70%
                break;
            case 'critical':
                targetPercent = 0.5; // Reduce caches to 50%
                break;
            case 'emergency':
                targetPercent = 0.1; // Reduce caches to 10% (Aggressive)
                break;
        }

        this.runCleanup(targetPercent);

        // Request garbage collection hint
        if (window.gc) {
            window.gc();
        }

        const endMemory = this.getMemoryUsage()?.usedHeap || 0;
        const bytesFreed = Math.max(0, startMemory - endMemory);

        this.cleanupCount++;
        this.totalBytesFreed += bytesFreed;

        return {
            level,
            action: 'cleanup',
            targetPercent,
            bytesFreed,
            cachesProcessed: this.caches.size
        };
    }

    /**
     * Run cleanup on all registered caches
     * @param {number} targetPercent - Target cache fill (0-1)
     */
    runCleanup(targetPercent) {
        // Sort caches by priority (lower = cleaned first)
        const sortedCaches = Array.from(this.caches.entries())
            .sort((a, b) => a[1].priority - b[1].priority);

        for (const [, { cache }] of sortedCaches) {
            if (cache.evictToPercent) {
                cache.evictToPercent(targetPercent);
            }
        }

        this.lastCleanupTime = Date.now();
    }

    /**
     * Start periodic memory cleanup for long sessions
     * @param {number} intervalMs - Cleanup check interval (default 5 minutes)
     */
    startSessionCleanup(intervalMs = 300000) {
        if (this.cleanupIntervalId) {
            clearInterval(this.cleanupIntervalId);
        }

        // Main cleanup check
        this.cleanupIntervalId = setInterval(() => {
            this.checkAndRelieve();

            // Record memory history for leak detection
            if (this.leakDetectionEnabled) {
                this.recordMemorySnapshot();
                this.detectLeaks();
            }
        }, intervalMs);

        // Generational cleanup (more aggressive over time)
        this.generationalIntervalId = setInterval(() => {
            this.runGenerationalCleanup();
        }, 1800000); // 30 minutes

        // Cache health validation
        setInterval(() => {
            this.validateCacheHealth();
        }, this.healthCheckInterval);
    }

    /**
     * Generational cleanup - more aggressive as session ages
     */
    runGenerationalCleanup() {
        const sessionDuration = Date.now() - this.sessionStartTime;
        const hours = sessionDuration / 3600000;

        let targetPercent;
        if (hours < 2) {
            return; // No cleanup for first 2 hours
        } else if (hours < 8) {
            targetPercent = 0.8; // 80% after 2-8 hours
        } else if (hours < 24) {
            targetPercent = 0.7; // 70% after 8-24 hours
        } else if (hours < 40) {
            targetPercent = 0.6; // 60% after 24-40 hours
        } else {
            targetPercent = 0.5; // 50% after 40+ hours
        }

        console.log(`[MemoryManager] Generational cleanup: ${hours.toFixed(1)}h session, target ${(targetPercent * 100).toFixed(0)}%`);
        this.runCleanup(targetPercent);

        // Also compact spatial indices if registered
        for (const [, { cache }] of this.caches) {
            if (cache && typeof cache.compact === 'function') {
                const aggressive = hours > 24; // Aggressive after 24 hours
                cache.compact(aggressive);
            }
        }

        // Also force a notification to potential listeners to drop history
        if (hours > 24) {
            this.notifyListeners('critical');
        }
    }

    /**
     * Stop periodic cleanup
     */
    stopSessionCleanup() {
        if (this.cleanupIntervalId) {
            clearInterval(this.cleanupIntervalId);
            this.cleanupIntervalId = null;
        }
        if (this.generationalIntervalId) {
            clearInterval(this.generationalIntervalId);
            this.generationalIntervalId = null;
        }
    }

    /**
     * Record memory snapshot for leak detection
     */
    recordMemorySnapshot() {
        const memory = this.getMemoryUsage();
        if (!memory) return;

        this.memoryHistory.push({
            timestamp: Date.now(),
            usedHeap: memory.usedHeap,
            totalHeap: memory.totalHeap
        });

        // Keep history size bounded
        if (this.memoryHistory.length > this.maxHistorySize) {
            this.memoryHistory.shift();
        }
    }

    /**
     * Detect potential memory leaks via growth rate analysis
     * @returns {Object|null} Leak detection result
     */
    detectLeaks() {
        if (this.memoryHistory.length < 10) {
            return null; // Need more data
        }

        // Calculate memory growth rate over last 10 samples
        const recent = this.memoryHistory.slice(-10);
        const oldest = recent[0];
        const newest = recent[recent.length - 1];

        const timeDelta = newest.timestamp - oldest.timestamp;
        const memoryDelta = newest.usedHeap - oldest.usedHeap;
        const growthRate = (memoryDelta / timeDelta) * 1000 * 60; // Bytes per minute

        // Threshold: If growing > 5MB/minute consistently, potential leak
        const leakThreshold = 5 * 1024 * 1024; // 5MB/min

        if (growthRate > leakThreshold) {
            const result = {
                detected: true,
                growthRate,
                growthRateMB: (growthRate / 1024 / 1024).toFixed(2),
                timePeriod: timeDelta,
                recommendation: 'Consider aggressive cleanup or restart'
            };

            console.warn('[MemoryManager] Potential memory leak detected:', result);

            // Auto-trigger aggressive cleanup
            this.forceAggressiveCleanup();
            this.notifyListeners('critical');

            return result;
        }

        return { detected: false, growthRate };
    }

    /**
     * Validate cache health and detect anomalies
     */
    validateCacheHealth() {
        const issues = [];

        for (const [name, { cache }] of this.caches) {
            const stats = cache.getStats ? cache.getStats() : {};

            // Check for extremely low hit rates (potential issue)
            if (stats.cacheHitRate && parseFloat(stats.cacheHitRate) < 20) {
                issues.push({
                    cache: name,
                    issue: 'low_hit_rate',
                    hitRate: stats.cacheHitRate,
                    recommendation: 'Cache may be thrashing - consider increasing size'
                });
            }

            // Check for unbounded growth
            const currentSize = cache.cache?.size || 0;
            const previousSize = this.cacheHealthChecks.get(name) || 0;

            if (currentSize > previousSize * 2 && previousSize > 0) {
                issues.push({
                    cache: name,
                    issue: 'rapid_growth',
                    previousSize,
                    currentSize,
                    recommendation: 'Check for unbounded cache growth'
                });
            }

            this.cacheHealthChecks.set(name, currentSize);
        }

        if (issues.length > 0) {
            console.warn('[MemoryManager] Cache health issues detected:', issues);
        }

        return issues;
    }

    /**
     * Force aggressive cleanup (for manual trigger)
     */
    forceAggressiveCleanup() {
        this.runCleanup(0.25);
        // Clear any additional non-essential data
        if (window.gc) window.gc();
    }

    /**
     * Get session and cleanup statistics
     * @returns {Object}
     */
    getStats() {
        const sessionDuration = Date.now() - this.sessionStartTime;
        const hours = Math.floor(sessionDuration / 3600000);
        const minutes = Math.floor((sessionDuration % 3600000) / 60000);

        // Calculate average memory growth
        let avgGrowthRate = 0;
        if (this.memoryHistory.length >= 2) {
            const first = this.memoryHistory[0];
            const last = this.memoryHistory[this.memoryHistory.length - 1];
            const timeDelta = last.timestamp - first.timestamp;
            const memDelta = last.usedHeap - first.usedHeap;
            avgGrowthRate = (memDelta / timeDelta) * 1000 * 60; // bytes/min
        }

        return {
            sessionDuration: `${hours}h ${minutes}m`,
            sessionDurationMs: sessionDuration,
            sessionHours: (sessionDuration / 3600000).toFixed(1),
            cleanupCount: this.cleanupCount,
            totalBytesFreed: this.totalBytesFreed,
            totalBytesFreedMB: (this.totalBytesFreed / 1024 / 1024).toFixed(2),
            lastCleanupTime: this.lastCleanupTime,
            timeSinceCleanup: Date.now() - this.lastCleanupTime,
            registeredCaches: this.caches.size,
            currentPressure: this.checkPressureLevel(),
            memory: this.getMemoryUsage(),
            memoryGrowthRate: (avgGrowthRate / 1024 / 1024).toFixed(2) + ' MB/min',
            memoryHistorySize: this.memoryHistory.length,
            leakDetection: this.leakDetectionEnabled ? 'enabled' : 'disabled'
        };
    }

    /**
     * Reset session statistics
     */
    resetStats() {
        this.sessionStartTime = Date.now();
        this.lastCleanupTime = Date.now();
        this.cleanupCount = 0;
        this.totalBytesFreed = 0;
    }

    /**
     * Clean up and release all resources
     */
    dispose() {
        this.stopSessionCleanup();
        // Clear all registered caches
        for (const { cache } of this.caches.values()) {
            if (cache.clear) cache.clear();
        }
        this.caches.clear();
    }
}

// Singleton instance for app-wide use
let memoryManagerInstance = null;

export function getMemoryManager() {
    if (!memoryManagerInstance) {
        memoryManagerInstance = new MemoryManager();
    }
    return memoryManagerInstance;
}

export default MemoryManager;
