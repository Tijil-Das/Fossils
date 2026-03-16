/**
 * Geometry Utility Functions
 * 
 * PERFORMANCE OPTIMIZATIONS:
 * - Bounds caching with version tracking
 * - Fast path for non-rotated objects
 * - Reduced trig calculations
 */

/**
 * Invalidate cached bounds for an object
 * Call this whenever object position, size, or rotation changes
 * @param {Object} obj - Object to invalidate
 */
export const invalidateObjectBounds = (obj) => {
    if (obj) {
        delete obj._bounds;
        delete obj._boundsVersion;
    }
};

/**
 * Calculate Axis-Aligned Bounding Box (AABB) for an object
 * Handles rotation and stroke width to ensure safe culling
 * 
 * PERFORMANCE: Results are cached on the object. Call invalidateObjectBounds() after mutation.
 * 
 * @param {Object} obj 
 * @param {boolean} forceRecalculate - Skip cache and recalculate (default: false)
 * @returns {Object} {x, y, width, height}
 */
export const getObjectBounds = (obj, forceRecalculate = false) => {
    // Use cached bounds if available and not forced to recalculate
    if (!forceRecalculate && obj._bounds && obj._boundsVersion === getBoundsVersion(obj)) {
        return { ...obj._bounds }; // Return copy to prevent external mutation
    }

    let { x, y, width, height, rotation, size } = obj;

    // Defaults
    x = x || 0;
    y = y || 0;
    width = width || 0;
    height = height || 0;

    // FAST PATH: Non-rotated objects (most common case - skips trig calculations)
    if (!rotation || rotation === 0) {
        // Stroke padding only
        if (size) {
            const padding = size / 2 + 2; // +2 for safety
            const bounds = {
                x: x - padding,
                y: y - padding,
                width: width + size + 4,
                height: height + size + 4
            };

            // Cache the result
            obj._bounds = bounds;
            obj._boundsVersion = getBoundsVersion(obj);

            return { ...bounds };
        }

        const bounds = { x, y, width, height };

        // Cache the result
        obj._bounds = bounds;
        obj._boundsVersion = getBoundsVersion(obj);

        return { ...bounds };
    }

    // ROTATED OBJECTS: Calculate expanded bounding box
    const rad = (rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    // Rotation around center
    const cx = x + width / 2;
    const cy = y + height / 2;

    const newWidth = Math.abs(width * cos) + Math.abs(height * sin);
    const newHeight = Math.abs(width * sin) + Math.abs(height * cos);

    x = cx - newWidth / 2;
    y = cy - newHeight / 2;
    width = newWidth;
    height = newHeight;

    // Stroke padding
    if (size) {
        const padding = size / 2 + 2; // +2 for safety
        x -= padding;
        y -= padding;
        width += size + 4;
        height += size + 4;
    }

    const bounds = { x, y, width, height };

    // Cache the result
    obj._bounds = bounds;
    obj._boundsVersion = getBoundsVersion(obj);

    return { ...bounds };
};

/**
 * Generate a version identifier for an object's geometric properties
 * Used to detect when cached bounds are stale
 * @private
 */
const getBoundsVersion = (obj) => {
    // Create a version string from geometric properties
    // If any of these change, the bounds version changes
    return `${obj.x || 0},${obj.y || 0},${obj.width || 0},${obj.height || 0},${obj.rotation || 0},${obj.size || 0}`;
};

/**
 * Batch invalidate bounds for multiple objects
 * More efficient than calling invalidateObjectBounds() individually
 * @param {Array<Object>} objects - Objects to invalidate
 */
export const invalidateBoundsForObjects = (objects) => {
    if (!Array.isArray(objects)) return;

    for (let i = 0; i < objects.length; i++) {
        const obj = objects[i];
        if (obj) {
            delete obj._bounds;
            delete obj._boundsVersion;
        }
    }
};
