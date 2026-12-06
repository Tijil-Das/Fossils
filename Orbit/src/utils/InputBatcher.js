/**
 * InputBatcher - RAF-based input event batching system
 * 
 * Batches rapid input events (keyboard, mouse) within a single animation frame
 * to reduce state update overhead and enable optimistic UI updates.
 * 
 * Features:
 * - Automatic batching within 16ms window (one frame)
 * - Separate queues for different event types
 * - Optimistic rendering support (preview before state update)
 * - Configurable flush strategies
 */

export class InputBatcher {
    constructor(options = {}) {
        // Event queues
        this.queues = {
            keyboard: [],
            mouse: [],
            touch: [],
            custom: [],
        };

        // Pending RAF
        this.pendingFlush = null;

        // Flush callbacks per event type
        this.flushCallbacks = {
            keyboard: null,
            mouse: null,
            touch: null,
            custom: null,
        };

        // Optimistic render callback (called immediately before batching)
        this.optimisticRenderCallback = null;

        // Debounce timers for state updates
        this.debounceTimers = new Map();

        // Config
        this.config = {
            maxQueueSize: options.maxQueueSize || 100,
            debounceDelay: options.debounceDelay || 150, // ms to wait before flushing state
        };

        // Stats
        this.stats = {
            totalEvents: 0,
            batchedEvents: 0,
            flushCount: 0,
            averageBatchSize: 0,
        };
    }

    /**
     * Queue a keyboard event for batching
     * @param {Object} event - Event data
     * @param {boolean} optimistic - If true, render immediately before batching
     */
    queueKeyboardEvent(event, optimistic = false) {
        if (optimistic && this.optimisticRenderCallback) {
            this.optimisticRenderCallback('keyboard', event);
        }

        this.queues.keyboard.push({
            ...event,
            timestamp: performance.now(),
        });

        this.stats.totalEvents++;

        // Enforce max queue size
        if (this.queues.keyboard.length > this.config.maxQueueSize) {
            this.queues.keyboard.shift();
        }

        this.scheduleFlush('keyboard');
    }

    /**
     * Queue a mouse event for batching
     * @param {Object} event - Event data
     * @param {boolean} optimistic - If true, render immediately
     */
    queueMouseEvent(event, optimistic = false) {
        if (optimistic && this.optimisticRenderCallback) {
            this.optimisticRenderCallback('mouse', event);
        }

        this.queues.mouse.push({
            ...event,
            timestamp: performance.now(),
        });

        this.stats.totalEvents++;

        if (this.queues.mouse.length > this.config.maxQueueSize) {
            this.queues.mouse.shift();
        }

        this.scheduleFlush('mouse');
    }

    /**
     * Queue a custom event for batching
     * @param {Object} event - Event data
     * @param {string} eventType - Custom event type identifier
     */
    queueCustomEvent(event, eventType = 'custom') {
        this.queues.custom.push({
            ...event,
            eventType,
            timestamp: performance.now(),
        });

        this.stats.totalEvents++;

        if (this.queues.custom.length > this.config.maxQueueSize) {
            this.queues.custom.shift();
        }

        this.scheduleFlush('custom');
    }

    /**
     * Schedule a flush for a specific queue
     * @private
     * @param {string} _queueName - Which queue to flush (unused, schedules all)
     */
    scheduleFlush(_queueName) {
        if (!this.pendingFlush) {
            this.pendingFlush = requestAnimationFrame(() => this.flushAll());
        }
    }

    /**
     * Flush all queues and execute callbacks
     * @private
     */
    flushAll() {
        this.pendingFlush = null;

        for (const [queueName, queue] of Object.entries(this.queues)) {
            if (queue.length > 0) {
                this.flushQueue(queueName);
            }
        }
    }

