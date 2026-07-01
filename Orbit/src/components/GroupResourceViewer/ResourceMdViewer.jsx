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

export default function ResourceMdViewer({ filePath }) {
    const [content, setContent] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!filePath) return;
        setContent(null);
        setError(null);
        setLoading(true);

        window.electron.readTextFile(filePath).then((result) => {
            if (!result.success) {
                setError(result.error || 'Failed to read markdown file.');
            } else {
                setContent(result.content);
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

    return (
        <div className="grv-md-root">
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
