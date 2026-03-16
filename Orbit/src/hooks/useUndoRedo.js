import { useState, useCallback, useRef } from 'react';

// Configuration
const UNDO_STACK_LIMIT = 50;
const TYPING_MERGE_THRESHOLD = 800; // ms

/**
 * useUndoRedo Hook
 * Manages an operation-based history stack for NoteEditor.
 * 
 * Operations Structure:
 * {
 *   type: 'INSERT_TEXT' | 'DELETE_TEXT' | 'ADD_OBJECT' | 'REMOVE_OBJECT' | 'MODIFY_OBJECT' | 'GROUP' | 'UNGROUP',
 *   timestamp: number,
 *   data: any,      // Data needed to apply the operation (Redo)
 *   inverse: any    // Data needed to reverse the operation (Undo)
 * }
 */
export const useUndoRedo = () => {
    const undoStackRef = useRef([]);
    const redoStackRef = useRef([]);

    const [canUndo, setCanUndo] = useState(false);
    const [canRedo, setCanRedo] = useState(false);

    // Refs for merging logic
    const lastOpRef = useRef(null);

    const updateStatus = () => {
        setCanUndo(undoStackRef.current.length > 0);
        setCanRedo(redoStackRef.current.length > 0);
    };

    // Record a new operation
    const record = useCallback((op) => {
        const now = Date.now();
        const newOp = { ...op, timestamp: now };

        const prev = undoStackRef.current;
        let newStack = prev;
        let merged = false;

        // Check if we should merge with the last operation
        const lastOp = prev.length > 0 ? prev[prev.length - 1] : null;

        if (lastOp && lastOp.type === newOp.type) {
            // MERGE: INSERT_TEXT
            if (newOp.type === 'INSERT_TEXT' && (now - lastOp.timestamp < TYPING_MERGE_THRESHOLD)) {
                if (lastOp.data.pos + lastOp.data.text.length === newOp.data.pos) {
                    const mergedOp = {
                        ...lastOp,
                        timestamp: now,
                        data: { ...lastOp.data, text: lastOp.data.text + newOp.data.text },
                        inverse: { ...lastOp.inverse, length: lastOp.inverse.length + newOp.inverse.length }
                    };
                    newStack = [...prev.slice(0, -1), mergedOp];
                    merged = true;
                }
            }
            // MERGE: DELETE_TEXT (Backspace)
            else if (newOp.type === 'DELETE_TEXT' && (now - lastOp.timestamp < TYPING_MERGE_THRESHOLD)) {
                if (newOp.data.pos + newOp.data.length === lastOp.data.pos) {
                    const mergedOp = {
                        ...lastOp,
                        timestamp: now,
                        data: {
                            pos: newOp.data.pos,
                            length: lastOp.data.length + newOp.data.length
                        },
                        inverse: {
                            ...lastOp.inverse,
                            pos: newOp.data.pos,
                            text: newOp.inverse.text + lastOp.inverse.text
                        }
                    };
                    newStack = [...prev.slice(0, -1), mergedOp];
                    merged = true;
                }
            }
            // MERGE: MODIFY_OBJECT (Rotation, Resize, Move)
            else if (newOp.type === 'MODIFY_OBJECT' && (now - lastOp.timestamp < TYPING_MERGE_THRESHOLD)) {
                const lastId = lastOp.data.id || (lastOp.data.object ? lastOp.data.object.id : null);
                const newId = newOp.data.id || (newOp.data.object ? newOp.data.object.id : null);

                if (lastId && newId && lastId === newId) {
                    const mergedOp = {
                        ...lastOp,
                        timestamp: now,
                        data: newOp.data,
                        inverse: lastOp.inverse
                    };
                    newStack = [...prev.slice(0, -1), mergedOp];
                    merged = true;
                }
            }
        }

        if (!merged) {
            newStack = [...prev, newOp];
        }

        if (newStack.length > UNDO_STACK_LIMIT) {
            undoStackRef.current = newStack.slice(newStack.length - UNDO_STACK_LIMIT);
        } else {
            undoStackRef.current = newStack;
        }

        // Clear Redo on new action
        redoStackRef.current = [];
        lastOpRef.current = newOp;

        updateStatus();
    }, []);

    // Undo Action
    const undo = useCallback(() => {
        const undoStack = undoStackRef.current;
        if (undoStack.length === 0) return null;

        const opToUndo = undoStack[undoStack.length - 1];
        undoStackRef.current = undoStack.slice(0, -1);
        redoStackRef.current = [...redoStackRef.current, opToUndo];

        updateStatus();
        return opToUndo;
    }, []);

    // Redo Action
    const redo = useCallback(() => {
        const redoStack = redoStackRef.current;
        if (redoStack.length === 0) return null;

        const opToRedo = redoStack[redoStack.length - 1];
        redoStackRef.current = redoStack.slice(0, -1);
        undoStackRef.current = [...undoStackRef.current, opToRedo];

        updateStatus();
        return opToRedo;
    }, []);

    // Clear Redo (Exposed for Memory Management)
    const clearRedo = useCallback(() => {
        redoStackRef.current = [];
        updateStatus();
    }, []);

    return {
        record,
        undo,
        redo,
        clearRedo,
        canUndo,
        canRedo
    };
};
