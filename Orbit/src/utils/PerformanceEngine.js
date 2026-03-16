/**
 * PerformanceEngine - Core performance monitoring and optimization coordinator
 * 
 * Central coordinator for all performance optimizations including:
 * - FPS monitoring and adaptive quality
 * - Frame timing analysis
 * - Performance mode switching
 * - Integration with all optimization subsystems
 * 
 * Features:
 * - Real-time FPS tracking
 * - Adaptive quality scaling
 * - Performance degradation detection
 * - Optimization recommendations
 */

import { getMemoryManager } from './MemoryManager.js';
import DirtyRegionTracker from './DirtyRegionTracker.js';
import BackgroundCache from './BackgroundCache.js';
import RenderCoordinator from './RenderCoordinator.js';


export class PerformanceEngine {
    constructor() {
        // Frame timing
        this.frameTimes = [];
        this.maxFramesSampled = 60;
        this.lastFrameTime = performance.now();

        // Performance state
        this.currentFPS = 60;
        this.averageFrameTime = 16.67;
        this.isLowPerformanceMode = false;

        // Quality levels: 'high', 'medium', 'low', 'minimal'
        this.qualityLevel = 'high';

        // Thresholds for quality adjustment
        this.thresholds = {
            fpsHigh: 50,      // Above this = high quality
            fpsMedium: 35,    // Above this = medium quality
            fpsLow: 20,       // Above this = low quality
            // Below fpsLow = minimal quality
        };

        // Subsystem references
        this.memoryManager = getMemoryManager();
        this.dirtyTracker = new DirtyRegionTracker();
        this.backgroundCache = new BackgroundCache();
        this.renderCoordinator = new RenderCoordinator();

        // Animation frame tracking
        this.frameId = null;
        this.isMonitoring = false;

        // Optimization flags based on quality level
        this.optimizations = {
            useOffscreenCanvas: true,
            useDirtyRegions: true,
            useBackgroundCache: true,
            useMultiLayerCanvas: true,     // NEW: Enable layer separation
            useInputBatching: true,        // NEW: Enable input batching
            reducePatternDetail: false,
            skipShadows: false,
            simplifyStrokes: false,
            reduceTextRendering: false
        };
    }

    /**
     * Record a frame being rendered
     * @param {number} startTime - When frame started (performance.now())
     */
    recordFrame(startTime = null) {
        const now = performance.now();
        const frameTime = startTime ? now - startTime : now - this.lastFrameTime;
        this.lastFrameTime = now;

        this.frameTimes.push(frameTime);
        if (this.frameTimes.length > this.maxFramesSampled) {
            this.frameTimes.shift();
        }

        this.updateMetrics();
    }

    /**
     * Update FPS and frame time metrics
     * @private
     */
    updateMetrics() {
        if (this.frameTimes.length === 0) return;

        const avgFrameTime = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
        this.averageFrameTime = avgFrameTime;
        this.currentFPS = Math.round(1000 / avgFrameTime);

        // Update quality level based on FPS
        this.adjustQuality();
    }

    /**
     * Adjust quality level based on current performance
     * @private
     */
    adjustQuality() {
        const fps = this.currentFPS;
        let newLevel = this.qualityLevel;

        if (fps >= this.thresholds.fpsHigh) {
            newLevel = 'high';
        } else if (fps >= this.thresholds.fpsMedium) {
            newLevel = 'medium';
        } else if (fps >= this.thresholds.fpsLow) {
            newLevel = 'low';
        } else {
            newLevel = 'minimal';
        }

        if (newLevel !== this.qualityLevel) {
            this.setQualityLevel(newLevel);
        }
    }

    /**
     * Set quality level and update optimization flags
     * @param {'high'|'medium'|'low'|'minimal'} level
     */
    setQualityLevel(level) {
        this.qualityLevel = level;
        this.isLowPerformanceMode = level === 'low' || level === 'minimal';

        switch (level) {
            case 'high':
                this.optimizations = {
                    useOffscreenCanvas: true,
                    useDirtyRegions: true,
                    useBackgroundCache: true,
                    useMultiLayerCanvas: true,
                    useInputBatching: true,
                    reducePatternDetail: false,
                    skipShadows: false,
                    simplifyStrokes: false,
                    reduceTextRendering: false
                };
                break;
            case 'medium':
                this.optimizations = {
                    useOffscreenCanvas: true,
                    useDirtyRegions: true,
                    useBackgroundCache: true,
                    reducePatternDetail: true, // Less dense patterns
                    skipShadows: true,         // No drop shadows
                    simplifyStrokes: false,
                    reduceTextRendering: false
                };
                break;
            case 'low':
                this.optimizations = {
                    useOffscreenCanvas: true,
                    useDirtyRegions: true,
                    useBackgroundCache: true,
                    reducePatternDetail: true,
                    skipShadows: true,
                    simplifyStrokes: true,     // Simplify bezier curves
                    reduceTextRendering: false
                };
                break;
            case 'minimal':
                this.optimizations = {
                    useOffscreenCanvas: true,
                    useDirtyRegions: true,
                    useBackgroundCache: true,
                    reducePatternDetail: true,
                    skipShadows: true,
                    simplifyStrokes: true,
                    reduceTextRendering: true   // Skip per-char styling
                };
                break;
        }

        console.log(`[PerformanceEngine] Quality level: ${level}, FPS: ${this.currentFPS}`);
    }

