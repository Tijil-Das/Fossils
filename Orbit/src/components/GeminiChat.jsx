import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import 'katex/dist/katex.min.css';
import { Send, Bot, X, Loader2, Sparkles, Trash2, ChevronDown, Cpu, Paperclip, FileText, Image as ImageIcon, Wand2, Download, Network, RefreshCw, Globe, ExternalLink, Clock, MessageSquare, ChevronRight, Eye, EyeOff, Info, Check, Pencil, ArrowUp, Pause, Square, Plus, ChevronUp, Copy, MessageCircleQuestion, Settings, Pin } from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { getCustomModels, getModelChangeAction, getAiTheme } from '../utils/store';
import { MODELS } from '../config/models.js';
import { useOllamaSetup } from '../hooks/useOllamaSetup.js';
import { useUIStore } from '../utils/uiStore';
function cn(...inputs) { return twMerge(clsx(inputs)); }

// ── Puter "Bring Your Own Credits" provider ──────────────────────────────
// Model IDs are verified against the Puter API docs examples (April 2026).
// The prefix `puter:` is stripped before calling the REST endpoint.
const PUTER_MODELS = [
    { id: 'puter:gpt-4o',               displayName: 'GPT-4o',               provider: 'puter', providerName: 'Puter (Free)', inputTokenLimit: 128000 },
    { id: 'puter:claude-sonnet-4-5',    displayName: 'Claude Sonnet 4.5',    provider: 'puter', providerName: 'Puter (Free)', inputTokenLimit: 200000 },
    { id: 'puter:claude-sonnet-4',      displayName: 'Claude Sonnet 4',      provider: 'puter', providerName: 'Puter (Free)', inputTokenLimit: 200000 },
    { id: 'puter:gemini-2.5-flash',     displayName: 'Gemini 2.5 Flash',     provider: 'puter', providerName: 'Puter (Free)', inputTokenLimit: 1048576 },
    { id: 'puter:gemini-2.5-flash-lite',displayName: 'Gemini 2.5 Flash Lite',provider: 'puter', providerName: 'Puter (Free)', inputTokenLimit: 1048576 },
    { id: 'puter:gpt-5.4-nano',         displayName: 'GPT-5.4 Nano',         provider: 'puter', providerName: 'Puter (Free)', inputTokenLimit: 128000 },
];
// ─────────────────────────────────────────────────────────────────────────
// Normalize LaTeX delimiters from AI model output so remark-math can render them.
// AI models commonly output \[...\] (block) and \(...\) (inline) but remark-math
// only understands $$...$$ and $...$ by default.
function preprocessMarkdown(text) {
    if (!text) return text;
    return text
        // Block math: \[...\] → $$...$$
        .replace(/\\\[\s*([\s\S]+?)\s*\\\]/g, (_, inner) => `$$${inner}$$`)
        // Inline math: \(...\) → $...$
        .replace(/\\\(\s*([\s\S]+?)\s*\\\)/g, (_, inner) => `$${inner}$`);
}
// Accepted MIME types
const ACCEPTED_TYPES = 'image/*,application/pdf,text/plain,text/csv,video/mp4,video/webm,audio/mpeg,audio/wav,audio/ogg';
function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}
function AttachmentPreview({ att, onRemove }) {
    const isImage = att.mimeType.startsWith('image/');
    return (
        <div className="relative group flex-none">
            {isImage ? (
                <img
                    src={`data:${att.mimeType};base64,${att.data}`}
                    alt={att.name}
                    className="h-16 w-16 object-cover rounded-lg border border-white/10"
                />
            ) : (
                <div className="h-16 w-16 rounded-lg border border-white/10 bg-white/5 flex flex-col items-center justify-center gap-1 px-1">
                    <FileText size={20} className="text-blue-400 flex-none" />
                    <span className="text-[9px] text-white/40 text-center leading-tight truncate w-full text-center">{att.name}</span>
                </div>
            )}
            <button
                onClick={onRemove}
                className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
            >
                <X size={10} />
            </button>
        </div>
    );
}
function MessageAttachments({ parts, onImageClick }) {
    if (!parts) return null;
    const mediaParts = parts.filter(p => p.inline_data);
    if (mediaParts.length === 0) return null;
    return (
        <div className="flex flex-wrap gap-2 mb-2">
            {mediaParts.map((p, i) => {
                const isImage = p.inline_data.mime_type.startsWith('image/');
                return isImage ? (
                    <img
                        key={i}
                        src={`data:${p.inline_data.mime_type};base64,${p.inline_data.data}`}
                        alt="attachment"
                        onClick={() => typeof onImageClick === 'function' && onImageClick(`data:${p.inline_data.mime_type};base64,${p.inline_data.data}`)}
                        className={cn("max-h-48 max-w-full rounded-lg object-contain border border-white/10", onImageClick && "cursor-pointer hover:opacity-90 transition-opacity")}
                    />
                ) : (
                    <div key={i} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/30 border border-white/10 text-xs text-white/60">
                        <FileText size={12} />
                        <span>{p.inline_data.mime_type}</span>
                    </div>
                );
            })}
        </div>
    );
}
// Premium Custom Syntax Highlighting Theme (Clean, Background-free)
const catppuccinMocha = {
    "code[class*=\"language-\"]": { color: "#e1e7f6", background: "#000000", fontFamily: "''Fira Code'', ''Cascadia Code'', ''Consolas'', monospace", fontSize: "13.5px" },
    "pre[class*=\"language-\"]": { color: "#e1e7f6", background: "#000000", padding: "1em", overflow: "auto" },
    "comment": { color: "#6c7086", fontStyle: "italic" },
    "keyword": { color: "#cba6f7" },
    "string": { color: "#a6e3a1" },
    "number": { color: "#fab387" },
    "function": { color: "#89b4fa" },
    "boolean": { color: "#fab387" },
    "operator": { color: "#89dceb" },
    "class-name": { color: "#f38ba8" },
    "builtin": { color: "#89dceb" },
    "punctuation": { color: "#e1e7f6" },
    "variable": { color: "#e1e7f6" },
    "parameter": { color: "#f9e2af" },
    "tag": { color: "#f38ba8" },
    "attr-name": { color: "#cba6f7" },
    "attr-value": { color: "#a6e3a1" },
    "property": { color: "#89b4fa" },
    "constant": { color: "#fab387" },
    // Ensure tokens have no hidden backgrounds
    "span": { background: "transparent", border: "none" }
};

const STARTER_PROMPTS = [
  "Give me a motivation boost",
  "Create a 30-minute study plan",
  "Make a 1-hour focused study routine",
  "Test my general knowledge",
  "Ask me 5 quick quiz questions",
  "Explain a random science concept",
  "Teach me something new in 2 minutes",
  "Give me a brain teaser",
  "Share a memory trick",
  "Give me a quick revision checklist",
  "Explain photosynthesis simply",
  "Explain Newton's laws simply",
  "Explain the periodic table basics",
  "Explain how the internet works",
  "Explain gravity in simple terms",
  "Explain atoms in a fun way",
  "Explain algebra basics",
  "Explain probability basics",
  "Explain the human brain simply",
  "Explain electricity basics",
  "Give me 5 vocabulary words with meanings",
  "Improve my English vocabulary",
  "Give me synonyms for common words",
  "Teach me 5 new phrases",
  "Give me a short grammar lesson",
  "Correct common grammar mistakes",
  "Give me a spelling challenge",
  "Teach me one useful idiom",
  "Give me a sentence improvement exercise",
  "Give me a quick writing tip",
  "Give me a mini mock test",
  "Create a 5-question math quiz",
  "Create a 5-question science quiz",
  "Give me a logic puzzle",
  "Give me a reasoning challenge",
  "Give me a quick aptitude test",
  "Give me a true or false quiz",
  "Give me a rapid-fire quiz",
  "Challenge me with a tricky question",
  "Give me a timed quiz",
  "Give me a study tip",
  "Share a productivity hack",
  "Help me focus right now",
  "Suggest a break activity",
  "Give me a quick relaxation exercise",
  "Teach me a concentration technique",
  "Give me a goal-setting tip",
  "Suggest a study technique",
  "Help me beat procrastination",
  "Give me a confidence boost"
];

function getRandomPrompts(count = 2) {
  const shuffled = [...STARTER_PROMPTS].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
}

