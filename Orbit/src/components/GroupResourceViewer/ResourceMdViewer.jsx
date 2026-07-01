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
 */

import { useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark } from 'react-syntax-highlighter/dist/esm/styles/prism';
import 'katex/dist/katex.min.css';

const DEFAULT_BG = 'rgb(17, 17, 19)';
const BG_REGEX = /^<!-- orbit-bg:\s*(rgb\([^)]+\))\s*-->\n*/;

// Decide text colour automatically so the markdown stays readable on light bgs
function contrastColor(rgbStr) {
    const match = rgbStr.match(/\d+/g);
    if (!match || match.length < 3) return '#e4e4e7';
    const r = parseInt(match[0], 10);
    const g = parseInt(match[1], 10);
    const b = parseInt(match[2], 10);
    // Perceived luminance (WCAG formula)
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.5 ? '#18181b' : '#e4e4e7';
}

export default function ResourceMdViewer({ filePath }) {
    const [content, setContent] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(true);
    const [bg, setBg] = useState(DEFAULT_BG);

    useEffect(() => {
        if (!filePath) return;
        setContent(null);
        setError(null);
        setLoading(true);
        setBg(DEFAULT_BG);

        window.electron.readTextFile(filePath).then((result) => {
            if (!result.success) {
                setError(result.error || 'Failed to read markdown file.');
            } else {
                let md = result.content;
                const match = md.match(BG_REGEX);
                if (match) {
                    setBg(match[1]);
                    md = md.replace(BG_REGEX, '');
                }
                setContent(md);
            }
        }).catch(err => {
            setError(err.message || 'Unknown error.');
        }).finally(() => setLoading(false));
    }, [filePath]);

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
        <div 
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
    );
}
