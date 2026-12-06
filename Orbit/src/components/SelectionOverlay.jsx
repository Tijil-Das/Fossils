
import React, { useState, useEffect, useCallback, useRef } from 'react';

/**
 * SelectionOverlay
 *
 * A transparent overlay that allows drawing a selection rectangle.
 * It calculates which elements (with class `selectableItemClass`) fall within the rectangle.
 *
 * @param {Object} props
 * @param {React.RefObject} props.containerRef - Ref to the scrollable container.
 * @param {string} props.selectableItemClass - CSS class name to identify selectable items.
 * @param {Function} props.onSelectionChange - Called with array of selected IDs while dragging.
 * @param {Function} props.onSelectionEnd - Called when drag ends (mouse up).
 * @param {boolean} props.enabled - Whether selection is enabled.
 * @param {number} props.scrollSpeed - Speed of auto-scroll when dragging near edges.
 */
const SelectionOverlay = ({
    containerRef,
    selectableItemClass = 'selectable-item',
    onSelectionChange,
    onSelectionEnd,
    enabled = true,
    scrollSpeed = 10
}) => {
    const [isDragging, setIsDragging] = useState(false);
    const [startPoint, setStartPoint] = useState(null); // { x, y } relative to viewport
    const [selectionRect, setSelectionRect] = useState(null); // { left, top, width, height } relative to container

    const autoScrollRef = useRef(null);

    // Helper: Calculate intersection
    const calculateSelection = useCallback((rect) => {
        if (!rect || !containerRef.current) return;

        const container = containerRef.current;
        const containerRect = container.getBoundingClientRect();

        // Convert selection rect to viewport coordinates for comparison with elements
        const selectRectViewport = {
            left: containerRect.left + rect.left,
            top: containerRect.top + rect.top,
            right: containerRect.left + rect.left + rect.width,
            bottom: containerRect.top + rect.top + rect.height
        };

        const elements = container.getElementsByClassName(selectableItemClass);
        const selectedIds = [];

        for (let i = 0; i < elements.length; i++) {
            const el = elements[i];
            const elRect = el.getBoundingClientRect();

            // Check intersection
            const isIntersecting = !(
                elRect.right < selectRectViewport.left ||
                elRect.left > selectRectViewport.right ||
                elRect.bottom < selectRectViewport.top ||
                elRect.top > selectRectViewport.bottom
            );

            if (isIntersecting) {
                const id = el.getAttribute('data-id');
                if (id) selectedIds.push(id);
            }
        }

        onSelectionChange && onSelectionChange(selectedIds);
    }, [containerRef, selectableItemClass, onSelectionChange]);

    // Handle Mouse Down
    const handleMouseDown = useCallback((e) => {
        if (!enabled || e.button !== 0) return; // Only left click

        // If clicking on an interactive element (button, input), don't start drag
        if (e.target.closest('button') || e.target.closest('input') || e.target.closest('select')) {
            return;
        }

        if (!containerRef.current) return;

        const container = containerRef.current;
        const containerRect = container.getBoundingClientRect();

        // Calculate start point relative to container content
        // We track viewport coordinates for logic, but need to consider scroll for rendering if absolutely positioned inside
        // Actually, simplest is to track clientX/Y and do math

        const start = {
            x: e.clientX - containerRect.left + container.scrollLeft,
            y: e.clientY - containerRect.top + container.scrollTop
        };

        setStartPoint({ x: e.clientX, y: e.clientY }); // Store raw client coords for delta calc
        setSelectionRect({ left: start.x, top: start.y, width: 0, height: 0 });
        setIsDragging(true);

    }, [enabled, containerRef]);

    // Handle Mouse Move
    const handleMouseMove = useCallback((e) => {
        if (!isDragging || !startPoint || !containerRef.current) return;

        const container = containerRef.current;
        const containerRect = container.getBoundingClientRect();

        const currentX = e.clientX;
        const currentY = e.clientY;

        // Calculate geometry relative to container (accounting for scroll)
        // Correct logic:
        // 1. Get start point relative to container (constant during drag if we didn't account for scroll, but scroll changes)
        // Let's re-calculate rect based on CLIENT coordinates mapped to Container coordinates

        // Start point in Client Space
        const startClientX = startPoint.x;
        const startClientY = startPoint.y;

        // Current point in Client Space
        const curClientX = currentX;
        const curClientY = currentY;

        // Bounding box in Client Space
        const clientRect = {
            left: Math.min(startClientX, curClientX),
            top: Math.min(startClientY, curClientY),
            width: Math.abs(curClientX - startClientX),
            height: Math.abs(curClientY - startClientY)
        };

        // Convert Client Space Rect to Container Space (for rendering absolute overlay)
        const containerSpaceRect = {
            left: clientRect.left - containerRect.left + container.scrollLeft,
            top: clientRect.top - containerRect.top + container.scrollTop,
            width: clientRect.width,
            height: clientRect.height
        };

        setSelectionRect(containerSpaceRect);
        calculateSelection(containerSpaceRect);

        // Auto-scroll logic
        const scrollEdgeSize = 30; // distance from edge to trigger scroll
        const scrollDelta = scrollSpeed;

        if (autoScrollRef.current) cancelAnimationFrame(autoScrollRef.current);

        const doScroll = () => {
            let scrolled = false;

            // Scroll down
            if (currentY > containerRect.bottom - scrollEdgeSize) {
                container.scrollTop += scrollDelta;
                scrolled = true;
            }
            // Scroll up
            else if (currentY < containerRect.top + scrollEdgeSize) {
                container.scrollTop -= scrollDelta;
                scrolled = true;
            }

            // Scroll right
            if (currentX > containerRect.right - scrollEdgeSize) {
                container.scrollLeft += scrollDelta;
                scrolled = true;
            }
            // Scroll left
            else if (currentX < containerRect.left + scrollEdgeSize) {
                container.scrollLeft -= scrollDelta;
                scrolled = true;
            }

            if (scrolled) {
                // Re-calculate rect as scroll changed
                // We rely on the next mouse move or recursion, but precise update is better
                autoScrollRef.current = requestAnimationFrame(doScroll);
            }
        };

        doScroll();

    }, [isDragging, startPoint, containerRef, calculateSelection, scrollSpeed]);

    // Handle Mouse Up
    const handleMouseUp = useCallback(() => {
        if (isDragging) {
            setIsDragging(false);
            setSelectionRect(null);
            setStartPoint(null);
            if (autoScrollRef.current) cancelAnimationFrame(autoScrollRef.current);
            onSelectionEnd && onSelectionEnd();
        }
    }, [isDragging, onSelectionEnd]);

    // Global Listeners for Move/Up (so dragging continues outside container)
    useEffect(() => {
        if (isDragging) {
            window.addEventListener('mousemove', handleMouseMove);
            window.addEventListener('mouseup', handleMouseUp);
        } else {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        }
        return () => {
            window.removeEventListener('mousemove', handleMouseMove);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [isDragging, handleMouseMove, handleMouseUp]);

    // Bind initialization listener to container
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        container.addEventListener('mousedown', handleMouseDown);
        return () => {
            container.removeEventListener('mousedown', handleMouseDown);
        };
    }, [containerRef, handleMouseDown]);

    if (!isDragging || !selectionRect) return null;

    return (
        <div
            className="absolute bg-primary/20 border border-primary pointer-events-none z-50 rounded-sm"
            style={{
                left: selectionRect.left,
                top: selectionRect.top,
                width: selectionRect.width,
                height: selectionRect.height
            }}
        />
    );
};

export default SelectionOverlay;