const GeminiChat = ({ isOpen, onClose, setCurrentView }) => {
    const [messages, setMessages] = useState([]);
    const { installedModels } = useOllamaSetup();
    const [aiTheme, setAiTheme] = useState(getAiTheme());
    const [input, setInput] = useState('');
    const [zoomedImage, setZoomedImage] = useState(null);
    const [isStreaming, setIsStreaming] = useState(false);
    const [error, setError] = useState(null);
    const [showRawError, setShowRawError] = useState(false);
    const [showScrollButton, setShowScrollButton] = useState(false);
    const [visibleStarterPrompts, setVisibleStarterPrompts] = useState([]);
    const [isLoadingHistory, setIsLoadingHistory] = useState(false);
    
    useEffect(() => {
        if (messages.length === 0) {
            setVisibleStarterPrompts(getRandomPrompts(2));
        }
    }, [messages.length]);

    useEffect(() => {
        if (isOpen) {
            setAiTheme(getAiTheme());
        }
    }, [isOpen]);
    const [isExpanded, setIsExpanded] = useState(false);
    const [agentLogs, setAgentLogs] = useState([]);
    const [showAgentLogs, setShowAgentLogs] = useState(false);
    // Topbar renaming state
    const [isEditingTitle, setIsEditingTitle] = useState(false);
    const [titleDraft, setTitleDraft] = useState('');
    const [editingSidebarId, setEditingSidebarId] = useState(null);
    const [sidebarTitleDraft, setSidebarTitleDraft] = useState('');
    // Draggable and Resizable state
    const [position, setPosition] = useState({ x: null, y: null });
    const [dimensions, setDimensions] = useState({ w: null, h: null });
    const [isDraggingUI, setIsDraggingUI] = useState(false);
    const [isResizing, setIsResizing] = useState(false);
    const [inlineDraft, setInlineDraft] = useState('');
    const dragPosRef = useRef({ startX: 0, startY: 0, initialX: 0, initialY: 0 });
    const modalRef = useRef(null);
    const resizeRef = useRef({ startX: 0, startY: 0, startW: 0, startH: 0, startPosX: 0, startPosY: 0, edge: '' });
    const layoutRef = useRef({ pos: position, dim: dimensions });
    useEffect(() => { layoutRef.current = { pos: position, dim: dimensions }; }, [position, dimensions]);
    const handlePointerDown = (e) => {
        if (e.target.closest('button') || e.target.closest('input') || e.target.closest('select')) return;
        setIsDraggingUI(true);
        const w = dimensions.w !== null ? dimensions.w : (isExpanded ? Math.min(window.innerWidth - 32, 800) : 360);
        const h = dimensions.h !== null ? dimensions.h : (isExpanded ? Math.min(window.innerHeight - 32, 800) : 500);
        const initX = position.x !== null ? position.x : (window.innerWidth - w - 16);
        const initY = position.y !== null ? position.y : (window.innerHeight - h - 16);
        dragPosRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            initialX: initX,
            initialY: initY
        };
        e.target.setPointerCapture(e.pointerId);
    };
    const handlePointerMove = (e) => {
        if (!isDraggingUI) return;
        const dx = e.clientX - dragPosRef.current.startX;
        const dy = e.clientY - dragPosRef.current.startY;
        const w = dimensions.w !== null ? dimensions.w : (isExpanded ? Math.min(window.innerWidth - 32, 800) : 360);
        const h = dimensions.h !== null ? dimensions.h : (isExpanded ? Math.min(window.innerHeight - 32, 800) : 500);
        let newX = dragPosRef.current.initialX + dx;
        let newY = dragPosRef.current.initialY + dy;
        newX = Math.max(0, Math.min(newX, window.innerWidth - w));
        newY = Math.max(0, Math.min(newY, window.innerHeight - h));
        setPosition({ x: newX, y: newY });
    };
    const handlePointerUp = (e) => {
        setIsDraggingUI(false);
        e.target.releasePointerCapture(e.pointerId);
    };
    const handleResizeDown = (e, edge) => {
        setIsResizing(true);
        const w = dimensions.w !== null ? dimensions.w : (isExpanded ? Math.min(window.innerWidth - 32, 800) : 400);
        const h = dimensions.h !== null ? dimensions.h : (isExpanded ? Math.min(window.innerHeight - 32, 800) : 520);
        const posX = position.x !== null ? position.x : (window.innerWidth - w - 16);
        const posY = position.y !== null ? position.y : (window.innerHeight - h - 16);
        resizeRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            startW: w,
            startH: h,
            startPosX: posX,
            startPosY: posY,
            edge
        };
        e.target.setPointerCapture(e.pointerId);
        e.stopPropagation();
    };
    const handleResizeMove = (e) => {
        if (!isResizing) return;
        const dx = e.clientX - resizeRef.current.startX;
        const dy = e.clientY - resizeRef.current.startY;
        const { edge, startW, startH, startPosX, startPosY } = resizeRef.current;
        let newW = startW;
        let newH = startH;
        let newX = startPosX;
        let newY = startPosY;
        const MIN_W = 400;
        const MIN_H = 520;
        if (edge.includes('e')) newW = Math.max(MIN_W, startW + dx);
        if (edge.includes('s')) newH = Math.max(MIN_H, startH + dy);
        if (edge.includes('w')) {
            const possibleW = startW - dx;
            if (possibleW >= MIN_W) {
                newW = possibleW;
                newX = startPosX + dx;
            } else {
                newW = MIN_W;
                newX = startPosX + (startW - MIN_W);
            }
        }
        if (edge.includes('n')) {
            const possibleH = startH - dy;
            if (possibleH >= MIN_H) {
                newH = possibleH;
                newY = startPosY + dy;
            } else {
                newH = MIN_H;
                newY = startPosY + (startH - MIN_H);
            }
        }
        if (newX < 0) {
            newW += newX;
            newX = 0;
        }
        if (newY < 0) {
            newH += newY;
            newY = 0;
        }
        if (newX + newW > window.innerWidth) newW = window.innerWidth - newX;
        if (newY + newH > window.innerHeight) newH = window.innerHeight - newY;
        setDimensions({ w: newW, h: newH });
        setPosition({ x: newX, y: newY });
    };
    const handleResizeUp = (e) => {
        setIsResizing(false);
        e.target.releasePointerCapture(e.pointerId);
    };
    // Save layout preferences when dragging or resizing stops and position/dimensions have initialized
    useEffect(() => {
        if (!isDraggingUI && !isResizing && position.x !== null) {
            try {
                localStorage.setItem('orbit_ai_chat_prefs', JSON.stringify({
                    position,
                    dimensions,
                    isExpanded
                }));
            } catch (e) {
                console.error('Failed to save chat layout preferences', e);
            }
        }
    }, [position, dimensions, isDraggingUI, isResizing, isExpanded]);
    // Handle window resize to keep chat window inside bounds
    useEffect(() => {
        if (!isOpen) return;
        const handleWindowResize = () => {
            const { pos, dim } = layoutRef.current;
            if (pos.x === null || dim.w === null) return;
            let newW = dim.w;
            let newH = dim.h;
            if (newW > window.innerWidth - 16) newW = Math.max(320, window.innerWidth - 16);
            if (newH > window.innerHeight - 16) newH = Math.max(400, window.innerHeight - 16);
            let newX = pos.x;
            let newY = pos.y;
            if (newX + newW > window.innerWidth - 8) newX = window.innerWidth - newW - 8;
            if (newY + newH > window.innerHeight - 8) newY = window.innerHeight - newH - 8;
            if (newX < 8) newX = 8;
            if (newY < 8) newY = 8;
            if (newW !== dim.w || newH !== dim.h) setDimensions({ w: newW, h: newH });
            if (newX !== pos.x || newY !== pos.y) setPosition({ x: newX, y: newY });
        };
        window.addEventListener('resize', handleWindowResize);
        return () => window.removeEventListener('resize', handleWindowResize);
    }, [isOpen]);
    const handleExpandToggle = () => {
        setIsExpanded(v => !v);
        if (!isExpanded) {
            const w = Math.min(window.innerWidth - 32, 800);
            const h = Math.min(window.innerHeight - 32, 800);
            const posX = window.innerWidth - w - 16;
            const posY = window.innerHeight - h - 16;
            setDimensions({ w, h });
            setPosition({ x: posX, y: posY });
        } else {
            const w = 360;
            const h = 500;
            const posX = window.innerWidth - w - 16;
            const posY = window.innerHeight - h - 16;
            setDimensions({ w, h });
            setPosition({ x: posX, y: posY });
        }
    };
    const renderResizeHandles = () => {
        const handleClasses = "absolute z-50 opacity-0 transition-opacity hover:opacity-100 hover:bg-blue-500/50";
        return (
            <>
                <div className={`${handleClasses} top-0 left-2 right-2 h-2 cursor-n-resize`} onPointerDown={e => handleResizeDown(e, 'n')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} bottom-0 left-2 right-2 h-2 cursor-s-resize`} onPointerDown={e => handleResizeDown(e, 's')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} left-0 top-2 bottom-2 w-2 cursor-w-resize`} onPointerDown={e => handleResizeDown(e, 'w')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} right-0 top-2 bottom-2 w-2 cursor-e-resize`} onPointerDown={e => handleResizeDown(e, 'e')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} top-0 left-0 w-3 h-3 cursor-nw-resize`} onPointerDown={e => handleResizeDown(e, 'nw')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} top-0 right-0 w-3 h-3 cursor-ne-resize`} onPointerDown={e => handleResizeDown(e, 'ne')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} bottom-0 left-0 w-3 h-3 cursor-sw-resize`} onPointerDown={e => handleResizeDown(e, 'sw')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
                <div className={`${handleClasses} bottom-0 right-0 w-3 h-3 cursor-se-resize`} onPointerDown={e => handleResizeDown(e, 'se')} onPointerMove={handleResizeMove} onPointerUp={handleResizeUp} onPointerCancel={handleResizeUp} />
            </>
        );
    };
    // Model state
    const [availableModels, setAvailableModels] = useState([]);
    const [activeModel, setActiveModel] = useState('');
    const [modelLimit, setModelLimit] = useState(1000000);
    const [showModelDropdown, setShowModelDropdown] = useState(false);
    const [showSettingsDropdown, setShowSettingsDropdown] = useState(false);
    const [modelDropdownPosition, setModelDropdownPosition] = useState({ left: 0, bottom: '100%', top: 'auto' });
    const [settingsDropdownPosition, setSettingsDropdownPosition] = useState({ right: 12, top: 48 });
    const [isCheckingModels, setIsCheckingModels] = useState(false);
    const [modelSearch, setModelSearch] = useState('');
    const [modelCategory, setModelCategory] = useState('All');
    const modelsFetchedRef = useRef(false); // fetch once per component mount
    const modelSearchRef = useRef(null);
    // Auto-scroll to selected model when dropdown opens
    useEffect(() => {
        if (showModelDropdown && activeModel) {
            setTimeout(() => {
                const safeId = activeModel.replace(/[^a-zA-Z0-9-]/g, '-');
                const el = document.getElementById(`model-btn-${safeId}`);
                if (el) {
                    el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
                }
            }, 50);
        }
    }, [showModelDropdown, activeModel]);
    // Chat history
    const [showHistory, setShowHistory] = useState(false);
    const [chatSessions, setChatSessions] = useState([]);
    const [activeSessionId, setActiveSessionId] = useState(null);
    const [historySearch, setHistorySearch] = useState('');
    const [focusedIndex, setFocusedIndex] = useState(-1);
    const [expandedSessionId, setExpandedSessionId] = useState(null);
    // Cross-account chat inclusion
    // Per-account password prompt state (inline in history panel)
    const [crossPwdTarget, setCrossPwdTarget] = useState(null); // accountName being unlocked
    const [crossPwdInput, setCrossPwdInput] = useState('');
    const [crossPwdError, setCrossPwdError] = useState('');
    const [crossPwdLoading, setCrossPwdLoading] = useState(false);
    const [showCrossPwd, setShowCrossPwd] = useState(false);
    // Chat modes
    const [mindMapMode, setMindMapMode] = useState(false);
    const [webSearchMode, setWebSearchMode] = useState(false);
    const [agentMode, setAgentMode] = useState(false);
    const [isGeneratingMindMap, setIsGeneratingMindMap] = useState(false);
    // Active AI provider (loaded from backend)
    const [activeProvider, setActiveProvider] = useState('gemini');
    // Puter BYOC auth state
    const [puterStatus, setPuterStatus] = useState({ isSignedIn: false, username: null });
    const [puterSignInLoading, setPuterSignInLoading] = useState(false);
    // Attachments state
    const [attachments, setAttachments] = useState([]);
    const [isDragging, setIsDragging] = useState(false);
    // Token state
    const [tokenCount, setTokenCount] = useState(0);
    // Quota state
    const [quota, setQuota] = useState(null); // { source, remainingRequests, limitRequests, resetRequests, localDailyCount }
    const messagesEndRef = useRef(null);
    const inputRef = useRef(null);
    const dropdownRef = useRef(null);
    const fileInputRef = useRef(null);
    const chatAreaRef = useRef(null);  // ref for selection tooltip detection
    const settingsDropdownRef = useRef(null);
    const settingsCogRef = useRef(null);
    const logoRef = useRef(null);
    const activeSessionIdRef = useRef(null);     // kept in sync with activeSessionId
    // Deferred live-counting: skip API call until the user completes their
    // first exchange in the resumed session.
    const loadedMsgCountRef = useRef(0);
    // Context priming state
    const [primingProgress, setPrimingProgress] = useState(null); // { step, total, phase: 'priming' }
    const [inContextCount, setInContextCount] = useState(null); // null = all in context
    // Cold start tracking
    const [streamStartTime, setStreamStartTime] = useState(null);
    const [now, setNow] = useState(Date.now());
    // Feature 1: Message editing
    const [editingIndex, setEditingIndex] = useState(null);   // UI message index being edited
    const [editDraft, setEditDraft] = useState('');            // current textarea value
    // Feature 2: Selection questioning tooltip
    const [selectionTooltip, setSelectionTooltip] = useState(null); // { text, x, y } | null
    const [activeQuote, setActiveQuote] = useState(null); // String | null
    // Update 'now' every second while streaming to drive cold-start UI
    useEffect(() => {
        if (!isStreaming) return;
        const interval = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(interval);
    }, [isStreaming]);
    // On open — list+probe available models (once per mount), load settings & history
    useEffect(() => {
        if (!isOpen) return;
        // Restore saved layout preferences
        try {
            const saved = localStorage.getItem('orbit_ai_chat_prefs');
            if (saved) {
                const prefs = JSON.parse(saved);
                if (typeof prefs.isExpanded === 'boolean') {
                    setIsExpanded(prefs.isExpanded);
                }
                if (prefs.position && typeof prefs.position.x === 'number') {
                    const isExp = typeof prefs.isExpanded === 'boolean' ? prefs.isExpanded : isExpanded;
                    const w = prefs.dimensions?.w || (isExp ? Math.min(window.innerWidth - 32, 800) : 360);
                    const h = prefs.dimensions?.h || (isExp ? Math.min(window.innerHeight - 32, 800) : 500);
                    let safeX = Math.max(0, Math.min(prefs.position.x, window.innerWidth - w));
                    let safeY = Math.max(0, Math.min(prefs.position.y, window.innerHeight - h));
                    setPosition({ x: safeX, y: safeY });
                    if (prefs.dimensions?.w) {
                        setDimensions({ w: prefs.dimensions.w, h: prefs.dimensions.h });
                    }
                }
            }
        } catch (e) {
            console.error('Failed to load chat layout preferences', e);
        }
        // Fetch + probe in one backend call, once per mount
        if (!modelsFetchedRef.current) {
            modelsFetchedRef.current = true;
            setIsCheckingModels(true);
            window.electron.invoke('list-available-models').then(models => {
                if (models?.length > 0) {
                    const customModels = getCustomModels() || {};
                    const orModels = (customModels.openrouter || []).map(m => ({
                        id: m.id,
                        displayName: m.displayName || m.id,
                        provider: 'openrouter',
                        providerName: 'OpenRouter',
                        inputTokenLimit: m.inputTokenLimit || null,
                        outputTokenLimit: m.outputTokenLimit || null,
                        supportsVision: !!m.supportsVision,
                        description: m.description || null,
                        webSearch: !!m.webSearch,
                        mediaImageIn: !!m.mediaImageIn || !!m.supportsVision,
                        mediaImageOut: !!m.mediaImageOut,
                        mediaOtherIn: m.mediaOtherIn || false,
                        mediaOtherOut: m.mediaOtherOut || false,
                    }));
                    const allModels = [...models];
                    for (const cm of orModels) {
                        if (!allModels.find(m => m.id === cm.id)) {
                            allModels.push(cm);
                        }
                    }
                    setAvailableModels(allModels);
                    // Auto-switch if stored model isn't in the available list
                    window.electron.invoke('get-gemini-model').then(storedModel => {
                        const isAvailable = allModels.some(m => m.id === storedModel);
                        if (storedModel && isAvailable) {
                            setActiveModel(storedModel);
                        } else {
                            // Fall back to first available model
                            const fallback = allModels[0];
                            window.electron.invoke('set-gemini-model', fallback.id, { inputTokenLimit: fallback.inputTokenLimit, provider: fallback.provider, supportsVision: fallback.supportsVision, preserveHistory: true });
                            setActiveModel(fallback.id);
                        }
                    });
                }
            }).finally(() => setIsCheckingModels(false));
        } else {
            // Re-open: just reload stored model preference
            window.electron.invoke('get-gemini-model').then(model => {
                if (model) setActiveModel(model);
            });
        }
        window.electron.invoke('get-gemini-history').then(history => {
            if (history?.length > 0) {
                setMessages(history.map(h => ({
                    role: h.role,
                    content: (h.parts || []).find(p => p.text)?.text || '',
                    parts: h.parts || [],
                    sources: h.sources || []
                })));
            }
        });
        window.electron.invoke('get-gemini-daily-count').then(result => {
            setQuota(prev => ({ ...(prev || {}), ...result }));
        });
        // Load active AI provider
        if (window.electron?.aiProvider?.get) {
            window.electron.aiProvider.get().then(p => { if (p) setActiveProvider(p); });
        } else {
            // Fallback: read from invoke if aiProvider bridge not available yet
            window.electron.invoke('get-ai-provider').then(p => { if (p) setActiveProvider(p); }).catch(() => {});
        }
        // Load Puter auth status
        if (window.orbitPuter?.getStatus) {
            window.orbitPuter.getStatus().then(status => {
                setPuterStatus(status || { isSignedIn: false, username: null });
            }).catch(() => {});
        }
        setTimeout(() => inputRef.current?.focus(), 100);
    }, [isOpen]);
    useEffect(() => {
        const m = availableModels.find(m => m.id === activeModel);
        if (m) setModelLimit(m.inputTokenLimit);
    }, [activeModel, availableModels]);
    // Keep refs in sync so IPC listeners can access latest values without stale closures
    useEffect(() => { activeSessionIdRef.current = activeSessionId; }, [activeSessionId]);
    // IPC listeners
    useEffect(() => {
        const handleChunk = ({ text, isDone, sources, cancelled, replaceText }) => {
            setMessages(prev => {
                const arr = [...prev];
                const last = arr[arr.length - 1];
                if (last?.role === 'model') {
                    // Once real text arrives, clear the priming flag on the placeholder
                    const newContent = replaceText ? text : last.content + text;
                    const updated = { ...last, content: newContent, parts: [{ text: newContent }], priming: false };
                    if (isDone && sources?.length) updated.sources = sources;
                    arr[arr.length - 1] = updated;
                } else {
                    arr.push({ role: 'model', content: text, parts: [{ text }], priming: false });
                }
                return arr;
            });
            if (isDone) {
                setIsStreaming(false);
                setStreamStartTime(null);
                setPrimingProgress(null);
                // If the backend cancelled the stream, remove the empty placeholder
                if (cancelled) {
                    setMessages(prev => {
                        const arr = [...prev];
                        const last = arr[arr.length - 1];
                        if (last?.role === 'model' && !last.content) return arr.slice(0, -1);
                        return arr;
                    });
                }
            }
        };
        const handleError = (errOrMsg) => {
            if (errOrMsg && typeof errOrMsg === 'object' && errOrMsg.friendly) {
                setError(errOrMsg);
            } else {
                setError({ friendly: 'Something went wrong. Please try again.', raw: String(errOrMsg || 'Unknown error') });
            }
            setShowRawError(false); setIsStreaming(false); setStreamStartTime(null); setPrimingProgress(null);
        };
        const handleQuota = (q) => setQuota(q);
        const handleTokenUpdate = (payload) => {
            if (typeof payload === 'object' && payload !== null) {
                setTokenCount(payload.count || 0);
            } else {
                setTokenCount(payload || 0);
            }
        };
        const handlePrimingProgress = ({ step, total, phase }) => setPrimingProgress({ step, total, phase });
        const handlePrimingDone = ({ inContextCount: n }) => {
            setPrimingProgress(null);
            // Only update the divider when the backend explicitly reports a new boundary.
            // A null value means "nothing was trimmed this send" — we must NOT clear
            // an existing divider because the context boundary hasn't changed.
            if (n !== null && n !== undefined) setInContextCount(n);
        };
        const handleSessionTitleUpdate = ({ sessionId, title }) => {
            setChatSessions(prev => {
                if (prev.some(s => s.id === sessionId)) {
                    return prev.map(s => s.id === sessionId ? { ...s, title } : s);
                } else {
                    return [{ id: sessionId, title, updatedAt: new Date().toISOString(), messageCount: 2 }, ...prev];
                }
            });
            // If we are currently in a "New Chat" state (null), adopt the newly generated session ID
            if (!activeSessionIdRef.current) {
                setActiveSessionId(sessionId);
            }
            // Refresh to ensure full DB sync
            window.electron.invoke('list-chat-sessions').then(sessions => {
                if (sessions) setChatSessions(sessions);
            });
        };
        const handleAgentChunk = (text) => {
            setMessages(prev => {
                const arr = [...prev];
                const last = arr[arr.length - 1];
                if (last?.role === 'model') {
                    const updated = { ...last, content: last.content + text, parts: [{ text: last.content + text }], priming: false, agentMode: true };
                    arr[arr.length - 1] = updated;
                } else {
                    arr.push({ role: 'model', content: text, parts: [{ text }], priming: false, agentMode: true });
                }
                return arr;
            });
            setIsStreaming(false); // Can set to true if we stream characters, but chunks are easier for now
        };
        const u1 = window.electron.on('gemini-chat-chunk', handleChunk);
        const u2 = window.electron.on('gemini-chat-error', handleError);
        const u3 = window.electron.on('gemini-quota-update', handleQuota);
        const u4 = window.electron.on('gemini-token-count-update', handleTokenUpdate);
        const u5 = window.electron.on('gemini-priming-progress', handlePrimingProgress);
        const u6 = window.electron.on('gemini-priming-done', handlePrimingDone);
        const u7 = window.electron.on('gemini-session-title-update', handleSessionTitleUpdate);
        const u8 = window.electron.on('agent:stream-reply', handleAgentChunk);
        const u9 = window.electron.on('agent:log', (log) => setAgentLogs(prev => [...prev, log]));



        return () => { 
            u1(); u2(); u3(); u4(); u5(); u6(); u7(); u8(); u9(); 
            if (window.ollama?.removeAllListeners) {
                window.ollama.removeAllListeners('ollama:token');
                window.ollama.removeAllListeners('ollama:done');
                window.ollama.removeAllListeners('ollama:error');
            }
            if (window.orbitPuter?.removeAllListeners) {
                window.orbitPuter.removeAllListeners('puter:token');
                window.orbitPuter.removeAllListeners('puter:done');
                window.orbitPuter.removeAllListeners('puter:error');
            }
        };
    }, []);
    // Selection tooltip logic
    useEffect(() => {
        const updateTooltip = () => {
            if (editingIndex !== null) return;
            const sel = window.getSelection();
            if (!sel || sel.isCollapsed || !sel.toString().trim()) {
                if (selectionTooltip) setSelectionTooltip(null);
                return;
            }
            // Check if selection is inside an AI message
            const range = sel.getRangeAt(0);
            let node = range.commonAncestorContainer;
            let insideAI = false;
            while (node && node !== document.body) {
                if (node.nodeType === 1 && node.classList.contains('ai-message-bubble')) {
                    insideAI = true;
                    break;
                }
                node = node.parentNode;
            }
            if (!insideAI) {
                if (selectionTooltip) setSelectionTooltip(null);
                return;
            }
            try {
                const rect = range.getBoundingClientRect();
                const area = chatAreaRef.current;
                if (!area) return;
                const areaRect = area.getBoundingClientRect();
                // Visibility boundaries (clamping Y)
                const tooltipHeight = 44; 
                const padding = 12;
                // Clamp Y to stay within visible chat area, accounting for tooltip height
                // The button is drawn at y - height, so we clamp y to at least (top + height + padding)
                const minY = areaRect.top + tooltipHeight + padding;
                const maxY = areaRect.bottom - padding;
                const clampedY = Math.max(minY, Math.min(rect.top, maxY));
                setSelectionTooltip({
                    text: sel.toString().trim(),
                    x: rect.left + rect.width / 2,
                    y: clampedY,
                    showInput: false,
                });
            } catch {
                setSelectionTooltip(null);
            }
        };
        const handleMouseDown = (e) => {
            if (selectionTooltip && !e.target.closest('.selection-tooltip-pill')) {
                setSelectionTooltip(null);
            }
        };
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') setSelectionTooltip(null);
        };
        // Listen for selection changes globally for persistence issues
        document.addEventListener('selectionchange', updateTooltip);
        document.addEventListener('mousedown', handleMouseDown);
        document.addEventListener('keydown', handleKeyDown);
        const area = chatAreaRef.current;
        if (area) {
            area.addEventListener('mouseup', updateTooltip);
            area.addEventListener('scroll', updateTooltip); // Update while scrolling
        }
        return () => {
            document.removeEventListener('selectionchange', updateTooltip);
            document.removeEventListener('mousedown', handleMouseDown);
            document.removeEventListener('keydown', handleKeyDown);
            if (area) {
                area.removeEventListener('mouseup', updateTooltip);
                area.removeEventListener('scroll', updateTooltip);
            }
        };
    }, [editingIndex, selectionTooltip, isOpen]);
    // Dropdown outside click
    useEffect(() => {
        const handler = (e) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target))
                setShowModelDropdown(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
    }, [messages, isStreaming]);
    // File processing
    const processFiles = useCallback(async (files) => {
        const newAtts = [];
        for (const file of Array.from(files)) {
            try {
                const data = await fileToBase64(file);
                newAtts.push({ name: file.name, mimeType: file.type || 'application/octet-stream', data });
            } catch (e) {
                console.error('Failed to read file:', file.name, e);
            }
        }
        setAttachments(prev => [...prev, ...newAtts]);
    }, []);
    // Drag & drop
    const handleDragOver = (e) => { e.preventDefault(); setIsDragging(true); };
    const handleDragLeave = (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setIsDragging(false); };
    const handleDrop = async (e) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files.length > 0) await processFiles(e.dataTransfer.files);
    };
    // Clipboard paste (images)
    const handlePaste = async (e) => {
        const files = Array.from(e.clipboardData?.files || []);
        if (files.length > 0) { e.preventDefault(); await processFiles(files); }
    };
    const handleSend = async (overrideText = null) => {
        const textToUse = typeof overrideText === 'string' ? overrideText : input;
        if ((!textToUse.trim() && attachments.length === 0) || isStreaming || isGeneratingMindMap || editingIndex !== null) return;
        const userText = textToUse.trim();
        const userAtts = [...attachments];
        setInput('');
        setAttachments([]);
        setError(null);
        // ---- Mind Map Generation Mode ----
        if (mindMapMode) {
            if (!userText) return;
            const userParts = [{ text: userText }];
            setMessages(prev => [
                ...prev,
                { role: 'user', content: userText, parts: userParts },
                { role: 'model', content: '', parts: [], generating: true, type: 'mindmap' }
            ]);
            setIsGeneratingMindMap(true);
            const result = await window.electron.invoke('generate-mind-map', { prompt: userText });
            setIsGeneratingMindMap(false);
            if (!result.success) {
                setError(result.error || 'Mind map generation failed.');
                setMessages(prev => prev.slice(0, prev.length - 1));
                return;
            }
            if (result.quota) setQuota(result.quota);
            setMessages(prev => [
                ...prev.slice(0, prev.length - 1),
                { role: 'model', content: result.html, parts: [{ text: "Mind Map Generated" }], type: 'mindmap' }
            ]);
            return;
        }
        // ---- Normal Chat / Agent Mode ----
        const userParts = [
            ...(userText ? [{ text: userText }] : []),
            ...userAtts.map(a => ({ inline_data: { mime_type: a.mimeType, data: a.data } }))
        ];
        setMessages(prev => [...prev, { role: 'user', content: userText, parts: userParts }]);
        setIsStreaming(true);
        setStreamStartTime(Date.now());
        setAgentLogs([]);
        setShowAgentLogs(false);
        // Add placeholder with priming:true — the priming UI shows until real text arrives
        setMessages(prev => [...prev, { role: 'model', content: '', parts: [], priming: true, agentMode }]);
        if (agentMode) {
            window.electron.send('agent:start-task', userText);
            return;
        }

        const isLocalModel = installedModels?.some(m => m.name === activeModel || `${m.name}:latest` === activeModel || m.name === `${activeModel}:latest`);
        if (isLocalModel && window.ollama) {
            if (window.ollama.removeAllListeners) {
                window.ollama.removeAllListeners('ollama:token');
                window.ollama.removeAllListeners('ollama:done');
                window.ollama.removeAllListeners('ollama:error');
            }

            window.ollama.onToken(text => {
                setMessages(prev => {
                    const arr = [...prev];
                    const last = arr[arr.length - 1];
                    if (last?.role === 'model') {
                        const newContent = last.content + text;
                        arr[arr.length - 1] = { ...last, content: newContent, parts: [{ text: newContent }], priming: false };
                    }
                    return arr;
                });
            });
            window.ollama.onDone(() => {
                setIsStreaming(false);
                setStreamStartTime(null);
                setPrimingProgress(null);
            });
            window.ollama.onError(err => {
                setError({ friendly: 'Local model error.', raw: String(err) });
                setIsStreaming(false);
                setStreamStartTime(null);
                setPrimingProgress(null);
            });

            const ollamaMessages = messages.map(m => ({ role: m.role, content: m.content })).concat({ role: 'user', content: userText });
            window.ollama.chatStream(activeModel, ollamaMessages);
            setActiveQuote(null);
            return;
        }

        const isPuterModel = activeModel.startsWith('puter:');
        if (isPuterModel) {
            if (!puterStatus.isSignedIn) {
                setError({ friendly: 'Sign in with Puter in Settings -> AI Centre to use these free models.', raw: '' });
                setIsStreaming(false);
                setMessages(prev => prev.slice(0, prev.length - 1));
                setPrimingProgress(null);
                return;
            }
            if (window.orbitPuter?.removeAllListeners) {
                window.orbitPuter.removeAllListeners('puter:token');
                window.orbitPuter.removeAllListeners('puter:done');
                window.orbitPuter.removeAllListeners('puter:error');
            }
            window.orbitPuter.onToken(text => {
                setMessages(prev => {
                    const arr = [...prev];
                    const last = arr[arr.length - 1];
                    if (last?.role === 'model') {
                        const newContent = last.content + text;
                        arr[arr.length - 1] = { ...last, content: newContent, parts: [{ text: newContent }], priming: false };
                    }
                    return arr;
                });
            });
            window.orbitPuter.onDone(() => {
                setIsStreaming(false);
                setStreamStartTime(null);
                setPrimingProgress(null);
            });
            window.orbitPuter.onError(errMsg => {
                if (errMsg === 'PUTER_AUTH_EXPIRED') {
                    // Token expired — reset auth state so user sees Sign In again
                    setPuterStatus({ isSignedIn: false, username: null });
                    setError({ friendly: 'Your Puter session expired. Please sign in again using the model selector.', raw: errMsg });
                } else {
                    setError({ friendly: `Puter error: ${errMsg}`, raw: errMsg });
                }
                setIsStreaming(false);
                setStreamStartTime(null);
                setPrimingProgress(null);
            });
            const puterModelName = activeModel.replace(/^puter:/, '');
            const puterMessages = messages
                .map(m => ({ role: m.role === 'model' ? 'assistant' : m.role, content: m.content }))
                .concat({ role: 'user', content: userText });
            window.orbitPuter.chat(puterModelName, puterMessages);
            setActiveQuote(null);
            return;
        }
        // ─────────────────────────────────────────────────────────────────────

        const setupResult = await window.electron.invoke('start-gemini-chat');
        if (!setupResult.success) {
            setError(setupResult.error || 'Failed to connect to Gemini API.');
            setIsStreaming(false); setPrimingProgress(null);
            setMessages(prev => prev.slice(0, prev.length - 1));
            return;
        }
        window.electron.send('send-gemini-message', {
            text: activeQuote ? `Referring to this part of one of your previous responses: "${activeQuote}"\n\n${userText}` : userText,
            attachments: userAtts.map(a => ({ mimeType: a.mimeType, data: a.data })),
            useWebSearch: webSearchMode
        });
        setActiveQuote(null);
    };
    const handleClearChat = async () => {
        await window.electron.invoke('clear-gemini-chat');
        setMessages([]); setTokenCount(0); setAttachments([]); setError(null); setAgentLogs([]);
        setActiveSessionId(null); setPrimingProgress(null); setStreamStartTime(null); setInContextCount(null);
        setEditingIndex(null); setEditDraft(''); setSelectionTooltip(null); setActiveQuote(null);
        loadedMsgCountRef.current = 0;
        // Explicitly trigger spin animation for the new chat greeting
        setTimeout(replaySpin, 50);
    };
    const loadSessions = async () => {
        setIsLoadingHistory(true);
        const sessions = await window.electron.invoke('list-chat-sessions');
        setChatSessions(sessions || []);
        setIsLoadingHistory(false);
    };
    const handleLoadSession = async (sessionId) => {
        setEditingIndex(null); setEditDraft(''); setSelectionTooltip(null);
        const result = await window.electron.invoke('load-chat-session', sessionId);
        if (!result.success) return;
        const msgs = result.history.map(h => ({
            role: h.role,
            content: (h.parts || []).find(p => p.text)?.text || '',
            parts: h.parts || [],
            sources: h.sources || []
        }));
        setMessages(msgs);
        setActiveSessionId(sessionId);
        setError(null); setPrimingProgress(null); setStreamStartTime(null); setInContextCount(null); setAgentLogs([]);
        setShowHistory(false); setExpandedSessionId(null);
        setTokenCount(result.tokenCount || 0);
        loadedMsgCountRef.current = msgs.length;
        if (result.model) setActiveModel(result.model);
        const m = availableModels.find(m => m.id === result.model);
        if (m) setModelLimit(m.inputTokenLimit);
    };
    const handleDeleteSession = async (e, sessionId) => {
        e.stopPropagation();
        const confirmed = await window.electron.invoke('confirm-delete-session', { accountName: null });
        if (!confirmed) return;
        await window.electron.invoke('delete-chat-session', sessionId);
        setChatSessions(prev => prev.filter(s => s.id !== sessionId));
        if (activeSessionId === sessionId) {
            setMessages([]); setActiveSessionId(null);
        }
    };
    const activeSessionTitle = chatSessions.find(s => s.id === activeSessionId)?.title || 'New Chat';
    // ---- History Filtering & Grouping UI logic ----
    const allSessionsComp = [
        ...chatSessions.map(s => ({ ...s, ownerAccount: null }))
    ].sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return new Date(b.createdAt) - new Date(a.createdAt);
    });
    const filteredSessions = allSessionsComp.filter(s => 
        s.title.toLowerCase().includes(historySearch.toLowerCase()) ||
        (s.lastUserMessage && s.lastUserMessage.toLowerCase().includes(historySearch.toLowerCase()))
    );
    const groupSessionsByDate = (sessions) => {
        const groups = {};
        const nowD = new Date();
        const todayStr = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate()).getTime();
        const yesterdayStr = todayStr - 86400000;
        sessions.forEach(s => {
            const createdAtDate = s.createdAt || new Date().toISOString();
            const d = new Date(createdAtDate);
            const dateOnly = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
            let label;
            if (dateOnly === todayStr) label = 'Today';
            else if (dateOnly === yesterdayStr) label = 'Yesterday';
            else if (nowD.getTime() - d.getTime() < 7 * 86400000) label = 'Past 7 Days';
            else if (nowD.getTime() - d.getTime() < 30 * 86400000) label = 'Past 30 Days';
            else label = d.toLocaleDateString([], { month: 'long', year: 'numeric' });
            if (!groups[label]) groups[label] = [];
            groups[label].push(s);
        });
        return groups;
    };
    const groupedSessions = groupSessionsByDate(filteredSessions);
    const handleHistoryKeyDown = (e) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setFocusedIndex(prev => Math.min(prev + 1, filteredSessions.length - 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setFocusedIndex(prev => Math.max(prev - 1, -1));
        } else if (e.key === 'Enter') {
            if (focusedIndex >= 0 && focusedIndex < filteredSessions.length) {
                const s = filteredSessions[focusedIndex];
                handleLoadSession(s.id);
            }
        } else if (e.key === 'Escape') {
            setShowHistory(false);
        }
    };
    // Reset focus index when searching
    useEffect(() => {
        setFocusedIndex(-1);
    }, [historySearch]);
    const handleRenameSubmit = async () => {
        if (!titleDraft.trim() || !activeSessionId) {
            setIsEditingTitle(false);
            return;
        }
        await window.electron.invoke('rename-chat-session', { sessionId: activeSessionId, title: titleDraft.trim() });
        setIsEditingTitle(false);
        setChatSessions(prev => prev.map(s => s.id === activeSessionId ? { ...s, title: titleDraft.trim() } : s));
        loadSessions();
    };
    const handleSidebarRenameSubmit = async (sessionId) => {
        if (!sidebarTitleDraft.trim() || !sessionId) {
            setEditingSidebarId(null);
            return;
        }
        await window.electron.invoke('rename-chat-session', { sessionId, title: sidebarTitleDraft.trim() });
        setChatSessions(prev => prev.map(s => s.id === sessionId ? { ...s, title: sidebarTitleDraft.trim() } : s));
        setEditingSidebarId(null);
        loadSessions();
    };
    const handleTogglePin = async (e, sessionOrId) => {
        if (e) e.stopPropagation();
        if (!sessionOrId) return;
        const sessionId = typeof sessionOrId === 'string' ? sessionOrId : sessionOrId.id;
        const sessionObj = typeof sessionOrId === 'object' ? sessionOrId : chatSessions.find(s => s.id === sessionId);
        const isCurrentlyPinned = sessionObj?.isPinned || false;
        const newPinned = !isCurrentlyPinned;
        setChatSessions(prev => prev.map(s => s.id === sessionId ? { ...s, isPinned: newPinned } : s));
        await window.electron.invoke('toggle-chat-pin', { sessionId, isPinned: newPinned });
        loadSessions(); // sync back
    };
    function formatSessionDate(iso) {
        const d = new Date(iso);
        const now = new Date();
        const diffDays = Math.floor((now - d) / 86400000);
        if (diffDays === 0) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        if (diffDays === 1) return 'Yesterday';
        if (diffDays < 7) return d.toLocaleDateString([], { weekday: 'short' });
        return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    }
    const handleSelectModel = async (modelId, modelEntry, provider) => {
        const limit = modelEntry?.inputTokenLimit ?? modelEntry;
        const supportsVision = modelEntry?.supportsVision ?? undefined;
        setShowModelDropdown(false);
        setActiveModel(modelId);
        setModelLimit(typeof limit === 'number' ? limit : null);
        if (modelEntry && modelEntry.webSearch === false && webSearchMode) {
            setWebSearchMode(false);
        }
        const changeAction = getModelChangeAction();
        const preserveHistory = changeAction === 'keep_context';
        await window.electron.invoke('set-gemini-model', modelId, { 
            inputTokenLimit: typeof limit === 'number' ? limit : null, 
            provider, 
            supportsVision,
            preserveHistory
        });
        if (!preserveHistory) {
            setMessages([]); setTokenCount(0); setAttachments([]); setError(null); setAgentLogs([]);
            setPrimingProgress(null); setStreamStartTime(null); setInContextCount(null);
            setEditingIndex(null); setEditDraft(''); setSelectionTooltip(null);
            loadedMsgCountRef.current = 0;
            setActiveSessionId(null);
            setTimeout(replaySpin, 50);
        }
    };
    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); }
    };
    const tokenPct = modelLimit > 0 ? Math.min((tokenCount / modelLimit) * 100, 100) : 0;
    const tokenBarColor = tokenPct > 85 ? '#ef4444' : tokenPct > 60 ? '#f59e0b' : '#3b82f6';
    // Quota display helpers
    const hasApiQuota = quota?.source === 'api' && quota?.remainingRequests !== null;
    const requestsRemaining = hasApiQuota ? quota.remainingRequests : null;
    const requestsLimit = hasApiQuota ? quota.limitRequests : null;
    const localCount = quota?.localDailyCount ?? 0;
    // Format reset time from HTTP date or duration string
    function formatReset(resetStr) {
        if (!resetStr) return null;
        // Could be seconds (e.g. "60s") or HTTP timestamp
        if (/^\d+s$/.test(resetStr)) return `${resetStr} until reset`;
        try {
            const d = new Date(resetStr);
            if (!isNaN(d)) return `Resets ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        } catch { /* ignore error */ }
        return resetStr;
    }
    useEffect(() => {
        const updatePositions = () => {
            const padding = 16;
            // Model Dropdown
            if (showModelDropdown && dropdownRef.current) {
                const rect = dropdownRef.current.getBoundingClientRect();
                // Estimate widths based on current ordering logic
                const providers = availableModels.reduce((acc, m) => {
                    const p = m.provider || 'gemini';
                    if (!acc.includes(p)) acc.push(p);
                    return acc;
                }, []);
                let dropdownWidth = 430; // Default
                if (providers.length <= 1) dropdownWidth = 260;
                else if (providers.length === 2) dropdownWidth = 360;
                let left = 0;
                let bottom = 'calc(100% + 8px)';
                let top = 'auto';
                // Horizontal clamping
                if (rect.left + dropdownWidth > window.innerWidth - padding) {
                    left = (window.innerWidth - padding) - (rect.left + dropdownWidth);
                }
                if (rect.left + left < padding) {
                    left = padding - rect.left;
                }
                // Vertical flipping (simplified check)
                if (rect.top < 450) { 
                    bottom = 'auto';
                    top = 'calc(100% + 8px)';
                }
                setModelDropdownPosition({ left, bottom, top });
            }
            // Settings Dropdown - keep it simple as it's small
            if (showSettingsDropdown && settingsCogRef.current) {
                const rect = settingsCogRef.current.getBoundingClientRect();
                const dropdownWidth = 176;
                let right = 12;
                if (rect.right + 12 > window.innerWidth - padding) {
                   // No-op for now as it's already tight
                }
                setSettingsDropdownPosition({ right, top: 48 });
            }
        };
        updatePositions();
        window.addEventListener('resize', updatePositions);
        return () => window.removeEventListener('resize', updatePositions);
    }, [showModelDropdown, showSettingsDropdown, position, availableModels.length]);
    const replaySpin = () => {
        const el = logoRef.current;
        if (!el) return;
        el.style.animation = 'none';
        // Logo stays visible (default opacity from class)
        setTimeout(() => {
            if (!logoRef.current) return;
            void logoRef.current.offsetWidth; // force reflow
            logoRef.current.style.animation = 'spin 1.4s cubic-bezier(1, 1, 0.02, 1) 1 forwards';
        }, 600);
    };
    useEffect(() => {
        if (isOpen && messages.length === 0) {
            replaySpin();
        }
    }, [isOpen, messages.length]);
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (settingsDropdownRef.current && !settingsDropdownRef.current.contains(e.target) && !e.target.closest('.settings-cog-btn')) {
                setShowSettingsDropdown(false);
            }
        };
        if (showSettingsDropdown) {
            document.addEventListener('mousedown', handleClickOutside);
        }
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [showSettingsDropdown]);
    if (!isOpen) return null;
    return (
        <>
            <style>
                {`
                    @keyframes spin {
                        from { transform: rotate(0deg); }
                        to   { transform: rotate(360deg); }
                    }
                `}
            </style>
            {/* Invisible backdrop to dismiss on click outside */}
            <div 
                className="fixed inset-0 z-[999] bg-transparent" 
                onClick={onClose} 
            />
            <div
                className={cn(
                    "fixed z-[1000] flex flex-col shadow-2xl rounded-2xl",
                    (!isDraggingUI && !isResizing) && "transition-all duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
                    "bg-[#111113] border border-white/10",
                    showModelDropdown || showSettingsDropdown ? "overflow-visible" : "overflow-hidden"
                )}
                style={{
                    left: position.x !== null ? `${position.x}px` : undefined,
                    top: position.y !== null ? `${position.y}px` : undefined,
                    width: dimensions.w !== null ? `${dimensions.w}px` : (isExpanded ? 'min(800px, calc(100vw - 2rem))' : '360px'),
                    height: dimensions.h !== null ? `${dimensions.h}px` : (isExpanded ? 'min(800px, calc(100vh - 2rem))' : '500px'),
                    ...(position.x === null ? { bottom: '1rem', right: '1rem' } : {})
                }}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
            >
            {renderResizeHandles()}
            {/* Zoomed Image Modal */}
            {zoomedImage && (
                <div 
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200 cursor-pointer text-white"
                    onClick={() => setZoomedImage(null)}
                >
                    <button 
                        className="absolute top-6 right-6 p-2 bg-black/50 hover:bg-white/20 rounded-full transition-colors z-50 text-white"
                        onClick={(e) => { e.stopPropagation(); setZoomedImage(null); }}
                    >
                        <X size={24} />
                    </button>
                    <img 
                        src={zoomedImage} 
                        alt="Zoomed attachment" 
                        className="max-w-[95%] max-h-[95%] object-contain rounded-lg shadow-[0_0_50px_rgba(0,0,0,0.5)] animate-in zoom-in-95 duration-200 cursor-default"
                        onClick={e => e.stopPropagation()}
                    />
                </div>
            )}
            {/* Drag overlay */}
            {isDragging && (
                <div className="absolute inset-0 z-50 bg-blue-500/20 border-2 border-dashed border-blue-400 rounded-none flex items-center justify-center pointer-events-none">
                    <div className="text-center">
                        <ImageIcon size={40} className="text-blue-400 mx-auto mb-2" />
                        <p className="text-blue-300 font-medium">Drop files here</p>
                        <p className="text-blue-400/60 text-sm">Images, PDFs, text files…</p>
                    </div>
                </div>
            )}
            {/* Top Header */}
            <div 
                className="flex-none h-14 px-4 flex items-center justify-between border-b border-white/10 select-none rounded-t-2xl z-10"
                style={{ backgroundColor: aiTheme.topBar, cursor: isDraggingUI ? 'grabbing' : 'grab' }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
            >
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 flex items-center justify-center flex-none">
                        <img src="/AI Logo.png" alt="Orbit AI" className="w-full h-full object-cover rounded-full pointer-events-none" />
                    </div>
                    <div className="flex flex-col gap-0.5 flex-1 min-w-0 mr-4 shrink" style={{ WebkitAppRegion: 'no-drag' }}>
                        {isEditingTitle ? (
                            <div className="flex items-center gap-2">
                                <input
                                    autoFocus
                                    className="bg-white/10 border border-white/20 text-white text-[15px] font-medium px-2 py-0.5 rounded outline-none w-full max-w-[300px]"
                                    value={titleDraft}
                                    onChange={(e) => setTitleDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') handleRenameSubmit();
                                        if (e.key === 'Escape') setIsEditingTitle(false);
                                    }}
                                    onBlur={() => handleRenameSubmit()}
                                />
                                <button onMouseDown={(e) => { e.preventDefault(); handleRenameSubmit(); }} className="p-1 rounded text-white/50 hover:text-green-400 hover:bg-white/10 transition-colors">
                                    <Check size={14} />
                                </button>
                            </div>
                        ) : (
                            <div className="flex items-center gap-2 group w-max max-w-full">
                                <h2 className="text-white font-medium text-[14px] truncate cursor-default" title={activeSessionTitle}>
                                    {activeSessionTitle}
                                </h2>
                                {activeSessionId && (
                                    <div className="flex items-center gap-0.5">
                                        <button
                                            onClick={() => handleTogglePin(null, activeSessionId)}
                                            className={cn("p-1 rounded transition-colors cursor-pointer", chatSessions.find(x => x.id === activeSessionId)?.isPinned ? "text-yellow-400" : "text-white/20 hover:text-white hover:bg-white/10")}
                                            title={chatSessions.find(x => x.id === activeSessionId)?.isPinned ? "Unpin chat" : "Pin chat"}
                                        >
                                            <Pin size={12} fill={chatSessions.find(x => x.id === activeSessionId)?.isPinned ? "currentColor" : "none"} />
                                        </button>
                                        <button 
                                            onClick={() => { setTitleDraft(activeSessionTitle); setIsEditingTitle(true); }}
                                            className="p-1 rounded text-white/0 group-hover:text-white/40 hover:!text-white hover:bg-white/10 transition-colors"
                                            title="Rename chat"
                                        >
                                            <Pencil size={11} />
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}
                        <p className="text-white/40 text-[11px] cursor-default leading-tight">Orbit AI Assistant</p>
                    </div>
                </div>
                <div className="flex items-center gap-1" style={{ WebkitAppRegion: 'no-drag' }}>
                    <button
                        ref={settingsCogRef}
                        onClick={() => setShowSettingsDropdown(v => !v)}
                        className={cn("p-2 rounded-lg transition-colors settings-cog-btn", showSettingsDropdown ? "text-white/80 bg-white/10" : "text-white/40 hover:text-white hover:bg-white/10")}
                        title="Settings"
                    >
                        <Settings size={16} />
                    </button>
                    <button
                        onClick={() => { setShowHistory(v => !v); if (!showHistory) loadSessions(); }}
                        className={cn("p-2 rounded-lg transition-colors", showHistory ? "text-white/80 bg-white/10" : "text-white/40 hover:text-white hover:bg-white/10")}
                        title="Chat history"
                    >
                        <MessageSquare size={16} />
                    </button>
                    <button 
                        onClick={handleClearChat} 
                        className="p-2 rounded-lg text-white/50 hover:text-white hover:bg-white/10 transition-colors" 
                        title="New chat"
                    >
                        <Plus size={16} />
                    </button>
                </div>
            </div>
            {/* Settings Dropdown */}
            {showSettingsDropdown && (
                <div 
                    ref={settingsDropdownRef}
                    className="absolute w-44 bg-[#18181b] border border-white/10 rounded-xl shadow-2xl z-[70] overflow-hidden animate-in fade-in zoom-in-95 duration-200"
                    style={{ 
                        right: settingsDropdownPosition.right, 
                        top: settingsDropdownPosition.top 
                    }}
                >
                    <button 
                        onClick={() => {
                            setShowSettingsDropdown(false);
                            onClose();
                            if (setCurrentView) setCurrentView('settings');
                            useUIStore.getState().setSettingsNavigation({ tab: 'account' });
                        }}
                        className="w-full px-4 py-2.5 text-left text-[13px] text-white/70 hover:text-white hover:bg-white/5 flex items-center gap-2 transition-colors group"
                    >
                        <Settings size={14} className="opacity-60 group-hover:opacity-100 transition-opacity" />
                        Settings
                    </button>
                    <button 
                        onClick={() => {
                            setShowSettingsDropdown(false);
                            onClose();
                            if (setCurrentView) setCurrentView('settings');
                            useUIStore.getState().setSettingsNavigation({ tab: 'theme', activeThemeTab: 'ai' });
                        }}
                        className="w-full px-4 py-2.5 text-left text-[13px] text-white/70 hover:text-white hover:bg-white/5 flex items-center gap-2 transition-colors group"
                    >
                        <div className="w-3.5 h-3.5 rounded-full bg-gradient-to-tr from-blue-500 to-purple-500 opacity-60 group-hover:opacity-100 transition-opacity" />
                        Colour theme
                    </button>
                </div>
            )}
            {/* Chat History Modal */}
            {showHistory && (
                <div 
                    className="absolute inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-md animate-in fade-in duration-300 pointer-events-auto"
                    onMouseDown={() => { setShowHistory(false); setExpandedSessionId(null); }}
                >
                    <div 
                        className="relative w-[85%] h-[85%] max-w-md max-h-[580px] border border-white/10 rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-300"
                        style={{ backgroundColor: aiTheme.aiBg }}
                        onMouseDown={e => e.stopPropagation()}
                        onClick={e => e.stopPropagation()}
                    >
                        {/* Search Header */}
                        <div className="p-5 pb-4 border-b border-white/10">
                            <div className="flex items-center justify-between mb-3 px-1">
                                <span className="text-[13px] font-semibold text-white/80 tracking-wide">Past Conversations</span>
                                <span className="text-[11px] font-medium text-white/40 bg-white/5 border border-white/10 px-2.5 py-0.5 rounded-full">Total Chats: {allSessionsComp.length}</span>
                            </div>
                            <div className="relative group">
                                <MessageSquare className="absolute left-4 top-1/2 -translate-y-1/2 text-white/20 group-focus-within:text-blue-400 transition-colors" size={18} />
                                <input 
                                    autoFocus
                                    placeholder="Search your conversations..."
                                    className="w-full pl-11 pr-4 py-3 bg-white/5 border border-white/10 rounded-2xl outline-none text-white text-[15px] focus:border-blue-500/50 focus:bg-white/8 transition-all"
                                    value={historySearch}
                                    onChange={e => setHistorySearch(e.target.value)}
                                    onKeyDown={handleHistoryKeyDown}
                                />
                                {historySearch && (
                                    <button 
                                        onClick={() => setHistorySearch('')}
                                        className="absolute right-4 top-1/2 -translate-y-1/2 text-white/20 hover:text-white transition-colors"
                                    >
                                        <X size={14} />
                                    </button>
                                )}
                            </div>
                        </div>
                        {/* List Content */}
                        <div
                            className="flex-1 overflow-y-auto px-2 py-4 space-y-8 custom-scrollbar"
                        >
                            {isLoadingHistory ? (
                                <div className="flex flex-col items-center justify-center py-24 space-y-4">
                                    <div className="relative">
                                        <div className="w-12 h-12 rounded-full border-2 border-white/5" />
                                        <Loader2 className="absolute inset-0 w-12 h-12 text-blue-500 animate-spin" />
                                    </div>
                                    <p className="text-[13px] font-medium text-white/40 animate-pulse">Loading conversations...</p>
                                </div>
                            ) : Object.entries(groupedSessions).length === 0 ? (
                                <div className="text-center py-16 space-y-3">
                                    <div className="w-16 h-16 rounded-2xl bg-white/5 flex items-center justify-center mx-auto mb-4 border border-white/5">
                                        <MessageSquare className="text-white/10" size={32} />
                                    </div>
                                    <p className="text-white/40 font-medium">No results found</p>
                                    <p className="text-white/20 text-xs px-12">We couldn't find any chats matching "{historySearch}"</p>
                                </div>
                            ) : (
                                Object.entries(groupedSessions).map(([label, sessions]) => (
                                    <div key={label} className="space-y-1">
                                        <h3 className="px-5 text-[10px] font-bold text-white/20 uppercase tracking-widest mb-3">{label}</h3>
                                        <div className="space-y-0.5">
                                            {sessions.map(s => {
                                                const globalIdx = filteredSessions.findIndex(fs => fs.id === s.id);
                                                const isFocused = focusedIndex === globalIdx;
                                                const isActive = activeSessionId === s.id;
                                                return (
                                                    <div
                                                        key={s.id}
                                                        onClick={() => handleLoadSession(s.id)}
                                                        className={cn(
                                                            "mx-6 px-4 py-3 rounded-2xl text-left flex items-start gap-3 transition-all cursor-pointer group",
                                                            isActive ? "bg-blue-600/10 border-blue-500/20 shadow-[inset_0_0_0_1px_rgba(59,130,246,0.2)]" : "hover:bg-white/5",
                                                            isFocused && !isActive && "bg-white/5 ring-1 ring-white/10"
                                                        )}
                                                    >
                                                        <div className="flex-1 min-w-0">
                                                            {editingSidebarId === s.id ? (
                                                                <input
                                                                    autoFocus
                                                                    value={sidebarTitleDraft}
                                                                    onChange={e => setSidebarTitleDraft(e.target.value)}
                                                                    onKeyDown={e => {
                                                                        if (e.key === 'Enter') { e.stopPropagation(); handleSidebarRenameSubmit(s.id); }
                                                                        if (e.key === 'Escape') { e.stopPropagation(); setEditingSidebarId(null); }
                                                                    }}
                                                                    onBlur={() => handleSidebarRenameSubmit(s.id)}
                                                                    onClick={e => e.stopPropagation()}
                                                                    className="w-full bg-black/50 text-white text-[14px] font-medium px-2 py-0.5 -ml-2 rounded outline-none border border-blue-500/50 focus:border-blue-400"
                                                                />
                                                            ) : (
                                                                <p className={cn(
                                                                    "text-[14px] font-medium truncate",
                                                                    isActive ? "text-blue-400" : "text-white/90 group-hover:text-white"
                                                                )}>
                                                                    {s.title}
                                                                </p>
                                                            )}
                                                            <div className="flex items-center flex-nowrap gap-x-4 mt-0.5">
                                                                <p className="text-[11px] text-white/30 whitespace-nowrap">
                                                                    {formatSessionDate(s.createdAt)} • {s.messageCount} {s.messageCount === 1 ? 'message' : 'messages'}
                                                                </p>
                                                                {s.lastUserMessage && (
                                                                    <button 
                                                                        onClick={(e) => { e.stopPropagation(); setExpandedSessionId(expandedSessionId === s.id ? null : s.id); }}
                                                                        className="text-[10px] font-bold text-blue-400 hover:text-blue-300 uppercase tracking-wider flex items-center gap-1 shrink-0 transition-colors"
                                                                    >
                                                                        <ChevronDown size={11} className={cn("transition-transform duration-200", expandedSessionId === s.id && "rotate-180")} />
                                                                        LAST MESSAGE
                                                                    </button>
                                                                )}
                                                            </div>
                                                            {s.lastUserMessage && expandedSessionId === s.id && (
                                                                <p className="text-[11px] text-white/50 leading-relaxed max-w-full animate-in fade-in slide-in-from-top-1 duration-200 line-clamp-4 mt-2.5 pl-3 border-l-2 border-blue-500/20">
                                                                    {s.lastUserMessage}
                                                                </p>
                                                            )}
                                                        </div>
                                                        <div className={cn("flex items-center gap-1 transition-all", s.isPinned ? "opacity-100" : "opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0")}>
                                                            <button 
                                                                onClick={(e) => handleTogglePin(e, s)}
                                                                className={cn("p-1.5 rounded-lg transition-colors", s.isPinned ? "text-yellow-400 hover:bg-white/10" : "text-white/30 hover:text-white hover:bg-white/10")}
                                                                title={s.isPinned ? "Unpin chat" : "Pin chat"}
                                                            >
                                                                <Pin size={13} fill={s.isPinned ? "currentColor" : "none"} />
                                                            </button>
                                                            <button 
                                                                onClick={(e) => { e.stopPropagation(); setSidebarTitleDraft(s.title); setEditingSidebarId(s.id); }}
                                                                className="p-1.5 rounded-lg text-white/30 hover:text-white hover:bg-white/10"
                                                            >
                                                                <Pencil size={13} />
                                                            </button>
                                                            <button 
                                                                onClick={(e) => handleDeleteSession(e, s.id)}
                                                                className="p-1.5 rounded-lg text-white/30 hover:text-red-400 hover:bg-red-500/10"
                                                            >
                                                                <Trash2 size={13} />
                                                            </button>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                        {/* Footer Overlay (Fade) */}
                        <div className="h-4 bg-gradient-to-t from-[#111113] to-transparent shrink-0 pointer-events-none" />
                    </div>
                </div>
            )}
            {/* Error Banner */}
            {error && (
                <div className="bg-red-500/20 border-b border-red-500/20 p-3 text-red-200 text-sm flex flex-col gap-2">
                    <div className="flex items-start gap-2">
                        <div className="mt-0.5">⚠️</div>
                        <div className="flex-1">
                            <p className="font-medium text-red-100">
                                {error.friendly || String(error)}
                                {error.upgradeUrl && (
                                    <> &mdash; <a
                                        href={error.upgradeUrl}
                                        onClick={e => { e.preventDefault(); window.electron?.openExternal?.(error.upgradeUrl); }}
                                        className="underline text-red-200 hover:text-white transition-colors cursor-pointer"
                                        title={error.upgradeUrl}
                                    >Billing</a></>
                                )}
                            </p>
                            {error.raw && (
                                <button
                                    onClick={() => setShowRawError(!showRawError)}
                                    className="text-xs text-red-300 hover:text-red-100 mt-1 flex items-center gap-1 transition-colors outline-none"
                                >
                                    {showRawError ? 'Hide Raw Error' : 'Show Raw Error Message'}
                                    <ChevronDown size={12} className={cn("transition-transform", showRawError && "rotate-180")} />
                                </button>
                            )}
                        </div>
                        <button onClick={() => { setError(null); setShowRawError(false); }} className="text-red-400 hover:text-red-200 mt-0.5"><X size={14} /></button>
                    </div>
                    {showRawError && error.raw && (
                        <div className="mt-2 text-[11px] bg-black/40 p-2 rounded border border-red-500/20 max-h-48 flex overflow-hidden">
                            <div className="overflow-y-auto custom-scrollbar flex-1 w-full">
                                <pre className="text-red-300 font-mono whitespace-pre-wrap break-all w-full">{error.raw}</pre>
                            </div>
                        </div>
                    )}
                </div>
            )}
            {/* Chat Area */}
            <div
                ref={chatAreaRef}
                onScroll={(e) => {
                    const { scrollTop, scrollHeight, clientHeight } = e.target;
                    setShowScrollButton(scrollHeight - scrollTop - clientHeight > 100);
                }}
                className={cn(
                    "flex-1 custom-scrollbar",
                    messages.length > 0 ? "overflow-y-auto p-4" : "overflow-hidden p-0",
                    !isStreaming && "scroll-smooth"
                )}
            >
                {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-6 text-white/40">
                        <img 
                            ref={logoRef}
                            src="/AI Logo.png" 
                            alt="Orbit Logo" 
                            className="w-14 h-14 object-contain rounded-full mb-6 opacity-90 shadow-[0_0_20px_rgba(59,130,246,0.3)]" 
                        />
                        <h3 className="text-[17px] font-medium text-white/80 mb-2">How can I help you today?</h3>
                        <p className="text-[13px] opacity-70">Ask questions, analyze images, or paste a file — I'm here to help.</p>
                        <div className="mt-8 flex flex-wrap justify-center gap-2">
                            {visibleStarterPrompts.map(prompt => (
                                <button key={prompt} onClick={() => handleSend(prompt)}
                                    className="px-4 py-2 rounded-2xl bg-white/5 border border-white/10 hover:bg-white/10 transition-colors text-[13px] font-medium text-white/80 shrink-0">
                                    {prompt}
                                </button>
                            ))}
                        </div>
                        <p className="mt-12 text-[11px] text-zinc-500/50">Tip: Drop images or files directly into this window</p>
                    </div>
                ) : (
                    <div className="w-full mx-auto flex flex-col gap-2 pb-2" style={{ maxWidth: '600px' }}>
                        {(() => {
                            // contextBoundaryIdx: first index that IS in context. Messages before it are faded.
                        const contextBoundaryIdx = (inContextCount !== null && inContextCount < messages.length)
                            ? messages.length - inContextCount
                            : -1;
                        return messages.map((msg, idx) => (
                            <React.Fragment key={idx}>
                                {/* Context boundary divider — shown just before the first in-context message */}
                                {contextBoundaryIdx > 0 && idx === contextBoundaryIdx && (
                                    <div className="flex items-center gap-3 my-2 px-1">
                                        <div className="flex-1 h-px bg-white/10" />
                                        <span className="text-[10px] text-white/25 whitespace-nowrap flex items-center gap-1">
                                            <Clock size={9} />&nbsp;Earlier messages are outside current context
                                        </span>
                                        <div className="flex-1 h-px bg-white/10" />
                                    </div>
                                )}
                                <div className={cn(
                                    "flex flex-col transition-opacity duration-300",
                                    msg.role === 'user' ? "max-w-[85%] items-end ml-auto" : "w-full items-start mr-auto",
                                    contextBoundaryIdx > 0 && idx < contextBoundaryIdx && "opacity-30 pointer-events-none",
                                    idx > 0 && msg.role === 'user' && messages[idx-1].role === 'model' && "mt-10"
                                )}>
                                    <div className={cn("flex items-center gap-3 group/msg", msg.role === 'user' ? "flex-row-reverse" : "flex-row", "w-full")}>
                                        {/* User message: wrap with relative container for bubble */}
                                        {msg.role === 'user' ? (
                                            <>
                                                <div className="relative min-w-0 max-w-fit flex flex-col">
                                                    {editingIndex === idx ? (
                                                        // ── Inline edit mode ──
                                                        <div className="flex flex-col gap-2 min-w-[240px] max-w-full">
                                                            <textarea
                                                                autoFocus
                                                                value={editDraft}
                                                                onChange={e => setEditDraft(e.target.value)}
                                                                onKeyDown={async e => {
                                                                    if (e.key === 'Escape') {
                                                                        setEditingIndex(null);
                                                                    } else if (e.key === 'Enter' && !e.shiftKey) {
                                                                        e.preventDefault();
                                                                        if (!editDraft.trim() || isStreaming) return;
                                                                        const histIdx = idx * 2;
                                                                        const newText = editDraft.trim();
                                                                        setEditingIndex(null);
                                                                        const editedUserParts = [{ text: newText }];
                                                                        setMessages(prev => [
                                                                            ...prev.slice(0, idx),
                                                                            { role: 'user', content: newText, parts: editedUserParts },
                                                                        ]);
                                                                        setIsStreaming(true);
                                                                        setStreamStartTime(Date.now());
                                                                        setError(null);
                                                                        setMessages(prev => [...prev, { role: 'model', content: '', parts: [], priming: true }]);
                                                                        const result = await window.electron.invoke('edit-message', {
                                                                            sessionId: activeSessionId,
                                                                            messageIndex: histIdx,
                                                                            newContent: newText,
                                                                        });
                                                                        if (!result?.success) {
                                                                            setIsStreaming(false);
                                                                            setError({ friendly: result?.error || 'Edit failed. Please try again.', raw: result?.error || '' });
                                                                            setMessages(prev => prev.slice(0, -1));
                                                                        }
                                                                    }
                                                                }}
                                                                className="w-full px-3 py-2 rounded-xl bg-blue-700/80 text-white text-sm resize-none border border-blue-400/40 focus:outline-none focus:border-blue-300 min-h-[60px]"
                                                                rows={3}
                                                            />
                                                            <div className="flex gap-2 justify-end">
                                                                <button
                                                                    onClick={() => setEditingIndex(null)}
                                                                    className="px-3 py-1 text-xs rounded-lg bg-white/10 text-white/60 hover:bg-white/20 transition-colors"
                                                                >Cancel</button>
                                                                <button
                                                                    disabled={!editDraft.trim() || isStreaming}
                                                                    onClick={async () => {
                                                                        if (!editDraft.trim() || isStreaming) return;
                                                                        const histIdx = idx * 2; // UI idx → history array idx
                                                                        const newText = editDraft.trim();
                                                                        setEditingIndex(null);
                                                                        // Optimistic UI: truncate messages after edited message
                                                                        const editedUserParts = [{ text: newText }];
                                                                        setMessages(prev => [
                                                                            ...prev.slice(0, idx),
                                                                            { role: 'user', content: newText, parts: editedUserParts },
                                                                        ]);
                                                                        setIsStreaming(true);
                                                                        setStreamStartTime(Date.now());
                                                                        setError(null);
                                                                        setMessages(prev => [...prev, { role: 'model', content: '', parts: [], priming: true }]);
                                                                        const result = await window.electron.invoke('edit-message', {
                                                                            sessionId: activeSessionId,
                                                                            messageIndex: histIdx,
                                                                            newContent: newText,
                                                                        });
                                                                        if (!result?.success) {
                                                                            setIsStreaming(false);
                                                                            setError({ friendly: result?.error || 'Edit failed. Please try again.', raw: result?.error || '' });
                                                                            // Roll back optimistic update
                                                                            setMessages(prev => prev.slice(0, -1)); // remove priming placeholder
                                                                        }
                                                                    }}
                                                                    className="px-3 py-1 text-xs rounded-lg bg-blue-600 text-white hover:bg-blue-500 disabled:opacity-40 transition-colors"
                                                                >Send</button>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        // ── Normal display ──
                                                        <div 
                                                            className={cn("px-4 py-3 rounded-2xl text-[14px] leading-relaxed text-white shadow-md overflow-x-auto min-w-0 break-words border border-white/5")}
                                                            style={{ backgroundColor: aiTheme.userBubble }}
                                                        >
                                                            <MessageAttachments parts={msg.parts} onImageClick={setZoomedImage} />
                                                            {msg.content && (
                                                                (() => {
                                                                    const match = typeof msg.content === 'string' ? msg.content.match(/^Referring to this part of one of your previous responses: "([\s\S]*?)"\n\n([\s\S]*)$/) : null;
                                                                    if (match) {
                                                                        return (
                                                                            <div className="flex flex-col gap-1.5 pb-0.5">
                                                                                <div 
                                                                                    className="text-[12px] text-white/50 border-l-2 border-white/20 pl-2.5 truncate cursor-pointer hover:border-white/40 hover:text-white/70 transition-colors select-none"
                                                                                    title="Click to locate original response"
                                                                                    onClick={() => {
                                                                                        const quoteRaw = match[1].trim();
                                                                                        const bubbles = document.querySelectorAll('.ai-message-bubble');
                                                                                        let targetBubble = null;
                                                                                        for (const bubble of bubbles) {
                                                                                            if (bubble.textContent.replace(/\s+/g, ' ').includes(quoteRaw.replace(/\s+/g, ' '))) {
                                                                                                targetBubble = bubble;
                                                                                                break;
                                                                                            }
                                                                                        }
                                                                                        if (targetBubble) {
                                                                                            targetBubble.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                                                                            const sel = window.getSelection();
                                                                                            sel.removeAllRanges();
                                                                                            const range = document.createRange();
                                                                                            range.setStart(targetBubble, 0);
                                                                                            range.collapse(true);
                                                                                            sel.addRange(range);
                                                                                            let searchStr = quoteRaw;
                                                                                            if (searchStr.includes('\n')) {
                                                                                                searchStr = searchStr.split('\n').reduce((a, b) => a.length > b.length ? a : b).trim();
                                                                                            }
                                                                                            const found = window.find(searchStr, false, false, false, false, false, false);
                                                                                            if (found && sel.rangeCount > 0) {
                                                                                                const foundRange = sel.getRangeAt(0).cloneRange();
                                                                                                if (typeof CSS !== 'undefined' && CSS.highlights) {
                                                                                                    const highlight = new Highlight(foundRange);
                                                                                                    CSS.highlights.set('quote-pulse', highlight);
                                                                                                    sel.removeAllRanges();
                                                                                                    if (!document.getElementById('quote-pulse-style')) {
                                                                                                        const style = document.createElement('style');
                                                                                                        style.id = 'quote-pulse-style';
                                                                                                        style.textContent = `
                                                                                                            ::highlight(quote-pulse) {
                                                                                                                background-color: rgba(59, 130, 246, var(--pulse-opacity, 0.4));
                                                                                                            }
                                                                                                        `;
                                                                                                        document.head.appendChild(style);
                                                                                                    }
                                                                                                    const start = performance.now();
                                                                                                    const duration = 5000;
                                                                                                    const animate = (time) => {
                                                                                                        const elapsed = time - start;
                                                                                                        if (elapsed >= duration) {
                                                                                                            CSS.highlights.delete('quote-pulse');
                                                                                                            targetBubble.style.removeProperty('--pulse-opacity');
                                                                                                            targetBubble.style.transform = '';
                                                                                                            return;
                                                                                                        }
                                                                                                        const opacity = ((Math.sin(elapsed / 1000 * Math.PI * 2 - Math.PI/2) + 1) / 2 * 0.5).toFixed(3);
                                                                                                        targetBubble.style.setProperty('--pulse-opacity', opacity);
                                                                                                        targetBubble.style.transform = `scale(${1 + opacity * 0.0001})`; // force repaint
                                                                                                        requestAnimationFrame(animate);
                                                                                                    };
                                                                                                    requestAnimationFrame(animate);
                                                                                                } else {
                                                                                                    setTimeout(() => sel.removeAllRanges(), 5000);
                                                                                                }
                                                                                            } else {
                                                                                                const origBg = targetBubble.style.backgroundColor;
                                                                                                const origRadius = targetBubble.style.borderRadius;
                                                                                                const origPadding = targetBubble.style.padding;
                                                                                                targetBubble.style.transition = 'border-radius 0.3s, padding 0.3s';
                                                                                                targetBubble.style.borderRadius = '8px';
                                                                                                targetBubble.style.padding = '8px';
                                                                                                const start = performance.now();
                                                                                                const duration = 5000;
                                                                                                const animate = (time) => {
                                                                                                    const elapsed = time - start;
                                                                                                    if (elapsed >= duration) {
                                                                                                        targetBubble.style.backgroundColor = origBg;
                                                                                                        targetBubble.style.borderRadius = origRadius;
                                                                                                        targetBubble.style.padding = origPadding;
                                                                                                        return;
                                                                                                    }
                                                                                                    const opacity = ((Math.sin(elapsed / 1000 * Math.PI * 2 - Math.PI/2) + 1) / 2 * 0.25).toFixed(3);
                                                                                                    targetBubble.style.backgroundColor = `rgba(59, 130, 246, ${opacity})`;
                                                                                                    requestAnimationFrame(animate);
                                                                                                };
                                                                                                requestAnimationFrame(animate);
                                                                                            }
                                                                                        }
                                                                                    }}
                                                                                >
                                                                                    "{match[1]}"
                                                                                </div>
                                                                                <div className="whitespace-pre-wrap">{match[2]}</div>
                                                                            </div>
                                                                        );
                                                                    }
                                                                    return <div className="whitespace-pre-wrap">{msg.content}</div>;
                                                                })()
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                                {/* Tool buttons — hover-only, hidden when streaming this exchange */}
                                                {!(isStreaming && idx === messages.length - 2) && (
                                                    <div className="flex-none flex items-center gap-0.5 opacity-0 group-hover/msg:opacity-100 transition-opacity whitespace-nowrap">
                                                        <button
                                                            onClick={() => {
                                                                navigator.clipboard.writeText(msg.content || '');
                                                            }}
                                                            className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/10 transition-all"
                                                            title="Copy message"
                                                        >
                                                            <Copy size={13} />
                                                        </button>
                                                        <button
                                                            onClick={async () => {
                                                                if (isStreaming) return;
                                                                const histIdx = idx * 2;
                                                                const newText = msg.content || '';
                                                                const editedUserParts = [{ text: newText }];
                                                                setMessages(prev => [
                                                                    ...prev.slice(0, idx),
                                                                    { role: 'user', content: newText, parts: editedUserParts },
                                                                ]);
                                                                setIsStreaming(true);
                                                                setStreamStartTime(Date.now());
                                                                setError(null);
                                                                setMessages(prev => [...prev, { role: 'model', content: '', parts: [], priming: true }]);
                                                                const result = await window.electron.invoke('edit-message', {
                                                                    sessionId: activeSessionId,
                                                                    messageIndex: histIdx,
                                                                    newContent: newText,
                                                                });
                                                                if (!result?.success) {
                                                                    setIsStreaming(false);
                                                                    setError({ friendly: result?.error || 'Retry failed. Please try again.', raw: result?.error || '' });
                                                                    setMessages(prev => prev.slice(0, -1));
                                                                }
                                                            }}
                                                            className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/10 transition-all"
                                                            title="Regenerate/Retry"
                                                        >
                                                            <RefreshCw size={13} />
                                                        </button>
                                                        <button
                                                            onClick={() => { setEditingIndex(idx); setEditDraft(msg.content || ''); }}
                                                            className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/10 transition-all"
                                                            title="Edit this message"
                                                        >
                                                            <Pencil size={13} />
                                                        </button>
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            // ── AI message bubble ──
                                            <div className="ai-message-bubble py-3 text-[14px] leading-relaxed text-white/90 min-w-0 w-full">
                                                <MessageAttachments parts={msg.parts} onImageClick={setZoomedImage} />
                                                {msg.generating && isGeneratingMindMap && idx === messages.length - 1 ? (
                                                    <div className="mt-1 flex items-center">
                                                        <img src="/Active AI.png" alt="AI Thinking" className="w-7 h-7 object-cover rounded-full ai-thinking shadow-sm shadow-black/50" />
                                                    </div>
                                                ) : msg.type === 'mindmap' && !msg.generating ? (
                                                    <div className="w-full flex-1">
                                                        <div className="bg-black/40 rounded-t-lg px-3 py-1.5 border border-white/10 border-b-0 flex items-center gap-2">
                                                            <Network size={14} className="text-purple-400" />
                                                            <span className="text-xs font-medium text-purple-300">Generated Mind Map</span>
                                                        </div>
                                                        <iframe srcDoc={msg.content} className="w-full min-h-[400px] border border-white/10 rounded-b-lg bg-white" sandbox="allow-scripts" title="Mind Map" />
                                                    </div>
                                                ) : msg.role === 'model' && msg.content === '' && !msg.parts?.some(p => p.inline_data) && isStreaming && idx === messages.length - 1 ? (
                                                    msg.priming && primingProgress ? (
                                                        <div className="flex flex-col gap-2 min-w-[180px]">
                                                            <div className="w-full h-0.5 bg-white/10 rounded-full overflow-hidden">
                                                                <div
                                                                    className="h-full bg-blue-500/70 rounded-full transition-all duration-500"
                                                                    style={{ width: `${Math.round((primingProgress.step / primingProgress.total) * 100)}%` }}
                                                                />
                                                            </div>
                                                            <div className="mt-1 flex items-center">
                                                                <img src="/Active AI.png" alt="AI Thinking" className="w-7 h-7 object-cover rounded-full ai-thinking shadow-sm shadow-black/50" />
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="mt-1 flex items-center">
                                                            <img src="/Active AI.png" alt="AI Thinking" className="w-7 h-7 object-cover rounded-full ai-thinking shadow-sm shadow-black/50" />
                                                        </div>
                                                    )
                                                ) : (
                                                    <div className="flex flex-col min-w-0 w-full">
                                                        <div className="markdown-body text-sm min-w-0 w-full">
                                                            <ReactMarkdown 
                                                                remarkPlugins={[remarkGfm, remarkMath]} 
                                                                rehypePlugins={[rehypeKatex]}
                                                                components={{
                                                                    pre({children}) {
                                                                        return React.createElement(React.Fragment, null, children);
                                                                    },
                                                                    code({node, inline, className, children, ...props}) {
                                                                        const match = /language-(\w+)/.exec(className || '');
                                                                        const language = match ? match[1] : null;
                                                                        const isBlock = !inline && (language || String(children).includes('\n'));
                                                                        if (isBlock) {
                                                                            const [isCopied, setIsCopied] = React.useState(false);
                                                                            const content = String(children || '').replace(/\n$/, '');
                                                                            const LANG_LABELS = {
                                                                                js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript',
                                                                                py: 'Python', python: 'Python', java: 'Java', c: 'C', cpp: 'C++', csharp: 'C#',
                                                                                go: 'Go', rust: 'Rust', ruby: 'Ruby', php: 'PHP', swift: 'Swift', kotlin: 'Kotlin',
                                                                                bash: 'Bash', sh: 'Shell', shell: 'Shell', zsh: 'Shell', fish: 'Shell',
                                                                                cmd: 'CMD', bat: 'Batch', powershell: 'PowerShell', ps1: 'PowerShell',
                                                                                html: 'HTML', css: 'CSS', scss: 'SCSS', sass: 'SASS', json: 'JSON',
                                                                                yaml: 'YAML', yml: 'YAML', xml: 'XML', sql: 'SQL', graphql: 'GraphQL',
                                                                                r: 'R', matlab: 'MATLAB', lua: 'Lua', perl: 'Perl', scala: 'Scala',
                                                                                dart: 'Dart', elixir: 'Elixir', haskell: 'Haskell', jsx: 'JSX', tsx: 'TSX',
                                                                                toml: 'TOML', ini: 'INI', plaintext: 'Text', text: 'Text',
                                                                            };
                                                                            const langLabel = language ? (LANG_LABELS[language.toLowerCase()] || (language.charAt(0).toUpperCase() + language.slice(1).toLowerCase())) : 'Text';
                                                                            const handleCopy = () => {
                                                                                navigator.clipboard.writeText(content);
                                                                                setIsCopied(true);
                                                                                setTimeout(() => setIsCopied(false), 2000);
                                                                            };
                                                                            return (
                                                                                <div className="relative group/code my-4 overflow-hidden rounded-xl border border-white/10 bg-black shadow-2xl">
                                                                                    <div className="flex items-center justify-between px-4 py-0 bg-white/10 border-b border-white/10">
                                                                                        <span className="text-[11px] font-mono text-white tracking-wider">{langLabel}</span>
                                                                                        <button
                                                                                            onClick={handleCopy}
                                                                                            className={cn(
                                                                                                "flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] transition-all",
                                                                                                isCopied ? "text-green-400 bg-green-500/10" : "text-white hover:bg-white/10"
                                                                                            )}
                                                                                        >
                                                                                            {isCopied ? <><Check size={11} /> Copied</> : <><Copy size={11} /> Copy</>}
                                                                                        </button>
                                                                                    </div>
                                                                                    <div className="p-0 overflow-x-auto text-[13px] custom-scrollbar leading-relaxed text-blue-200" style={{ textAlign: 'left' }}>
                                                                                        <SyntaxHighlighter
                                                                                            style={catppuccinMocha}
                                                                                            language={language || 'text'}
                                                                                            PreTag="div"
                                                                                            useInlineStyles={true}
                                                                                            customStyle={{ background: '#000000', margin: 0, padding: '16px', borderRadius: '0 0 10px 10px' }}
                                                                                            codeTagProps={{ style: { background: 'transparent', padding: 0, margin: 0 } }}
                                                                                        >
                                                                                            {content}
                                                                                        </SyntaxHighlighter>
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        }
                                                                        return (
                                                                            <code {...props} className={cn(className, "px-1.5 py-0.5 rounded-md bg-white/10 text-blue-200 font-mono text-[13px]")}>
                                                                                {children}
                                                                            </code>
                                                                        );
                                                                    }
                                                                }}
                                                            >
                                                                {preprocessMarkdown(msg.content)}
                                                            </ReactMarkdown>
                                                        </div>
                                                        {isStreaming && idx === messages.length - 1 && (
                                                            <div className="mt-3 flex items-center">
                                                                <img src="/Active AI.png" alt="AI Thinking" className="w-7 h-7 object-cover rounded-full ai-thinking shadow-sm" />
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    {msg.sources?.length > 0 && (
                                        <div className="mt-3 pt-3 border-t border-white/10">
                                            <p className="text-[10px] text-white/40 uppercase tracking-wider font-semibold mb-2 flex items-center gap-1.5"><Globe size={10} /> Sources</p>
                                            <div className="flex flex-wrap gap-2">
                                                {msg.sources.map((s, i) => {
                                                    let domain = s.uri;
                                                    try { domain = new URL(s.uri).hostname.replace(/^www\./, ''); } catch (e) {}
                                                    let hash = 0;
                                                    for (let j = 0; j < domain.length; j++) hash = domain.charCodeAt(j) + ((hash << 5) - hash);
                                                    hash = Math.abs(hash);
                                                    const COLORS = [
                                                        { bg: "bg-purple-500/10", border: "border-purple-500/20", hover: "hover:bg-purple-500/20", textMain: "text-purple-200", textSub: "text-purple-400" },
                                                        { bg: "bg-emerald-500/10", border: "border-emerald-500/20", hover: "hover:bg-emerald-500/20", textMain: "text-emerald-200", textSub: "text-emerald-400" },
                                                        { bg: "bg-rose-500/10", border: "border-rose-500/20", hover: "hover:bg-rose-500/20", textMain: "text-rose-200", textSub: "text-rose-400" },
                                                        { bg: "bg-amber-500/10", border: "border-amber-500/20", hover: "hover:bg-amber-500/20", textMain: "text-amber-200", textSub: "text-amber-400" },
                                                        { bg: "bg-cyan-500/10", border: "border-cyan-500/20", hover: "hover:bg-cyan-500/20", textMain: "text-cyan-200", textSub: "text-cyan-400" },
                                                        { bg: "bg-fuchsia-500/10", border: "border-fuchsia-500/20", hover: "hover:bg-fuchsia-500/20", textMain: "text-fuchsia-200", textSub: "text-fuchsia-400" },
                                                    ];
                                                    const c = COLORS[hash % COLORS.length];
                                                    return (
                                                        <button 
                                                            key={i} 
                                                            onClick={e => { e.preventDefault(); window.electron?.openExternal?.(s.uri); }}
                                                            className={cn("flex items-center gap-2 px-2.5 py-1.5 rounded-md border transition-colors text-left max-w-[200px]", c.bg, c.border, c.hover)}
                                                            title={s.uri}
                                                        >
                                                            <Globe size={12} className={cn("flex-none", c.textSub)} />
                                                            <div className="flex flex-col min-w-0">
                                                                <span className={cn("text-[11px] font-medium truncate mb-0.5", c.textMain)}>{s.title || domain}</span>
                                                                <span className={cn("text-[9px] truncate", c.textSub)}>{domain}</span>
                                                            </div>
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </React.Fragment>
                        ));
                    })()}
                    </div>
                )}
                <div ref={messagesEndRef} className="h-4" />
            </div>

            {/* Scroll to Bottom Button Wrapper */}
            <div className="relative w-full h-0 flex items-center justify-center z-50">
                <div className={cn(
                    "absolute bottom-4 flex transition-all duration-300 pointer-events-auto",
                    showScrollButton ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4 pointer-events-none"
                )}>
                    <button
                        onClick={() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })}
                        className="p-2 bg-black/60 backdrop-blur-md rounded-full border border-white/20 text-white/70 hover:text-white shadow-[0_4px_15px_rgba(0,0,0,0.5)] transition-all"
                    >
                        <ChevronDown size={18} />
                    </button>
                </div>
            </div>
            {/* Selection Questioning Tooltip */}
            {selectionTooltip && (
                <div
                    className="selection-tooltip-pill flex items-center justify-center gap-2"
                    style={{
                        position: 'fixed',
                        zIndex: 9000,
                        top: selectionTooltip.y - (selectionTooltip.showInput ? 60 : 44),
                        left: selectionTooltip.x,
                        transform: 'translateX(-50%)',
                        background: '#18181b',
                        border: '1px solid #3f3f46',
                        borderRadius: selectionTooltip.showInput ? 12 : 9999,
                        padding: selectionTooltip.showInput ? '8px' : '5px 14px',
                        boxShadow: '0 4px 20px rgba(0,0,0,0.5)',
                        pointerEvents: 'auto',
                    }}
                >
                    {!selectionTooltip.showInput ? (
                        <button
                            onClick={() => {
                                setActiveQuote(selectionTooltip.text);
                                setSelectionTooltip(null);
                                // Auto-focus the main input
                                setTimeout(() => inputRef.current?.focus(), 50);
                            }}
                            className="flex items-center gap-1.5 text-xs font-medium text-zinc-200 bg-transparent border-none cursor-pointer whitespace-nowrap p-0 m-0 hover:text-white"
                        >
                            <MessageCircleQuestion size={14} className="text-blue-400" />
                            <span>Ask Question</span>
                        </button>
                    ) : null}
                </div>
            )}
            {/* Agent Logs Drawer */}
            {agentMode && agentLogs.length > 0 && (
                <div className="flex-none px-4 pt-0 pb-1">
                    <button 
                        onClick={() => setShowAgentLogs(!showAgentLogs)}
                        className="w-full flex items-center justify-between px-3 py-2 bg-amber-500/10 border border-amber-500/20 rounded-t-xl hover:bg-amber-500/20 transition-colors"
                    >
                        <div className="flex items-center gap-2 text-amber-300">
                            <Cpu size={14} />
                            <span className="text-xs font-medium">Agent Log ({agentLogs.length})</span>
                        </div>
                        <ChevronDown size={14} className={cn("text-amber-400/50 transition-transform duration-300", showAgentLogs ? "rotate-180" : "rotate-0")} />
                    </button>
                    <div className={cn(
                        "overflow-hidden transition-all duration-300 ease-in-out bg-black/40 border-x border-b border-amber-500/20 rounded-b-xl flex flex-col",
                        showAgentLogs ? "max-h-64" : "max-h-0 border-b-0"
                    )}>
                        <div className="p-3 overflow-y-auto max-h-64 custom-scrollbar flex flex-col gap-2">
                            {agentLogs.map((log, i) => (
                                <div key={i} className="flex gap-2 text-[11px] font-mono">
                                    <span className="text-white/20 flex-none">{new Date(log.timestamp).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute:'2-digit', second:'2-digit' })}</span>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-amber-300/80 break-words">{log.message}</p>
                                        {log.data && (
                                            <pre className="mt-1 p-1.5 bg-black/50 rounded border border-white/5 text-white/50 overflow-x-auto whitespace-pre-wrap">
                                                {JSON.stringify(log.data, null, 2)}
                                            </pre>
                                        )}
                                    </div>
                                </div>
                            ))}
                            <div ref={el => el?.scrollIntoView({ behavior: 'smooth' })} />
                        </div>
                    </div>
                </div>
            )}
            {/* Input Area */}
            <div 
                className="flex-none p-0 rounded-b-2xl z-10 relative border-t border-white/10 flex flex-col"
                style={{ backgroundColor: aiTheme.inputArea }}
            >
                {/* Attachment previews */}
                {attachments.length > 0 && (
                    <div className="flex gap-2 flex-wrap px-3 py-2 border-b border-white/5">
                        {attachments.map((att, i) => (
                            <AttachmentPreview key={i} att={att} onRemove={() => setAttachments(prev => prev.filter((_, j) => j !== i))} />
                        ))}
                    </div>
                )}
                {attachments.length > 0 && activeProvider !== 'gemini' && (() => {
                    const providerVision = { groq: true, mistral: true };
                    if (!providerVision[activeProvider]) {
                        return (
                            <div className="mx-2 mt-2 px-2 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300/80 text-xs flex items-center gap-2">
                                <span>⚠</span>
                                <span><b>{activeProvider}</b> doesn't support file attachments — files will be noted as text.</span>
                            </div>
                        );
                    }
                    return null;
                })()}
                {activeQuote && (
                    <div className="mx-4 mt-2 px-3 py-2 bg-black/20 border-l-2 border-blue-500/50 rounded flex items-start gap-2 relative group-quote">
                        <div className="flex-1 min-w-0">
                            <span className="text-[10px] text-blue-400 font-bold uppercase tracking-wider block mb-0.5">Quoting Response</span>
                            <p className="text-xs text-white/60 italic truncate">"{activeQuote}"</p>
                        </div>
                        <button 
                            onClick={() => setActiveQuote(null)}
                            className="text-white/20 hover:text-white/60 transition-colors"
                            title="Remove quote"
                        >
                            <X size={14} />
                        </button>
                    </div>
                )}
                <textarea
                    ref={inputRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    onPaste={handlePaste}
                    placeholder={
                        editingIndex !== null ? 'Finish editing above before sending…' :
                        isGeneratingMindMap ? 'Generating mind map…' :
                        isStreaming ? (agentMode ? 'Agent is thinking/acting…' : 'AI is typing…') :
                        webSearchMode ? 'Ask anything — I\'ll search the web…' :
                        agentMode ? 'Command the Agent(ex: Create a Note an Write an Essay in it...)' :
                        'Ask Orbit AI Anything…'
                    }
                    disabled={isStreaming || isGeneratingMindMap || editingIndex !== null}
                    className="w-full bg-transparent text-white placeholder-white/30 px-4 py-2 outline-none resize-none max-h-32 min-h-[40px] text-[13px]"
                    style={{ fieldSizing: 'content' }}
                    rows={1}
                />
                <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={ACCEPTED_TYPES}
                    className="hidden"
                    onChange={e => { if (e.target.files?.length) processFiles(e.target.files); e.target.value = ''; }}
                />
                <div className="flex items-center justify-between px-2 pb-1.5">
                    <div className="flex items-center gap-2">
                        {/* Interactive Tools Pill */}
                        <div 
                            className="flex items-center gap-0.5 px-1 py-1 rounded-full border border-white/10 ml-1 shadow-sm h-[28px]"
                            style={{ backgroundColor: aiTheme.pillOptions }}
                        >
                            <button
                                onClick={() => fileInputRef.current?.click()}
                                className={cn("p-1 rounded-full transition-all duration-200", attachments.length > 0 ? "text-blue-400 bg-blue-400/10 shadow-[0_0_10px_rgba(96,165,250,0.2)]" : "text-white/40 hover:text-white hover:bg-white/10")}
                                title="Attach Files (Media)"
                            >
                                <Paperclip size={13} />
                            </button>
                            <button
                                onClick={() => {
                                    const activeModelObj = availableModels.find(m => m.id === activeModel);
                                    if (activeModelObj?.webSearch) {
                                        setWebSearchMode(v => !v);
                                        if (!webSearchMode) setAgentMode(false);
                                    }
                                }}
                                className={cn("p-1 rounded-full transition-all duration-200", webSearchMode ? "text-blue-400 bg-blue-400/10 shadow-[0_0_10px_rgba(96,165,250,0.2)]" : "text-white/40 hover:text-white hover:bg-white/10")}
                                title="Web Search"
                            >
                                <Globe size={13} />
                            </button>
                            <button
                                onClick={() => {
                                    setAgentMode(v => !v);
                                    if (!agentMode) setWebSearchMode(false);
                                }}
                                className={cn("p-1 rounded-full transition-all duration-200", agentMode ? "text-amber-400 bg-amber-400/10 shadow-[0_0_10px_rgba(251,191,36,0.2)]" : "text-white/40 hover:text-white hover:bg-white/10")}
                                title="Agent Mode"
                            >
                                <Wand2 size={13} />
                            </button>
                        </div>
                        {/* Model Selector */}
                        <div className="relative" ref={dropdownRef}>
                            <button
                                onClick={() => setShowModelDropdown(v => !v)}
                                className="flex items-center justify-between w-[145px] px-2 py-1 rounded-full text-[11px] font-medium text-white/60 hover:text-white border border-white/10 transition-all hover:brightness-110"
                                style={{ backgroundColor: aiTheme.modelPill }}
                            >
                                <span className="truncate flex-1 text-left mr-2">
                                    {(() => {
                                        const m = availableModels.find(m => m.id === activeModel)
                                            || PUTER_MODELS.find(m => m.id === activeModel);
                                        if (!m) return activeModel;
                                        let shortName = '';
                                        if (m.provider === 'gemini') shortName = 'Google AI Studio';
                                        else if (m.provider === 'groq') shortName = 'Groq';
                                        else if (m.provider === 'mistral') shortName = 'Mistral';
                                        else if (m.provider === 'openrouter') shortName = 'OpenRouter';
                                        else if (m.provider === 'puter') shortName = 'Puter (Free)';
                                        else shortName = m.providerName;
                                        return shortName ? `${m.displayName || m.id} (${shortName})` : (m.displayName || m.id);
                                    })()}
                                </span>
                                <ChevronUp size={9} className={cn("transition-transform flex-none", showModelDropdown && "rotate-180")} />
                            </button>
                            {showModelDropdown && (() => {
                                // Group models by provider, preserving provider order
                                const PROVIDER_ORDER = ['gemini', 'groq', 'mistral', 'openrouter', 'puter'];
                                const PROVIDER_META = {
                                    gemini:    { name: 'Google AI Studio', logo: '/googleaistudio.png' },
                                    groq:      { name: 'Groq',             logo: '/groq.png' },
                                    mistral:   { name: 'Mistral AI',       logo: '/mistralai.png' },
                                    openrouter:{ name: 'OpenRouter',       logo: '/openrouter.png' },
                                    puter:     { name: 'Puter (Free)',      logo: '/puter.png' },
                                };
                                // Filter available models based on selected category before processing fuzzy search and grouping
                                let categoryFilteredModels = availableModels;
                                if (modelCategory !== 'All') {
                                    categoryFilteredModels = availableModels.filter(m => {
                                        switch (modelCategory) {
                                            case 'Web Search': return !!m.webSearch;
                                            case 'Input: Image': return !!m.mediaImageIn;
                                            case 'Input: Audio': return typeof m.mediaOtherIn === 'string' && m.mediaOtherIn.includes('Audio');
                                            case 'Input: Video': return typeof m.mediaOtherIn === 'string' && m.mediaOtherIn.includes('Video');
                                            case 'Input: Others': return !!m.mediaOtherIn && (typeof m.mediaOtherIn !== 'string' || (!m.mediaOtherIn.includes('Audio') && !m.mediaOtherIn.includes('Video')));
                                            case 'Output: Image': return !!m.mediaImageOut;
                                            case 'Output: Audio': return typeof m.mediaOtherOut === 'string' && m.mediaOtherOut.includes('Audio');
                                            case 'Output: Video': return typeof m.mediaOtherOut === 'string' && m.mediaOtherOut.includes('Video');
                                            case 'Output: Others': return !!m.mediaOtherOut && (typeof m.mediaOtherOut !== 'string' || (!m.mediaOtherOut.includes('Audio') && !m.mediaOtherOut.includes('Video')));
                                            default: return true;
                                        }
                                    });
                                }
                                // Always include Puter models (sign-in happens inline per-model)
                                const modelsWithPuter = [
                                    ...categoryFilteredModels.filter(m => m.provider !== 'puter'),
                                    ...PUTER_MODELS,
                                ];
                                // Build ordered list of providers that have models
                                const grouped = {};
                                for (const m of modelsWithPuter) {
                                    const p = m.provider || 'gemini';
                                    if (!grouped[p]) grouped[p] = [];
                                    grouped[p].push(m);
                                }
                                const orderedProviders = [
                                    ...PROVIDER_ORDER.filter(p => grouped[p]?.length),
                                    ...Object.keys(grouped).filter(p => !PROVIDER_ORDER.includes(p) && grouped[p]?.length),
                                ];
                                // Fuzzy search: score each model by how well query matches displayName/id
                                const searchQuery = modelSearch.trim().toLowerCase();
                                const fuzzyScore = (text, q) => {
                                    if (!q) return 0;
                                    const t = text.toLowerCase();
                                    if (t === q) return 100;
                                    if (t.startsWith(q)) return 80;
                                    if (t.includes(q)) return 60;
                                    // character-by-character subsequence score
                                    let qi = 0, score = 0;
                                    for (let ti = 0; ti < t.length && qi < q.length; ti++) {
                                        if (t[ti] === q[qi]) { score++; qi++; }
                                    }
                                    return qi === q.length ? (score / t.length) * 40 : 0;
                                };
                                const searchResults = searchQuery
                                    ? categoryFilteredModels
                                        .map(m => {
                                            let baseScore = Math.max(
                                                fuzzyScore(m.displayName || m.id, searchQuery),
                                                fuzzyScore(m.id, searchQuery),
                                                fuzzyScore((PROVIDER_META[m.provider] || {}).name || m.provider, searchQuery)
                                            );
                                            // Smart Attribute Boosting
                                            if (baseScore === 0) {
                                                const attrs = [];
                                                if (m.supportsVision || m.mediaImageIn) attrs.push('vision', 'image', 'picture');
                                                if (typeof m.mediaOtherIn === 'string' && m.mediaOtherIn.includes('Audio')) attrs.push('audio', 'voice', 'sound', 'listen');
                                                if (typeof m.mediaOtherIn === 'string' && m.mediaOtherIn.includes('Video')) attrs.push('video');
                                                if (m.webSearch) attrs.push('search', 'web', 'internet', 'online', 'google');
                                                // Context matching like '128k'
                                                if (m.inputTokenLimit) {
                                                    const kVal = Math.floor(m.inputTokenLimit / 1000) + 'k';
                                                    const mVal = (m.inputTokenLimit / 1000000).toFixed(1).replace('.0', '') + 'm';
                                                    attrs.push(kVal, mVal, 'context', 'memory');
                                                }
                                                // Semantic speed/size synonyms
                                                const idLower = m.id.toLowerCase();
                                                if (idLower.includes('flash') || idLower.includes('haiku') || idLower.includes('mini') || idLower.includes('lite') || idLower.includes('8b') || idLower.includes('7b') || idLower.includes('1.5b') || idLower.includes('3b')) {
                                                    attrs.push('fast', 'small', 'quick', 'cheap');
                                                }
                                                if (idLower.includes('pro') || idLower.includes('opus') || idLower.includes('large') || idLower.includes('70b') || idLower.includes('72b') || idLower.includes('max') || idLower.includes('sonnet')) {
                                                    attrs.push('large', 'smart', 'best', 'huge', 'capable', 'code', 'coding');
                                                }
                                                if (attrs.some(a => a === searchQuery || a.includes(searchQuery) || searchQuery.includes(a))) {
                                                    baseScore = 50; // Semantic fallback score
                                                }
                                            }
                                            return { ...m, _score: baseScore };
                                        })
                                        .filter(m => m._score > 0)
                                        .sort((a, b) => (b._score - a._score) || (b.inputTokenLimit || 0) - (a.inputTokenLimit || 0)) // Also sort large contexts if score is equal
                                    : null;
                                let dropdownWidth = undefined; 
                                if (orderedProviders.length <= 1) {
                                    dropdownWidth = 260; // Tightest fit for 1 column + header UI
                                } else if (orderedProviders.length === 2) {
                                    dropdownWidth = 360; // Tightest fit for 2 columns + header UI
                                } else if (orderedProviders.length >= 3) {
                                    dropdownWidth = 185 * 2 + 60; // Fixed width to trigger horizontal scroll when 3+
                                }
                                return (
                                    <div className="absolute bg-[#18181b] flex flex-col border border-[#3f3f46] rounded-xl shadow-2xl z-50 overflow-hidden"
                                        style={{ 
                                            width: dropdownWidth, 
                                            maxWidth: '90vw',
                                            left: modelDropdownPosition.left,
                                            bottom: modelDropdownPosition.bottom,
                                            top: modelDropdownPosition.top
                                        }}>
                                        {/* Header with search */}
                                        <div className="px-3 py-2 border-b border-[#3f3f46] flex flex-wrap sm:flex-nowrap items-center gap-2 flex-none bg-[#18181b]">
                                            <input
                                                ref={modelSearchRef}
                                                type="text"
                                                value={modelSearch}
                                                onChange={e => setModelSearch(e.target.value)}
                                                placeholder="Search..."
                                                className="flex-1 min-w-[80px] bg-[#27272a] border border-[#3f3f46] rounded-lg px-2.5 py-1 text-[12px] text-[#e4e4e7] placeholder-[#71717a] outline-none focus:border-[#52525b] transition-colors"
                                            />
                                            <div className="flex-none">
                                                <select
                                                    value={modelCategory}
                                                    onChange={e => setModelCategory(e.target.value)}
                                                    className="w-auto bg-[#27272a] border border-[#3f3f46] rounded-lg px-2 py-1 text-[11px] text-[#e4e4e7] outline-none focus:border-[#52525b] transition-colors cursor-pointer"
                                                >
                                                    {["All", "Web Search", "Input: Image", "Input: Audio", "Input: Video", "Input: Others", "Output: Image", "Output: Audio", "Output: Video", "Output: Others"].map(cat => (
                                                        <option key={cat} value={cat}>{cat}</option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div className="flex items-center justify-center w-[26px] h-[26px] flex-none ml-auto">
                                                {!isCheckingModels ? (
                                                    <button
                                                        title="Re-check model availability"
                                                        onClick={() => {
                                                            modelsFetchedRef.current = false;
                                                            setAvailableModels([]);
                                                            setIsCheckingModels(true);
                                                            window.electron.invoke('list-available-models').then(models => {
                                                                if (models?.length > 0) {
                                                                    const customModels = getCustomModels() || {};
                                                                    const orModels = (customModels.openrouter || []).map(m => ({
                                                                        id: m.id,
                                                                        displayName: m.displayName || m.id,
                                                                        provider: 'openrouter',
                                                                        providerName: 'OpenRouter',
                                                                        inputTokenLimit: m.inputTokenLimit || null,
                                                                        outputTokenLimit: m.outputTokenLimit || null,
                                                                        supportsVision: !!m.supportsVision,
                                                                        description: m.description || null,
                                                                        webSearch: !!m.webSearch,
                                                                        mediaImageIn: !!m.mediaImageIn || !!m.supportsVision,
                                                                        mediaImageOut: !!m.mediaImageOut,
                                                                        mediaOtherIn: m.mediaOtherIn || false,
                                                                        mediaOtherOut: m.mediaOtherOut || false,
                                                                    }));
                                                                    const allModels = [...models];
                                                                    for (const cm of orModels) {
                                                                        if (!allModels.find(x => x.id === cm.id)) {
                                                                            allModels.push(cm);
                                                                        }
                                                                    }
                                                                    setAvailableModels(allModels);
                                                                }
                                                            }).finally(() => setIsCheckingModels(false));
                                                        }}
                                                        className="bg-zinc-700/50 hover:bg-zinc-600/50 text-[#a1a1aa] hover:text-[#e4e4e7] transition-colors p-1.5 rounded-md flex items-center justify-center border border-zinc-600/30"
                                                    ><RefreshCw size={12} /></button>
                                                ) : (
                                                    <div className="w-3 h-3 border border-white/30 border-t-white/70 rounded-full animate-spin" />
                                                )}
                                            </div>
                                        </div>
                                        {/* Search results OR full column layout */}
                                        {searchResults ? (
                                            // — Search results mode —
                                            <div className="overflow-y-auto" style={{ maxHeight: 280, scrollbarWidth: 'thin', scrollbarColor: '#3f3f46 transparent' }}>
                                                {searchResults.length === 0 ? (
                                                    <div className="px-4 py-4 text-xs text-[#a1a1aa] text-center">No models match your search.</div>
                                                ) : searchResults.map(m => {
                                                    const pmeta = PROVIDER_META[m.provider] || { name: m.provider };
                                                    return (
                                                        <button
                                                            key={`${m.provider}-${m.id}`}
                                                            id={`model-btn-${m.id.replace(/[^a-zA-Z0-9-]/g, '-')}`}
                                                            onClick={() => { handleSelectModel(m.id, m, m.provider); setModelSearch(''); }}
                                                            className={cn(
                                                                'w-full px-3 py-2 flex items-center gap-3 hover:bg-[#27272a] transition-colors text-left',
                                                                m.id === activeModel && 'bg-[#2563eb]/20'
                                                            )}
                                                        >
                                                            {pmeta.logo && <img src={pmeta.logo} alt={pmeta.name} className="w-4 h-4 rounded-[3px] object-cover flex-none" />}
                                                            <div className="flex-1 min-w-0 flex items-center gap-2">
                                                                <div className="flex-1 min-w-0">
                                                                    <p className={cn('text-[12px] font-medium truncate', m.id === activeModel ? 'text-[#60a5fa]' : 'text-[#d4d4d8]')}>
                                                                        {m.displayName || m.id}
                                                                    </p>
                                                                    <p className="text-[10px] text-[#71717a] truncate">{pmeta.name} · {m.inputTokenLimit ? `${(m.inputTokenLimit / 1000).toFixed(0)}K ctx` : 'N/A'}</p>
                                                                </div>
                                                                <div className="relative group/info ml-auto flex-none p-1 text-[#71717a] hover:text-[#d4d4d8] transition-colors">
                                                                    <Info size={14} />
                                                                    <CapabilityTooltip model={m} />
                                                                </div>
                                                            </div>
                                                            {m.id === activeModel && <span className="text-[#60a5fa] text-[10px] flex-none">✓</span>}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        ) : (
                                            // — Default column layout —
                                            <>
                                                <div className="flex flex-col text-left w-full">
                                                    <div className="px-3 py-1.5 bg-[#1f1f22] border-b border-[#27272a] text-[10px] font-bold text-[#71717a] uppercase tracking-widest">
                                                        Local
                                                    </div>
                                                    <div className="p-2 gap-1 grid grid-cols-2 border-b border-[#27272a] bg-[#18181b]">
                                                        {(!installedModels || installedModels.length === 0) ? (
                                                            <div className="col-span-2 text-[11px] text-[#71717a] px-1 py-1 italic">No local models installed</div>
                                                        ) : (
                                                            installedModels.map(m => {
                                                                const isCurMatch = m.name === activeModel || m.name === `${activeModel}:latest` || `${m.name}:latest` === activeModel;
                                                                const modelEntry = MODELS.find(mod => mod.id === m.name || `${mod.id}:latest` === m.name || mod.id === `${m.name}:latest`) || { name: m.name, id: m.name };
                                                                return (
                                                                    <button
                                                                        key={m.name}
                                                                        id={`model-btn-${m.name.replace(/[^a-zA-Z0-9-]/g, '-')}`}
                                                                        onClick={() => handleSelectModel(m.name, modelEntry, 'local')}
                                                                        className={cn(
                                                                            'w-full px-2 py-1.5 flex flex-col items-start gap-0.5 rounded hover:bg-[#27272a] transition-colors',
                                                                            isCurMatch && 'bg-[#2563eb]/20'
                                                                        )}
                                                                    >
                                                                        <span className={cn('text-[12px] font-medium leading-tight text-left', isCurMatch ? 'text-[#60a5fa]' : 'text-[#d4d4d8]')}>
                                                                            {modelEntry.name}
                                                                        </span>
                                                                        <span className="text-[10px] text-[#71717a]">{modelEntry.sizeGB ? `${modelEntry.sizeGB}GB` : m.size}</span>
                                                                    </button>
                                                                );
                                                            })
                                                        )}
                                                    </div>
                                                    <div className="px-3 py-1.5 bg-[#1f1f22] border-b border-[#27272a] text-[10px] font-bold text-[#71717a] uppercase tracking-widest flex items-center justify-between">
                                                        <span>API</span>
                                                    </div>
                                                </div>
                                            <div className="overflow-x-auto overflow-y-hidden" style={{ scrollbarWidth: 'thin', scrollbarColor: '#3f3f46 transparent' }}>
                                                {modelsWithPuter.length === 0 ? (
                                                    isCheckingModels ? (
                                                        <div className="px-4 py-8 flex flex-col items-center justify-center gap-3 w-full opacity-80">
                                                            <Loader2 size={22} className="text-[#3b82f6] animate-[spin_1.5s_linear_infinite]" />
                                                            <div className="text-[10px] text-[#a1a1aa] font-semibold uppercase tracking-widest text-center">Probing models...</div>
                                                        </div>
                                                    ) : (
                                                        <div className="px-4 py-8 text-xs text-[#a1a1aa] whitespace-nowrap text-center">
                                                            No Models Available in The Category
                                                        </div>
                                                    )
                                                ) : (
                                                    <div className="flex divide-x divide-[#27272a]" style={{ width: '100%' }}>
                                                        {orderedProviders.map(providerId => {
                                                            const meta = PROVIDER_META[providerId] || { name: providerId };
                                                            const models = grouped[providerId];
                                                            const isFixed = orderedProviders.length >= 3;
                                                            return (
                                                                <div key={providerId} className="flex flex-col bg-[#18181b] flex-none" style={{ width: isFixed ? 185 : `${100 / orderedProviders.length}%` }}>
                                                                    {/* Provider header */}
                                                                    <div className="border-b border-[#27272a] flex-none bg-[#1f1f22]">
                                                                        <div className="px-3 py-2.5 flex items-center justify-center relative">
                                                                            <div className="flex items-center justify-center gap-1.5 min-w-0">
                                                                                {meta.logo ? (
                                                                                    <img src={meta.logo} alt={meta.name} className="w-[18px] h-[18px] rounded-[4px] object-cover flex-none" />
                                                                                ) : (
                                                                                    <div className="w-[10px] h-[10px] rounded-[3px] bg-[#888] flex-none" />
                                                                                )}
                                                                                <span className="text-[11px] font-bold tracking-wider text-[#ececec] truncate">
                                                                                    {meta.name}
                                                                                </span>
                                                                            </div>
                                                                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-[#71717a]">{models.length}</span>
                                                                        </div>
                                                                    </div>
                                                                    {/* Model list */}
                                                                    <div className="overflow-y-auto py-1" style={{ maxHeight: 224, scrollbarWidth: 'thin', scrollbarColor: '#3f3f46 transparent' }}>
                                                                        {models.map(m => (
                                                                            <button
                                                                                key={`${m.provider}-${m.id}`}
                                                                                id={`model-btn-${m.id.replace(/[^a-zA-Z0-9-]/g, '-')}`}
                                                                                onClick={() => handleSelectModel(m.id, m, m.provider)}
                                                                                className={cn(
                                                                                    'w-full px-3 py-2.5 flex flex-col items-center justify-center text-center gap-0.5 hover:bg-[#27272a] transition-colors',
                                                                                    m.id === activeModel && 'bg-[#2563eb]/20'
                                                                                )}
                                                                            >
                                                                                <span className={cn('text-[12px] font-medium leading-tight flex items-center justify-center gap-1 w-full', m.id === activeModel ? 'text-[#60a5fa]' : 'text-[#d4d4d8]')}>
                                                                                    <span style={{ wordBreak: 'break-word', whiteSpace: 'normal', lineClamp: 2 }}>
                                                                                        {m.displayName || m.id}
                                                                                    </span>
                                                                                    <div className="relative group/info flex-none p-1 text-[#52525b] hover:text-[#d4d4d8] transition-colors ml-1" onClick={e => e.stopPropagation()}>
                                                                                        <Info size={12} />
                                                                                        <CapabilityTooltip model={m} />
                                                                                    </div>
                                                                                </span>
                                                                                <span className="text-[10px] text-[#71717a] mt-0.5 flex items-center justify-center gap-1">
                                                                                    {m.inputTokenLimit ? `${(m.inputTokenLimit / 1000).toFixed(0)}K ctx` : 'N/A'}
                                                                                    {m.id === activeModel && <span className="text-[#60a5fa]">✓</span>}
                                                                                </span>
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>
                                            </>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>
                    </div>
                    <div className="flex items-center gap-1 mr-1">
                        {isStreaming ? (
                            <button
                                onClick={() => window.electron.send('cancel-gemini-message')}
                                className="p-1.5 rounded-full transition-all duration-200 flex items-center justify-center bg-red-600/80 text-white hover:bg-red-500 shadow-md shadow-red-900/40"
                                title="Stop generating"
                            >
                                <Square size={13} fill="currentColor" />
                            </button>
                        ) : (
                            <button
                                onClick={handleSend}
                                disabled={(!input.trim() && attachments.length === 0) || isGeneratingMindMap}
                                className={"p-1.5 rounded-full transition-all duration-200 flex items-center justify-center " + (((!input.trim() && attachments.length === 0) || isGeneratingMindMap) ? "bg-white/10 text-white/20" : agentMode ? "bg-amber-600 text-white hover:bg-amber-500 shadow-md shadow-amber-900/50" : "text-white shadow-md hover:brightness-110")}
                                style={(!input.trim() && attachments.length === 0) || isGeneratingMindMap || agentMode ? {} : { backgroundColor: aiTheme.sendButton }}
                            >
                                {isGeneratingMindMap ? <Loader2 size={16} className="animate-spin" /> : agentMode ? <Wand2 size={16} /> : <ArrowUp size={16} strokeWidth={2.5} />}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
        </>
    );
}
// Hover Tooltip for Model Capabilities
function CapabilityTooltip({ model }) {
    const [pos, setPos] = React.useState(null); // { top, left, caretLeft } fixed coords
    const triggerRef = useRef(null);
    const hideTimeout = useRef(null);
    const show = () => {
        if (hideTimeout.current) clearTimeout(hideTimeout.current);
        if (!triggerRef.current) return;
        const rect = triggerRef.current.getBoundingClientRect();
        const tooltipWidth = 280;
        // Desired left corner to center it over the trigger
        const idealLeft = rect.left + rect.width / 2 - tooltipWidth / 2;
        // Clamp left position to keep tooltip on screen with 32px safe area padding
        const maxLeft = window.innerWidth - tooltipWidth - 32;
        const left = Math.max(32, Math.min(idealLeft, maxLeft));
        // Calculate where the caret should point relative to the tooltip's new left edge
        const triggerCenter = rect.left + rect.width / 2;
        const caretLeft = triggerCenter - left;
        // Vertical positioning: render below if the trigger is too close to top
        const isAbove = rect.top > 300;
        const top = isAbove ? rect.top - 8 : rect.bottom + 8;
        setPos({
            top,
            left,
            caretLeft,
            isAbove
        });
    };
    const hide = () => {
        hideTimeout.current = setTimeout(() => {
            setPos(null);
        }, 150); // small delay to allow moving mouse from trigger to tooltip
    };
    const renderFlag = (val) => {
        if (val === null || val === undefined) return <span style={{ color: '#94a3b8', fontSize: 11 }}>N/A</span>;
        return val
            ? <Check size={14} style={{ color: '#22c55e', flexShrink: 0 }} />
            : <X size={14} style={{ color: '#ef4444', flexShrink: 0 }} />;
    };
    const [hoverText, setHoverText] = React.useState(null);
    const renderStr = (val) => {
        if (!val) return <span style={{ color: '#94a3b8', fontSize: 11 }}>N/A</span>;
        const parts = val.split(',').map(s => s.trim());
        if (parts.length > 2) {
            const displayStr = parts.slice(0, 2).join(', ');
            return (
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '4px' }} onMouseLeave={() => setHoverText(null)}>
                    <span style={{ color: '#cbd5e1', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 60 }} title={displayStr}>
                        {displayStr}
                    </span>
                    <span 
                        onMouseEnter={() => setHoverText(val)}
                        style={{ color: '#60a5fa', fontSize: 10, cursor: 'pointer', whiteSpace: 'nowrap' }}
                    >
                        more...
                    </span>
                    {hoverText === val && (
                        <div style={{
                            position: 'absolute',
                            zIndex: 10000,
                            top: '100%',
                            right: 0,
                            marginTop: '4px',
                            background: '#0f172a',
                            border: '1px solid #334155',
                            borderRadius: '6px',
                            padding: '6px 8px',
                            boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.5), 0 2px 4px -1px rgba(0, 0, 0, 0.3)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '2px',
                            minWidth: 'max-content'
                        }}>
                            {parts.map((p, i) => (
                                <span key={i} style={{ color: '#cbd5e1', fontSize: 11, whiteSpace: 'nowrap' }}>• {p}</span>
                            ))}
                        </div>
                    )}
                </div>
            );
        }
        return <span style={{ color: '#cbd5e1', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 70 }} title={val}>{val}</span>;
    };
    const labelStyle = { color: '#94a3b8', fontSize: 11, fontWeight: 600 };
    const divider = { width: '100%', height: 1, background: '#334155', margin: '8px 0' };
    const cellCenter = { display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '5px 6px', position: 'relative' };
    const headerCell = { ...cellCenter, color: '#94a3b8', fontSize: 11, fontWeight: 600 };
    const borderRight = { borderRight: '1px solid #334155' };
    const borderTop = { borderTop: '1px solid #334155' };
    return (
        <>
            {/* Invisible hit area that wraps the Info icon's parent */}
            <span
                ref={triggerRef}
                onMouseEnter={show}
                onMouseLeave={hide}
                style={{ position: 'absolute', inset: 0, display: 'block' }}
            />
            {pos && (
                <div
                    onMouseEnter={show}
                    onMouseLeave={hide}
                    style={{
                        position: 'fixed',
                        zIndex: 9999,
                        width: 280,
                        background: '#1e293b',
                        border: '1.5px solid #334155',
                        borderRadius: 12,
                        boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
                        padding: '14px 16px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 0,
                        pointerEvents: 'auto',
                        // Position: Shifted up by full height if above, else render below.
                        top: pos.top,
                        left: pos.left,
                        transform: pos.isAbove ? 'translateY(-100%)' : 'none',
                    }}
                >
                    {/* Description (only if present) */}
                    {model.description && (
                        <>
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                                <span style={{ ...labelStyle, flexShrink: 0, width: 72 }}>Description:</span>
                                <span style={{ color: '#e2e8f0', fontSize: 11, lineHeight: 1.5, flex: 1, maxHeight: 72, overflowY: 'auto' }}>
                                    {model.description}
                                </span>
                            </div>
                            <div style={divider} />
                        </>
                    )}
                    {/* Web Search */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingBottom: 6, borderBottom: '1px solid #334155' }}>
                        <span style={{ ...labelStyle, width: 72, flexShrink: 0 }}>Web Search:</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            {renderFlag(model.webSearch)}
                        </div>
                    </div>
                    <div style={divider} />
                    {/* Media Matrix Table */}
                    <div style={{ display: 'grid', gridTemplateColumns: '72px 1fr 1fr', fontSize: 11 }}>
                        {/* Header row */}
                        <div style={{ ...headerCell, ...borderRight, justifyContent: 'flex-start', padding: '4px 8px 4px 0' }}>Media</div>
                        <div style={{ ...headerCell, ...borderRight }}>Input</div>
                        <div style={headerCell}>Output</div>
                        {/* Image row */}
                        <div style={{ ...labelStyle, ...borderRight, ...borderTop, display: 'flex', alignItems: 'center', padding: '6px 8px 6px 0' }}>Image</div>
                        <div style={{ ...cellCenter, ...borderRight, ...borderTop }}>{renderFlag(model.mediaImageIn)}</div>
                        <div style={{ ...cellCenter, ...borderTop }}>{renderFlag(model.mediaImageOut)}</div>
                        {/* Others row */}
                        <div style={{ ...labelStyle, ...borderRight, ...borderTop, display: 'flex', alignItems: 'center', padding: '6px 8px 6px 0', overflow: 'visible' }}>Others</div>
                        <div style={{ ...cellCenter, ...borderRight, ...borderTop, overflow: 'visible' }}>
                            {model.mediaOtherIn === null || model.mediaOtherIn === undefined
                                ? renderFlag(null)
                                : (typeof model.mediaOtherIn === 'boolean' ? renderFlag(model.mediaOtherIn) : renderStr(model.mediaOtherIn))}
                        </div>
                        <div style={{ ...cellCenter, ...borderTop, overflow: 'visible' }}>
                            {model.mediaOtherOut === null || model.mediaOtherOut === undefined
                                ? renderFlag(null)
                                : (typeof model.mediaOtherOut === 'boolean' ? renderFlag(model.mediaOtherOut) : renderStr(model.mediaOtherOut))}
                        </div>
                    </div>
                    {/* Caret pointing down or up depending on position */}
                    <div style={{
                        position: 'absolute',
                        ...(pos.isAbove ? { bottom: -6 } : { top: -6 }),
                        left: pos.caretLeft,
                        transform: 'translateX(-50%) rotate(45deg)',
                        width: 10, height: 10,
                        background: '#1e293b',
                        border: '1.5px solid #334155',
                        borderTop: pos.isAbove ? 'none' : undefined,
                        borderLeft: pos.isAbove ? 'none' : undefined,
                        borderBottom: !pos.isAbove ? 'none' : undefined,
                        borderRight: !pos.isAbove ? 'none' : undefined,
                    }} />
                </div>
            )}
        </>
    );
}
export default GeminiChat;