    /**
     * Flush a specific queue
     * @private
     * @param {string} queueName - Queue to flush
     */
    flushQueue(queueName) {
        const queue = this.queues[queueName];
        if (queue.length === 0) return;

        const callback = this.flushCallbacks[queueName];
        if (!callback) {
            // No callback registered, just clear queue
            queue.length = 0;
            return;
        }

        // Create batch
        const batch = [...queue];
        queue.length = 0; // Clear queue

        // Update stats
        this.stats.batchedEvents += batch.length;
        this.stats.flushCount++;
        this.stats.averageBatchSize = this.stats.batchedEvents / this.stats.flushCount;

        // Execute callback with batch
        try {
            callback(batch);
        } catch (error) {
            console.error(`[InputBatcher] Error flushing ${queueName} queue:`, error);
        }
    }

    /**
     * Set flush callback for a specific event type
     * @param {string} eventType - 'keyboard' | 'mouse' | 'touch' | 'custom'
     * @param {Function} callback - Function to call with batch (receives array of events)
     */
    setFlushCallback(eventType, callback) {
        if (eventType in this.flushCallbacks) {
            this.flushCallbacks[eventType] = callback;
        }
    }

    /**
     * Set optimistic render callback
     * @param {Function} callback - Function called immediately on event (receives eventType, event)
     */
    setOptimisticRenderCallback(callback) {
        this.optimisticRenderCallback = callback;
    }

    /**
     * Debounced state update wrapper
     * Useful for expensive state updates that should only happen after user stops typing
     * 
     * @param {string} key - Unique identifier for this debounced action
     * @param {Function} callback - Function to call after debounce period
     * @param {number} delay - Optional custom delay (ms), defaults to config.debounceDelay
     */
    debounce(key, callback, delay = null) {
        const debounceDelay = delay !== null ? delay : this.config.debounceDelay;

        // Clear existing timer
        if (this.debounceTimers.has(key)) {
            clearTimeout(this.debounceTimers.get(key));
        }

        // Set new timer
        const timer = setTimeout(() => {
            this.debounceTimers.delete(key);
            try {
                callback();
            } catch (error) {
                console.error(`[InputBatcher] Error in debounced callback '${key}':`, error);
            }
        }, debounceDelay);

        this.debounceTimers.set(key, timer);
    }

    /**
     * Force immediate flush of a specific queue
     * @param {string} queueName - Queue to flush
     */
    forceFlush(queueName) {
        if (queueName in this.queues) {
            this.flushQueue(queueName);
        }
    }

    /**
     * Force immediate flush of all queues
     */
    forceFlushAll() {
        if (this.pendingFlush) {
            cancelAnimationFrame(this.pendingFlush);
            this.pendingFlush = null;
        }

        for (const queueName of Object.keys(this.queues)) {
            this.flushQueue(queueName);
        }
    }

    /**
     * Cancel all pending debounced actions
     */
    cancelAllDebounced() {
        for (const timer of this.debounceTimers.values()) {
            clearTimeout(timer);
        }
        this.debounceTimers.clear();
    }

    /**
     * Cancel a specific debounced action
     * @param {string} key - Debounce key to cancel
     */
    cancelDebounced(key) {
        if (this.debounceTimers.has(key)) {
            clearTimeout(this.debounceTimers.get(key));
            this.debounceTimers.delete(key);
        }
    }

    /**
     * Get batching statistics
     * @returns {Object} Stats
     */
    getStats() {
        return {
            ...this.stats,
            queueSizes: {
                keyboard: this.queues.keyboard.length,
                mouse: this.queues.mouse.length,
                touch: this.queues.touch.length,
                custom: this.queues.custom.length,
            },
            pendingDebounced: this.debounceTimers.size,
        };
    }

    /**
     * Reset statistics
     */
    resetStats() {
        this.stats = {
            totalEvents: 0,
            batchedEvents: 0,
            flushCount: 0,
            averageBatchSize: 0,
        };
    }

    /**
     * Cleanup and cancel all pending operations
     */
    dispose() {
        if (this.pendingFlush) {
            cancelAnimationFrame(this.pendingFlush);
            this.pendingFlush = null;
        }

        this.cancelAllDebounced();

        // Clear queues
        for (const queue of Object.values(this.queues)) {
            queue.length = 0;
        }
    }
}

export default InputBatcher;
