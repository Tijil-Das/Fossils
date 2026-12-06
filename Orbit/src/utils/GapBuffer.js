/**
 * GapBuffer for O(1) text insertions and deletions at the cursor.
 * 
 * Replaces O(N) string concatenations during typing.
 * Maintains text as two strings with a gap in between.
 * Moving the cursor (gap) is O(N), but inserting/deleting at the cursor is O(1).
 * Since typing is sequential at the cursor, this is highly optimal for text editors.
 */
export class GapBuffer {
    constructor(initialText = '') {
        this.buffer = initialText;
        this.gapStart = initialText.length;
        this.gapEnd = initialText.length;
        // The "gap" is virtual in this JS implementation to avoid huge array allocations.
        // We just store the text as 'left' and 'right' slices when the gap is open.
        this.left = initialText;
        this.right = '';
    }

    get length() {
        return this.left.length + this.right.length;
    }

    get text() {
        return this.left + this.right;
    }

    moveCursor(pos) {
        if (pos < 0) pos = 0;
        if (pos > this.length) pos = this.length;

        if (pos === this.left.length) return; // Cursor already here

        const fullText = this.text;
        this.left = fullText.slice(0, pos);
        this.right = fullText.slice(pos);
    }

    insert(pos, text) {
        this.moveCursor(pos);
        this.left += text;
    }

    delete(pos, length) {
        this.moveCursor(pos);
        // Delete 'length' characters to the right of the cursor
        this.right = this.right.slice(length);
    }

    // Helper for backspace: delete to the left of the cursor
    backspace(pos, length) {
        this.moveCursor(pos);
        if (length > this.left.length) length = this.left.length;
        this.left = this.left.slice(0, this.left.length - length);
        return this.left.length; // Return new cursor position
    }
}
