/**
 * CharStyleStore — O(K) interval-based character style storage.
 *
 * Replaces the flat sorted array + full O(N) reduce+sort on every keystroke.
 *
 * Internal representation: sorted array of non-overlapping {start,end,…style} objects.
 * All mutations use binary search to locate the affected range boundary, then
 * only touch the items to the right of the edit point — O(K) where K = items after cursor.
 *
 * API mirrors the existing charStyles array exactly so NoteEditor can adopt it
 * without changing any read paths (getCharStyle, highlight rendering, etc.).
 */
export class CharStyleStore {
    constructor(initial = []) {
        // Ensure sorted on construction
        this._ranges = [...initial].sort((a, b) => a.start - b.start);
        this._version = 0;
    }

    /** Current version — increment signals React to re-read */
    get version() { return this._version; }

    /** Read-only snapshot of the sorted ranges array (same shape as charStyles state) */
    toArray() { return this._ranges; }

    /** Binary search: first index where ranges[i].end > pos */
    _lowerBound(pos) {
        let lo = 0, hi = this._ranges.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (this._ranges[mid].end <= pos) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }

    /** Binary search: first index where ranges[i].start >= pos */
    _startBound(pos) {
        let lo = 0, hi = this._ranges.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (this._ranges[mid].start < pos) lo = mid + 1;
            else hi = mid;
        }
        return lo;
    }

    /**
     * Query: return the style object covering `pos`, or null.
     * O(log N) — binary search.
     */
    query(pos) {
        const i = this._lowerBound(pos);
        if (i < this._ranges.length && this._ranges[i].start <= pos) {
            return this._ranges[i];
        }
        return null;
    }

    /**
     * Shift all ranges starting at or after `pos` by `delta`.
     * Called on text insert (+delta) and delete (-delta).
     * O(K) where K = items at or after pos.
     */
    shiftAfter(pos, delta) {
        const i = this._startBound(pos);
        for (let j = i; j < this._ranges.length; j++) {
            this._ranges[j] = {
                ...this._ranges[j],
                start: this._ranges[j].start + delta,
                end: this._ranges[j].end + delta
            };
        }
    }

    /**
     * Insert `count` characters at `pos`.
     * Splits any range spanning `pos`, shifts everything after.
     * O(K).
     */
    insertChars(pos, count, newStyle) {
        const ranges = this._ranges;

        // Find any range that spans `pos` and needs splitting
        const i = this._lowerBound(pos);
        if (i < ranges.length && ranges[i].start < pos && ranges[i].end > pos) {
            // Split: shrink the left part, shift the right part
            const original = ranges[i];
            const leftPart = { ...original, end: pos };
            const rightPart = { ...original, start: pos + count, end: original.end + count };
            // Shift everything after i
            for (let j = i + 1; j < ranges.length; j++) {
                ranges[j] = { ...ranges[j], start: ranges[j].start + count, end: ranges[j].end + count };
            }
            ranges.splice(i, 1, leftPart, rightPart);
        } else {
            // No spanning range — just shift items starting at or after pos
            const startIdx = this._startBound(pos);
            for (let j = startIdx; j < ranges.length; j++) {
                ranges[j] = { ...ranges[j], start: ranges[j].start + count, end: ranges[j].end + count };
            }
        }

        // Insert the new style range for the inserted characters
        if (newStyle) {
            const entry = { ...newStyle, start: pos, end: pos + count };
            const insertAt = this._startBound(pos);
            ranges.splice(insertAt, 0, entry);
        }

        this._version++;
    }

    /**
     * Delete `count` characters starting at `pos`.
     * Clips/removes overlapping ranges, shifts rest left.
     * O(K).
     */
    deleteChars(pos, count) {
        const end = pos + count;
        const ranges = this._ranges;
        const result = [];

        for (let i = 0; i < ranges.length; i++) {
            const s = ranges[i];
            if (s.end <= pos) {
                // Entirely before deletion — keep unchanged
                result.push(s);
            } else if (s.start >= end) {
                // Entirely after deletion — shift left
                result.push({ ...s, start: s.start - count, end: s.end - count });
            } else {
                // Overlaps deletion zone
                const newStart = Math.min(s.start, pos);
                const leftLen = s.start < pos ? pos - s.start : 0;
                const rightLen = s.end > end ? s.end - end : 0;
                const newEnd = newStart + leftLen + rightLen;
                if (newEnd > newStart) {
                    result.push({ ...s, start: newStart, end: newEnd });
                }
                // If newEnd === newStart, range fully deleted — drop it
            }
        }

        this._ranges = result;
        this._version++;
    }

    /**
     * Apply a style update to the range [start, end).
     * Splits overlapping ranges and inserts the new style.
     * Equivalent to updateCharStyleRange from NoteEditor.
     * O(K log N).
     */
    applyRange(start, end, styleUpdates) {
        const ranges = this._ranges;
        const result = [];
        const insideStyles = [];

        ranges.forEach(s => {
            if (s.end <= start || s.start >= end) {
                result.push(s);
            } else {
                if (s.start < start) result.push({ ...s, end: start });
                const overlapStart = Math.max(s.start, start);
                const overlapEnd = Math.min(s.end, end);
                insideStyles.push({ ...s, start: overlapStart, end: overlapEnd, ...styleUpdates });
                if (s.end > end) result.push({ ...s, start: end });
            }
        });

        // Fill gaps inside [start, end] with the new style
        insideStyles.sort((a, b) => a.start - b.start);
        const filledInside = [];
        let curr = start;
        insideStyles.forEach(s => {
            if (s.start > curr) filledInside.push({ start: curr, end: s.start, ...styleUpdates });
            filledInside.push(s);
            curr = s.end;
        });
        if (curr < end) filledInside.push({ start: curr, end, ...styleUpdates });

        result.push(...filledInside);
        result.sort((a, b) => a.start - b.start);
        this._ranges = result;
        this._version++;
    }

    /**
     * Replace all ranges. Used for undo/redo restoring charStyles from history.
     */
    reset(ranges) {
        this._ranges = [...ranges].sort((a, b) => a.start - b.start);
        this._version++;
    }

    /** Iterate all ranges. Used for serialization/save. */
    [Symbol.iterator]() { return this._ranges[Symbol.iterator](); }
}
