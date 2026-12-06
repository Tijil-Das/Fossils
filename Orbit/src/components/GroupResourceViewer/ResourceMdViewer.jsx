/**
 * ResourceMdViewer.jsx
 *
 * Fork of src/md-modules/viewer/MarkdownViewer.jsx adapted for the
 * GroupResourceViewer context. Reads the temp file from disk via IPC,
 * then renders it using react-markdown with GFM, math, and syntax highlighting.
 *
 * Intentionally simpler than the full MarkdownViewer — no TOC sidebar,
 * no print, no raw-source toggle, no font-size zoom. Just clean rendering.
 * The original MarkdownViewer.jsx is not changed.
 *
 * Exposes navigateToCitation(citation) via forwardRef for the doubts panel.
 */

import { useState, useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import 'katex/dist/katex.min.css';

const DEFAULT_BG = 'rgb(17, 17, 19)';
const BG_REGEX = /^<!-- orbit-bg:\s*(rgb\([^)]+\))\s*-->\n*/;

function contrastColor(rgbStr) {
    const match = rgbStr.match(/\d+/g);
    if (!match || match.length < 3) return '#e4e4e7';
    const r = parseInt(match[0], 10);
    const g = parseInt(match[1], 10);
    const b = parseInt(match[2], 10);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.5 ? '#18181b' : '#e4e4e7';
}

// Choose a highlight color that is visually distinct from the background
function highlightColor(isLightBg) {
    // On dark bg: vivid amber. On light bg: vivid purple.
    return isLightBg ? 'rgba(124,58,237,0.35)' : 'rgba(251,191,36,0.45)';
}

// Collect all text-node character offsets within a root element
function getTextOffsets(root) {
    const map = []; // [{node, start, end}]
    let pos = 0;
    const walk = (node) => {
        if (node.nodeType === Node.TEXT_NODE) {
            map.push({ node, start: pos, end: pos + node.textContent.length });
            pos += node.textContent.length;
        } else {
            for (const child of node.childNodes) walk(child);
        }
    };
    walk(root);
    return map;
}

