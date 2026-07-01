import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useEditor, EditorContent, BubbleMenu } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from 'tiptap-markdown';
import Underline from '@tiptap/extension-underline';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import FontFamily from '@tiptap/extension-font-family';
import TextAlign from '@tiptap/extension-text-align';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import CharacterCount from '@tiptap/extension-character-count';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { common, createLowlight } from 'lowlight';
import './MarkdownEditor.css';

const lowlight = createLowlight(common);

const FONT_FAMILIES = ['Inter', 'Calibri', 'Georgia', 'Times New Roman', 'Arial', 'Courier New'];
const FONT_SIZES = [12, 13, 14, 16, 18, 20, 24, 28, 32];

const DEFAULT_BG = 'rgb(17, 17, 19)';
const BG_REGEX = /^<!-- orbit-bg:\s*(rgb\([^)]+\))\s*-->\n*/;

function extractBg(md) {
  const match = md.match(BG_REGEX);
  if (match) {
    return { bg: match[1], content: md.replace(BG_REGEX, '') };
  }
  return { bg: DEFAULT_BG, content: md };
}

function injectBg(md, bg) {
  const cleanMd = md.replace(BG_REGEX, '');
  if (bg === DEFAULT_BG) return cleanMd;
  return `<!-- orbit-bg: ${bg} -->\n${cleanMd}`;
}

/* ---------------------------------------------------------------------- *
 *  Toolbar
 * ---------------------------------------------------------------------- */
