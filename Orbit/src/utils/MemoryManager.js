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
import {
    MEMORY_HISTORY_LIMIT,
    MEMORY_HEALTH_CHECK_INTERVAL_MS,
    MEMORY_THRESHOLD_WARNING,
    MEMORY_THRESHOLD_CRITICAL,
    MEMORY_THRESHOLD_EMERGENCY,
    MEMORY_HOURS_EMERGENCY,
    MEMORY_HOURS_CRITICAL,
    MEMORY_HOURS_WARNING,
    MEMORY_RELIEF_WARNING_FILL,
    MEMORY_RELIEF_CRITICAL_FILL,
    MEMORY_RELIEF_EMERGENCY_FILL,
    MEMORY_CLEANUP_INTERVAL_MS,
    MEMORY_GENERATIONAL_INTERVAL_MS,
    MEMORY_GEN_LIMIT_1_HOURS,
    MEMORY_GEN_LIMIT_2_HOURS,
    MEMORY_GEN_LIMIT_3_HOURS,
    MEMORY_GEN_LIMIT_4_HOURS,
    MEMORY_GEN_RATIO_1,
    MEMORY_GEN_RATIO_2,
    MEMORY_GEN_RATIO_3,
    MEMORY_GEN_RATIO_4,
    MEMORY_LEAK_GROWTH_THRESHOLD,
    MEMORY_FORCE_CLEANUP_FILL
} from './values.js';

export class MemoryManager {
    constructor(options = {}) {
        // Track registered caches for coordinated cleanup
        this.caches = new Map();

        // Event listeners for memory pressure
        this.listeners = new Set();

        // Adaptive memory thresholds (percentage of heap limit)
        const heapLimit = this.getHeapLimit();
        this.thresholds = {
            warning: heapLimit * MEMORY_THRESHOLD_WARNING,
            critical: heapLimit * MEMORY_THRESHOLD_CRITICAL,
            emergency: heapLimit * MEMORY_THRESHOLD_EMERGENCY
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
        this.maxHistorySize = MEMORY_HISTORY_LIMIT;
        this.leakDetectionEnabled = options.leakDetection !== false;

        // Cache health tracking
        this.cacheHealthChecks = new Map();
        this.healthCheckInterval = options.healthCheckInterval || MEMORY_HEALTH_CHECK_INTERVAL_MS;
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
            if (hours > MEMORY_HOURS_EMERGENCY) return 'emergency';
            if (hours > MEMORY_HOURS_CRITICAL) return 'critical';
            if (hours > MEMORY_HOURS_WARNING) return 'warning';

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
                targetPercent = MEMORY_RELIEF_WARNING_FILL;
                break;
            case 'critical':
                targetPercent = MEMORY_RELIEF_CRITICAL_FILL;
                break;
            case 'emergency':
                targetPercent = MEMORY_RELIEF_EMERGENCY_FILL;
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
    startSessionCleanup(intervalMs = MEMORY_CLEANUP_INTERVAL_MS) {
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
        }, MEMORY_GENERATIONAL_INTERVAL_MS);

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
        if (hours < MEMORY_GEN_LIMIT_1_HOURS) {
            return; // No cleanup
        } else if (hours < MEMORY_GEN_LIMIT_2_HOURS) {
            targetPercent = MEMORY_GEN_RATIO_1;
        } else if (hours < MEMORY_GEN_LIMIT_3_HOURS) {
            targetPercent = MEMORY_GEN_RATIO_2;
        } else if (hours < MEMORY_GEN_LIMIT_4_HOURS) {
            targetPercent = MEMORY_GEN_RATIO_3;
        } else {
            targetPercent = MEMORY_GEN_RATIO_4;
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

        // Threshold indicating leak
        const leakThreshold = MEMORY_LEAK_GROWTH_THRESHOLD;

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
        this.runCleanup(MEMORY_FORCE_CLEANUP_FILL);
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
