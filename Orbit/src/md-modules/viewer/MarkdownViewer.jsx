import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkFrontmatter from 'remark-frontmatter';
import rehypeKatex from 'rehype-katex';
import rehypeSlug from 'rehype-slug';
import rehypeRaw from 'rehype-raw';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneDark, oneLight } from 'react-syntax-highlighter/dist/esm/styles/prism';
import mermaid from 'mermaid';
import yaml from 'js-yaml';
import 'katex/dist/katex.min.css';
import './MarkdownViewer.css';

/* ---------------------------------------------------------------------- *
 *  CodeBlock — syntax highlighted, copy-to-clipboard, line numbers
 * ---------------------------------------------------------------------- */
function CodeBlock({ inline, className, children, theme }) {
  const [copied, setCopied] = useState(false);
  const match = /language-(\w+)/.exec(className || '');
  const lang = match ? match[1] : 'text';
  const code = String(children).replace(/\n$/, '');

  if (inline) return <code className="mdv-inline-code">{children}</code>;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // Fallback for older Electron/Chromium contexts without clipboard permission
      const ta = document.createElement('textarea');
      ta.value = code;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="mdv-codeblock">
      <div className="mdv-codeblock-header">
        <span className="mdv-codeblock-lang">{lang}</span>
        <button
          type="button"
          className={`mdv-copy-btn ${copied ? 'copied' : ''}`}
          onClick={handleCopy}
          aria-label="Copy code to clipboard"
        >
          {copied ? '✓ Copied' : 'Copy'}
        </button>
      </div>
      <SyntaxHighlighter
        language={lang}
        style={theme === 'dark' ? oneDark : oneLight}
        showLineNumbers
        wrapLongLines={false}
        customStyle={{ margin: 0, borderRadius: '0 0 8px 8px', fontSize: '13.5px' }}
      >
        {code}
      </SyntaxHighlighter>
    </div>
  );
}

/* ---------------------------------------------------------------------- *
 *  Mermaid diagram renderer
 * ---------------------------------------------------------------------- */
