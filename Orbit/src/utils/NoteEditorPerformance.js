/**
 * NoteEditorPerformance - Performance enhancement helpers for NoteEditor
 * 
 * This module provides integration helpers for the new performance optimizations
 * without requiring massive changes to the existing NoteEditor codebase.
 * 
 * USAGE: Import individual helpers and integrate incrementally.
 */

import { invalidateObjectBounds, invalidateBoundsForObjects, getObjectBounds } from './geometry.js';

/**
 * Create a wrapper for object mutations that automatically invalidates bounds cache
 * 
 * @param {Function} setObjectsFn - The setState function for objects
 * @returns {Function} Wrapped setState that invalidates bounds
 */
export const createBoundsAwareObjectSetter = (setObjectsFn) => {
    return (updaterOrValue) => {
        setObjectsFn((prevObjects) => {
            // Call the updater function to get new objects
            const newObjects = typeof updaterOrValue === 'function'
                ? updaterOrValue(prevObjects)
                : updaterOrValue;

            // Invalidate bounds for all changed objects
            if (Array.isArray(newObjects)) {
                invalidateBoundsForObjects(newObjects);
            }

            return newObjects;
        });
    };
};

/**
 * Invalidate bounds for a single object (convenience wrapper)
 * Use after modifying object properties (x, y, width, height, rotation, size)
 */
export const invalidateSingleObjectBounds = (obj) => {
    if (obj) {
        invalidateObjectBounds(obj);
    }
};

/**
 * Invalidate bounds for multiple objects (convenience wrapper)
 * Use after drag operations, bulk updates, etc.
 */
export const invalidateMultipleObjectBounds = (objects) => {
    if (Array.isArray(objects)) {
        invalidateBoundsForObjects(objects);
    }
};

/**
 * Helper to wrap object mutation operations
 * 
 * Example usage in NoteEditor:
 * ```js
 * import { withBoundsInvalidation } from '../utils/NoteEditorPerformance';
 * 
 * // After dragging an object
 * const updatedObj = { ...selectedObject, x: newX, y: newY };
 * setSelectedObject(withBoundsInvalidation(updatedObj));
 * ```
 */
export const withBoundsInvalidation = (obj) => {
    invalidateObjectBounds(obj);
    return obj;
};

/**
 * Helper to wrap array of object mutations
 */
export const withBoundsInvalidationForArray = (objects) => {
    invalidateBoundsForObjects(objects);
    return objects;
};

/**
 * Create a spatial index update helper
 * Wraps spatial index operations with proper cleanup
 * 
 * @param {SpatialIndex} spatialIndex - The spatial index instance
 * @returns {Object} Helper methods
 */
export const createSpatialIndexHelper = (spatialIndex) => {
    return {
        /**
         * Update index when objects change
         * @param {Array} objects - All objects
         * @param {Function} getBounds - Function to get bounds from object
         */
        rebuildIndex: (objects, getBounds) => {
            spatialIndex.rebuild(objects, getBounds);
        },

        /**
         * Query viewport with zoom parameter
         * @param {Object} viewport - {x, y, width, height}
         * @param {number} zoom - Zoom level
         */
        queryViewport: (viewport, zoom = 1.0) => {
            return spatialIndex.queryViewport(viewport, zoom);
        },

        /**
         * Get index statistics for debugging
         */
        getStats: () => {
            return spatialIndex.getStats();
        },

        /**
         * Suspend updates during bulk operations
         */
        suspendUpdates: () => {
            spatialIndex.suspendUpdates();
        },

        /**
         * Resume updates after bulk operations
         */
        resumeUpdates: () => {
            spatialIndex.resumeUpdates();
        }
    };
};

/**
 * Integration guide comments for NoteEditor.jsx:
 * 
 * 1. BOUNDS INVALIDATION:
 *    Add after any object mutation:
 *    ```js
 *    import { invalidateBoundsForObjects } from '../utils/NoteEditorPerformance';
 *    
 *    // After setObjects()
 *    setObjects(newObjects);
 *    invalidateBoundsForObjects(newObjects);
 *    ```
 * 
 * 2. SPATIAL INDEX ZOOM:
 *    Update queryViewport calls:
 *    ```js
 *    // Before: spatialIndex.queryViewport(viewport)
 *    // After:  spatialIndex.queryViewport(viewport, zoomLevel)
 *    ```
 * 
 * 3. OBJECT CACHE:
 *    Update invalidation calls:
 *    ```js
 *    // After object move/resize:
 *    objectCache.invalidate(objectBounds);
 *    ```
 */

/**
 * Integrated helper to update an object's performance-related state
 * (Bounds, Spatial Index, and Cache Invalidation)
 * 
 * @param {Object|Array} objects - The object(s) that changed
 * @param {SpatialIndex} spatialIndex - The spatial index instance
 * @param {ObjectCache} objectCache - The object cache instance
 */
export const updateObjectPerformance = (objects, spatialIndex, objectCache) => {
    if (!objects) return;
    const objs = Array.isArray(objects) ? objects : [objects];

    for (const obj of objs) {
        if (!obj) continue;

        // 1. Invalidate bounds cache
        invalidateObjectBounds(obj);

        const bounds = getObjectBounds(obj);
        if (!bounds) continue;

        // 2. Update Spatial Index
        if (spatialIndex) {
            spatialIndex.update(obj.id, bounds, obj);
        }

        // 3. Invalidate Render Cache
        if (objectCache && typeof objectCache.invalidate === 'function') {
            objectCache.invalidate(bounds);
        }
    }
};

/**
 * Integrated helper to remove an object from performance systems
 * 
 * @param {string|Object} idOrObj - The object or object ID to remove
 * @param {SpatialIndex} spatialIndex - The spatial index instance
 * @param {ObjectCache} objectCache - The object cache instance
 */
export const removeObjectPerformance = (idOrObj, spatialIndex, objectCache) => {
    const id = typeof idOrObj === 'string' ? idOrObj : idOrObj?.id;
    if (!id) return;

    // 1. Invalidate Render Cache (if we have bounds)
    if (objectCache && typeof objectCache.invalidate === 'function' && spatialIndex) {
        const bounds = spatialIndex.getBounds(id);
        if (bounds) {
            objectCache.invalidate(bounds);
        }
    }

    // 2. Remove from Spatial Index
    if (spatialIndex) {
        spatialIndex.remove(id);
    }

    // 3. Clear bounds cache
    if (typeof idOrObj !== 'string') {
        invalidateObjectBounds(idOrObj);
    }
};

export { invalidateBoundsForObjects };

export default {
    createBoundsAwareObjectSetter,
    invalidateSingleObjectBounds,
    invalidateMultipleObjectBounds,
    invalidateBoundsForObjects,
    withBoundsInvalidation,
    withBoundsInvalidationForArray,
    createSpatialIndexHelper,
    updateObjectPerformance,
    removeObjectPerformance
};
