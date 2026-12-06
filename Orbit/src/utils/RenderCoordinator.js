/**
 * RenderCoordinator - Central rendering scheduler with multi-layer canvas management
 * 
 * Coordinates rendering across multiple canvas layers to minimize expensive full redraws.
 * Implements frame budgeting to ensure smooth 60fps even with heavy content.
 * 
 * Features:
 * - Multi-layer canvas architecture (background, content, UI)
 * - Frame budget enforcement (target <16ms per frame)
 * - Priority-based render queue
 * - Automatic dirty region tracking integration
 * - Viewport-based culling
 */

import DirtyRegionTracker from './DirtyRegionTracker.js';

export class RenderCoordinator {
    constructor(options = {}) {
        // Layer configuration
        this.layers = {
            background: null,  // Static backgrounds (patterns, gradients)
            content: null,     // Note objects (text, shapes, images)
            ui: null,          // Active UI (selection, drawing preview)
        };

        // Canvas contexts
        this.contexts = {
            background: null,
            content: null,
            ui: null,
        };

        // Dirty tracking per layer
        this.dirtyTrackers = {
            background: new DirtyRegionTracker(20, 5),
            content: new DirtyRegionTracker(20, 10),
            ui: new DirtyRegionTracker(20, 15),
        };

        // Frame budget (milliseconds per frame for 60fps)
        this.targetFrameTime = options.targetFrameTime || 16;
        this.frameStartTime = 0;

        // Render queue with priorities
        this.renderQueue = [];
        this.isRendering = false;
        this.pendingAnimationFrame = null;

        // Viewport tracking
        this.viewport = {
            x: 0,
            y: 0,
            width: 0,
            height: 0,
            zoom: 1.0,
        };

        // Performance stats
        this.stats = {
            framesRendered: 0,
            averageFrameTime: 0,
            droppedFrames: 0,
            layerRenderCounts: { background: 0, content: 0, ui: 0 },
        };
    }

    /**
     * Initialize canvases and contexts
     * @param {Object} canvases - { background, content, ui } canvas elements
     */
    initializeLayers(canvases) {
        for (const [layerName, canvas] of Object.entries(canvases)) {
            if (canvas && layerName in this.layers) {
                this.layers[layerName] = canvas;
                this.contexts[layerName] = canvas.getContext('2d', {
                    alpha: layerName !== 'background',
                    desynchronized: true, // Performance hint
                });
            }
        }
    }

    /**
     * Update viewport information for culling
     * @param {Object} viewport - { x, y, width, height, zoom }
     */
    updateViewport(viewport) {
        this.viewport = { ...viewport };

        // Mark all layers for redraw on viewport change
        this.markLayerDirty('background');
        this.markLayerDirty('content');
        this.markLayerDirty('ui');
    }

    /**
     * Mark a specific layer as needing redraw
     * @param {string} layerName - 'background' | 'content' | 'ui'
     * @param {Object} bounds - Optional specific region { x, y, width, height }
     */
    markLayerDirty(layerName, bounds = null) {
        const tracker = this.dirtyTrackers[layerName];
        if (!tracker) return;

        if (bounds) {
            tracker.markBoundsDirty(bounds);
        } else {
            tracker.requestFullRedraw();
        }

        // Queue render if not already queued
        this.scheduleRender(layerName);
    }

    /**
     * Schedule a render for a specific layer
     * @param {string} layerName - Layer to render
     * @param {number} priority - Higher = rendered first (default: layer-specific)
     */
    scheduleRender(layerName, priority = null) {
        // Default priorities: UI (highest), Content (medium), Background (lowest)
        const defaultPriorities = { ui: 3, content: 2, background: 1 };
        const renderPriority = priority !== null ? priority : defaultPriorities[layerName] || 0;

        // Check if already queued
        const existingIndex = this.renderQueue.findIndex(item => item.layer === layerName);
        if (existingIndex >= 0) {
            // Update priority if higher
            if (renderPriority > this.renderQueue[existingIndex].priority) {
                this.renderQueue[existingIndex].priority = renderPriority;
            }
        } else {
            // Add to queue
            this.renderQueue.push({
                layer: layerName,
                priority: renderPriority,
                timestamp: performance.now(),
            });
        }

        // Sort by priority (higher first)
        this.renderQueue.sort((a, b) => b.priority - a.priority);

        // Trigger render loop if not already running
        if (!this.isRendering && !this.pendingAnimationFrame) {
            this.pendingAnimationFrame = requestAnimationFrame(() => this.processRenderQueue());
        }
    }