const ResourceMdViewer = forwardRef(function ResourceMdViewer({ filePath, onAskDoubtFromSelection }, ref) {
    const [content, setContent] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(true);
    const [bg, setBg] = useState(DEFAULT_BG);

    // Text-selection tooltip
    const [tooltip, setTooltip] = useState(null); // { x, y, citation }
    const rootRef = useRef(null);
    const highlightCleanupRef = useRef(null);

    useEffect(() => {
        if (!filePath) return;
        setContent(null);
        setError(null);
        setLoading(true);
        setBg(DEFAULT_BG);
        setTooltip(null);

        window.electron.readTextFile(filePath).then((result) => {
            if (!result.success) {
                setError(result.error || 'Failed to read markdown file.');
            } else {
                let md = result.content;
                const m = md.match(BG_REGEX);
                if (m) { setBg(m[1]); md = md.replace(BG_REGEX, ''); }
                setContent(md);
            }
        }).catch(err => setError(err.message || 'Unknown error.')
        ).finally(() => setLoading(false));
    }, [filePath]);

    // Build selection-based citation on mouseup
    useEffect(() => {
        if (!onAskDoubtFromSelection) return;
        const handleMouseUp = (e) => {
            // Dismiss if clicking the tooltip itself
            if (e.target.closest?.('.grv-ask-tooltip')) return;

            const sel = window.getSelection();
            if (!sel || sel.isCollapsed || !sel.rangeCount) {
                setTooltip(null);
                return;
            }
            const selText = sel.toString().trim();
            if (!selText || selText.length < 3) { setTooltip(null); return; }

            // Verify selection is within our root
            const root = rootRef.current;
            if (!root) return;
            const range = sel.getRangeAt(0);
            if (!root.contains(range.commonAncestorContainer)) { setTooltip(null); return; }

            // Compute char offsets within the rendered text
            const offsets = getTextOffsets(root);
            let startOff = 0, endOff = 0;
            for (const { node, start, end } of offsets) {
                if (node === range.startContainer) startOff = start + range.startOffset;
                if (node === range.endContainer)   endOff   = end   - (node.textContent.length - range.endOffset);
            }

            // Citation format: "startOff,endOff,excerptText" (≤80 chars excerpt)
            const excerpt = selText.slice(0, 80);
            const citation = `${startOff},${endOff},${excerpt}`;

            // Position tooltip above the selection
            const rect = range.getBoundingClientRect();
            const containerRect = root.getBoundingClientRect();
            setTooltip({
                x: rect.left - containerRect.left + rect.width / 2,
                y: rect.top  - containerRect.top  - 8,
                citation
            });
        };

        document.addEventListener('mouseup', handleMouseUp);
        return () => document.removeEventListener('mouseup', handleMouseUp);
    }, [onAskDoubtFromSelection]);

    // Expose navigateToCitation via ref
    useImperativeHandle(ref, () => ({
        navigateToCitation(citation) {
            if (!citation || !rootRef.current) return;
            // Parse: "startOff,endOff,excerpt"
            const parts = citation.split(',');
            if (parts.length < 3) return;
            const startOff = parseInt(parts[0], 10);
            const endOff   = parseInt(parts[1], 10);
            if (isNaN(startOff) || isNaN(endOff)) return;

            // Find nodes spanning [startOff, endOff]
            const offsets = getTextOffsets(rootRef.current);
            let startNode = null, startNodeOff = 0;
            let endNode   = null, endNodeOff   = 0;

            for (const { node, start, end } of offsets) {
                if (!startNode && end > startOff) {
                    startNode    = node;
                    startNodeOff = startOff - start;
                }
                if (!endNode && end >= endOff) {
                    endNode    = node;
                    endNodeOff = endOff - start;
                    break;
                }
            }
            if (!startNode) return;

            try {
                const range = document.createRange();
                range.setStart(startNode, Math.max(0, startNodeOff));
                range.setEnd(endNode || startNode, Math.min((endNode || startNode).textContent.length, endNodeOff));

                // Scroll to view
                const el = startNode.parentElement || rootRef.current;
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });

                // Clean up previous highlight
                if (highlightCleanupRef.current) highlightCleanupRef.current();

                // Create highlight mark, animate right-to-left sweep
                const isLightBg = contrastColor(bg) === '#18181b';
                const mark = document.createElement('mark');
                mark.style.cssText = `
                    background: ${highlightColor(isLightBg)};
                    color: inherit;
                    border-radius: 3px;
                    padding: 1px 0;
                    transition: opacity 0.6s;
                    position: relative;
                `;
                // Animate via clip-path sweep right-to-left
                mark.style.clipPath = 'inset(0 100% 0 0)';
                mark.style.webkitClipPath = 'inset(0 100% 0 0)';
                range.surroundContents(mark);

                requestAnimationFrame(() => {
                    mark.style.transition = 'clip-path 0.5s ease-out, -webkit-clip-path 0.5s ease-out, opacity 1.5s ease 1.5s';
                    mark.style.clipPath = 'inset(0 0% 0 0)';
                    mark.style.webkitClipPath = 'inset(0 0% 0 0)';
                });

                // Fade out and remove after 3s
                const timer = setTimeout(() => {
                    mark.style.opacity = '0';
                    setTimeout(() => {
                        if (mark.parentNode) {
                            const parent = mark.parentNode;
                            while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
                            parent.removeChild(mark);
                        }
                    }, 600);
                }, 2500);

                highlightCleanupRef.current = () => {
                    clearTimeout(timer);
                    if (mark.parentNode) {
                        const parent = mark.parentNode;
                        while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
                        parent.removeChild(mark);
                    }
                };
            } catch (e) {
                // range.surroundContents fails on complex selections — fall back to scroll-only
                console.warn('[ResourceMdViewer] highlight error:', e);
            }
        }
    }), [bg]);

    if (loading) {
        return (
            <div className="grv-center">
                <div className="grv-spinner" />
                <p className="grv-status-msg">Loading markdown…</p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="grv-center">
                <div className="grv-error-card">
                    <span className="grv-error-icon">⚠</span>
                    <p className="grv-error-title">Could not load document</p>
                    <p className="grv-error-msg">{error}</p>
                </div>
            </div>
        );
    }

    const textColor = contrastColor(bg);
    const isLight = textColor === '#18181b';

    return (
        <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            {/* Floating "Ask a Doubt" tooltip on text selection */}
            {tooltip && onAskDoubtFromSelection && (
                <button
                    className="grv-ask-tooltip"
                    style={{ left: tooltip.x, top: tooltip.y }}
                    onMouseDown={e => {
                        e.preventDefault();
                        onAskDoubtFromSelection(tooltip.citation);
                        setTooltip(null);
                        window.getSelection()?.removeAllRanges();
                    }}
                >
                    Ask a Doubt
                </button>
            )}

            <div
                ref={rootRef}
                className="grv-md-root"
                style={{
                    background: bg,
                    color: textColor,
                    '--grv-md-heading-color': isLight ? '#111827' : '#f4f4f5',
                    '--grv-md-link-color':    isLight ? '#1d4ed8' : '#60a5fa',
                    '--grv-md-code-bg':       isLight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.07)',
                    '--grv-md-code-color':    isLight ? '#be185d' : '#f9a8d4',
                    '--grv-md-border':        isLight ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.1)',
                    '--grv-md-quote-bg':      isLight ? 'rgba(59,130,246,0.05)' : 'rgba(59,130,246,0.06)',
                }}
                onMouseLeave={() => setTooltip(null)}
            >
                <ReactMarkdown
                    remarkPlugins={[remarkGfm, remarkMath]}
                    rehypePlugins={[rehypeKatex]}
                    components={{
                        code({ node, inline, className, children, ...props }) {
                            const match = /language-(\w+)/.exec(className || '');
                            return !inline && match ? (
                                <SyntaxHighlighter
                                    style={oneDark}
                                    language={match[1]}
                                    PreTag="div"
                                    {...props}
                                >
                                    {String(children).replace(/\n$/, '')}
                                </SyntaxHighlighter>
                            ) : (
                                <code className={className} {...props}>{children}</code>
                            );
                        }
                    }}
                >
                    {content}
                </ReactMarkdown>
            </div>
        </div>
    );
});

export default ResourceMdViewer;

