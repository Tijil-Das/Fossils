/**
 * Performance utilities for throttling and debouncing high-frequency events.
 * Used to optimize mouse/drag events that can fire 60+ times per second.
 */

/**
 * Throttle function execution using requestAnimationFrame.
 * Ensures the function runs at most once per animation frame (~16ms at 60fps).
 * Best for: mouse move, drag, scroll events where you want smooth visual updates.
 * 
 * @param {Function} fn - Function to throttle
 * @returns {Function} Throttled function
 */
export function throttleRAF(fn) {
    let rafId = null;
    let lastArgs = null;

    const throttled = (...args) => {
        lastArgs = args;

        if (rafId === null) {
            rafId = requestAnimationFrame(() => {
                rafId = null;
                fn(...lastArgs);
            });
        }
    };

    throttled.cancel = () => {
        if (rafId !== null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
    };

    return throttled;
}

/**
 * Throttle function execution to a fixed time interval.
 * Unlike RAF, this provides a guaranteed minimum interval.
 * Best for: operations that don't need visual smoothness but need rate limiting.
 * 
 * @param {Function} fn - Function to throttle
 * @param {number} ms - Minimum milliseconds between calls (default: 16ms = ~60fps)
 * @returns {Function} Throttled function
 */
export function throttle(fn, ms = 16) {
    let lastCall = 0;
    let timeoutId = null;
    let lastArgs = null;

    const throttled = (...args) => {
        const now = performance.now();
        lastArgs = args;

        if (now - lastCall >= ms) {
            lastCall = now;
            fn(...args);
        } else if (timeoutId === null) {
            // Schedule trailing call
            timeoutId = setTimeout(() => {
                lastCall = performance.now();
                timeoutId = null;
                fn(...lastArgs);
            }, ms - (now - lastCall));
        }
    };

    throttled.cancel = () => {
        if (timeoutId !== null) {
            clearTimeout(timeoutId);
            timeoutId = null;
        }
    };

    return throttled;
}

/**
 * Debounce function execution - waits until calls stop before executing.
 * Best for: search input, save operations, resize handlers.
 * 
 * @param {Function} fn - Function to debounce
 * @param {number} ms - Milliseconds to wait after last call (default: 100ms)
 * @returns {Function} Debounced function
 */
export function debounce(fn, ms = 100) {
    let timeoutId = null;

    const debounced = (...args) => {
        if (timeoutId !== null) {
            clearTimeout(timeoutId);
        }

        timeoutId = setTimeout(() => {
            timeoutId = null;
            fn(...args);
        }, ms);
    };

    debounced.cancel = () => {
        if (timeoutId !== null) {
            clearTimeout(timeoutId);
            timeoutId = null;
        }
    };

    debounced.flush = (...args) => {
        if (timeoutId !== null) {
            clearTimeout(timeoutId);
            timeoutId = null;
            fn(...args);
        }
    };

    return debounced;
}

/**
 * Creates a throttled callback that batches multiple calls into one RAF tick.
 * Useful for React components where you want to schedule a single update.
 * 
 * @param {Function} fn - Function to batch
 * @returns {Object} { schedule, cancel, flush }
 */
export function createRAFBatcher(fn) {
    let rafId = null;
    let pending = false;

    return {
        schedule: () => {
            if (pending) return;
            pending = true;

            rafId = requestAnimationFrame(() => {
                pending = false;
                fn();
            });
        },

        cancel: () => {
            if (rafId !== null) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
            pending = false;
        },

        flush: () => {
            if (pending) {
                if (rafId !== null) {
                    cancelAnimationFrame(rafId);
                    rafId = null;
                }
                pending = false;
                fn();
            }
        },

        isPending: () => pending
    };
}