    /**
     * Process the render queue within frame budget
     * @private
     */
    processRenderQueue() {
        this.pendingAnimationFrame = null;
        this.isRendering = true;
        this.frameStartTime = performance.now();

        while (this.renderQueue.length > 0) {
            const elapsed = performance.now() - this.frameStartTime;

            // Check frame budget - leave 2ms buffer for compositing
            if (elapsed > (this.targetFrameTime - 2)) {
                this.stats.droppedFrames++;
                break; // Defer remaining to next frame
            }

            const renderItem = this.renderQueue.shift();
            const layerName = renderItem.layer;
            const tracker = this.dirtyTrackers[layerName];

            // Skip if nothing to render
            if (!tracker || !tracker.hasDirtyRegions()) {
                continue;
            }

            // Execute render callback (will be set by integrator)
            if (this.renderCallbacks && this.renderCallbacks[layerName]) {
                const canvas = this.layers[layerName];
                const ctx = this.contexts[layerName];

                if (canvas && ctx) {
                    const renderStart = performance.now();

                    // Clear layer if full redraw needed
                    if (tracker.needsFullRedraw()) {
                        ctx.clearRect(0, 0, canvas.width, canvas.height);
                    }

                    // Execute render
                    this.renderCallbacks[layerName](ctx, tracker, this.viewport);

                    // Clear dirty regions
                    tracker.clear();

                    // Update stats
                    this.stats.layerRenderCounts[layerName]++;

                    const renderTime = performance.now() - renderStart;
                    this.updateFrameTimeStats(renderTime);
                }
            }
        }

        this.isRendering = false;
        this.stats.framesRendered++;

        // If queue still has items, schedule next frame
        if (this.renderQueue.length > 0) {
            this.pendingAnimationFrame = requestAnimationFrame(() => this.processRenderQueue());
        }
    }

    /**
     * Set render callbacks for each layer
     * @param {Object} callbacks - { background, content, ui } functions
     * Each callback receives (ctx, dirtyTracker, viewport)
     */
    setRenderCallbacks(callbacks) {
        this.renderCallbacks = callbacks;
    }

    /**
     * Force immediate render of a specific layer (bypasses queue)
     * @param {string} layerName - Layer to render immediately
     */
    forceRenderLayer(layerName) {
        const canvas = this.layers[layerName];
        const ctx = this.contexts[layerName];
        const tracker = this.dirtyTrackers[layerName];

        if (!canvas || !ctx || !tracker) return;

        if (this.renderCallbacks && this.renderCallbacks[layerName]) {
            // Clear if full redraw
            if (tracker.needsFullRedraw()) {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
            }

            // Render
            this.renderCallbacks[layerName](ctx, tracker, this.viewport);
            tracker.clear();
            this.stats.layerRenderCounts[layerName]++;
        }
    }

    /**
     * Force render all layers immediately (for critical updates)
     */
    forceRenderAll() {
        for (const layerName of Object.keys(this.layers)) {
            this.forceRenderLayer(layerName);
        }
    }

    /**
     * Update frame time statistics
     * @private
     */
    updateFrameTimeStats(frameTime) {
        const alpha = 0.1; // Smoothing factor
        this.stats.averageFrameTime =
            this.stats.averageFrameTime * (1 - alpha) + frameTime * alpha;
    }

    /**
     * Get rendering statistics
     * @returns {Object} Stats
     */
    getStats() {
        return {
            ...this.stats,
            queueSize: this.renderQueue.length,
            targetFPS: Math.round(1000 / this.targetFrameTime),
            actualFPS: this.stats.averageFrameTime > 0
                ? Math.round(1000 / this.stats.averageFrameTime)
                : 0,
            dirtyTracking: {
                background: this.dirtyTrackers.background.getStats(),
                content: this.dirtyTrackers.content.getStats(),
                ui: this.dirtyTrackers.ui.getStats(),
            },
        };
    }

    /**
     * Reset statistics
     */
    resetStats() {
        this.stats = {
            framesRendered: 0,
            averageFrameTime: 0,
            droppedFrames: 0,
            layerRenderCounts: { background: 0, content: 0, ui: 0 },
        };
    }

    /**
     * Cleanup and cancel pending renders
     */
    dispose() {
        if (this.pendingAnimationFrame) {
            cancelAnimationFrame(this.pendingAnimationFrame);
            this.pendingAnimationFrame = null;
        }
        this.renderQueue = [];
        this.isRendering = false;
    }
}

export default RenderCoordinator;
