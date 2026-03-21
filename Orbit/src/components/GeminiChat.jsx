import React, { useState, useEffect, useRef, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import SyntaxHighlighter from 'react-syntax-highlighter';
import { vs2015 as vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/hljs';
import 'katex/dist/katex.min.css';
import { Send, Bot, X, Loader2, Sparkles, Trash2, ChevronDown, Cpu, Paperclip, FileText, Image as ImageIcon, Wand2, Download, Network, RefreshCw, Globe, ExternalLink, Clock, MessageSquare, Lock, Users, ChevronRight, Eye, EyeOff, Info, Check, Pencil, ArrowUp, Pause, Square, Plus, ChevronUp, Copy, MessageCircleQuestion } from 'lucide-react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { getCustomModels, getModelChangeAction } from '../utils/store';

function cn(...inputs) { return twMerge(clsx(inputs)); }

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

function MessageAttachments({ parts }) {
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
                        className="max-h-48 max-w-full rounded-lg object-contain border border-white/10"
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

const GeminiChat = ({ isOpen, onClose }) => {
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [isStreaming, setIsStreaming] = useState(false);
    const [error, setError] = useState(null);
    const [showRawError, setShowRawError] = useState(false);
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
        const w = dimensions.w !== null ? dimensions.w : (isExpanded ? Math.min(window.innerWidth - 32, 800) : 360);
        const h = dimensions.h !== null ? dimensions.h : (isExpanded ? Math.min(window.innerHeight - 32, 800) : 500);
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

        const MIN_W = 320;
        const MIN_H = 400;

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
    const [showPlusMenu, setShowPlusMenu] = useState(false);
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

    // Cross-account chat inclusion
    const [otherAccounts, setOtherAccounts] = useState([]); // [{ accountName, hasPassword }]
    const [includedAccounts, setIncludedAccounts] = useState([]); // [{ accountName, unlockStatus }]
    const [crossSessions, setCrossSessions] = useState({}); // { [accountName]: [session, ...] }
    const [showOtherAccounts, setShowOtherAccounts] = useState(false);
    const [activeOwnerAccount, setActiveOwnerAccount] = useState(null); // null = current account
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
    const activeOwnerAccountRef = useRef(null); // kept in sync with activeOwnerAccount for IPC closures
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
                    parts: h.parts || []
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

        setTimeout(() => inputRef.current?.focus(), 100);
    }, [isOpen]);

    useEffect(() => {
        const m = availableModels.find(m => m.id === activeModel);
        if (m) setModelLimit(m.inputTokenLimit);
    }, [activeModel, availableModels]);



    // Keep refs in sync so IPC listeners can access latest values without stale closures
    useEffect(() => { activeOwnerAccountRef.current = activeOwnerAccount; }, [activeOwnerAccount]);
    useEffect(() => { activeSessionIdRef.current = activeSessionId; }, [activeSessionId]);

    // After each reply completes: if a cross-account session is active, save back to that account's DB
    useEffect(() => {
        if (isStreaming) return; // still streaming
        const ownerAccount = activeOwnerAccountRef.current;
        const sessionId = activeSessionIdRef.current;
        if (!ownerAccount || !sessionId || !window.electron) return;

        // Fetch the full history from the backend (it's authoritative)
        window.electron.invoke('get-gemini-history').then(history => {
            if (!history?.length) return;
            // Build session meta from what we know
            const firstUser = history.find(m => m.role === 'user');
            const titleText = firstUser?.parts?.find(p => p.text)?.text || 'Untitled chat';
            const title = titleText.length > 60 ? titleText.slice(0, 57) + '\u2026' : titleText;
            const msgCount = history.filter(m => m.role === 'user').length;
            const now = new Date().toISOString();
            const sessionMeta = {
                id: sessionId,
                title,
                model: activeModel,
                createdAt: now, // backend will use existing if session already exists
                updatedAt: now,
                tokenCount: tokenCount || 0,
                messageCount: msgCount,
                contextWindow: modelLimit || 1000000,
            };
            window.electron.invoke('save-session-for-account', { accountName: ownerAccount, sessionMeta, history }).catch(() => {});
        }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isStreaming]);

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
        return () => { u1(); u2(); u3(); u4(); u5(); u6(); u7(); u8(); u9(); };
    }, []);

    // Selection tooltip: mouseup detection + dismiss handlers
    useEffect(() => {
        const handleMouseUp = (e) => {
            if (editingIndex !== null) return;
            const sel = window.getSelection();
            if (!sel || sel.isCollapsed || !sel.toString().trim()) {
                setSelectionTooltip(null);
                return;
            }
            // Check if the selection is inside an AI message bubble
            const range = sel.getRangeAt(0);
            let node = range.commonAncestorContainer;
            let insideAI = false;
            while (node && node !== document.body) {
                if (node.nodeType === 1 && node.classList.contains('ai-message-bubble')) { insideAI = true; break; }
                node = node.parentNode;
            }
            if (!insideAI) { setSelectionTooltip(null); return; }
            try {
                const rect = range.getBoundingClientRect();
                setSelectionTooltip({
                    text: sel.toString().trim(),
                    x: rect.left + rect.width / 2,
                    y: rect.top,
                    showInput: false,
                });
            } catch { setSelectionTooltip(null); }
        };
        const handleMouseDown = (e) => {
            // Dismiss if click is outside the tooltip pill
            if (selectionTooltip && !(e.target.closest && e.target.closest('.selection-tooltip-pill'))) {
                setSelectionTooltip(null);
            }
        };
        const handleKeyDown = (e) => { if (e.key === 'Escape') setSelectionTooltip(null); };
        const handleScroll = () => setSelectionTooltip(null);
        const area = chatAreaRef.current;
        if (area) area.addEventListener('mouseup', handleMouseUp);
        if (area) area.addEventListener('scroll', handleScroll);
        document.addEventListener('mousedown', handleMouseDown);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            if (area) area.removeEventListener('mouseup', handleMouseUp);
            if (area) area.removeEventListener('scroll', handleScroll);
            document.removeEventListener('mousedown', handleMouseDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [editingIndex, selectionTooltip]);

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

    const handleSend = async () => {
        if ((!input.trim() && attachments.length === 0) || isStreaming || isGeneratingMindMap || editingIndex !== null) return;
        const userText = input.trim();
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

        const setupResult = await window.electron.invoke('start-gemini-chat');
        if (!setupResult.success) {
            setError(setupResult.error || 'Failed to connect to Gemini API.');
            setIsStreaming(false); setPrimingProgress(null);
            setMessages(prev => prev.slice(0, prev.length - 1));
            return;
        }
        window.electron.send('send-gemini-message', {
            text: userText,
            attachments: userAtts.map(a => ({ mimeType: a.mimeType, data: a.data })),
            useWebSearch: webSearchMode
        });
    };

    const handleClearChat = async () => {
        await window.electron.invoke('clear-gemini-chat');
        setMessages([]); setTokenCount(0); setAttachments([]); setError(null); setAgentLogs([]);
        setActiveSessionId(null); setPrimingProgress(null); setStreamStartTime(null); setInContextCount(null);
        setEditingIndex(null); setEditDraft(''); setSelectionTooltip(null);
        loadedMsgCountRef.current = 0;
    };

    const loadSessions = async () => {
        const sessions = await window.electron.invoke('list-chat-sessions');
        setChatSessions(sessions || []);

        if (!window.electron) return;

        // Load other accounts with chats
        const accounts = await window.electron.invoke('list-accounts-for-chat-history').catch(() => []);
        setOtherAccounts(accounts || []);

        // Load saved prefs (which accounts are included + their unlock status)
        const prefsResult = await window.electron.invoke('get-cross-account-chat-prefs').catch(() => ({ includedAccounts: [] }));
        const included = prefsResult?.includedAccounts || [];
        setIncludedAccounts(included);

        // For each included+unlocked account, load their sessions
        const newCrossSessions = {};
        for (const entry of included) {
            if (entry.unlockStatus === 'unlocked') {
                const res = await window.electron.invoke('list-sessions-for-account', { accountName: entry.accountName }).catch(() => null);
                if (res?.success) newCrossSessions[entry.accountName] = res.sessions;
            }
        }
        setCrossSessions(newCrossSessions);
    };

    const handleLoadSession = async (sessionId, ownerAccount = null) => {
        if (messages.length > 0 && activeSessionId !== sessionId) {
            if (!window.confirm('Load this chat? Your current conversation will be saved and you can return to it later.')) return;
        }
        setEditingIndex(null); setEditDraft(''); setSelectionTooltip(null);

        let result;
        if (ownerAccount) {
            result = await window.electron.invoke('load-session-for-account', { accountName: ownerAccount, sessionId });
        } else {
            result = await window.electron.invoke('load-chat-session', sessionId);
        }
        if (!result.success) return;

        const msgs = result.history.map(h => ({
            role: h.role,
            content: (h.parts || []).find(p => p.text)?.text || '',
            parts: h.parts || []
        }));
        setMessages(msgs);
        setActiveSessionId(sessionId);
        setActiveOwnerAccount(ownerAccount || null);
        setError(null); setPrimingProgress(null); setStreamStartTime(null); setInContextCount(null); setAgentLogs([]);
        setShowHistory(false);
        setTokenCount(result.tokenCount || 0);
        loadedMsgCountRef.current = msgs.length;
        if (result.model) setActiveModel(result.model);
        const m = availableModels.find(m => m.id === result.model);
        if (m) setModelLimit(m.inputTokenLimit);
    };

    const handleDeleteSession = async (e, sessionId, ownerAccount = null) => {
        e.stopPropagation();
        const confirmed = await window.electron.invoke('confirm-delete-session', { accountName: ownerAccount });
        if (!confirmed) return;
        if (ownerAccount) {
            await window.electron.invoke('delete-session-for-account', { accountName: ownerAccount, sessionId });
            setCrossSessions(prev => ({
                ...prev,
                [ownerAccount]: (prev[ownerAccount] || []).filter(s => s.id !== sessionId)
            }));
        } else {
            await window.electron.invoke('delete-chat-session', sessionId);
            setChatSessions(prev => prev.filter(s => s.id !== sessionId));
        }
        if (activeSessionId === sessionId) {
            setMessages([]); setActiveSessionId(null); setActiveOwnerAccount(null);
        }
    };

    const activeSessionTitle = chatSessions.find(s => s.id === activeSessionId)?.title 
        || (activeOwnerAccount && crossSessions[activeOwnerAccount]?.find(s => s.id === activeSessionId)?.title)
        || 'New Chat';

    const handleRenameSubmit = async () => {
        if (!titleDraft.trim() || !activeSessionId) {
            setIsEditingTitle(false);
            return;
        }
        await window.electron.invoke('rename-chat-session', { sessionId: activeSessionId, title: titleDraft.trim() });
        setIsEditingTitle(false);
        if (activeOwnerAccount) {
            setCrossSessions(prev => {
                const acctSessions = prev[activeOwnerAccount];
                if (!acctSessions) return prev;
                return {
                    ...prev,
                    [activeOwnerAccount]: acctSessions.map(s => s.id === activeSessionId ? { ...s, title: titleDraft.trim() } : s)
                };
            });
        } else {
            setChatSessions(prev => prev.map(s => s.id === activeSessionId ? { ...s, title: titleDraft.trim() } : s));
        }
        loadSessions();
    };

    const handleSidebarRenameSubmit = async (sessionId, accountName) => {
        if (!sidebarTitleDraft.trim() || !sessionId) {
            setEditingSidebarId(null);
            return;
        }
        if (accountName) {
            await window.electron.invoke('rename-session-for-account', { accountName, sessionId, title: sidebarTitleDraft.trim() });
            setCrossSessions(prev => {
                const acctSessions = prev[accountName];
                if (!acctSessions) return prev;
                return {
                    ...prev,
                    [accountName]: acctSessions.map(s => s.id === sessionId ? { ...s, title: sidebarTitleDraft.trim() } : s)
                };
            });
        } else {
            await window.electron.invoke('rename-chat-session', { sessionId, title: sidebarTitleDraft.trim() });
            setChatSessions(prev => prev.map(s => s.id === sessionId ? { ...s, title: sidebarTitleDraft.trim() } : s));
        }
        setEditingSidebarId(null);
        loadSessions();
    };

    const handleToggleIncludeAccount = async (accountName, hasPassword, currentlyIncluded) => {
        if (currentlyIncluded) {
            // Remove from included list
            const newIncluded = includedAccounts.filter(e => e.accountName !== accountName);
            setIncludedAccounts(newIncluded);
            setCrossSessions(prev => { const n = { ...prev }; delete n[accountName]; return n; });
            await window.electron.invoke('set-cross-account-chat-prefs', { includedAccounts: newIncluded });
        } else {
            // Need to unlock first if not already
            const entry = includedAccounts.find(e => e.accountName === accountName);
            const status = entry?.unlockStatus;
            if (!status || status === 'locked' || status === 'password_changed') {
                if (hasPassword) {
                    // Show inline password prompt
                    setCrossPwdTarget(accountName);
                    setCrossPwdInput('');
                    setCrossPwdError('');
                    setShowCrossPwd(false);
                    return; // wait for password submission
                } else {
                    // No password — unlock immediately
                    await window.electron.invoke('unlock-account-for-chat', { accountName, password: null });
                }
            }
            // Load sessions and add to included
            const res = await window.electron.invoke('list-sessions-for-account', { accountName });
            if (res?.success) setCrossSessions(prev => ({ ...prev, [accountName]: res.sessions }));
            const newEntry = { accountName, unlockStatus: 'unlocked' };
            const newIncluded = [...includedAccounts.filter(e => e.accountName !== accountName), newEntry];
            setIncludedAccounts(newIncluded);
            await window.electron.invoke('set-cross-account-chat-prefs', { includedAccounts: newIncluded });
        }
    };

    const handleCrossPwdSubmit = async () => {
        if (!crossPwdTarget) return;
        setCrossPwdLoading(true); setCrossPwdError('');
        const res = await window.electron.invoke('unlock-account-for-chat', { accountName: crossPwdTarget, password: crossPwdInput });
        setCrossPwdLoading(false);
        if (!res.success) { setCrossPwdError(res.error || 'Incorrect password'); return; }

        // Load sessions and save prefs
        const sessRes = await window.electron.invoke('list-sessions-for-account', { accountName: crossPwdTarget });
        if (sessRes?.success) setCrossSessions(prev => ({ ...prev, [crossPwdTarget]: sessRes.sessions }));
        const newEntry = { accountName: crossPwdTarget, unlockStatus: 'unlocked' };
        const newIncluded = [...includedAccounts.filter(e => e.accountName !== crossPwdTarget), newEntry];
        setIncludedAccounts(newIncluded);
        await window.electron.invoke('set-cross-account-chat-prefs', { includedAccounts: newIncluded });
        setCrossPwdTarget(null); setCrossPwdInput('');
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

    if (!isOpen) return null;

    return (
        <>
            {/* Invisible backdrop to dismiss on click outside */}
            <div 
                className="fixed inset-0 z-40 bg-transparent" 
                onClick={onClose} 
            />
            <div
                className={cn(
                    "fixed z-50 flex flex-col shadow-2xl rounded-2xl",
                    (!isDraggingUI && !isResizing) && "transition-all duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]",
                    "bg-[#111113] border border-white/10"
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

            {/* Header */}
            <div 
                className="flex-none h-16 px-4 flex items-center justify-between border-b border-white/10 bg-white/5 select-none rounded-t-2xl z-10"
                style={{ cursor: isDraggingUI ? 'grabbing' : 'grab' }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
            >
                <div className="flex items-center gap-3">
                    <div className="w-9 h-9 flex items-center justify-center flex-none">
                        <img src="/AI Logo.png" alt="Orbit AI" className="w-full h-full object-cover rounded-full pointer-events-none" />
                    </div>
                    <div className="flex flex-col flex-1 min-w-0 mr-4 shrink" style={{ WebkitAppRegion: 'no-drag' }}>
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
                                <h2 className="text-white font-medium text-[15px] truncate cursor-default" title={activeSessionTitle}>
                                    {activeSessionTitle}
                                </h2>
                                {activeSessionId && (
                                    <button 
                                        onClick={() => { setTitleDraft(activeSessionTitle); setIsEditingTitle(true); }}
                                        className="p-1 rounded text-white/0 group-hover:text-white/40 hover:!text-white hover:bg-white/10 transition-colors"
                                        title="Rename chat"
                                    >
                                        <Pencil size={12} />
                                    </button>
                                )}
                            </div>
                        )}
                        <p className="text-white/40 text-xs cursor-default">Orbit AI Assistant</p>
                    </div>
                    {activeOwnerAccount && (
                        <span className="ml-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/20 flex-none">
                            {activeOwnerAccount}
                        </span>
                    )}
                </div>

                <div className="flex items-center gap-1" style={{ WebkitAppRegion: 'no-drag' }}>

                    <button
                        onClick={() => { setShowHistory(v => !v); if (!showHistory) loadSessions(); }}
                        className={cn("p-2 rounded-lg transition-colors", showHistory ? "text-blue-300 bg-blue-500/20" : "text-white/50 hover:text-white hover:bg-white/10")}
                        title="Chat history"
                    >
                        <Clock size={16} />
                    </button>
                    <button onClick={handleClearChat} className="p-2 rounded-lg text-white/50 hover:text-red-400 hover:bg-white/10 transition-colors" title="Clear history">
                        <Trash2 size={16} />
                    </button>
                </div>
            </div>

            {/* Chat History Panel */}
            {showHistory && (
                <div className="absolute inset-0 top-16 z-40 flex flex-col bg-black/60 backdrop-blur-xl">
                    {/* Panel header */}
                    <div className="flex-none px-4 py-3 border-b border-white/10 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                            <Clock size={14} className="text-blue-400" />
                            <span className="text-sm font-medium text-white">Chat History</span>
                            <span className="text-[11px] text-white/30 bg-white/10 px-2 py-0.5 rounded-full">
                                {chatSessions.length + Object.values(crossSessions).reduce((a, s) => a + s.length, 0)}
                            </span>
                        </div>
                        <button onClick={() => setShowHistory(false)} className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/10 transition-colors">
                            <X size={14} />
                        </button>
                    </div>

                    {/* Session list */}
                    <div className="flex-1 overflow-y-auto py-2">
                        {/* Current account sessions */}
                        {chatSessions.length === 0 && Object.keys(crossSessions).length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-12 gap-3 text-white/30">
                                <MessageSquare size={32} className="opacity-40" />
                                <p className="text-sm">No saved chats yet</p>
                                <p className="text-xs">Your conversations will appear here</p>
                            </div>
                        ) : chatSessions.map(session => (
                            <div
                                key={session.id}
                                onClick={() => handleLoadSession(session.id, null)}
                                role="button" tabIndex={0}
                                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleLoadSession(session.id, null); }}
                                className={cn(
                                    "w-full px-4 py-3 text-left flex items-start justify-between gap-3 hover:bg-white/5 transition-colors group border-b border-white/5 cursor-pointer",
                                    session.id === activeSessionId && !activeOwnerAccount && "bg-blue-500/10 border-l-2 border-l-blue-400"
                                )}
                            >
                                <div className="flex-1 min-w-0">
                                    {editingSidebarId === session.id ? (
                                        <div className="flex items-center gap-1 mb-0.5" onClick={e => e.stopPropagation()}>
                                            <input
                                                autoFocus
                                                className="bg-white/10 border border-white/20 text-white text-sm font-medium px-1.5 py-0.5 rounded outline-none w-full"
                                                value={sidebarTitleDraft}
                                                onChange={(e) => setSidebarTitleDraft(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') handleSidebarRenameSubmit(session.id, null);
                                                    if (e.key === 'Escape') setEditingSidebarId(null);
                                                }}
                                                onBlur={() => handleSidebarRenameSubmit(session.id, null)}
                                            />
                                        </div>
                                    ) : (
                                        <p className={cn("text-sm font-medium truncate", session.id === activeSessionId && !activeOwnerAccount ? "text-blue-300" : "text-white/80")}>
                                            {session.title}
                                        </p>
                                    )}
                                    <div className="flex items-center gap-2 mt-0.5">
                                        <span className="text-[11px] text-white/30">{formatSessionDate(session.updatedAt)}</span>
                                        <span className="text-[11px] text-white/20">·</span>
                                        <span className="text-[11px] text-white/30">{session.messageCount} {session.messageCount === 1 ? 'message' : 'messages'}</span>
                                        {session.model && (<><span className="text-[11px] text-white/20">·</span><span className="text-[11px] text-white/20 truncate max-w-[80px]">{session.model.replace('gemini-', '')}</span></>)}
                                    </div>
                                </div>
                                {editingSidebarId !== session.id && (
                                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity mt-0.5">
                                        <button onClick={(e) => { e.stopPropagation(); setSidebarTitleDraft(session.title); setEditingSidebarId(session.id); }}
                                            className="flex-none p-1 rounded text-white/40 hover:text-white hover:bg-white/10 transition-colors" title="Rename this chat">
                                            <Pencil size={13} />
                                        </button>
                                        <button onClick={(e) => handleDeleteSession(e, session.id, null)}
                                            className="flex-none p-1 rounded text-white/40 hover:text-red-400 hover:bg-red-500/10 transition-colors" title="Delete this chat">
                                            <Trash2 size={13} />
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))}

                        {/* Cross-account sessions */}
                        {Object.entries(crossSessions).map(([accountName, sessions]) => (
                            <div key={accountName}>
                                <div className="px-4 py-1.5 flex items-center gap-2 bg-white/3 border-y border-white/5">
                                    <div className="w-4 h-4 rounded-full bg-purple-500/30 flex items-center justify-center flex-none">
                                        <Users size={9} className="text-purple-300" />
                                    </div>
                                    <span className="text-[11px] font-medium text-purple-300/70 uppercase tracking-wider">{accountName}</span>
                                    <span className="text-[10px] text-white/20 ml-auto">{sessions.length} chat{sessions.length !== 1 ? 's' : ''}</span>
                                </div>
                                {sessions.map(session => (
                                    <div
                                        key={session.id}
                                        onClick={() => handleLoadSession(session.id, accountName)}
                                        role="button" tabIndex={0}
                                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleLoadSession(session.id, accountName); }}
                                        className={cn(
                                            "w-full px-4 py-3 pl-8 text-left flex items-start justify-between gap-3 hover:bg-white/5 transition-colors group border-b border-white/5 cursor-pointer",
                                            session.id === activeSessionId && activeOwnerAccount === accountName && "bg-purple-500/10 border-l-2 border-l-purple-400"
                                        )}
                                    >
                                        <div className="flex-1 min-w-0">
                                            {editingSidebarId === session.id ? (
                                                <div className="flex items-center gap-1 mb-0.5" onClick={e => e.stopPropagation()}>
                                                    <input
                                                        autoFocus
                                                        className="bg-white/10 border border-white/20 text-white text-sm font-medium px-1.5 py-0.5 rounded outline-none w-full"
                                                        value={sidebarTitleDraft}
                                                        onChange={(e) => setSidebarTitleDraft(e.target.value)}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter') handleSidebarRenameSubmit(session.id, accountName);
                                                            if (e.key === 'Escape') setEditingSidebarId(null);
                                                        }}
                                                        onBlur={() => handleSidebarRenameSubmit(session.id, accountName)}
                                                    />
                                                </div>
                                            ) : (
                                                <p className={cn("text-sm font-medium truncate", session.id === activeSessionId && activeOwnerAccount === accountName ? "text-purple-300" : "text-white/80")}>
                                                    {session.title}
                                                </p>
                                            )}
                                            <div className="flex items-center gap-2 mt-0.5">
                                                <span className="text-[11px] text-white/30">{formatSessionDate(session.updatedAt)}</span>
                                                <span className="text-[11px] text-white/20">·</span>
                                                <span className="text-[11px] text-white/30">{session.messageCount} msg</span>
                                            </div>
                                        </div>
                                        {editingSidebarId !== session.id && (
                                            <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity mt-0.5">
                                                <button onClick={(e) => { e.stopPropagation(); setSidebarTitleDraft(session.title); setEditingSidebarId(session.id); }}
                                                    className="flex-none p-1 rounded text-white/40 hover:text-white hover:bg-white/10 transition-colors" title="Rename this chat">
                                                    <Pencil size={13} />
                                                </button>
                                                <button onClick={(e) => handleDeleteSession(e, session.id, accountName)}
                                                    className="flex-none p-1 rounded text-white/40 hover:text-red-400 hover:bg-red-500/10 transition-colors" title="Delete this chat">
                                                    <Trash2 size={13} />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        ))}

                        {/* Other Accounts section */}
                        {otherAccounts.length > 0 && (
                            <div className="border-t border-white/10 mt-1">
                                <button
                                    onClick={() => setShowOtherAccounts(v => !v)}
                                    className="w-full px-4 py-2.5 flex items-center gap-2 text-left hover:bg-white/5 transition-colors"
                                >
                                    <Users size={13} className="text-white/40" />
                                    <span className="text-xs font-medium text-white/40">Other Accounts</span>
                                    <span className="text-[10px] text-white/20 bg-white/8 px-1.5 py-0.5 rounded-full ml-0.5">{otherAccounts.length}</span>
                                    <ChevronRight size={12} className={cn("text-white/30 ml-auto transition-transform", showOtherAccounts && "rotate-90")} />
                                </button>

                                {showOtherAccounts && (
                                    <div className="pb-2">
                                        {otherAccounts.map(acc => {
                                            const includedEntry = includedAccounts.find(e => e.accountName === acc.accountName);
                                            const isIncluded = !!includedEntry && includedEntry.unlockStatus === 'unlocked';
                                            const isPasswordChanged = includedEntry?.unlockStatus === 'password_changed';
                                            const isPrompting = crossPwdTarget === acc.accountName;

                                            return (
                                                <div key={acc.accountName} className="px-4">
                                                    <div className="flex items-center gap-2 py-2">
                                                        <div className="w-6 h-6 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center flex-none">
                                                            <Users size={11} className="text-zinc-400" />
                                                        </div>
                                                        <span className="text-sm text-white/70 flex-1 truncate">{acc.accountName}</span>
                                                        {acc.hasPassword && (
                                                            <Lock size={11} className={cn("flex-none", isPasswordChanged ? "text-amber-400" : "text-zinc-500")} title={isPasswordChanged ? 'Password changed — re-enter to unlock' : 'Password protected'} />
                                                        )}
                                                        {isPasswordChanged && (
                                                            <span className="text-[10px] text-amber-400/80 bg-amber-500/10 px-1.5 py-0.5 rounded-full">Re-auth</span>
                                                        )}
                                                        <button
                                                            onClick={() => handleToggleIncludeAccount(acc.accountName, acc.hasPassword, isIncluded)}
                                                            className={cn(
                                                                "flex-none text-[11px] px-2.5 py-1 rounded-full font-medium transition-all",
                                                                isIncluded
                                                                    ? "bg-purple-500/20 text-purple-300 hover:bg-purple-500/30"
                                                                    : "bg-white/8 text-white/40 hover:bg-white/15 hover:text-white/70"
                                                            )}
                                                        >
                                                            {isIncluded ? 'Included' : (isPasswordChanged ? 'Unlock' : 'Include')}
                                                        </button>
                                                    </div>

                                                    {/* Inline password prompt */}
                                                    {isPrompting && (
                                                        <div className="ml-8 mb-2 p-2 bg-zinc-900/80 border border-white/10 rounded-lg space-y-2">
                                                            <p className="text-[11px] text-white/50">Enter password for <strong className="text-white/80">{acc.accountName}</strong></p>
                                                            <div className="relative">
                                                                <input
                                                                    type={showCrossPwd ? 'text' : 'password'}
                                                                    value={crossPwdInput}
                                                                    onChange={e => { setCrossPwdInput(e.target.value); setCrossPwdError(''); }}
                                                                    onKeyDown={e => { if (e.key === 'Enter') handleCrossPwdSubmit(); if (e.key === 'Escape') setCrossPwdTarget(null); }}
                                                                    placeholder="Password…"
                                                                    autoFocus
                                                                    className="w-full pr-8 px-2.5 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs text-white focus:outline-none focus:border-blue-500"
                                                                />
                                                                <button onClick={() => setShowCrossPwd(v => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60">
                                                                    {showCrossPwd ? <EyeOff size={12} /> : <Eye size={12} />}
                                                                </button>
                                                            </div>
                                                            {crossPwdError && <p className="text-[11px] text-red-400">{crossPwdError}</p>}
                                                            <div className="flex gap-1.5">
                                                                <button onClick={handleCrossPwdSubmit} disabled={crossPwdLoading || !crossPwdInput}
                                                                    className="flex-1 py-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-xs rounded font-medium transition-colors">
                                                                    {crossPwdLoading ? '…' : 'Unlock'}
                                                                </button>
                                                                <button onClick={() => setCrossPwdTarget(null)} className="px-2 py-1 bg-zinc-700 hover:bg-zinc-600 text-white/60 text-xs rounded transition-colors">
                                                                    Cancel
                                                                </button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="flex-none px-4 py-2 border-t border-white/5">
                        <button onClick={() => { handleClearChat(); setShowHistory(false); }} className="text-xs text-white/30 hover:text-red-400 transition-colors">
                            Clear current chat
                        </button>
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
                className={cn(
                    "flex-1 overflow-y-auto p-4 space-y-6 custom-scrollbar",
                    !isStreaming && "scroll-smooth"
                )}
            >
                {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-6 text-white/40">
                        <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-blue-500/20 to-purple-500/20 flex items-center justify-center mb-6">
                            <Bot className="w-8 h-8 text-blue-400" />
                        </div>
                        <h3 className="text-lg font-medium text-white/80 mb-2">How can I help you today?</h3>
                        <p className="text-sm">Ask questions, analyze images, or paste a file — I'm here to help.</p>
                        <div className="mt-8 flex flex-wrap justify-center gap-2">
                            {["Summarize the last topic", "Create a study plan", "Explain quantum physics", "Give me a motivation boost"].map(prompt => (
                                <button key={prompt} onClick={() => setInput(prompt)}
                                    className="text-xs px-3 py-1.5 rounded-full border border-white/10 bg-white/5 hover:bg-white/10 hover:border-white/20 transition-all">
                                    {prompt}
                                </button>
                            ))}
                        </div>
                        <p className="mt-6 text-[11px] text-white/20">Tip: Drop images or files directly into this window</p>
                    </div>
                ) : (
                    (() => {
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
                                    msg.role === 'user' ? "max-w-[90%] items-end ml-auto" : "w-full items-start mr-auto",
                                    contextBoundaryIdx > 0 && idx < contextBoundaryIdx && "opacity-30 pointer-events-none"
                                )}>
                                    <div className={cn("flex items-end gap-2", msg.role === 'user' ? "flex-row-reverse" : "flex-row", "w-full")}>
                                        {msg.role === 'user' && (
                                            <div className="flex-none w-7 h-7 rounded-full flex items-center justify-center text-[10px] bg-white/10 border border-white/20">
                                                YOU
                                            </div>
                                        )}
                                        {/* User message: wrap with relative group for edit button */}
                                        {msg.role === 'user' ? (
                                            <div className="relative group/msg min-w-0">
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
                                                    <>
                                                        <div className={cn("px-4 py-3 rounded-2xl text-[14px] leading-relaxed bg-blue-600 text-white rounded-br-sm shadow-md overflow-x-auto min-w-0 break-words")}>
                                                            <MessageAttachments parts={msg.parts} />
                                                            {msg.content && (
                                                                (() => {
                                                                    const match = typeof msg.content === 'string' ? msg.content.match(/^Referring to this part of one of your previous responses: "([\s\S]*?)"\n\n([\s\S]*)$/) : null;
                                                                    if (match) {
                                                                        return (
                                                                            <div className="flex flex-col gap-2">
                                                                                <div className="text-xs italic text-blue-200 border-l-[3px] border-blue-400 pl-3 py-1 opacity-90 break-words max-h-32 overflow-y-auto custom-scrollbar">"{match[1]}"</div>
                                                                                <div className="whitespace-pre-wrap">{match[2]}</div>
                                                                            </div>
                                                                        );
                                                                    }
                                                                    return <div className="whitespace-pre-wrap">{msg.content}</div>;
                                                                })()
                                                            )}
                                                        </div>
                                                        {/* Edit button — hover-only, hidden when streaming this exchange */}
                                                        {!(isStreaming && idx === messages.length - 2) && (
                                                            <div className="absolute -left-20 top-1/2 -translate-y-1/2 flex items-center gap-1 opacity-0 group-hover/msg:opacity-100 transition-opacity">
                                                                <button
                                                                    onClick={() => {
                                                                        navigator.clipboard.writeText(msg.content || '');
                                                                        // Optional: Add a brief "Copied!" toast here if desired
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
                                                )}
                                            </div>
                                        ) : (
                                            // ── AI message bubble ──
                                            <div className="ai-message-bubble py-3 text-[14px] leading-relaxed text-white/90 min-w-0 max-w-full">
                                                <MessageAttachments parts={msg.parts} />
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
                                                                    pre({children, className, ...props}) {
                                                                        const [isCopied, setIsCopied] = React.useState(false);
                                                                        const childrenArray = React.Children.toArray(children);
                                                                        const codeNode = childrenArray[0];
                                                                        
                                                                        if (React.isValidElement(codeNode) && codeNode.type === 'code') {
                                                                            const codeProps = codeNode.props;
                                                                            const match = /language-(\w+)/.exec(codeProps.className || '');
                                                                            const language = match ? match[1] : null;
                                                                            const content = String(codeProps.children).replace(/\n$/, '');
                                                                            
                                                                            const handleCopy = () => {
                                                                                navigator.clipboard.writeText(content);
                                                                                setIsCopied(true);
                                                                                setTimeout(() => setIsCopied(false), 2000);
                                                                            };

                                                                            return (
                                                                                <div className="relative group/code my-4 overflow-hidden rounded-xl border border-white/10 bg-[#1e1e1e]">
                                                                                    {language && (
                                                                                        <div className="flex items-center justify-between px-4 py-1.5 bg-black/40 border-b border-white/5">
                                                                                            <span className="text-[11px] font-mono text-white/50 uppercase tracking-wider">{language}</span>
                                                                                        </div>
                                                                                    )}
                                                                                    {!language && (
                                                                                        <div className="h-2 bg-black/20 border-b border-white/5" />
                                                                                    )}
                                                                                    <button
                                                                                        onClick={handleCopy}
                                                                                        className={cn(
                                                                                            "absolute right-2 p-1.5 rounded-md text-white/40 hover:text-white transition-all opacity-0 group-hover/code:opacity-100",
                                                                                            language ? "top-1.5 hover:bg-white/10" : "top-2 bg-black/40 hover:bg-black/60",
                                                                                            isCopied && "opacity-100 text-green-400 hover:text-green-300"
                                                                                        )}
                                                                                        title="Copy code"
                                                                                    >
                                                                                        {isCopied ? <Check size={13} /> : <Copy size={13} />}
                                                                                    </button>
                                                                                    <div className="p-3 overflow-x-auto text-[13px] custom-scrollbar">
                                                                                        {language ? (
                                                                                            <SyntaxHighlighter
                                                                                                children={content}
                                                                                                style={vscDarkPlus}
                                                                                                language={language}
                                                                                                PreTag="div"
                                                                                                customStyle={{ background: 'transparent', padding: 0, margin: 0 }}
                                                                                            />
                                                                                        ) : (
                                                                                            <pre className="font-mono text-white/90 m-0 p-0 bg-transparent">
                                                                                                <code>{content}</code>
                                                                                            </pre>
                                                                                        )}
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        }
                                                                        return <pre {...props} className={className}>{children}</pre>;
                                                                    },
                                                                    code({node, className, children, ...props}) {
                                                                        return (
                                                                            <code {...props} className={cn(className, "px-1.5 py-0.5 rounded-md bg-white/10 text-blue-200 font-mono text-[13px]")}>
                                                                                {children}
                                                                            </code>
                                                                        )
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
                                                                <span className={cn("text-[11px] font-medium truncate leading-none mb-0.5", c.textMain)}>{s.title || domain}</span>
                                                                <span className={cn("text-[9px] truncate leading-none", c.textSub)}>{domain}</span>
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
                    })()
                )}
                <div ref={messagesEndRef} className="h-4" />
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
                                setSelectionTooltip(prev => ({ ...prev, showInput: true }));
                                setInlineDraft('');
                                // Auto-focus the input
                                setTimeout(() => {
                                    const inputNode = document.getElementById('inline-question-input');
                                    if (inputNode) inputNode.focus();
                                }, 50);
                            }}
                            className="flex items-center gap-1.5 text-xs font-medium text-zinc-200 bg-transparent border-none cursor-pointer whitespace-nowrap p-0 m-0 hover:text-white"
                        >
                            <MessageCircleQuestion size={14} className="text-blue-400" />
                            <span>Ask Question</span>
                        </button>
                    ) : (
                        <div className="flex flex-col gap-2 min-w-[280px]">
                            <div className="text-[10px] text-zinc-400 truncate italic border-l-2 border-blue-500/50 pl-2">
                                "{selectionTooltip.text.length > 60 ? selectionTooltip.text.slice(0, 60) + '...' : selectionTooltip.text}"
                            </div>
                            <div className="flex items-center gap-2">
                                <input
                                    id="inline-question-input"
                                    type="text"
                                    placeholder="Follow up question..."
                                    value={inlineDraft}
                                    onChange={(e) => setInlineDraft(e.target.value)}
                                    onKeyDown={async (e) => {
                                        if (e.key === 'Escape') {
                                            setSelectionTooltip(null);
                                        } else if (e.key === 'Enter') {
                                            if (!inlineDraft.trim() || isStreaming) return;
                                            const quote = selectionTooltip.text;
                                            const draft = inlineDraft.trim();
                                            const finalPrompt = `Referring to this part of one of your previous responses: "${quote}"\n\n${draft}`;
                                            
                                            window.getSelection()?.removeAllRanges();
                                            setSelectionTooltip(null);
                                            
                                            const useWebSearch = false; // Add activeLearner.webSearchEnabled if exposed
                                            
                                            setMessages(prev => [...prev, { role: 'user', content: finalPrompt, attachments: [] }]);
                                            setIsStreaming(true);
                                            setStreamStartTime(Date.now());
                                            setError(null);
                                            setMessages(prev => [...prev, { role: 'model', content: '', parts: [], priming: true }]);
                                            
                                            const result = await window.electron.invoke('send-gemini-message', {
                                                text: finalPrompt,
                                                attachments: [],
                                                sessionId: activeSessionId,
                                                useWebSearch
                                            });
                                            
                                            if (!result?.success) {
                                                setIsStreaming(false);
                                                setError({ friendly: result?.error || 'Failed to send message.', raw: result?.error || '' });
                                                setMessages(prev => prev.slice(0, -1));
                                            }
                                        }
                                    }}
                                    className="flex-1 bg-zinc-800/50 text-white text-xs px-2.5 py-1.5 rounded outline-none focus:ring-1 border border-zinc-700/50 focus:border-blue-500/50 ring-blue-500/50 placeholder:text-zinc-500"
                                    autoComplete="off"
                                />
                                <button 
                                    onClick={() => setSelectionTooltip(null)}
                                    className="text-zinc-400 hover:text-white p-1 bg-transparent border-none cursor-pointer"
                                    title="Cancel"
                                >
                                    <X size={12} />
                                </button>
                            </div>
                        </div>
                    )}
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
            <div className="flex-none p-0 rounded-b-2xl z-10 relative bg-[#111113] border-t border-white/10 flex flex-col">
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
                        agentMode ? 'Command the Agent to do something…' :
                        'Message Orbit AI… (or paste/drop files)'
                    }
                    disabled={isStreaming || isGeneratingMindMap || editingIndex !== null}
                    className="w-full bg-transparent text-white placeholder-white/30 px-4 py-3 outline-none resize-none max-h-32 min-h-[44px] text-sm"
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

                <div className="flex items-center justify-between px-2 pb-2">
                    <div className="flex items-center gap-2">
                        {/* Plus Menu Button */}
                        <div className="relative">
                            <button 
                                onClick={() => setShowPlusMenu(v => !v)} 
                                className="w-[30px] h-[30px] rounded-full bg-white/10 flex items-center justify-center hover:bg-white/20 text-white/50 hover:text-white transition-colors ml-1"
                            >
                                <Plus size={16} />
                            </button>
                            {showPlusMenu && (
                                <div className="absolute bottom-full left-0 mb-2 p-1.5 bg-[#18181b] border border-[#3f3f46] rounded-xl shadow-2xl flex flex-col gap-1 z-50 min-w-[160px]">
                                    <button 
                                        className="flex items-center gap-2 px-3 py-2 hover:bg-white/5 rounded-lg text-white/70 hover:text-white text-xs transition-colors" 
                                        onClick={() => { fileInputRef.current?.click(); setShowPlusMenu(false); }}
                                    >
                                        <Paperclip size={14} /> Attach Files
                                    </button>
                                    {(() => {
                                        const activeModelObj = availableModels.find(m => m.id === activeModel);
                                        const canWebSearch = activeModelObj ? !!activeModelObj.webSearch : false;
                                        return (
                                            <button 
                                                className={"flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-colors " + (!canWebSearch ? "text-white/20 cursor-not-allowed" : "hover:bg-white/5 text-white/70 hover:text-white")}
                                                onClick={() => { 
                                                    if (canWebSearch) { 
                                                        setWebSearchMode(v => !v); 
                                                        if (!webSearchMode) setAgentMode(false); 
                                                    }
                                                    setShowPlusMenu(false); 
                                                }}
                                                disabled={!canWebSearch}
                                            >
                                                <Globe size={14} className={webSearchMode ? "text-blue-400" : ""} /> Web Search {webSearchMode ? '(ON)' : ''}
                                            </button>
                                        );
                                    })()}
                                    <button 
                                        className="flex items-center gap-2 px-3 py-2 hover:bg-white/5 rounded-lg text-white/70 hover:text-white text-xs transition-colors" 
                                        onClick={() => { setAgentMode(v => !v); if (!agentMode) setWebSearchMode(false); setShowPlusMenu(false); }}
                                    >
                                        <Wand2 size={14} className={agentMode ? "text-amber-400" : ""} /> Agent Mode {agentMode ? '(ON)' : ''}
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Model Selector */}
                        <div className="relative" ref={dropdownRef}>
                            <button
                                onClick={() => setShowModelDropdown(v => !v)}
                                className="flex items-center justify-between w-[160px] px-3 py-1.5 rounded-full text-xs font-medium text-white/60 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-all"
                            >
                                <span className="truncate flex-1 text-left mr-2">
                                    {(() => {
                                        const m = availableModels.find(m => m.id === activeModel);
                                        if (!m) return activeModel;
                                        let shortName = '';
                                        if (m.provider === 'gemini') shortName = 'Google AI Studio';
                                        else if (m.provider === 'groq') shortName = 'Groq';
                                        else if (m.provider === 'mistral') shortName = 'Mistral';
                                        else if (m.provider === 'openrouter') shortName = 'OpenRouter';
                                        else shortName = m.providerName;
                                        return shortName ? `${m.displayName || m.id} (${shortName})` : (m.displayName || m.id);
                                    })()}
                                </span>
                                <ChevronUp size={10} className={cn("transition-transform flex-none", showModelDropdown && "rotate-180")} />
                            </button>
                            {showModelDropdown && (() => {
                                // Group models by provider, preserving provider order
                                const PROVIDER_ORDER = ['gemini', 'groq', 'mistral', 'openrouter'];
                                const PROVIDER_META = {
                                    gemini:    { name: 'Google AI Studio', logo: '/googleaistudio.png' },
                                    groq:      { name: 'Groq',             logo: '/groq.png' },
                                    mistral:   { name: 'Mistral AI',       logo: '/mistralai.png' },
                                    openrouter:{ name: 'OpenRouter',       logo: '/openrouter.png' },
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
    
                                // Build ordered list of providers that have models
                                const grouped = {};
                                for (const m of categoryFilteredModels) {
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
                                    <div className="absolute left-0 bottom-full mb-2 bg-[#18181b] flex flex-col border border-[#3f3f46] rounded-xl shadow-2xl z-50 overflow-hidden"
                                        style={{ width: dropdownWidth, maxWidth: '90vw' }}>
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
                                            <div className="overflow-x-auto overflow-y-hidden" style={{ scrollbarWidth: 'thin', scrollbarColor: '#3f3f46 transparent' }}>
                                                {categoryFilteredModels.length === 0 ? (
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
                                                                    <div className="px-3 py-2.5 flex items-center justify-center border-b border-[#27272a] flex-none relative bg-[#1f1f22]">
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
                                className="p-2 rounded-full transition-all duration-200 flex items-center justify-center bg-red-600/80 text-white hover:bg-red-500 shadow-md shadow-red-900/40"
                                title="Stop generating"
                            >
                                <Square size={14} fill="currentColor" />
                            </button>
                        ) : (
                            <button
                                onClick={handleSend}
                                disabled={(!input.trim() && attachments.length === 0) || isGeneratingMindMap}
                                className={"p-2 rounded-full transition-all duration-200 flex items-center justify-center " + (((!input.trim() && attachments.length === 0) || isGeneratingMindMap) ? "bg-white/10 text-white/20" : agentMode ? "bg-amber-600 text-white hover:bg-amber-500 shadow-md shadow-amber-900/50" : "bg-blue-600 text-white hover:bg-blue-500 shadow-md shadow-blue-900/50")}
                            >
                                {isGeneratingMindMap ? <Loader2 size={18} className="animate-spin" /> : agentMode ? <Wand2 size={18} /> : <ArrowUp size={18} strokeWidth={2.5} />}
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
