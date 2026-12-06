
// Recursive Hit Test helper for Audio
// Returns { audio: AudioObject, localPoint: {x, y} }
const findTargetAudio = (obj, pointX, pointY) => {
    // 1. Un-rotate point around this object's center
    // Note: For groups, children are stored in the un-rotated space relative to the group's origin?
    // Wait, if obj is absolute, its children are relative to (0,0) but visually transformed by group rotation.
    // My previous validation confirmed 'effectiveX/Y' (unrotated around group center) works for children.

    const bounds = getObjectBounds(obj);
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;

    let localX = pointX;
    let localY = pointY;

    if (obj.rotation) {
        const rad = -obj.rotation * Math.PI / 180;
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const dx = pointX - cx;
        const dy = pointY - cy;
        localX = cx + (dx * cos - dy * sin);
        localY = cy + (dx * sin + dy * cos);
    }

    // 2. If Group, recurse children
    if (obj.type === 'group' && obj.children) {
        // Iterate backwards (visual order)
        for (let i = obj.children.length - 1; i >= 0; i--) {
            const child = obj.children[i];
            // Pass the transformed 'localX/Y' to children
            const result = findTargetAudio(child, localX, localY);
            if (result) return result;
        }
    }
    // 3. If Audio, check exact bounds with local point
    else if (obj.type === 'audio') {
        const currentWidth = Number(obj.width) || 220;
        const currentHeight = Number(obj.height) || 50;
        // 'bounds' might be calculated differently, prefer trusted values
        // Actually, if we are at a leaf audio, 'localX/Y' is now fully un-rotated into this audio's local space.
        // So we can check simple AABB.
        if (localX >= obj.x && localX <= obj.x + currentWidth &&
            localY >= obj.y && localY <= obj.y + currentHeight) {
            return { audio: obj, localPoint: { x: localX, y: localY } };
        }
    }

    return null;
};
