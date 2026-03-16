/**
 * React Performance Utilities
 * 
 * Helper hooks and utilities for optimizing React performance in the Note Editor.
 * 
 * KEY OPTIMIZATIONS:
 * - Memoization helpers to prevent unnecessary re-renders
 * - State batching to group rapid updates
 * - Ref-based hot paths for bypassing React during critical operations
 * - Performance monitoring hooks
 */

import { useCallback, useMemo, useRef, useEffect, useState } from 'react';
/* global process */
import { throttleRAF } from '../utils/throttle';

/**
 * useMemoizedCallback - Create a stable callback reference with memoized dependencies
 * 
 * Example:
 * ```js
 * const handleDrag = useMemoizedCallback(
 *   (x, y) => {
 *     // Heavy computation
 *     updateObjects(expensiveCalculation(x, y));
 *   },
 *   [objects, settings] // Only recreate when these change
 * );
 * ```
 */
export const useMemoizedCallback = (callback, deps) => {
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return useCallback((...args) => callback(...args), deps);
};

/**
 * useBatchedState - Batch rapid state updates to a single render
 * 
 * Perfect for: Mouse movement, rapid typing, continuous drag operations
 * 
 * Example:
 * ```js
 * const [position, setPosition, flushPosition] = useBatchedState({ x: 0, y: 0 }, 16);
 * 
 * // During drag:
 * onMouseMove((e) => {
 *   setPosition({ x: e.clientX, y: e.clientY }); // Batched
 * });
 * 
 * // Force immediate update if needed:
 * flushPosition();
 * ```
 */
export const useBatchedState = (initialValue, batchDelayMs = 16) => {
    const [state, setState] = useState(initialValue);
    const pendingValueRef = useRef(null);
    const timeoutRef = useRef(null);
    const hasPendingRef = useRef(false);

    const flushPending = useCallback(() => {
        if (hasPendingRef.current && pendingValueRef.current !== null) {
            setState(pendingValueRef.current);
            pendingValueRef.current = null;
            hasPendingRef.current = false;
        }
    }, []);

    const setBatchedState = useCallback((newValue) => {
        const value = typeof newValue === 'function'
            ? newValue(pendingValueRef.current ?? state)
            : newValue;

        pendingValueRef.current = value;
        hasPendingRef.current = true;

        if (timeoutRef.current) {
            clearTimeout(timeoutRef.current);
        }

        timeoutRef.current = setTimeout(flushPending, batchDelayMs);
    }, [batchDelayMs, flushPending, state]);

    useEffect(() => {
        return () => {
            if (timeoutRef.current) {
                clearTimeout(timeoutRef.current);
            }
        };
    }, []);

    return [state, setBatchedState, flushPending];
};

/**
 * useRefState - Sync state accessible via ref (for hot paths)
 * 
 * Returns [state, setState, stateRef] where stateRef.current is always up-to-date
 * 
 * Use when you need immediate access to current value in callbacks without re-renders
 * 
 * Example:
 * ```js
 * const [objects, setObjects, objectsRef] = useRefState([]);
 * 
 * // In RAF callback (doesn't trigger re-render):
 * const current = objectsRef.current;
 * renderCanvas(current); // Use latest value without waiting for React
 * ```
 */
export const useRefState = (initialValue) => {
    const [state, setState] = useState(initialValue);
    const stateRef = useRef(state);

    useEffect(() => {
        stateRef.current = state;
    }, [state]);

    return [state, setState, stateRef];
};

/**
 * useThrottledCallback - Throttle callback to RAF (max 60fps)
 * 
 * Example:
 * ```js
 * const handleScroll = useThrottledCallback((e) => {
 *   updateViewport(e.scrollTop);
 * });
 * ```
 */