    /**
     * Get current optimization recommendations
     * @returns {Object} Optimization flags
     */
    getOptimizations() {
        return { ...this.optimizations };
    }

    /**
     * Check if specific optimization is enabled
     * @param {string} name - Optimization name
     * @returns {boolean}
     */
    shouldOptimize(name) {
        return this.optimizations[name] ?? false;
    }

    /**
     * Get the dirty region tracker
     * @returns {DirtyRegionTracker}
     */
    getDirtyTracker() {
        return this.dirtyTracker;
    }

    /**
     * Get the background cache
     * @returns {BackgroundCache}
     */
    getBackgroundCache() {
        return this.backgroundCache;
    }

    /**
     * Get the memory manager
     * @returns {MemoryManager}
     */
    getMemoryManager() {
        return this.memoryManager;
    }

    /**
     * Get the render coordinator
     * @returns {RenderCoordinator}
     */
    getRenderCoordinator() {
        return this.renderCoordinator;
    }

    /**
     * Start continuous performance monitoring
     */
    startMonitoring() {
        if (this.isMonitoring) return;
        this.isMonitoring = true;

        const monitor = () => {
            this.recordFrame();
            this.frameId = requestAnimationFrame(monitor);
        };
        this.frameId = requestAnimationFrame(monitor);

        // Also start memory session cleanup
        this.memoryManager.startSessionCleanup();
    }

    /**
     * Stop performance monitoring
     */
    stopMonitoring() {
        this.isMonitoring = false;
        if (this.frameId) {
            cancelAnimationFrame(this.frameId);
            this.frameId = null;
        }
        this.memoryManager.stopSessionCleanup();
    }

    /**
     * Request a full canvas redraw
     */
    requestFullRedraw() {
        this.dirtyTracker.requestFullRedraw();
    }

    /**
     * Mark a region as needing redraw
     * @param {Object} bounds - { x, y, width, height }
     */
    markDirty(bounds) {
        if (bounds) {
            this.dirtyTracker.markBoundsDirty(bounds);
        }
    }

    /**
     * Clear dirty regions after redraw
     */
    clearDirtyRegions() {
        this.dirtyTracker.clear();
    }

    /**
     * Invalidate all caches (call on major state changes)
     */
    invalidateCaches() {
        this.backgroundCache.invalidateAll();
    }

    /**
     * Get comprehensive performance statistics
     * @returns {Object}
     */
    getStats() {
        return {
            fps: this.currentFPS,
            averageFrameTime: this.averageFrameTime.toFixed(2) + 'ms',
            qualityLevel: this.qualityLevel,
            isLowPerformanceMode: this.isLowPerformanceMode,
            optimizations: this.optimizations,
            dirtyRegions: this.dirtyTracker.getStats(),
            backgroundCache: this.backgroundCache.getStats(),
            renderCoordinator: this.renderCoordinator.getStats(),
            memory: this.memoryManager.getStats()
        };
    }

    /**
     * Get performance summary for debugging
     * @returns {string}
     */
    getSummary() {
        const stats = this.getStats();
        return `FPS: ${stats.fps} | Quality: ${stats.qualityLevel} | Memory: ${stats.memory.memory?.usagePercent || 'N/A'}%`;
    }

    /**
     * Release all resources
     */
    dispose() {
        this.stopMonitoring();
        this.backgroundCache.invalidateAll();
        this.renderCoordinator.dispose();
        this.memoryManager.dispose();
    }
}

// Singleton instance
let performanceEngineInstance = null;

export function getPerformanceEngine() {
    if (!performanceEngineInstance) {
        performanceEngineInstance = new PerformanceEngine();
    }
    return performanceEngineInstance;
}

export default PerformanceEngine;
