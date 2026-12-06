/**
 * ResourceHtmlViewer.jsx
 *
 * Renders a local .html file in a sandboxed iframe using a file:// URL.
 * The iframe is sandboxed to allow-same-origin + allow-scripts so embedded
 * JS in the HTML can run, but it cannot navigate the parent window or access
 * Electron APIs.
 *
 * Using a file:// iframe is the correct approach for local HTML display in
 * Electron without requiring webviewTag: true in the window options.
 *
 * Adds text-selection detection (via iframe contentWindow) and shows an
 * "Ask a Doubt" tooltip so users can cite portions of the document.
 */

import { useRef, useState, useEffect } from 'react';

export default function ResourceHtmlViewer({ filePath, onAskDoubtFromSelection }) {
    const iframeRef = useRef(null);
    const wrapperRef = useRef(null);
    const [tooltip, setTooltip] = useState(null); // { x, y, citation }

    // Poll iframe selection on mouseup (same-origin allow means we can access contentWindow)
    useEffect(() => {
        if (!onAskDoubtFromSelection) return;
        const wrapper = wrapperRef.current;
        if (!wrapper) return;

        const handleMouseUp = () => {
            try {
                const iframe = iframeRef.current;
                if (!iframe || !iframe.contentWindow) return;
                const sel = iframe.contentWindow.getSelection();
                if (!sel || sel.isCollapsed || !sel.rangeCount) { setTooltip(null); return; }
                const selText = sel.toString().trim();
                if (!selText || selText.length < 3) { setTooltip(null); return; }

                const range = sel.getRangeAt(0);
                const excerpt = selText.slice(0, 80);
                // Citation: "html:{excerpt}" — no char offsets in cross-document iframe
                const citation = `html:${excerpt}`;

                // Position tooltip relative to wrapper
                const rect = range.getBoundingClientRect();
                const iframeRect = iframe.getBoundingClientRect();
                const wrapperRect = wrapper.getBoundingClientRect();
                setTooltip({
                    x: iframeRect.left - wrapperRect.left + rect.left + rect.width / 2,
                    y: iframeRect.top  - wrapperRect.top  + rect.top  - 8,
                    citation
                });
            } catch (_) {
                // iframe may not be loaded yet or cross-origin — silently ignore
            }
        };

        // Listen on wrapper (catches mouseup bubbling out of iframe when same-origin)
        wrapper.addEventListener('mouseup', handleMouseUp);
        // Also listen on window to catch iframe mouseup events
        window.addEventListener('mouseup', handleMouseUp);
        return () => {
            wrapper.removeEventListener('mouseup', handleMouseUp);
            window.removeEventListener('mouseup', handleMouseUp);
        };
    }, [onAskDoubtFromSelection, filePath]);

    if (!filePath) {
        return (
            <div className="grv-center">
                <p className="grv-status-msg">No file path provided.</p>
            </div>
        );
    }

    // Convert Windows backslashes and produce a file:// URL
    const fileUrl = filePath.startsWith('file://')
        ? filePath
        : `file:///${filePath.replace(/\\/g, '/')}`;

    return (
        <div
            className="grv-html-root"
            ref={wrapperRef}
            style={{ position: 'relative' }}
        >
            {tooltip && onAskDoubtFromSelection && (
                <button
                    className="grv-ask-tooltip"
                    style={{ left: tooltip.x, top: tooltip.y }}
                    onMouseDown={e => {
                        e.preventDefault();
                        onAskDoubtFromSelection(tooltip.citation);
                        setTooltip(null);
                        try { iframeRef.current?.contentWindow?.getSelection()?.removeAllRanges(); } catch (_) {}
                    }}
                >
                    Ask a Doubt
                </button>
            )}
            <iframe
                ref={iframeRef}
                src={fileUrl}
                title="Resource HTML Viewer"
                className="grv-html-frame"
                sandbox="allow-same-origin allow-scripts"
                referrerPolicy="no-referrer"
            />
        </div>
    );
}