export const useThrottledCallback = (callback, deps) => {
    const throttledFn = useRef(null);

    useEffect(() => {
        throttledFn.current = throttleRAF(callback);

        return () => {
            if (throttledFn.current?.cancel) {
                throttledFn.current.cancel();
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);

    return useCallback((...args) => {
        if (throttledFn.current) {
            throttledFn.current(...args);
        }
    }, []);
};

/**
 * useMemoizedSelector - Memoize expensive calculations
 * 
 * Only recalculates when dependencies change
 * 
 * Example:
 * ```js
 * const visibleObjects = useMemoizedSelector(
 *   () => objects.filter(obj => isInViewport(obj, viewport)),
 *   [objects, viewport]
 * );
 * ```
 */
export const useMemoizedSelector = (selector, deps) => {
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return useMemo(() => selector(), deps);
};

/**
 * useRAFLoop - Request animation frame loop hook
 * 
 * Example:
 * ```js
 * useRAFLoop((deltaTime) => {
 *   // Update animations, smooth scrolling, etc.
 *   updateFrame(deltaTime);
 * }, [dependencies]);
 * ```
 */
export const useRAFLoop = (callback, deps) => {
    const callbackRef = useRef(callback);
    const rafIdRef = useRef(null);
    const lastTimeRef = useRef(0);

    useEffect(() => {
        callbackRef.current = callback;
    }, [callback]);

    useEffect(() => {
        lastTimeRef.current = performance.now();

        const loop = (currentTime) => {
            const deltaTime = currentTime - lastTimeRef.current;
            lastTimeRef.current = currentTime;

            if (callbackRef.current) {
                callbackRef.current(deltaTime);
            }

            rafIdRef.current = requestAnimationFrame(loop);
        };

        rafIdRef.current = requestAnimationFrame(loop);

        return () => {
            if (rafIdRef.current) {
                cancelAnimationFrame(rafIdRef.current);
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
};

/**
 * usePerformanceMonitor - Monitor component render performance
 * 
 * Logs slow renders in development mode
 * 
 * Example:
 * ```js
 * usePerformanceMonitor('NoteEditor', 16); // Warn if render > 16ms
 * ```
 */
export const usePerformanceMonitor = (componentName, threshold = 16) => {
    const renderStartRef = useRef(0);

    useEffect(() => {
        renderStartRef.current = performance.now();
    });

    useEffect(() => {
        const renderTime = performance.now() - renderStartRef.current;
        const isDev = typeof process !== 'undefined' && process.env?.NODE_ENV === 'development';

        if (renderTime > threshold && isDev) {
            console.warn(
                `[Performance] ${componentName} render took ${renderTime.toFixed(2)}ms (threshold: ${threshold}ms)`
            );
        }
    });
};

/**
 * useStableCallback - Create a stable callback that doesn't change on re-renders
 * but always calls the latest version
 * 
 * Perfect for event handlers passed to child components to prevent re-renders
 * 
 * Example:
 * ```js
 * const handleClick = useStableCallback((id) => {
 *   // Can use latest state/props without recreating callback
 *   deleteObject(id);
 * });
 * 
 * // Child won't re-render when parent state changes
 * <ChildComponent onClick={handleClick} />
 * ```
 */
export const useStableCallback = (callback) => {
    const callbackRef = useRef(callback);

    useEffect(() => {
        callbackRef.current = callback;
    }, [callback]);

    return useCallback((...args) => {
        return callbackRef.current?.(...args);
    }, []);
};

/**
 * useUpdateEffect - Like useEffect but skips first mount
 * 
 * Useful when you only want to react to updates, not initial render
 */
export const useUpdateEffect = (effect, deps) => {
    const isFirstMount = useRef(true);

    useEffect(() => {
        if (isFirstMount.current) {
            isFirstMount.current = false;
            return;
        }

        return effect();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, deps);
};

/**
 * useDebouncedValue - Debounce a value
 * 
 * Example:
 * ```js
 * const [searchTerm, setSearchTerm] = useState('');
 * const debouncedSearch = useDebouncedValue(searchTerm, 300);
 * 
 * // Only performs search 300ms after user stops typing
 * useEffect(() => {
 *   performSearch(debouncedSearch);
 * }, [debouncedSearch]);
 * ```
 */
export const useDebouncedValue = (value, delayMs) => {
    const [debouncedValue, setDebouncedValue] = useState(value);

    useEffect(() => {
        const timeoutId = setTimeout(() => {
            setDebouncedValue(value);
        }, delayMs);

        return () => clearTimeout(timeoutId);
    }, [value, delayMs]);

    return debouncedValue;
};

/**
 * useRenderCount - Track render count (debugging helper)
 * 
 * Example:
 * ```js
 * const renderCount = useRenderCount('MyComponent');
 * console.log(`MyComponent rendered ${renderCount} times`);
 * ```
 */
export const useRenderCount = (componentName) => {
    const renderCount = useRef(0);

    useEffect(() => {
        renderCount.current += 1;
        const isDev = typeof process !== 'undefined' && process.env?.NODE_ENV === 'development';

        if (isDev) {
            console.log(`[RenderCount] ${componentName}: ${renderCount.current}`);
        }
    });

    // eslint-disable-next-line
    return renderCount.current;
};

/**
 * Integration guidelines for NoteEditor.jsx:
 * 
 * 1. MOUSE EVENTS:
 *    const [mousePos, setMousePos, flushMousePos] = useBatchedState({ x: 0, y: 0 });
 *    onMouseMove((e) => setMousePos({ x: e.clientX, y: e.clientY }));
 * 
 * 2. CANVAS RENDERING:
 *    const [objects, setObjects, objectsRef] = useRefState([]);
 *    // In RAF callback: renderCanvas(objectsRef.current)
 * 
 * 3. EXPENSIVE CALCULATIONS:
 *    const visibleObjects = useMemoizedSelector(
 *      () => spatialIndex.queryViewport(viewport),
 *      [viewport, objects]
 *    );
 * 
 * 4. EVENT HANDLERS:
 *    const handleDrag = useStableCallback((id, x, y) => {
 *      // Latest state always accessible, callback never recreated
 *    });
 * 
 * 5. PERFORMANCE MONITORING:
 *    usePerformanceMonitor('NoteEditor', 16);
 */

export default {
    useMemoizedCallback,
    useBatchedState,
    useRefState,
    useThrottledCallback,
    useMemoizedSelector,
    useRAFLoop,
    usePerformanceMonitor,
    useStableCallback,
    useUpdateEffect,
    useDebouncedValue,
    useRenderCount
};
