import { useState, useCallback } from 'react';
import { UNDO_STACK_LIMIT } from '../utils/values.js';

export const useBasicUndoRedo = () => {
    const [undoStack, setUndoStack] = useState([]);
    const [redoStack, setRedoStack] = useState([]);

    const record = useCallback((prevState) => {
        setUndoStack(prev => [...prev.slice(-(UNDO_STACK_LIMIT - 1)), prevState]);
        setRedoStack([]);
    }, []);

    const undo = useCallback((currentState, onUndo) => {
        if (undoStack.length === 0) return;
        const prevState = undoStack[undoStack.length - 1];
        setRedoStack(prev => [...prev.slice(-(UNDO_STACK_LIMIT - 1)), currentState]);
        setUndoStack(prev => prev.slice(0, -1));
        if (onUndo) onUndo(prevState);
    }, [undoStack]);

    const redo = useCallback((currentState, onRedo) => {
        if (redoStack.length === 0) return;
        const nextState = redoStack[redoStack.length - 1];
        setUndoStack(prev => [...prev.slice(-(UNDO_STACK_LIMIT - 1)), currentState]);
        setRedoStack(prev => prev.slice(0, -1));
        if (onRedo) onRedo(nextState);
    }, [redoStack]);

    return {
        record,
        undo,
        redo,
        canUndo: undoStack.length > 0,
        canRedo: redoStack.length > 0
    };
};