function Mermaid({ chart, theme }) {
  const ref = useRef(null);
  const [svg, setSvg] = useState('');
  const [error, setError] = useState(null);
  const idRef = useRef(`mermaid-${Math.random().toString(36).slice(2)}`);

  useEffect(() => {
    let cancelled = false;
    mermaid.initialize({ startOnLoad: false, theme: theme === 'dark' ? 'dark' : 'default' });
    mermaid
      .render(idRef.current, chart)
      .then(({ svg: out }) => {
        if (!cancelled) setSvg(out);
      })
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [chart, theme]);

  if (error) return <pre className="mdv-mermaid-error">Mermaid error: {error}</pre>;
  return <div ref={ref} className="mdv-mermaid" dangerouslySetInnerHTML={{ __html: svg }} />;
}

/* ---------------------------------------------------------------------- *
 *  GitHub-style alert blocks: > [!NOTE] / [!WARNING] / [!TIP] / [!IMPORTANT] / [!CAUTION]
 * ---------------------------------------------------------------------- */
const ALERT_ICONS = {
  NOTE: 'ℹ️',
  TIP: '💡',
  IMPORTANT: '❗',
  WARNING: '⚠️',
  CAUTION: '🛑',
};

function transformAlerts(blockquoteChildren) {
  // Inspect first text node for [!TYPE] marker
  return blockquoteChildren;
}

/* ---------------------------------------------------------------------- *
 *  Table of Contents extraction
 * ---------------------------------------------------------------------- */
function extractHeadings(markdown) {
  const lines = markdown.split('\n');
  const headings = [];
  let inCodeFence = false;
  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;
    const m = /^(#{1,6})\s+(.*)$/.exec(line);
    if (m) {
      const depth = m[1].length;
      const text = m[2].replace(/[`*_~]/g, '').trim();
      const slug = text
        .toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-');
      headings.push({ depth, text, slug });
    }
  }
  return headings;
}

/* ---------------------------------------------------------------------- *
 *  Frontmatter extraction
 * ---------------------------------------------------------------------- */
function splitFrontmatter(markdown) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(markdown);
  if (!m) return { meta: null, body: markdown };
  try {
    const meta = yaml.load(m[1]);
    return { meta, body: markdown.slice(m[0].length) };
  } catch {
    return { meta: null, body: markdown };
  }
}

/* ---------------------------------------------------------------------- *
 *  Main Viewer Component
 * ---------------------------------------------------------------------- *
 *
 *  Props:
 *    content        (string, required)  raw markdown text
 *    theme          ('light'|'dark')    default 'light'
 *    showToc        (bool)              default true
 *    showToolbar    (bool)              default true
 *    fileName       (string)            shown in toolbar
 *    onThemeChange  (fn)                called when user toggles theme
 * ---------------------------------------------------------------------- */
export default function MarkdownViewer({
  content = '',
  theme: themeProp = 'light',
  showToc = true,
  showToolbar = true,
  fileName = '',
  onThemeChange,
}) {
  const [theme, setTheme] = useState(themeProp);
  const [fontScale, setFontScale] = useState(1);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchMatches, setSearchMatches] = useState([]);
  const [activeMatch, setActiveMatch] = useState(0);
  const [showRaw, setShowRaw] = useState(false);
  const [activeHeading, setActiveHeading] = useState('');
  const containerRef = useRef(null);

  useEffect(() => setTheme(themeProp), [themeProp]);

  const { meta, body } = useMemo(() => splitFrontmatter(content), [content]);
  const headings = useMemo(() => extractHeadings(body), [body]);
  const wordCount = useMemo(() => (body.match(/\S+/g) || []).length, [body]);
  const readMinutes = Math.max(1, Math.round(wordCount / 200));

  const toggleTheme = () => {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    onThemeChange?.(next);
  };

  /* ---- Search within rendered document ---- */
  const runSearch = useCallback(
    (term) => {
      setSearchTerm(term);
      if (!containerRef.current) return;
      // clear previous marks
      containerRef.current.querySelectorAll('mark.mdv-search-hit').forEach((m) => {
        const parent = m.parentNode;
        parent.replaceChild(document.createTextNode(m.textContent), m);
        parent.normalize();
      });
      if (!term.trim()) {
        setSearchMatches([]);
        return;
      }
      const walker = document.createTreeWalker(containerRef.current, NodeFilter.SHOW_TEXT);
      const nodesToWrap = [];
      let node;
      const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
      while ((node = walker.nextNode())) {
        if (re.test(node.textContent)) nodesToWrap.push(node);
        re.lastIndex = 0;
      }
      const marks = [];
      nodesToWrap.forEach((textNode) => {
        const frag = document.createDocumentFragment();
        const text = textNode.textContent;
        let lastIdx = 0;
        let match;
        const localRe = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        while ((match = localRe.exec(text))) {
          if (match.index > lastIdx) frag.appendChild(document.createTextNode(text.slice(lastIdx, match.index)));
          const mark = document.createElement('mark');
          mark.className = 'mdv-search-hit';
          mark.textContent = match[0];
          frag.appendChild(mark);
          marks.push(mark);
          lastIdx = match.index + match[0].length;
        }
        frag.appendChild(document.createTextNode(text.slice(lastIdx)));
        textNode.parentNode.replaceChild(frag, textNode);
      });
      setSearchMatches(marks);
      setActiveMatch(0);
      if (marks.length) {
        marks.forEach((m) => m.classList.remove('active'));
        marks[0].classList.add('active');
        marks[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    },
    []
  );

  const gotoMatch = (dir) => {
    if (!searchMatches.length) return;
    searchMatches[activeMatch]?.classList.remove('active');
    const next = (activeMatch + dir + searchMatches.length) % searchMatches.length;
    setActiveMatch(next);
    searchMatches[next].classList.add('active');
    searchMatches[next].scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  /* ---- Scrollspy for TOC ---- */
  useEffect(() => {
    if (!containerRef.current) return;
    const headingEls = containerRef.current.querySelectorAll('h1[id],h2[id],h3[id],h4[id],h5[id],h6[id]');
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) setActiveHeading(e.target.id);
        });
      },
      { rootMargin: '0px 0px -70% 0px' }
    );
    headingEls.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, [body, theme]);

  const handlePrint = () => window.print();

  const components = useMemo(
    () => ({
      code({ inline, className, children, ...props }) {
        return (
          <CodeBlock inline={inline} className={className} theme={theme} {...props}>
            {children}
          </CodeBlock>
        );
      },
      a({ href, children, ...props }) {
        const isExternal = /^https?:\/\//.test(href || '');
        return (
          <a
            href={href}
            target={isExternal ? '_blank' : undefined}
            rel={isExternal ? 'noopener noreferrer' : undefined}
            {...props}
          >
            {children}
            {isExternal && <span className="mdv-ext-icon" aria-hidden>↗</span>}
          </a>
        );
      },
      img({ src, alt, ...props }) {
        const [zoomed, setZoomed] = useState(false);
        return (
          <>
            <img
              src={src}
              alt={alt}
              {...props}
              className="mdv-img"
              onClick={() => setZoomed(true)}
            />
            {zoomed && (
              <div className="mdv-lightbox" onClick={() => setZoomed(false)}>
                <img src={src} alt={alt} />
              </div>
            )}
          </>
        );
      },
      blockquote({ children, ...props }) {
        // detect [!NOTE] etc. as the first text content
        const text = React.Children.toArray(children)
          .map((c) => (typeof c === 'string' ? c : c?.props?.children))
          .flat()
          .map((c) => (typeof c === 'string' ? c : ''))
          .join(' ');
        const m = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.exec(text);
        if (m) {
          const kind = m[1].toUpperCase();
          return (
            <div className={`mdv-alert mdv-alert-${kind.toLowerCase()}`}>
              <div className="mdv-alert-title">
                <span>{ALERT_ICONS[kind]}</span> {kind.charAt(0) + kind.slice(1).toLowerCase()}
              </div>
              <div className="mdv-alert-body">{children}</div>
            </div>
          );
        }
        return <blockquote {...props}>{children}</blockquote>;
      },
      input({ type, checked, ...props }) {
        if (type === 'checkbox') {
          return <input type="checkbox" checked={checked} disabled className="mdv-task-checkbox" {...props} />;
        }
        return <input type={type} {...props} />;
      },
      pre({ children }) {
        // unwrap <pre><code class="language-mermaid"> into Mermaid renderer
        const child = React.Children.only(children);
        const cls = child?.props?.className || '';
        if (/language-mermaid/.test(cls)) {
          return <Mermaid chart={String(child.props.children)} theme={theme} />;
        }
        return <pre>{children}</pre>;
      },
    }),
    [theme]
  );

  return (
    <div className={`mdv-root mdv-theme-${theme}`} style={{ fontSize: `${fontScale}rem` }}>
      {showToolbar && (
        <div className="mdv-toolbar">
          <div className="mdv-toolbar-left">
            <span className="mdv-filename">{fileName || 'Untitled.md'}</span>
            <span className="mdv-meta">{wordCount.toLocaleString()} words · {readMinutes} min read</span>
          </div>
          <div className="mdv-toolbar-right">
            <button onClick={() => setSearchOpen((s) => !s)} title="Find in document">🔍</button>
            <button onClick={() => setShowRaw((s) => !s)} title="Toggle raw source">{showRaw ? 'Rendered' : 'Source'}</button>
            <button onClick={() => setFontScale((s) => Math.max(0.75, s - 0.1))} title="Decrease font size">A-</button>
            <button onClick={() => setFontScale((s) => Math.min(1.6, s + 0.1))} title="Increase font size">A+</button>
            <button onClick={toggleTheme} title="Toggle theme">{theme === 'light' ? '🌙' : '☀️'}</button>
            <button onClick={handlePrint} title="Print / Export PDF">🖨️</button>
          </div>
        </div>
      )}

      {searchOpen && (
        <div className="mdv-search-bar">
          <input
            autoFocus
            placeholder="Find in document…"
            value={searchTerm}
            onChange={(e) => runSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') gotoMatch(e.shiftKey ? -1 : 1);
              if (e.key === 'Escape') setSearchOpen(false);
            }}
          />
          <span className="mdv-search-count">
            {searchMatches.length ? `${activeMatch + 1}/${searchMatches.length}` : '0/0'}
          </span>
          <button onClick={() => gotoMatch(-1)}>↑</button>
          <button onClick={() => gotoMatch(1)}>↓</button>
          <button onClick={() => setSearchOpen(false)}>✕</button>
        </div>
      )}

      <div className="mdv-progress-track">
        <ScrollProgress targetRef={containerRef} />
      </div>

      <div className="mdv-layout">
        {showToc && headings.length > 0 && (
          <nav className="mdv-toc">
            <div className="mdv-toc-title">Contents</div>
            <ul>
              {headings.map((h) => (
                <li
                  key={h.slug}
                  className={`mdv-toc-level-${h.depth} ${activeHeading === h.slug ? 'active' : ''}`}
                >
                  <a
                    href={`#${h.slug}`}
                    onClick={(e) => {
                      e.preventDefault();
                      containerRef.current
                        ?.querySelector(`#${CSS.escape(h.slug)}`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                  >
                    {h.text}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}

        <div className="mdv-content-wrap" ref={containerRef}>
          {meta && (
            <div className="mdv-frontmatter">
              {Object.entries(meta).map(([k, v]) => (
                <div key={k} className="mdv-frontmatter-row">
                  <span className="mdv-fm-key">{k}</span>
                  <span className="mdv-fm-val">{String(v)}</span>
                </div>
              ))}
            </div>
          )}

          {showRaw ? (
            <pre className="mdv-raw-source">{body}</pre>
          ) : (
            <article className="mdv-article markdown-body">
              <ReactMarkdown
                remarkPlugins={[remarkGfm, remarkMath, [remarkFrontmatter, ['yaml']]]}
                rehypePlugins={[rehypeSlug, rehypeKatex, rehypeRaw]}
                components={components}
              >
                {body}
              </ReactMarkdown>
            </article>
          )}
        </div>
      </div>
    </div>
  );
}

function ScrollProgress({ targetRef }) {
  const [pct, setPct] = useState(0);
  useEffect(() => {
    const el = targetRef.current;
    if (!el) return;
    const onScroll = () => {
      const max = el.scrollHeight - el.clientHeight;
      setPct(max > 0 ? (el.scrollTop / max) * 100 : 0);
    };
    el.addEventListener('scroll', onScroll);
    return () => el.removeEventListener('scroll', onScroll);
  }, [targetRef]);
  return <div className="mdv-progress-bar" style={{ width: `${pct}%` }} />;
}