function Toolbar({ editor, onSave, onExportMd, onExportPdf, onImport, theme, onToggleTheme, pageView, onTogglePageView, bgColor, setBgColor }) {
  const fileInputRef = useRef(null);
  if (!editor) return null;

  const btn = (active, onClick, label, title) => (
    <button
      type="button"
      className={`mde-btn ${active ? 'active' : ''}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      title={title}
    >
      {label}
    </button>
  );

  const setLink = () => {
    const prev = editor.getAttributes('link').href;
    const url = window.prompt('Link URL', prev || 'https://');
    if (url === null) return;
    if (url === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  };

  const addImageFromFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => editor.chain().focus().setImage({ src: reader.result, alt: file.name }).run();
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="mde-toolbar">
      <div className="mde-toolbar-row">
        <select
          className="mde-select"
          onMouseDown={(e) => e.preventDefault()}
          onChange={(e) => editor.chain().focus().setFontFamily(e.target.value).run()}
          defaultValue=""
        >
          <option value="" disabled>Font</option>
          {FONT_FAMILIES.map((f) => (
            <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>
          ))}
        </select>

        <select
          className="mde-select mde-select-narrow"
          onMouseDown={(e) => e.preventDefault()}
          onChange={(e) => {
            const level = Number(e.target.value);
            if (level === 0) editor.chain().focus().setParagraph().run();
            else editor.chain().focus().toggleHeading({ level }).run();
          }}
          value={
            [1, 2, 3, 4].find((l) => editor.isActive('heading', { level: l })) || 0
          }
        >
          <option value={0}>Paragraph</option>
          <option value={1}>Heading 1</option>
          <option value={2}>Heading 2</option>
          <option value={3}>Heading 3</option>
          <option value={4}>Heading 4</option>
        </select>

        <div className="mde-divider" />

        {btn(editor.isActive('bold'), () => editor.chain().focus().toggleBold().run(), <b>B</b>, 'Bold (Ctrl+B)')}
        {btn(editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run(), <i>I</i>, 'Italic (Ctrl+I)')}
        {btn(editor.isActive('underline'), () => editor.chain().focus().toggleUnderline().run(), <u>U</u>, 'Underline (Ctrl+U)')}
        {btn(editor.isActive('strike'), () => editor.chain().focus().toggleStrike().run(), <s>S</s>, 'Strikethrough')}
        {btn(editor.isActive('code'), () => editor.chain().focus().toggleCode().run(), '</>', 'Inline code')}
        {btn(editor.isActive('highlight'), () => editor.chain().focus().toggleHighlight().run(), '🖍', 'Highlight')}

        <input
          type="color"
          className="mde-color-input"
          title="Text color"
          onChange={(e) => editor.chain().focus().setColor(e.target.value).run()}
        />

        <div className="mde-divider" />

        {btn(editor.isActive({ textAlign: 'left' }), () => editor.chain().focus().setTextAlign('left').run(), '⟸', 'Align left')}
        {btn(editor.isActive({ textAlign: 'center' }), () => editor.chain().focus().setTextAlign('center').run(), '↔', 'Align center')}
        {btn(editor.isActive({ textAlign: 'right' }), () => editor.chain().focus().setTextAlign('right').run(), '⟹', 'Align right')}
        {btn(editor.isActive({ textAlign: 'justify' }), () => editor.chain().focus().setTextAlign('justify').run(), '☰', 'Justify')}

        <div className="mde-divider" />

        {btn(editor.isActive('bulletList'), () => editor.chain().focus().toggleBulletList().run(), '• ', 'Bullet list')}
        {btn(editor.isActive('orderedList'), () => editor.chain().focus().toggleOrderedList().run(), '1.', 'Numbered list')}
        {btn(editor.isActive('taskList'), () => editor.chain().focus().toggleTaskList().run(), '☑', 'Task list')}
        {btn(editor.isActive('blockquote'), () => editor.chain().focus().toggleBlockquote().run(), '❝', 'Blockquote')}
        {btn(editor.isActive('codeBlock'), () => editor.chain().focus().toggleCodeBlock().run(), '{ }', 'Code block')}
        {btn(false, () => editor.chain().focus().setHorizontalRule().run(), '―', 'Horizontal rule')}

        <div className="mde-divider" />

        {btn(editor.isActive('link'), setLink, '🔗', 'Insert / edit link')}
        {btn(false, () => fileInputRef.current?.click(), '🖼', 'Insert image')}
        <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={addImageFromFile} />
        {btn(false, () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(), '⊞', 'Insert table')}

        <div className="mde-divider" />

        {btn(false, () => editor.chain().focus().undo().run(), '↶', 'Undo (Ctrl+Z)')}
        {btn(false, () => editor.chain().focus().redo().run(), '↷', 'Redo (Ctrl+Y)')}
      </div>

      {editor.isActive('table') && (
        <div className="mde-toolbar-row mde-table-row">
          <button onClick={() => editor.chain().focus().addColumnBefore().run()}>+Col left</button>
          <button onClick={() => editor.chain().focus().addColumnAfter().run()}>+Col right</button>
          <button onClick={() => editor.chain().focus().deleteColumn().run()}>−Col</button>
          <button onClick={() => editor.chain().focus().addRowBefore().run()}>+Row above</button>
          <button onClick={() => editor.chain().focus().addRowAfter().run()}>+Row below</button>
          <button onClick={() => editor.chain().focus().deleteRow().run()}>−Row</button>
          <button onClick={() => editor.chain().focus().mergeCells().run()}>Merge</button>
          <button onClick={() => editor.chain().focus().splitCell().run()}>Split</button>
          <button onClick={() => editor.chain().focus().deleteTable().run()}>Delete table</button>
        </div>
      )}

      <div className="mde-toolbar-row mde-toolbar-row-secondary">
        <button onClick={() => fileInputRef.current && document.getElementById('mde-file-import').click()} className="mde-text-btn">
          📂 Import
        </button>
        <input
          id="mde-file-import"
          type="file"
          accept=".md,.markdown"
          hidden
          onChange={(e) => onImport(e.target.files?.[0])}
        />
        <button onClick={onExportMd} className="mde-text-btn">⬇ .md</button>
        <button onClick={onExportPdf} className="mde-text-btn">🖨 PDF</button>
        <button onClick={onSave} className="mde-text-btn mde-save-btn">💾 Save</button>
        <span className="mde-spacer" />
        <BgColorPicker bgColor={bgColor} setBgColor={setBgColor} />
        <div className="mde-divider" />
        <button onClick={onTogglePageView} className="mde-text-btn">{pageView ? 'Full width' : 'Page view'}</button>
        <button onClick={onToggleTheme} className="mde-text-btn">{theme === 'light' ? '🌙' : '☀️'}</button>
      </div>
    </div>
  );
}

function BgColorPicker({ bgColor, setBgColor }) {
  const [open, setOpen] = useState(false);
  const [customRgb, setCustomRgb] = useState('rgb(255, 255, 255)');
  const ref = useRef(null);

  useEffect(() => {
    const handleClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    if (open) document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [open]);

  const presets = [
    { label: 'Pitch Black', value: 'rgb(0, 0, 0)' },
    { label: 'Dark Zinc', value: 'rgb(24, 24, 27)' },
    { label: 'Slate', value: 'rgb(30, 41, 59)' },
    { label: 'Paper', value: 'rgb(255, 253, 247)' },
    { label: 'Sepia', value: 'rgb(243, 232, 213)' },
  ];

  return (
    <div className="mde-bg-picker" ref={ref}>
      <button className="mde-bg-trigger" onClick={() => setOpen(!open)} title="Document Background">
        <span className="mde-bg-swatch" style={{ backgroundColor: bgColor }} />
        <span>Background</span>
      </button>
      
      {open && (
        <div className="mde-bg-popover">
          <div className="mde-bg-section">
            <div className="mde-bg-label">Default</div>
            <button 
              className={`mde-bg-preset mde-bg-preset-default ${bgColor === DEFAULT_BG ? 'active' : ''}`}
              onClick={() => { setBgColor(DEFAULT_BG); setOpen(false); }}
              style={{ backgroundColor: DEFAULT_BG }}
            >
              {bgColor === DEFAULT_BG && <span className="mde-bg-check">✓</span>}
            </button>
          </div>
          
          <div className="mde-bg-section">
            <div className="mde-bg-label">Presets</div>
            <div className="mde-bg-grid">
              {presets.map(p => (
                <button
                  key={p.value}
                  title={p.label}
                  className={`mde-bg-preset ${bgColor === p.value ? 'active' : ''}`}
                  onClick={() => { setBgColor(p.value); setOpen(false); }}
                  style={{ backgroundColor: p.value }}
                >
                  {bgColor === p.value && <span className="mde-bg-check">✓</span>}
                </button>
              ))}
            </div>
          </div>
          
          <div className="mde-bg-section">
            <div className="mde-bg-label">Custom RGB</div>
            <div className="mde-bg-custom">
              <input 
                type="text" 
                value={customRgb} 
                onChange={(e) => setCustomRgb(e.target.value)} 
                placeholder="rgb(x, y, z)" 
              />
              <button onClick={() => {
                if (customRgb.startsWith('rgb')) {
                  setBgColor(customRgb);
                  setOpen(false);
                }
              }}>Apply</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------- *
 *  Find & Replace bar
 * ---------------------------------------------------------------------- */
function FindReplaceBar({ editor, onClose }) {
  const [find, setFind] = useState('');
  const [replace, setReplace] = useState('');

  const doReplaceAll = () => {
    if (!find) return;
    const { state } = editor;
    const text = state.doc.textBetween(0, state.doc.content.size, '\n');
    // Simple approach: replace in markdown source then reset content (acceptable for a find/replace utility)
    const md = editor.storage.markdown.getMarkdown();
    const re = new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    const newMd = md.replace(re, replace);
    editor.commands.setContent(newMd);
  };

  return (
    <div className="mde-find-bar">
      <input placeholder="Find" value={find} onChange={(e) => setFind(e.target.value)} />
      <input placeholder="Replace with" value={replace} onChange={(e) => setReplace(e.target.value)} />
      <button onClick={doReplaceAll}>Replace all</button>
      <button onClick={onClose}>✕</button>
    </div>
  );
}

/* ---------------------------------------------------------------------- *
 *  Main Editor Component
 * ---------------------------------------------------------------------- *
 *
 *  Props:
 *    initialContent   (string)   markdown text to load on mount
 *    theme             ('light'|'dark')
 *    autosaveKey       (string)  localStorage key for draft autosave; null disables
 *    onChange          (fn(markdown))           fires on every edit (debounced)
 *    onSave            (fn(markdown))           fires when user clicks Save / Ctrl+S
 *    placeholder       (string)
 * ---------------------------------------------------------------------- */
export default function MarkdownEditor({
  initialContent = '',
  theme: themeProp = 'light',
  autosaveKey = 'mde-draft',
  onChange,
  onSave,
  placeholder = 'Start writing… use "/" for quick formatting, or just type Markdown shortcuts like "# " or "* ".',
}) {
  const extracted = extractBg(initialContent || loadDraft(autosaveKey) || '');
  const [theme, setTheme] = useState(themeProp);
  const [pageView, setPageView] = useState(true);
  const [findOpen, setFindOpen] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [bgColor, setBgColor] = useState(extracted.bg);
  const changeTimer = useRef(null);
  const bgColorRef = useRef(extracted.bg);

  useEffect(() => {
    bgColorRef.current = bgColor;
  }, [bgColor]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ codeBlock: false, heading: { levels: [1, 2, 3, 4, 5, 6] } }),
      Underline,
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      FontFamily,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Link.configure({ openOnClick: false, autolink: true }),
      Image,
      Placeholder.configure({ placeholder }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
      CharacterCount,
      CodeBlockLowlight.configure({ lowlight }),
      Markdown.configure({ html: false, tightLists: true, transformPastedText: true }),
    ],
    content: extracted.content,
    onUpdate: ({ editor: ed }) => {
      if (changeTimer.current) clearTimeout(changeTimer.current);
      changeTimer.current = setTimeout(() => {
        const md = ed.storage.markdown.getMarkdown();
        const fullMd = injectBg(md, bgColorRef.current);
        if (autosaveKey) saveDraft(autosaveKey, fullMd);
        onChange?.(fullMd);
      }, 400);
    },
  });

  useEffect(() => setTheme(themeProp), [themeProp]);

  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSave();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindOpen(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  const handleSave = useCallback(() => {
    if (!editor) return;
    const md = editor.storage.markdown.getMarkdown();
    const fullMd = injectBg(md, bgColor);
    onSave?.(fullMd);
    setLastSavedAt(new Date());
  }, [editor, onSave, bgColor]);

  const downloadFile = (filename, content, mime) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportMd = () => {
    if (!editor) return;
    const md = editor.storage.markdown.getMarkdown();
    const fullMd = injectBg(md, bgColor);
    downloadFile('document.md', fullMd, 'text/markdown');
  };
  const handleExportPdf = () => window.print();

  const handleImport = async (file) => {
    if (!file || !editor) return;
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext === 'md' || ext === 'markdown') {
      const text = await file.text();
      const extracted = extractBg(text);
      setBgColor(extracted.bg);
      editor.commands.setContent(extracted.content);
    }
  };

  const charCount = editor?.storage.characterCount.characters() || 0;
  const wordCount = editor?.storage.characterCount.words() || 0;

  return (
    <div className={`mde-root mde-theme-${theme}`} style={{ '--mde-bg': bgColor }}>
      <Toolbar
        editor={editor}
        onSave={handleSave}
        onExportMd={handleExportMd}
        onExportPdf={handleExportPdf}
        onImport={handleImport}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        pageView={pageView}
        onTogglePageView={() => setPageView((p) => !p)}
        bgColor={bgColor}
        setBgColor={setBgColor}
      />

      {findOpen && <FindReplaceBar editor={editor} onClose={() => setFindOpen(false)} />}

      {editor && (
        <BubbleMenu editor={editor} className="mde-bubble-menu">
          <button onClick={() => editor.chain().focus().toggleBold().run()}><b>B</b></button>
          <button onClick={() => editor.chain().focus().toggleItalic().run()}><i>I</i></button>
          <button onClick={() => editor.chain().focus().toggleUnderline().run()}><u>U</u></button>
          <button onClick={() => editor.chain().focus().toggleHighlight().run()}>🖍</button>
        </BubbleMenu>
      )}

      <div className="mde-canvas-scroll">
        <div className={`mde-page ${pageView ? 'mde-page-bordered' : 'mde-page-full'}`}>
          <EditorContent editor={editor} className="mde-prose" />
        </div>
      </div>

      <div className="mde-statusbar">
        <span>{wordCount.toLocaleString()} words</span>
        <span>{charCount.toLocaleString()} characters</span>
        {lastSavedAt && <span>Saved {lastSavedAt.toLocaleTimeString()}</span>}
        <span className="mde-spacer" />
        <span>Markdown-compatible · WYSIWYG</span>
      </div>
    </div>
  );
}

function saveDraft(key, content) {
  try {
    localStorage.setItem(key, content);
  } catch {
    /* ignore quota errors */
  }
}
function loadDraft(key) {
  if (!key) return '';
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}
