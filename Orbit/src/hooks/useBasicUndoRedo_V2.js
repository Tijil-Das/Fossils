import { useState, useCallback, useRef } from 'react';
import { BASIC_UNDO_LIMIT, BASIC_UNDO_BATCH_THRESHOLD_MS } from '../utils/values.js';

/**
 * Enhanced Undo/Redo hook with batching and history limit.
 */
export const useBasicUndoRedo_V2 = (maxHistory = BASIC_UNDO_LIMIT, batchThreshold = BASIC_UNDO_BATCH_THRESHOLD_MS) => {
    const [undoStack, setUndoStack] = useState([]);
    const [redoStack, setRedoStack] = useState([]);
    const lastActionTime = useRef(0);
    const lastRecordedStateRef = useRef(null);

    const isEqual = (s1, s2) => {
        if (!s1 || !s2) return s1 === s2;
        return s1.typedText === s2.typedText &&
            s1.caretIndex === s2.caretIndex &&
            JSON.stringify(s1.objects) === JSON.stringify(s2.objects);
    };

    const record = useCallback((state, force = false) => {
        const now = Date.now();

        // Prevent recording if the state is identical to the last one
        if (isEqual(state, lastRecordedStateRef.current)) {
            lastActionTime.current = now; // Still update time to keep batching window for current unchanged state
            return;
        }

        // If force is true or enough time has passed since last action, create a new undo point
        if (force || (now - lastActionTime.current > batchThreshold)) {
            setUndoStack(prev => {
                const newStack = [...prev, state];
                if (newStack.length > maxHistory) {
                    return newStack.slice(newStack.length - maxHistory);
                }
                return newStack;
            });
            setRedoStack([]);
            lastRecordedStateRef.current = state;
        }

        // Always update the last action time to maintain the batching window
        lastActionTime.current = now;
    }, [maxHistory, batchThreshold]);

    const undo = useCallback((currentState, onUndo) => {
        if (undoStack.length === 0) return;

        const prevState = undoStack[undoStack.length - 1];
        const newUndoStack = undoStack.slice(0, -1);

        setRedoStack(prev => {
            const newStack = [...prev, currentState];
            if (newStack.length > maxHistory) {
                return newStack.slice(newStack.length - maxHistory);
            }
            return newStack;
        });

        setUndoStack(newUndoStack);
        lastActionTime.current = 0; // Reset timer so next action is always recorded
        lastRecordedStateRef.current = prevState; // Sync guard with the state we are moving to
        if (onUndo) onUndo(prevState);
    }, [undoStack, maxHistory]);

    const redo = useCallback((currentState, onRedo) => {
        if (redoStack.length === 0) return;

        const nextState = redoStack[redoStack.length - 1];
        const newRedoStack = redoStack.slice(0, -1);

        setUndoStack(prev => {
            const newStack = [...prev, currentState];
            if (newStack.length > maxHistory) {
                return newStack.slice(newStack.length - maxHistory);
            }
            return newStack;
        });

        setRedoStack(newRedoStack);
        lastActionTime.current = 0; // Reset timer
        lastRecordedStateRef.current = nextState; // Sync guard
        if (onRedo) onRedo(nextState);
    }, [redoStack, maxHistory]);

    return {
        record,
        undo,
        redo,
        canUndo: undoStack.length > 0,
        canRedo: redoStack.length > 0
    };
};
