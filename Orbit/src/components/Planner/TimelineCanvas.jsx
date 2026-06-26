import React, { useState, useRef, useEffect, useCallback, forwardRef, useImperativeHandle, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import ActionBlock, { CUSTOM_COLOR_PRESETS } from './ActionBlock';
import MusicSelectionModal from './MusicSelectionModal';
import MusicConfigModal from './MusicConfigModal';
import { Plus, Clock, Wifi, WifiOff } from 'lucide-react';
import { syllabusData } from '../../data/syllabus';
import { getGameplayBalance, getTimeRules, setDailyPlanToken, getDailyPlanToken, getMusicLibrary } from '../../utils/store';
import { encodePlan, decodePlan } from '../../utils/plannerCodec';

// Default scaling: 3 pixels per minute
const DEFAULT_PIXELS_PER_MINUTE = 3;
const MIN_SCALE = 1;
const MAX_SCALE = 50;
const TRACK_HEIGHT = 180;

const getMinBlockDuration = (b) => {
    const isStudy = b.color === 'bg-red-600';
    if (isStudy) {
        const subBlocks = b.subBlocks || [];
        return Math.max(1, subBlocks.length) * 5 * 60000;
    }
    // Music blocks are now user-resizable — their timeline span is independent
    // of song playtime, so we just enforce a 5-min minimum like any other block.
    return 5 * 60000;
};

const formatTotalTime = (totalMin) => {
    if (totalMin <= 0) return '0m';
    const h = Math.floor(totalMin / 60);
    const m = Math.round(totalMin % 60);
    if (h > 0) {
        return m > 0 ? `${h}h ${m}m` : `${h}h`;
    }
    return `${m}m`;
};

const TimelineCanvas = forwardRef(({ startTime, endTime, onStartTimeChange, onWarning, onClose, readOnly = false }, ref) => {
    const containerRef = useRef(null);
    const outerRef = useRef(null);
    const contextMenuRef = useRef(null);
    const lastMousePosRef = useRef(null);
    const scaleRef = useRef(null);
    const dynamicMinScaleRef = useRef(null);
    const pendingScrollRef = useRef(null); // target scrollLeft to apply after scale state update
    const [scale, setScale] = useState(() => {
        const planDurationMs = endTime.getTime() - startTime.getTime();
        const thresholdMs = 4 * 60 * 60 * 1000;
        if (planDurationMs <= thresholdMs) {
            return DEFAULT_PIXELS_PER_MINUTE * 5.5;
        }
        return DEFAULT_PIXELS_PER_MINUTE;
    });
    const [dynamicMinScale, setDynamicMinScale] = useState(MIN_SCALE);
    const [blocks, setBlocks] = useState(() => {
        const token = getDailyPlanToken();
        if (token) {
            try {
                const decoded = decodePlan(token, { getMusicLibrary });
                const tokenDate = new Date(decoded.startTime);
                const viewDate = new Date(startTime);
                if (tokenDate.toDateString() === viewDate.toDateString()) {
                    return decoded.blocks || [];
                }
            } catch (e) {
                console.error("Failed to decode saved plan:", e);
            }
        }
        return [];
    });
    const [planGoal, setPlanGoal] = useState(() => {
        const token = getDailyPlanToken();
        if (token) {
            try {
                const decoded = decodePlan(token, { getMusicLibrary });
                const tokenDate = new Date(decoded.startTime);
                const viewDate = new Date(startTime);
                if (tokenDate.toDateString() === viewDate.toDateString()) {
                    return decoded.planGoal || '';
                }
            } catch (e) { /* ignore */ }
        }
        return '';
    });
    const [isEditingGoal, setIsEditingGoal] = useState(false);
    const [tempGoalText, setTempGoalText] = useState('');
    const [isHoveringGoal, setIsHoveringGoal] = useState(false);
    const goalScrollRef = useRef(null);
    const goalInputRef = useRef(null);
    const [row1Width, setRow1Width] = useState(0);
    const resizeObserverRef = useRef(null);

    const row1Ref = useCallback(node => {
        if (resizeObserverRef.current) {
            resizeObserverRef.current.disconnect();
            resizeObserverRef.current = null;
        }
        if (node !== null) {
            setRow1Width(node.getBoundingClientRect().width);
            const observer = new ResizeObserver(entries => {
                for (let entry of entries) {
                    setRow1Width(entry.target.getBoundingClientRect().width);
                }
            });
            observer.observe(node);
            resizeObserverRef.current = observer;
        }
    }, []);

    const getWordCount = (text) => {
        const clean = text.trim();
        if (!clean) return 0;
        return clean.split(/\s+/).filter(Boolean).length;
    };

    useEffect(() => {
        if (isEditingGoal && goalInputRef.current) {
            const el = goalInputRef.current;
            el.focus();
            const val = el.value;
            el.setSelectionRange(val.length, val.length);
            setTimeout(() => {
                el.setSelectionRange(val.length, val.length);
            }, 0);
        }
    }, [isEditingGoal]);

    useEffect(() => {
        const el = goalScrollRef.current;
        if (!el || !isHoveringGoal || isEditingGoal) {
            if (el) el.scrollLeft = 0;
            return;
        }

        const scrollWidth = el.scrollWidth;
        const clientWidth = el.clientWidth;
        if (scrollWidth <= clientWidth) return;

        let animationFrameId;
        let lastTime = performance.now();
        let scrollPos = 0;
        const speed = 25; // pixels per second
        let direction = 1; // 1 = right, -1 = left
        let pauseTimer = 0.5; // initial pause

        const update = (now) => {
            const delta = (now - lastTime) / 1000;
            lastTime = now;

            if (pauseTimer > 0) {
                pauseTimer -= delta;
                animationFrameId = requestAnimationFrame(update);
                return;
            }

            scrollPos += speed * delta * direction;

            if (direction === 1 && scrollPos >= scrollWidth - clientWidth) {
                scrollPos = scrollWidth - clientWidth;
                direction = -1;
                pauseTimer = 1.2;
            } else if (direction === -1 && scrollPos <= 0) {
                scrollPos = 0;
                direction = 1;
                pauseTimer = 1.2;
            }

            el.scrollLeft = scrollPos;
            animationFrameId = requestAnimationFrame(update);
        };

        animationFrameId = requestAnimationFrame(update);

        return () => {
            cancelAnimationFrame(animationFrameId);
            if (el) el.scrollLeft = 0;
        };
    }, [isHoveringGoal, planGoal, isEditingGoal]);

    const [contextMenu, setContextMenu] = useState(null); // { x: number, y: number, blockId: string, subBlockId: string }
    const [activeSubjectSelect, setActiveSubjectSelect] = useState(null); // { blockId: string, subBlockId: string }
    const [previewColor, setPreviewColor] = useState(null); // { blockId: string, color: string }
    const [selectedSubjectTab, setSelectedSubjectTab] = useState('all'); // 'all', 'physics', 'chemistry', 'math'
    const [subjectModalSearch, setSubjectModalSearch] = useState('');
    const [lastInteractedBlockId, setLastInteractedBlockId] = useState(null); // ID of recently clicked/dragged/edited block
    const [warningMessage, setWarningMessage] = useState(null);
    const showWarning = (msg) => { setWarningMessage(msg); if (onWarning) onWarning(msg); };
    const [musicSelectionTarget, setMusicSelectionTarget] = useState(null); // blockId
    const [musicConfigTarget, setMusicConfigTarget] = useState(null); // { blockId, selection }
    // Plan check modal: { message, onConfirm }
    const [planCheckModal, setPlanCheckModal] = useState(null);
    // Time conflict modal: { message }
    const [timeConflictModal, setTimeConflictModal] = useState(null);

    // Android Planner Notification state
    const notifyTimersRef = useRef([]); // array of timer IDs to clear on close
    const [devTestStatus, setDevTestStatus] = useState(null); // null | 'sending' | 'sent' | 'acked' | 'error'

    // Total duration in minutes
    const totalMinutes = Math.floor((endTime - startTime) / 60000);
    const timelineWidth = totalMinutes * scale;

    const hasMusicTrack = blocks.some(b => b.track === 'music');
    const trackHeight = readOnly 
        ? (hasMusicTrack ? 260 : 137)
        : (hasMusicTrack ? 303 : 165);

    useEffect(() => {
        const handleMouseMove = (e) => {
            lastMousePosRef.current = { clientX: e.clientX, clientY: e.clientY };
        };
        window.addEventListener('mousemove', handleMouseMove);
        return () => window.removeEventListener('mousemove', handleMouseMove);
    }, []);

    const studyBlocks = blocks.filter(b => b.color === 'bg-red-600');
    const gameBlocks = blocks.filter(b => b.color === 'bg-yellow-500' || b.color === 'bg-amber-500');

    const totalStudyMinutes = studyBlocks.reduce((acc, b) => acc + (b.endTime - b.startTime) / 60000, 0);
    const totalGameMinutes = gameBlocks.reduce((acc, b) => acc + (b.endTime - b.startTime) / 60000, 0);

    const [hoverInfo, setHoverInfo] = useState(null); // { x: number, timeStr: string }

    const [hoveredOverlay, setHoveredOverlay] = useState(null);

    const handleBlockHover = useCallback((block, subBlock, elementRect) => {
        setHoveredOverlay({
            block,
            subBlock,
            rect: {
                left: elementRect.left,
                top: elementRect.top,
                right: elementRect.right,
                bottom: elementRect.bottom,
                width: elementRect.width,
                height: elementRect.height
            }
        });
    }, []);

    const handleBlockHoverEnd = useCallback(() => {
        setHoveredOverlay(null);
    }, []);

    const formatTime = (date) => {
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    };

    const getDurationText = (start, end) => {
        const diffMins = Math.round((end - start) / 60000);
        if (diffMins < 60) {
            return `${diffMins}m`;
        }
        const hrs = Math.floor(diffMins / 60);
        const mins = diffMins % 60;
        return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
    };

    const handleTimelineMouseMove = useCallback((e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const trackX = e.clientX - rect.left;
        
        if (trackX < 0 || trackX > timelineWidth) {
            setHoverInfo(null);
            return;
        }
        
        const minutes = trackX / scale;
        const time = new Date(startTime.getTime() + minutes * 60000);
        const timeStr = time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        
        setHoverInfo({
            x: trackX + 24, // position relative to the parent content container (which starts at 24px padding)
            timeStr
        });
    }, [scale, startTime, timelineWidth]);

    const handleTimelineMouseLeave = useCallback(() => {
        setHoverInfo(null);
    }, []);

    // Automatically clear warning message after 4 seconds
    useEffect(() => {
        if (!warningMessage) return;
        const timer = setTimeout(() => {
            setWarningMessage(null);
        }, 4000);
        return () => clearTimeout(timer);
    }, [warningMessage]);

    useEffect(() => {
        const handleCanvasClick = () => {
            if (readOnly) return;
            setContextMenu(null);
            setActiveSubjectSelect(null);
            setPreviewColor(null);
        };
        window.addEventListener('click', handleCanvasClick);
        return () => window.removeEventListener('click', handleCanvasClick);
    }, [readOnly]);

    useEffect(() => {
        if (!contextMenu) {
            setPreviewColor(null);
        }
    }, [contextMenu]);

    // Keep context menu within panel bounds dynamically after render
    useEffect(() => {
        if (contextMenu && contextMenuRef.current && outerRef.current) {
            const menu = contextMenuRef.current;
            const outer = outerRef.current;
            const menuRect = menu.getBoundingClientRect();
            const outerRect = outer.getBoundingClientRect();

            let adjustedX = contextMenu.x;
            let adjustedY = contextMenu.y;
            const menuWidth = menuRect.width || 240;
            const menuHeight = menuRect.height || 250;

            let updated = false;

            if (adjustedX + menuWidth > outerRect.width) {
                adjustedX = outerRect.width - menuWidth - 16;
                updated = true;
            }
            if (adjustedY + menuHeight > outerRect.height) {
                adjustedY = outerRect.height - menuHeight - 16;
                updated = true;
            }

            if (adjustedX < 16) {
                adjustedX = 16;
                updated = true;
            }
            if (adjustedY < 16) {
                adjustedY = 16;
                updated = true;
            }

            if (updated && (Math.abs(adjustedX - contextMenu.x) > 1 || Math.abs(adjustedY - contextMenu.y) > 1)) {
                setContextMenu(prev => prev ? { ...prev, x: adjustedX, y: adjustedY } : null);
            }
        }
    }, [contextMenu?.blockId, contextMenu?.subBlockId, contextMenu?.x, contextMenu?.y]);

    // Ensure timeline always fills the container width (preventing it from ending midway)
    useEffect(() => {
        if (!containerRef.current) return;
        
        const updateScale = () => {
            if (!containerRef.current) return;
            const planDurationMs = endTime.getTime() - startTime.getTime();
            const totalMins = Math.floor(planDurationMs / 60000);
            if (totalMins <= 0) return;

            const containerWidth = containerRef.current.clientWidth - 56; // 56px padding
            const minScaleToFill = containerWidth / totalMins;
            const preferredMinScale = Math.max(MIN_SCALE, minScaleToFill);
            
            setDynamicMinScale(preferredMinScale);

            const thresholdMs = 4 * 60 * 60 * 1000;
            if (planDurationMs <= thresholdMs) {
                const preferredScale = DEFAULT_PIXELS_PER_MINUTE * 5.5;
                setScale(prev => Math.max(prev, preferredScale, preferredMinScale));
            } else {
                setScale(prev => Math.max(prev, preferredMinScale));
            }
        };

        const timer = setTimeout(() => {
            requestAnimationFrame(updateScale);
        }, 50);

        window.addEventListener('resize', updateScale);
        return () => {
            clearTimeout(timer);
            window.removeEventListener('resize', updateScale);
        };
    }, [startTime, endTime]);

    useEffect(() => {
        handleBlockHoverEnd();
    }, [scale]);

    // Keep refs in sync with latest scale values so the stable wheel/key
    // listeners always operate on the current scale without needing re-attachment.
    scaleRef.current = scale;
    dynamicMinScaleRef.current = dynamicMinScale;

    // Apply the pending scrollLeft synchronously after the DOM has been updated
    // (useLayoutEffect runs after DOM mutations but before the browser paints —
    //  this is what eliminates the jitter: scale + scroll change happen in the same frame).
    useLayoutEffect(() => {
        if (pendingScrollRef.current !== null && containerRef.current) {
            containerRef.current.scrollLeft = pendingScrollRef.current;
            pendingScrollRef.current = null;
        }
    }); // runs after every render — cheap since it's just a ref check

    // Zooms the timeline about a given clientX position (cursor-centered zoom).
    // Shared by both the wheel handler and the keyboard handler.
    //
    // Math:
    //   timelinePos = scrollLeft + mouseX - paddingLeft
    //   After zoom, we want timelinePos * scaleRatio to be at the same mouseX:
    //   newScrollLeft = timelinePos * scaleRatio + paddingLeft - mouseX
    //                 = (scrollLeft + mouseX - paddingLeft) * (newScale/prevScale) + paddingLeft - mouseX
    const applyZoom = useCallback((newScale, clientX) => {
        if (!containerRef.current) return;
        const prevScale = scaleRef.current;
        if (newScale === prevScale) return;

        const container = containerRef.current;
        const rect = container.getBoundingClientRect();
        const PADDING_LEFT = 24;
        const mouseX = clientX - rect.left; // cursor offset from the left edge of the scroll viewport

        const scrollX = container.scrollLeft;
        const timelinePos = scrollX + mouseX - PADDING_LEFT; // position on the timeline content (scale-space)

        const scaleRatio = newScale / prevScale;
        const newScrollX = Math.max(0, timelinePos * scaleRatio + PADDING_LEFT - mouseX);

        // Store the target scroll so useLayoutEffect can apply it synchronously
        // right after React commits the scale change to the DOM.
        pendingScrollRef.current = newScrollX;
        setScale(newScale);
    }, []); // stable — reads scale via ref, not closure

    // Stable wheel listener (attached once, reads latest values via refs).
    const handleWheel = useCallback((e) => {
        if (e.ctrlKey) {
            e.preventDefault();
            const curScale = scaleRef.current;
            const curMinScale = dynamicMinScaleRef.current;
            // Use deltaY magnitude for proportional, natural-feeling zoom speed.
            // Clamp to avoid a single very-fast scroll event over-zooming.
            const delta = -e.deltaY;
            const factor = Math.pow(1.005, delta); // exponential so it feels linear perceptually
            const newScale = Math.max(curMinScale, Math.min(MAX_SCALE, curScale * factor));
            applyZoom(newScale, e.clientX);
        } else {
            if (containerRef.current) {
                e.preventDefault();
                containerRef.current.scrollLeft += Math.abs(e.deltaX) > 0 ? e.deltaX : e.deltaY;
            }
        }
    }, [applyZoom]); // applyZoom is stable

    // Attach wheel listener once on mount (and re-attach only if applyZoom ever changes).
    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;
        container.addEventListener('wheel', handleWheel, { passive: false });
        return () => container.removeEventListener('wheel', handleWheel);
    }, [handleWheel]);

    // Keyboard zoom (Ctrl + / -) — also cursor-centered.
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (!e.ctrlKey) return;
            if (e.key !== '=' && e.key !== '+' && e.key !== '-') return;
            e.preventDefault();

            const isZoomIn = e.key !== '-';
            const curScale = scaleRef.current;
            const curMinScale = dynamicMinScaleRef.current;
            const zoomRatio = isZoomIn ? 1.2 : 1 / 1.2;
            const newScale = Math.max(curMinScale, Math.min(MAX_SCALE, curScale * zoomRatio));

            // Use cursor position if inside the canvas; otherwise fall back to center.
            let clientX;
            if (containerRef.current) {
                const rect = containerRef.current.getBoundingClientRect();
                const pos = lastMousePosRef.current;
                if (pos && pos.clientX >= rect.left && pos.clientX <= rect.right &&
                          pos.clientY >= rect.top  && pos.clientY <= rect.bottom) {
                    clientX = pos.clientX;
                } else {
                    clientX = rect.left + rect.width / 2;
                }
            }
            applyZoom(newScale, clientX);
        };
        window.addEventListener('keydown', handleKeyDown, { passive: false });
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [applyZoom]);

    const findFreeSpace = (targetTrack, preferredDuration, excludingBlockId = null, customBlocksList = null) => {
        const blocksToUse = customBlocksList || blocks;
        const trackBlocks = blocksToUse.filter(b => b.id !== excludingBlockId && (b.track || 'primary') === targetTrack);
        const sorted = [...trackBlocks].sort((a, b) => a.startTime - b.startTime);
        const minDuration = 5 * 60000;  // 5 mins minimum threshold
        
        let foundStartTime = null;
        let foundDuration = preferredDuration;

        if (sorted.length === 0) {
            const totalAvail = endTime.getTime() - startTime.getTime();
            if (totalAvail >= minDuration) {
                foundStartTime = new Date(startTime);
                foundDuration = Math.min(preferredDuration, totalAvail);
            }
        } else {
            const targetBlock = lastInteractedBlockId ? sorted.find(b => b.id === lastInteractedBlockId) : null;
            
            // --- SEARCH 1: Search for gaps of size >= preferredDuration in priority order ---
            
            // 1. Right of target block
            if (targetBlock) {
                const idx = sorted.findIndex(b => b.id === targetBlock.id);
                const currentEnd = targetBlock.endTime;
                const nextStart = (idx === sorted.length - 1) ? endTime : sorted[idx + 1].startTime;
                const gap = nextStart.getTime() - currentEnd.getTime();
                if (gap >= preferredDuration) {
                    foundStartTime = new Date(currentEnd);
                    foundDuration = preferredDuration;
                }
            }

            // 2. Before first block
            if (!foundStartTime) {
                const gap = sorted[0].startTime.getTime() - startTime.getTime();
                if (gap >= preferredDuration) {
                    foundStartTime = new Date(startTime);
                    foundDuration = preferredDuration;
                }
            }

            // 3. Gaps after each block chronologically
            if (!foundStartTime) {
                for (let i = 0; i < sorted.length; i++) {
                    if (targetBlock && sorted[i].id === targetBlock.id) continue;
                    const currentEnd = sorted[i].endTime;
                    const nextStart = (i === sorted.length - 1) ? endTime : sorted[i + 1].startTime;
                    const gap = nextStart.getTime() - currentEnd.getTime();
                    if (gap >= preferredDuration) {
                        foundStartTime = new Date(currentEnd);
                        foundDuration = preferredDuration;
                        break;
                    }
                }
            }

            // --- SEARCH 2: Squeezing fallback: search for first priority gap >= minDuration ---
            if (!foundStartTime) {
                // 1. Right of target block
                if (targetBlock) {
                    const idx = sorted.findIndex(b => b.id === targetBlock.id);
                    const currentEnd = targetBlock.endTime;
                    const nextStart = (idx === sorted.length - 1) ? endTime : sorted[idx + 1].startTime;
                    const gap = nextStart.getTime() - currentEnd.getTime();
                    if (gap >= minDuration) {
                        foundStartTime = new Date(currentEnd);
                        foundDuration = gap;
                    }
                }

                // 2. Before first block
                if (!foundStartTime) {
                    const gap = sorted[0].startTime.getTime() - startTime.getTime();
                    if (gap >= minDuration) {
                        foundStartTime = new Date(startTime);
                        foundDuration = gap;
                    }
                }

                // 3. Gaps after each block chronologically
                if (!foundStartTime) {
                    for (let i = 0; i < sorted.length; i++) {
                        if (targetBlock && sorted[i].id === targetBlock.id) continue;
                        const currentEnd = sorted[i].endTime;
                        const nextStart = (i === sorted.length - 1) ? endTime : sorted[i + 1].startTime;
                        const gap = nextStart.getTime() - currentEnd.getTime();
                        if (gap >= minDuration) {
                            foundStartTime = new Date(currentEnd);
                            foundDuration = gap;
                            break;
                        }
                    }
                }
            }
        }

        return foundStartTime ? { startTime: foundStartTime, duration: foundDuration } : null;
    };

    const handleAddBlock = (overrideTitle = 'New Action', overrideColor = 'bg-sky-600', overrideSubBlocks = null, overrideTrack = null) => {
        const title = typeof overrideTitle === 'string' ? overrideTitle : 'New Action';
        const color = typeof overrideColor === 'string' ? overrideColor : 'bg-sky-600';
        
        let virtualBlocks = blocks;
        if (color !== 'bg-emerald-600') {
            virtualBlocks = blocks.map(b => {
                if (b.color === 'bg-emerald-600' && (b.track || 'primary') === 'primary' && b.manualTrackDragged === false) {
                    return { ...b, track: 'music' };
                }
                return b;
            });
        }

        let track = overrideTrack;
        let manualTrackDragged = undefined;
        if (color === 'bg-emerald-600') {
            manualTrackDragged = false;
            if (!track) {
                const isPrimaryEmpty = !virtualBlocks.some(b => (b.track || 'primary') === 'primary');
                track = isPrimaryEmpty ? 'primary' : 'music';
            }
        } else {
            if (!track) {
                track = 'primary';
            }
        }
        const planDurationMs = endTime.getTime() - startTime.getTime();
        const thresholdMs = 4 * 60 * 60 * 1000;
        const isLess4Hours = planDurationMs <= thresholdMs;
        const preferredDuration = isLess4Hours 
            ? (color === 'bg-emerald-600' ? 20 * 60000 : 30 * 60000)
            : (color === 'bg-emerald-600' ? 50 * 60000 : 90 * 60000);
        const space = findFreeSpace(track, preferredDuration, null, virtualBlocks);
        if (!space) {
            showWarning("Please make some free space for a new action block insertion");
            return;
        }

        const newStartTime = space.startTime;
        const newEndTime = new Date(newStartTime.getTime() + space.duration);

        // Auto-scroll to center the new block inside the viewport
        const minutesFromStart = (newStartTime.getTime() - startTime.getTime()) / 60000;
        const targetX = minutesFromStart * scale;
        
        if (containerRef.current) {
            const viewportWidth = containerRef.current.clientWidth;
            const blockWidthPx = (space.duration / 60000) * scale;
            const scrollLeftTarget = targetX + (blockWidthPx / 2) - viewportWidth / 2;
            
            containerRef.current.scrollTo({
                left: Math.max(0, scrollLeftTarget),
                behavior: 'smooth'
            });
        }

        // Delay adding the block to the state to allow the smooth scroll to finish first, then trigger zoom-in animation
        setTimeout(() => {
            const newBlock = {
                id: `block-${Date.now()}`,
                title: title,
                startTime: newStartTime,
                endTime: newEndTime,
                color: color,
                track: track,
                isEdited: false,
                ...(color === 'bg-emerald-600' ? { manualTrackDragged } : {}),
                subBlocks: overrideSubBlocks ? JSON.parse(JSON.stringify(overrideSubBlocks)) : (
                    color === 'bg-red-600' ? [
                        {
                            id: `sub-${Date.now()}-1`,
                            type: 'study',
                            subject: 'Permutations & Combinations (Class 11 Math)'
                        }
                    ] : (
                        (color === 'bg-yellow-500' || color === 'bg-amber-500') ? [
                            {
                                id: `sub-${Date.now()}-1`,
                                type: 'game',
                                subject: 'Flappy bird'
                            }
                        ] : undefined
                    )
                )
            };
            setBlocks(prev => {
                let updatedPrev = prev;
                if (color !== 'bg-emerald-600') {
                    updatedPrev = prev.map(b => {
                        if (b.color === 'bg-emerald-600' && (b.track || 'primary') === 'primary' && b.manualTrackDragged === false) {
                            return { ...b, track: 'music' };
                        }
                        return b;
                    });
                }
                const newList = [...updatedPrev, newBlock];
                newList.sort((a, b) => a.startTime - b.startTime);
                return newList;
            });
            // Mark the new block as the most recently interacted with one!
            setLastInteractedBlockId(newBlock.id);
        }, 500);
    };

    useImperativeHandle(ref, () => ({ handleAddBlock }));

    const updateBlock = (id, { dragType, ...blockUpdates }) => {
        if (readOnly) return;
        let effectiveDragType = dragType;
        if (!effectiveDragType) {
            if (blockUpdates.startTime !== undefined && blockUpdates.endTime === undefined) {
                effectiveDragType = 'left';
            } else if (blockUpdates.endTime !== undefined && blockUpdates.startTime === undefined) {
                effectiveDragType = 'right';
            }
        }

        const targetBlock = blocks.find(b => b.id === id);
        if (!targetBlock) return;

        if (targetBlock.color === 'bg-emerald-600') {
            if ((blockUpdates.track !== undefined && blockUpdates.track !== targetBlock.track) || 
                (blockUpdates.startTime !== undefined && blockUpdates.endTime !== undefined)) {
                blockUpdates.manualTrackDragged = true;
            }
        }

        // Prevent moving music block to primary track if it doesn't fit
        if (targetBlock.color === 'bg-emerald-600' && 
            blockUpdates.track === 'primary' && 
            (targetBlock.track || 'primary') === 'music') {
            
            const preferredDuration = (blockUpdates.startTime && blockUpdates.endTime)
                ? (blockUpdates.endTime.getTime() - blockUpdates.startTime.getTime())
                : (targetBlock.endTime.getTime() - targetBlock.startTime.getTime());
                
            const space = findFreeSpace('primary', preferredDuration, id);
            
            if (!space || space.duration < preferredDuration) {
                if (!warningMessage) {
                    showWarning("Please make some free space on the primary track to move this block");
                }
                delete blockUpdates.track;
            }
        }

        const updatedTargetBlock = { ...targetBlock, ...blockUpdates, isEdited: true };
        const targetTrack = updatedTargetBlock.track || 'primary';

        // Filter blocks belonging to the target track — spread into NEW objects to avoid mutating React state directly
        const trackBlocks = blocks.map(b => b.id === id ? { ...updatedTargetBlock } : { ...b })
                                  .filter(b => (b.track || 'primary') === targetTrack);

        // Sort chronologically within this track
        trackBlocks.sort((a, b) => a.startTime - b.startTime);

        const idx = trackBlocks.findIndex(b => b.id === id);
        if (idx !== -1) {
            // Apply drag limits for start/end boundaries based on adjacent blocks on the SAME track
            if (effectiveDragType === 'left' && blockUpdates.startTime !== undefined) {
                let minStart = new Date(startTime).getTime();
                for (let i = 0; i < idx; i++) {
                    minStart += getMinBlockDuration(trackBlocks[i]);
                }
                const newStartMs = new Date(blockUpdates.startTime).getTime();
                if (newStartMs < minStart) {
                    updatedTargetBlock.startTime = new Date(minStart);
                }
            } else if (effectiveDragType === 'right' && blockUpdates.endTime !== undefined) {
                let maxEnd = new Date(endTime).getTime();
                for (let i = idx + 1; i < trackBlocks.length; i++) {
                    maxEnd -= getMinBlockDuration(trackBlocks[i]);
                }
                const newEndMs = new Date(blockUpdates.endTime).getTime();
                if (newEndMs > maxEnd) {
                    updatedTargetBlock.endTime = new Date(maxEnd);
                }
            }

            // Update trackBlocks with any capped values from the above check
            trackBlocks[idx] = updatedTargetBlock;

            // Ripple forward on the same track
            for (let i = idx + 1; i < trackBlocks.length; i++) {
                if (trackBlocks[i].startTime < trackBlocks[i - 1].endTime) {
                    const duration = trackBlocks[i].endTime - trackBlocks[i].startTime;
                    trackBlocks[i].startTime = new Date(trackBlocks[i - 1].endTime);
                    trackBlocks[i].endTime = new Date(trackBlocks[i].startTime.getTime() + duration);
                }
            }

            // Ripple backward on the same track
            for (let i = idx - 1; i >= 0; i--) {
                if (trackBlocks[i].endTime > trackBlocks[i + 1].startTime) {
                    const duration = trackBlocks[i].endTime - trackBlocks[i].startTime;
                    trackBlocks[i].endTime = new Date(trackBlocks[i + 1].startTime);
                    trackBlocks[i].startTime = new Date(trackBlocks[i].endTime.getTime() - duration);
                }
            }

            // Boundary capping:
            // Bound 1: If first block goes before timelineStart, cap and ripple forward
            if (trackBlocks.length > 0 && trackBlocks[0].startTime < startTime) {
                if (trackBlocks[0].id === id && effectiveDragType === 'left') {
                    trackBlocks[0].startTime = new Date(startTime);
                } else {
                    const duration = trackBlocks[0].endTime - trackBlocks[0].startTime;
                    trackBlocks[0].startTime = new Date(startTime);
                    trackBlocks[0].endTime = new Date(trackBlocks[0].startTime.getTime() + duration);
                }
                
                for (let i = 1; i < trackBlocks.length; i++) {
                    if (trackBlocks[i].startTime < trackBlocks[i - 1].endTime) {
                        if (trackBlocks[i].id === id && effectiveDragType === 'left') {
                            trackBlocks[i].startTime = new Date(trackBlocks[i - 1].endTime);
                        } else {
                            const dur = trackBlocks[i].endTime - trackBlocks[i].startTime;
                            trackBlocks[i].startTime = new Date(trackBlocks[i - 1].endTime);
                            trackBlocks[i].endTime = new Date(trackBlocks[i].startTime.getTime() + dur);
                        }
                    }
                }
            }

            // Bound 2: If last block goes past timelineEnd, cap and ripple backward
            if (trackBlocks.length > 0 && trackBlocks[trackBlocks.length - 1].endTime > endTime) {
                const lastIdx = trackBlocks.length - 1;
                if (trackBlocks[lastIdx].id === id && effectiveDragType === 'right') {
                    trackBlocks[lastIdx].endTime = new Date(endTime);
                } else {
                    const duration = trackBlocks[lastIdx].endTime - trackBlocks[lastIdx].startTime;
                    trackBlocks[lastIdx].endTime = new Date(endTime);
                    trackBlocks[lastIdx].startTime = new Date(trackBlocks[lastIdx].endTime.getTime() - duration);
                }
                
                for (let i = lastIdx - 1; i >= 0; i--) {
                    if (trackBlocks[i].endTime > trackBlocks[i + 1].startTime) {
                        if (trackBlocks[i].id === id && effectiveDragType === 'right') {
                            trackBlocks[i].endTime = new Date(trackBlocks[i + 1].startTime);
                        } else {
                            const dur = trackBlocks[i].endTime - trackBlocks[i].startTime;
                            trackBlocks[i].endTime = new Date(trackBlocks[i + 1].startTime);
                            trackBlocks[i].startTime = new Date(trackBlocks[i].endTime.getTime() - dur);
                        }
                    }
                }
            }
        }

        // Merge trackBlocks back with the rest of the blocks (from other tracks) — use fresh copies, exclude dragged block's id from other track
        const otherTrackBlocks = blocks
            .filter(b => b.id !== id && (b.track || 'primary') !== targetTrack)
            .map(b => ({ ...b }));

        const newBlocks = [...trackBlocks, ...otherTrackBlocks];
        newBlocks.sort((a, b) => a.startTime - b.startTime);

        setBlocks(newBlocks);
        setLastInteractedBlockId(id);
    };

    const handleBlockContextMenu = (e, blockId, subBlockId = null) => {
        if (readOnly) return;
        const outer = outerRef.current;
        if (!outer) return;
        const rect = outer.getBoundingClientRect();
        let x = e.clientX - rect.left;
        let y = e.clientY - rect.top;
        
        // Find block to estimate height
        const block = blocks.find(b => b.id === blockId);
        if (!block) return;

        // Estimate menu dimensions for initial clamping
        const menuWidth = 240;
        let menuHeight = 250;
        if (subBlockId !== null) {
            if (block.color === 'bg-red-600') {
                menuHeight = 160;
            } else if (block.color === 'bg-yellow-500' || block.color === 'bg-amber-500') {
                menuHeight = 220;
            } else {
                menuHeight = 120;
            }
        } else {
            const isCustomColor = !['bg-red-600', 'bg-yellow-500', 'bg-amber-500', 'bg-emerald-600'].includes(block.color);
            if (isCustomColor) {
                menuHeight = 310;
            } else if (block.color === 'bg-red-600') {
                menuHeight = 240;
            } else if (block.color === 'bg-yellow-500' || block.color === 'bg-amber-500') {
                menuHeight = 240;
            } else if (block.color === 'bg-emerald-600') {
                menuHeight = 270;
            }
        }
        
        if (x + menuWidth > rect.width) {
            x = rect.width - menuWidth - 16;
        }
        if (y + menuHeight > rect.height) {
            y = rect.height - menuHeight - 16;
        }
        
        x = Math.max(16, x);
        y = Math.max(16, y);
        
        setContextMenu({ x, y, blockId, subBlockId });
        setLastInteractedBlockId(blockId); // note recently interacted block!
    };

    // ─── Android Planner Notification Helpers ──────────────────────────────────
    const sendAndroidNotification = useCallback(async (title, body) => {
        if (!window.electron?.phone?.notifyPlanner) return;
        const { getCurrentAccount } = await import('../../utils/store');
        const accountName = getCurrentAccount();
        const result = await window.electron.phone.notifyPlanner({ accountName, title, body });
        if (result?.reason === 'no-phone') {
            if (window.showStatus) {
                window.showStatus('📱 No Android phone connected. Go to Settings to connect one first.');
            }
        } else if (!result?.success) {
            console.error('[planner notify] Failed:', result);
        }
    }, []);

    const clearNotifyTimers = useCallback(() => {
        notifyTimersRef.current.forEach(id => clearTimeout(id));
        notifyTimersRef.current = [];
    }, []);

    // Schedule notifications for all blocks (and sub-blocks) after Save.
    // Adjacent end+start within 1 second are coalesced into one message.
    const scheduleNotifications = useCallback((savedBlocks) => {
        clearNotifyTimers();
        const now = Date.now();
        const formatTime = (date) => new Date(date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        // Collect all events: { time, type: 'start'|'end', label }
        const events = [];

        savedBlocks.forEach(block => {
            const isCustom = !['bg-red-600', 'bg-yellow-500', 'bg-amber-500', 'bg-emerald-600'].includes(block.color);

            if (isCustom) {
                // Custom block — parent level
                if (block.notifyStart) {
                    events.push({ time: new Date(block.startTime).getTime(), type: 'start', label: block.title || 'Task' });
                }
                if (block.notifyEnd) {
                    events.push({ time: new Date(block.endTime).getTime(), type: 'end', label: block.title || 'Task' });
                }
            } else if (block.color === 'bg-red-600' || block.color === 'bg-yellow-500' || block.color === 'bg-amber-500') {
                // Study / Game block — sub-block level
                const sBlocks = block.subBlocks || [];
                sBlocks.forEach(sub => {
                    const subLabel = sub.type === 'break' ? 'Break' : (sub.subject || 'Sub-task');
                    if (sub.notifyStart && sub.startTime) {
                        events.push({ time: new Date(sub.startTime).getTime(), type: 'start', label: subLabel });
                    }
                    if (sub.notifyEnd && sub.endTime) {
                        events.push({ time: new Date(sub.endTime).getTime(), type: 'end', label: subLabel });
                    }
                });
            }
        });

        if (events.length === 0) return;

        // Sort events by time
        events.sort((a, b) => a.time - b.time);

        // Coalesce adjacent end+start within 1 second
        const coalesced = [];
        let i = 0;
        while (i < events.length) {
            const cur = events[i];
            const next = events[i + 1];
            if (cur.type === 'end' && next && next.type === 'start' && Math.abs(next.time - cur.time) <= 1000) {
                coalesced.push({ time: cur.time, endLabel: cur.label, startLabel: next.label });
                i += 2;
            } else {
                coalesced.push(cur);
                i++;
            }
        }

        // Schedule timers
        coalesced.forEach(ev => {
            const delay = ev.time - now;
            if (delay < -5000) return; // skip past events (>5s ago)
            const actualDelay = Math.max(0, delay);

            const timerId = setTimeout(() => {
                const timeStr = formatTime(ev.time);
                let title = 'Orbit Planner';
                let body;
                if (ev.endLabel && ev.startLabel) {
                    body = `It's ${timeStr}. Time to end '${ev.endLabel}' and start '${ev.startLabel}'`;
                } else if (ev.type === 'end') {
                    body = `It's ${timeStr}. Time to end '${ev.label}'`;
                } else {
                    body = `It's ${timeStr}. Time for '${ev.label}'`;
                }
                sendAndroidNotification(title, body);
            }, actualDelay);

            notifyTimersRef.current.push(timerId);
        });
    }, [clearNotifyTimers, sendAndroidNotification]);

    // Clean up timers when panel closes
    useEffect(() => {
        return () => clearNotifyTimers();
    }, [clearNotifyTimers]);

    // Listen for ACK from Android phone
    useEffect(() => {
        if (!window.electron?.phone?.onAck) return;
        const cleanup = window.electron.phone.onAck(() => {
            if (window.showStatus) window.showStatus('✅ Android responded to notification!');
            setDevTestStatus('acked');
        });
        return cleanup;
    }, []);
    // ─────────────────────────────────────────────────────────────────────────

    const handleDeleteBlock = (blockId) => {
        if (readOnly) return;
        setBlocks(blocks.filter(b => b.id !== blockId));
        if (lastInteractedBlockId === blockId) {
            setLastInteractedBlockId(null);
        }
    };

    const handleSave = () => {
        // ── Plan goal guard ──
        if (!planGoal.trim()) {
            showWarning('Please set a goal for today\'s plan before saving.');
            return;
        }
        // ── Time conflict check ──
        if (blocks.length > 0) {
            const now = new Date();
            const firstBlockStart = new Date(Math.min(...blocks.map(b => new Date(b.startTime).getTime())));
            if (now.getTime() > firstBlockStart.getTime()) {
                const formattedFirstBlock = firstBlockStart.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                const formattedNow = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                setTimeConflictModal({
                    message: `Your first planned block starts at ${formattedFirstBlock}, which is in the past compared to the current time (${formattedNow}). Please adjust your blocks to start in the future before saving.`
                });
                return; // Block saving!
            }
        }

        // ── Plan game-time checker ──
        const balance = getGameplayBalance(); // in seconds
        const ratio = getTimeRules().gameSecondsPerStudyMinute; // seconds per study minute
        const totalStudy = studyBlocks.reduce((acc, b) => acc + (b.endTime - b.startTime) / 60000, 0);
        const totalGame = gameBlocks.reduce((acc, b) => acc + (b.endTime - b.startTime) / 60000, 0);

        const studyGeneratedSecs = totalStudy * ratio;
        const totalAvailableSecs = balance + studyGeneratedSecs;
        const totalNeededSecs = totalGame * 60;
        const deficitSecs = totalNeededSecs - totalAvailableSecs;

        if (totalGame > 0 && deficitSecs > 1) {
            const additionalStudyMins = Math.ceil(deficitSecs / ratio);
            const deficitMins = Math.ceil(deficitSecs / 60);
            const availMins = Math.floor(totalAvailableSecs / 60);
            const msg = `You’ve planned ${Math.round(totalGame)} mins of gaming 🎮, ` +
                `but you’ve only earned ${availMins} mins of game time ` +
                `(from your balance + today’s planned study). ` +
                `You’re ${deficitMins} min${deficitMins !== 1 ? 's' : ''} short — ` +
                `try studying ${additionalStudyMins} more min${additionalStudyMins !== 1 ? 's' : ''} or playing a little less. ` +
                `No worries, you can still save this plan and adjust as you go! 💪`;
            setPlanCheckModal({
                message: msg,
                onConfirm: () => { 
                    setPlanCheckModal(null); 
                    const token = encodePlan(blocks, startTime, endTime, planGoal.trim());
                    setDailyPlanToken(token);
                    showWarning('Plan saved!'); 
                    scheduleNotifications(blocks); 
                }
            });
        } else {
            const token = encodePlan(blocks, startTime, endTime, planGoal.trim());
            setDailyPlanToken(token);
            showWarning('Plan saved!');
            scheduleNotifications(blocks);
        }
    };

    const dateToTimeString24 = (date) => {
        if (!date) return '';
        const h = String(date.getHours()).padStart(2, '0');
        const m = String(date.getMinutes()).padStart(2, '0');
        return `${h}:${m}`;
    };

    const timeString24ToDate = (timeStr, baseDate) => {
        const [h, m] = timeStr.split(':').map(Number);
        const d = new Date(baseDate);
        d.setHours(h, m, 0, 0);
        return d;
    };

    const handleStartTimeEdit = (e) => {
        if (readOnly || !onStartTimeChange) return;
        const newStart = timeString24ToDate(e.target.value, startTime);
        if (isNaN(newStart.getTime())) return;
        
        if (newStart.getTime() === startTime.getTime()) return;

        let nextBlocks = blocks;
        const oldDurationMs = endTime.getTime() - startTime.getTime();
        const newDurationMs = endTime.getTime() - newStart.getTime();
        const thresholdMs = 4 * 60 * 60 * 1000;
        
        if (oldDurationMs > thresholdMs && newDurationMs <= thresholdMs) {
            nextBlocks = nextBlocks.map(b => {
                if (!b.isEdited) {
                    const newDuration = b.color === 'bg-emerald-600' ? 20 * 60000 : 30 * 60000;
                    return { ...b, endTime: new Date(b.startTime.getTime() + newDuration) };
                }
                return b;
            });
        }

        if (newStart < startTime) {
            setBlocks(nextBlocks);
            onStartTimeChange(newStart);
        } else {
            const earliestBlock = nextBlocks.reduce((min, b) => b.startTime < min ? b.startTime : min, new Date(8640000000000000));
            if (nextBlocks.length > 0 && earliestBlock < newStart) {
                const shiftMs = newStart.getTime() - earliestBlock.getTime();
                const shiftedBlocks = nextBlocks.map(b => ({
                    ...b,
                    startTime: new Date(b.startTime.getTime() + shiftMs),
                    endTime: new Date(b.endTime.getTime() + shiftMs)
                })).filter(b => b.endTime <= endTime);
                setBlocks(shiftedBlocks);
            } else {
                setBlocks(nextBlocks);
            }
            onStartTimeChange(newStart);
        }
    };

    // Helper: format time for the ruler
    const formatRulerTime = (date) => {
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    };

    // Generate Ruler Marks (every 30 mins or 15 mins depending on zoom)
    // Aligning consequent marks to standard absolute times (e.g. 1:00 AM, 1:30 AM, 2:00 AM)
    const intervalMinutes = scale > 15 ? 15 : (scale < 3 ? 60 : 30);
    const rulerMarks = [startTime]; // always include the exact starting time first

    const planDurationMs = endTime.getTime() - startTime.getTime();
    const isLess4Hours = planDurationMs <= 4 * 60 * 60 * 1000;
    const boundaryBuffer = isLess4Hours ? 10 : 15;

    const tempDate = new Date(startTime);
    tempDate.setMinutes(0, 0, 0); // start at the beginning of the current hour
    while (tempDate < endTime) {
        if (tempDate > startTime) {
            const diffMinutes = (tempDate.getTime() - startTime.getTime()) / 60000;
            // Skip if too close to the start time (less than buffer)
            if (diffMinutes >= boundaryBuffer) {
                // Skip if too close to the end of the day (less than buffer)
                const diffEndMinutes = (endTime.getTime() - tempDate.getTime()) / 60000;
                if (diffEndMinutes >= boundaryBuffer) {
                    rulerMarks.push(new Date(tempDate));
                }
            }
        }
        tempDate.setMinutes(tempDate.getMinutes() + intervalMinutes);
    }
    
    // Always include the exact ending time at the very end
    rulerMarks.push(endTime);

    if (readOnly) {
        return (
            <div ref={outerRef} className="w-full bg-black relative select-none">
                {/* Free Time Label */}
                <div
                    className="absolute pointer-events-none select-none z-[99] bg-black px-2 py-0.5 text-zinc-400 font-normal text-sm"
                    style={{ left: '50%', top: '8px', transform: 'translateX(-50%)' }}
                >
                    Free Time
                </div>
                {/* Scrollable Timeline Viewport */}
                <div 
                    ref={containerRef}
                    className="w-full overflow-x-auto overflow-y-hidden custom-scrollbar pb-2"
                    onScroll={handleBlockHoverEnd}
                >
                    {/* Scrollable Track Content (Scales with zoom) */}
                    <div 
                        className="relative flex flex-col pt-3 pb-4 pr-8 pl-[24px]"
                        style={{ width: `${timelineWidth + 56}px` }}
                    >
                        {/* The Track */}
                        <div 
                            className="relative w-full"
                            style={{ 
                                height: `${trackHeight}px`, 
                                width: '100%',
                                backgroundImage: 'radial-gradient(circle, #ffffff25 1px, transparent 1px)',
                                backgroundSize: '20px 20px',
                                backgroundPosition: '0 0'
                            }}
                        >
                            {blocks.map(block => {
                                const isPreviewed = previewColor && previewColor.blockId === block.id;
                                const displayBlock = isPreviewed ? { ...block, color: previewColor.color } : block;
                                return (
                                    <ActionBlock
                                        key={block.id}
                                        block={displayBlock}
                                        scale={scale}
                                        timelineStart={startTime}
                                        hasMusicTrack={hasMusicTrack}
                                        onUpdate={(updates) => updateBlock(block.id, updates)}
                                        onContextMenu={handleBlockContextMenu}
                                        onInteract={() => setLastInteractedBlockId(block.id)}
                                        onMusicClick={(configuredSongs) => {
                                            if (!configuredSongs || configuredSongs.length === 0) {
                                                setMusicSelectionTarget(block.id);
                                            } else {
                                                setMusicConfigTarget({ blockId: block.id, selection: configuredSongs });
                                            }
                                        }}
                                        readOnly={true}
                                        onBlockHover={handleBlockHover}
                                        onBlockHoverEnd={handleBlockHoverEnd}
                                    />
                                );
                            })}
                        </div>

                        {/* Hover Indicator Line & Tooltip */}
                        {hoverInfo && (
                            <div 
                                className="absolute pointer-events-none z-30 flex flex-col items-center"
                                style={{ 
                                    left: `${hoverInfo.x}px`, 
                                    height: `${trackHeight}px`, 
                                    top: '12px',
                                    transform: 'translateX(-50%)' 
                                }}
                            >
                                <div className="w-px h-full bg-white/60" />
                                <div className="bg-zinc-950 text-white text-[10px] font-bold px-2.5 py-1 rounded-lg shadow-xl border border-white/20 -mt-1 select-none whitespace-nowrap z-40">
                                    {hoverInfo.timeStr}
                                </div>
                            </div>
                        )}

                        {/* Time Ruler Axis (below the track) */}
                        <div 
                            className="relative h-8 mt-0 border-t border-zinc-700/80 w-full select-none pointer-events-auto"
                            onMouseMove={handleTimelineMouseMove}
                            onMouseLeave={handleTimelineMouseLeave}
                        >
                            {rulerMarks.map((date, idx) => {
                                const minutesFromStart = (date.getTime() - startTime.getTime()) / 60000;
                                const x = minutesFromStart * scale;
                                return (
                                    <div 
                                        key={date.getTime()} 
                                        className="absolute top-0 flex flex-col items-center"
                                        style={{ left: `${x}px`, transform: 'translateX(-50%)' }}
                                    >
                                        <div className="w-px h-3 bg-zinc-500 -mt-[6px]" />
                                        <div 
                                            className="text-[10px] text-zinc-400 font-semibold mt-1.5 select-none whitespace-nowrap"
                                            style={{
                                                transform: idx === rulerMarks.length - 1 ? 'translateX(-50%)' : 'none'
                                            }}
                                        >
                                            {formatRulerTime(date)}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>



                {/* Zoomed Hover Overlay for readOnly mode */}
                {hoveredOverlay && (() => {
                    const { block, subBlock, rect } = hoveredOverlay;
                    const isStudy = block.color === 'bg-red-600';
                    const isMusic = block.color === 'bg-emerald-600';
                    const isGame = block.color === 'bg-yellow-500' || block.color === 'bg-amber-500';
                    const isCustom = !isStudy && !isMusic && !isGame;
                    
                    let colorHex = '#3b82f6';
                    if (isStudy) colorHex = '#ef4444'; // red-500
                    else if (isMusic) colorHex = '#10b981'; // emerald-500
                    else if (isGame) colorHex = '#f59e0b'; // yellow-500
                    else if (isCustom) {
                        colorHex = (CUSTOM_COLOR_PRESETS.find(p => p.id === block.color.replace('custom-', '')) || CUSTOM_COLOR_PRESETS[0]).hex;
                    }

                    const cardWidth = subBlock ? 256 : 288;
                    const viewportWidth = window.innerWidth;
                    const minLeft = cardWidth / 2 + 12;
                    const maxLeft = viewportWidth - cardWidth / 2 - 12;
                    const targetLeft = Math.max(minLeft, Math.min(maxLeft, rect.left + rect.width / 2));
                    const offsetX = (rect.left + rect.width / 2) - targetLeft;

                    // Clamp arrow offset so it stays within card bounds with a 16px safety margin on both ends
                    const maxArrowOffset = cardWidth / 2 - 16;
                    const clampedOffsetX = Math.max(-maxArrowOffset, Math.min(maxArrowOffset, offsetX));

                    const OVERLAY_ESTIMATE_H = subBlock ? 180 : 300;
                    const showAbove = rect.top > OVERLAY_ESTIMATE_H + 20;

                    let targetTop;
                    let transformString;
                    if (showAbove) {
                        targetTop = rect.top - 12;
                        transformString = 'translate(-50%, -100%)';
                    } else {
                        targetTop = rect.bottom + 12;
                        transformString = 'translate(-50%, 0)';
                    }
                    
                    if (subBlock) {
                        const isSubStudy = subBlock.type === 'study';
                        const subTitle = isSubStudy 
                            ? subBlock.subject.split('(')[0].trim() 
                            : (subBlock.type === 'game' ? subBlock.subject : '☕ Break');
                        const subMuted = isSubStudy
                            ? (subBlock.subject.includes('(') ? subBlock.subject.slice(subBlock.subject.indexOf('(') + 1, subBlock.subject.indexOf(')')) : 'Study')
                            : (subBlock.type === 'game' ? 'Gameplay' : 'Relax');
                            
                        const subStart = new Date(subBlock.startTime);
                        const subEnd = new Date(subBlock.endTime);
                        const subDur = Math.round((subEnd - subStart) / 60000);
                        
                        return createPortal(
                            <div 
                                className="fixed pointer-events-none z-[9999] animate-in fade-in zoom-in-95 duration-200"
                                style={{
                                    left: `${targetLeft}px`,
                                    top: `${targetTop}px`,
                                    transform: transformString,
                                }}
                            >
                                <div 
                                    className="relative bg-zinc-950/95 border text-white rounded-2xl p-4 shadow-2xl backdrop-blur-xl w-64 flex flex-col gap-2"
                                    style={{
                                        borderColor: `${colorHex}50`,
                                        boxShadow: `0 20px 25px -5px rgba(0, 0, 0, 0.6), 0 0 30px ${colorHex}20`,
                                    }}
                                >
                                    {/* Arrow pointing to block */}
                                    <div 
                                        className="absolute w-2.5 h-2.5 rotate-45 pointer-events-none"
                                        style={{
                                            backgroundColor: '#09090b',
                                            left: `calc(50% + ${clampedOffsetX}px)`,
                                            transform: 'translateX(-50%) rotate(45deg)',
                                            zIndex: 0,
                                            ...(showAbove ? {
                                                bottom: '-5px',
                                                borderRight: `1px solid ${colorHex}50`,
                                                borderBottom: `1px solid ${colorHex}50`,
                                            } : {
                                                top: '-5px',
                                                borderTop: `1px solid ${colorHex}50`,
                                                borderLeft: `1px solid ${colorHex}50`,
                                            })
                                        }}
                                    />

                                    {/* Top Accent Line */}
                                    <div className="absolute top-0 inset-x-0 h-1 rounded-t-2xl z-10" style={{ backgroundColor: colorHex }} />
                                    
                                    <div className="flex items-center justify-between mt-1 z-10">
                                        <span 
                                            className="text-[9px] font-bold tracking-widest uppercase px-2 py-0.5 rounded-md"
                                            style={{
                                                backgroundColor: `${colorHex}20`,
                                                color: colorHex
                                            }}
                                        >
                                            {subBlock.type === 'break' ? '☕ Break' : (isSubStudy ? '📚 Study Sub-Block' : '🎮 Game Sub-Block')}
                                        </span>
                                        <span className="text-[10px] font-bold text-zinc-400">
                                            {subDur} mins
                                        </span>
                                    </div>

                                    <h4 className="text-xs font-bold text-white leading-snug mt-1 break-words z-10">
                                        {subTitle}
                                    </h4>

                                    {subMuted && (
                                        <p className="text-[10px] text-zinc-400 leading-tight z-10">
                                            Category: <span className="text-zinc-300 font-semibold">{subMuted}</span>
                                        </p>
                                    )}

                                    <div className="flex items-center gap-1.5 mt-1 border-t border-zinc-800/80 pt-2 text-[9px] text-zinc-400 font-medium z-10">
                                        <Clock size={10} className="text-zinc-500" />
                                        <span>
                                            {formatTime(subStart)} - {formatTime(subEnd)}
                                        </span>
                                    </div>
                                </div>
                            </div>,
                            document.body
                        );
                    } else {
                        const blockStart = new Date(block.startTime);
                        const blockEnd = new Date(block.endTime);
                        const blockDur = getDurationText(blockStart, blockEnd);
                        const rawSubBlocks = block.subBlocks || [];
                        const hasSubBlocks = (isStudy || isGame) && rawSubBlocks.length > 0;
                        
                        return createPortal(
                            <div 
                                className="fixed pointer-events-none z-[9999] animate-in fade-in zoom-in-95 duration-200"
                                style={{
                                    left: `${targetLeft}px`,
                                    top: `${targetTop}px`,
                                    transform: transformString,
                                }}
                            >
                                <div 
                                    className="relative bg-zinc-950/95 border text-white rounded-2xl p-4 shadow-2xl backdrop-blur-xl w-72 flex flex-col gap-2.5"
                                    style={{
                                        borderColor: `${colorHex}50`,
                                        boxShadow: `0 20px 25px -5px rgba(0, 0, 0, 0.6), 0 0 30px ${colorHex}20`,
                                    }}
                                >
                                    {/* Arrow pointing to block */}
                                    <div 
                                        className="absolute w-2.5 h-2.5 rotate-45 pointer-events-none"
                                        style={{
                                            backgroundColor: '#09090b',
                                            left: `calc(50% + ${clampedOffsetX}px)`,
                                            transform: 'translateX(-50%) rotate(45deg)',
                                            zIndex: 0,
                                            ...(showAbove ? {
                                                bottom: '-5px',
                                                borderRight: `1px solid ${colorHex}50`,
                                                borderBottom: `1px solid ${colorHex}50`,
                                            } : {
                                                top: '-5px',
                                                borderTop: `1px solid ${colorHex}50`,
                                                borderLeft: `1px solid ${colorHex}50`,
                                            })
                                        }}
                                    />

                                    {/* Top Accent Line */}
                                    <div className="absolute top-0 inset-x-0 h-1 rounded-t-2xl z-10" style={{ backgroundColor: colorHex }} />
                                    
                                    <div className="flex items-center justify-between mt-1 z-10">
                                        <span 
                                            className="text-[9px] font-bold tracking-widest uppercase px-2 py-0.5 rounded-md"
                                            style={{
                                                backgroundColor: `${colorHex}20`,
                                                color: colorHex
                                            }}
                                        >
                                            {isStudy ? '📚 Study Block' : (isMusic ? '🎵 Music Track' : (isGame ? '🎮 Game Block' : '⚙️ Custom Task'))}
                                        </span>
                                        <span className="text-[10px] font-bold text-zinc-400">
                                            {blockDur}
                                        </span>
                                    </div>

                                    <h4 className="text-xs font-bold text-white leading-snug mt-0.5 break-words z-10">
                                        {block.title}
                                    </h4>

                                    {isStudy && (
                                        <div className="flex items-center justify-between bg-zinc-900/60 rounded-lg p-2 border border-zinc-800/80 z-10">
                                            <span className="text-[9px] text-zinc-400 uppercase font-bold tracking-wider">Study Type</span>
                                            <div className="flex items-center gap-1 text-[9.5px] font-bold">
                                                {block.wifiDisabled ? (
                                                    <>
                                                        <WifiOff size={11} className="text-zinc-500" />
                                                        <span className="text-zinc-400 font-bold">OFFLINE STUDY SESSION</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <Wifi size={11} className="text-emerald-400" />
                                                        <span className="text-emerald-400 font-bold">LIVE STUDY ROOM</span>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {block.goal && (
                                        <div className="bg-zinc-900/60 rounded-lg p-2 border border-zinc-800/80 z-10">
                                            <span className="text-[9px] text-zinc-400 uppercase font-bold tracking-wider block mb-0.5">Focus Goal</span>
                                            <span className="text-xs text-zinc-200 leading-normal block">{block.goal}</span>
                                        </div>
                                    )}

                                    {block.taskDescription && (
                                        <div className="bg-zinc-900/60 rounded-lg p-2 border border-zinc-800/80 z-10">
                                            <span className="text-[9px] text-zinc-400 uppercase font-bold tracking-wider block mb-0.5">Task Details</span>
                                            <span className="text-xs text-zinc-200 leading-normal block whitespace-pre-wrap">{block.taskDescription}</span>
                                        </div>
                                    )}

                                    {hasSubBlocks && (
                                        <div className="flex flex-col gap-1 mt-0.5 z-10">
                                            <span className="text-[9px] text-zinc-500 font-bold uppercase tracking-wider">Sub-blocks Breakdown</span>
                                            <div className="flex flex-col gap-1 max-h-32 overflow-y-auto scrollbar-none">
                                                {rawSubBlocks.map((sub, idx) => {
                                                    const isSubStudy = sub.type === 'study';
                                                    const subTitle = isSubStudy 
                                                        ? sub.subject.split('(')[0].trim() 
                                                        : (sub.type === 'game' ? sub.subject : '☕ Break');
                                                    const subDur = Math.round((new Date(sub.endTime) - new Date(sub.startTime)) / 60000);
                                                    
                                                    return (
                                                        <div key={idx} className="flex items-center justify-between text-[11px] bg-zinc-900/40 px-2 py-1 rounded border border-zinc-800/30">
                                                            <span className="truncate text-zinc-300 font-medium max-w-[180px]">
                                                                {sub.type === 'break' ? '☕' : (isSubStudy ? '📚' : '🎮')} {subTitle}
                                                            </span>
                                                            <span className="text-zinc-500 font-semibold shrink-0">
                                                                {subDur}m
                                                            </span>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    <div className="flex items-center gap-1.5 mt-1 border-t border-zinc-800/80 pt-2 text-[9px] text-zinc-400 font-medium z-10">
                                        <Clock size={10} className="text-zinc-500" />
                                        <span>
                                            {formatTime(blockStart)} - {formatTime(blockEnd)}
                                        </span>
                                    </div>
                                </div>
                            </div>,
                            document.body
                        );
                    }
                })()}
            </div>
        );
    }

    return (
        <div ref={outerRef} className="h-fit flex flex-col bg-zinc-950 overflow-hidden relative">
            <style dangerouslySetInnerHTML={{__html: `
                @keyframes slideInDown {
                    from { transform: translate(-50%, -20px); opacity: 0; }
                    to { transform: translate(-50%, 0); opacity: 1; }
                }
                .animate-toast-in {
                    animation: slideInDown 0.35s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards;
                }
            `}} />

            {/* Warning Toast */}
            {warningMessage && (
                <div className="absolute top-6 left-1/2 -translate-x-1/2 z-50 bg-red-950/90 backdrop-blur-md border border-red-500/30 text-red-200 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2.5 animate-toast-in text-sm font-semibold tracking-wide select-none">
                    <span>⚠</span>
                    <span>{warningMessage}</span>
                </div>
            )}

            {/* Header / Tools */}
            {!readOnly && (
                <div className="flex items-center justify-between pl-6 pr-2.5 py-3 border-b border-zinc-800/60 bg-zinc-950/80 backdrop-blur-md z-20 shrink-0">
                    <div className="flex flex-col gap-1.5 flex-1 min-w-0 mr-4">
                        {/* Row 1: Plan Title and starts from pill */}
                        <div ref={row1Ref} className="flex items-center gap-3 shrink-0 w-max">
                            <h2 className="text-xl font-bold text-white tracking-tight">Today's Plan</h2>
                            <div className="flex items-center gap-1.5 text-xs text-zinc-300 font-medium bg-zinc-900/50 border border-zinc-800/80 px-2.5 py-1 rounded-lg shrink-0">
                                <span>starts from</span>
                                <input 
                                    type="time" 
                                    value={dateToTimeString24(startTime)}
                                    onChange={handleStartTimeEdit}
                                    disabled={readOnly}
                                    className="bg-transparent border-none text-blue-400 focus:outline-none focus:ring-0 font-bold p-0 w-auto [color-scheme:dark] select-none"
                                />
                            </div>
                        </div>

                        {/* Row 2: Goal Area */}
                        <div 
                            className={`flex items-center gap-1.5 bg-transparent w-full min-w-0 ${isEditingGoal ? 'select-text' : 'select-none'}`}
                            style={{ maxWidth: row1Width ? `${row1Width}px` : '320px' }}
                        >
                            <span className="text-blue-400 font-semibold text-[10px] uppercase tracking-wider shrink-0 mr-0.5 flex items-center gap-1 select-none">
                                🎯 Goal:
                            </span>

                            {isEditingGoal ? (
                                <div className="flex items-center flex-1 min-w-0 gap-1.5">
                                    <input
                                        ref={goalInputRef}
                                        type="text"
                                        maxLength={115}
                                        value={tempGoalText}
                                        onChange={e => setTempGoalText(e.target.value)}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter') {
                                                setPlanGoal(tempGoalText);
                                                setIsEditingGoal(false);
                                            } else if (e.key === 'Escape') {
                                                setIsEditingGoal(false);
                                            }
                                        }}
                                        onBlur={() => {
                                            setPlanGoal(tempGoalText);
                                            setIsEditingGoal(false);
                                        }}
                                        className="bg-transparent border-none text-xs text-zinc-100 font-medium focus:outline-none focus:ring-0 p-0 flex-1 min-w-0 cursor-text select-text caret-blue-500"
                                        placeholder="Enter plan goal..."
                                    />
                                    <span className="text-[9px] text-zinc-500 font-mono shrink-0 whitespace-nowrap bg-zinc-950 px-1.5 py-0.5 rounded">
                                        {tempGoalText.length}/115
                                    </span>
                                </div>
                            ) : (
                                <div 
                                    ref={goalScrollRef}
                                    onMouseEnter={() => setIsHoveringGoal(true)}
                                    onMouseLeave={() => setIsHoveringGoal(false)}
                                    onClick={() => {
                                        setTempGoalText(planGoal || '');
                                        setIsEditingGoal(true);
                                    }}
                                    className="flex-1 min-w-0 overflow-hidden relative flex items-center cursor-pointer"
                                >
                                    <span className={`text-xs text-zinc-300 font-medium whitespace-nowrap ${isHoveringGoal ? '' : 'truncate w-full block'}`}>
                                        {planGoal || <span className="text-zinc-600 italic">None</span>}
                                    </span>
                                </div>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center gap-3.5">
                        {/* Time Statistics */}
                        <div className="flex items-center gap-2">
                            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-red-500/10 border border-red-500/25 text-red-300 text-xs font-semibold">
                                <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                                <span>Study: {formatTotalTime(totalStudyMinutes)}</span>
                            </div>
                            {gameBlocks.length > 0 && (
                                <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-yellow-500/10 border border-yellow-500/25 text-yellow-300 text-xs font-semibold">
                                    <span className="w-1.5 h-1.5 rounded-full bg-yellow-500" />
                                    <span>Gaming: {formatTotalTime(totalGameMinutes)}</span>
                                </div>
                            )}
                        </div>

                        {/* Vertical Separator */}
                        <div className="h-6 w-px bg-zinc-800 shrink-0" />

                        {/* Save Button */}
                        <button 
                            onClick={handleSave}
                            className="px-5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-all shadow-md shadow-blue-900/20"
                        >
                            Save
                        </button>

                        {onClose && (
                            <button 
                                onClick={onClose}
                                className="w-8 h-8 rounded-full bg-zinc-800/80 hover:bg-zinc-700 hover:text-white text-zinc-400 flex items-center justify-center transition-all shadow-sm border border-zinc-700/50"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                            </button>
                        )}
                    </div>
                </div>
            )}

            {/* Main Viewport Container */}
            <div className="flex flex-col justify-center items-center px-8 pt-6 pb-6 bg-zinc-950">

                {!readOnly && (
                    <div className="flex items-center justify-center gap-3.5 mt-0 mb-6 select-none">
                        <span className="text-sm font-semibold text-zinc-300">Add Task Blocks</span>
                        <div className="flex items-center gap-2 bg-zinc-900/50 p-1.5 rounded-xl border border-zinc-800">
                            <button onClick={() => handleAddBlock('Study', 'bg-red-600')} className="px-3 py-1.5 bg-red-600/35 hover:bg-red-600/55 text-red-100 rounded-lg text-sm font-medium transition-all">Study</button>
                            <button onClick={() => handleAddBlock('Music', 'bg-emerald-600')} className="px-3 py-1.5 bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-300 rounded-lg text-sm font-medium transition-all">Music</button>
                            <button onClick={() => handleAddBlock('Game', 'bg-yellow-500')} className="px-3 py-1.5 bg-yellow-500/25 hover:bg-yellow-500/45 text-yellow-300 rounded-lg text-sm font-medium transition-all">Game</button>
                            <button onClick={() => handleAddBlock('Custom', 'custom-sky')} className="px-3 py-1.5 bg-sky-500/20 hover:bg-sky-500/35 text-sky-300 rounded-lg text-sm font-medium transition-all">Custom</button>
                        </div>
                    </div>
                )}

                {/* Static Track Border Wrapper — direct child, both edges static */}
                <div className="w-full border border-zinc-800/60 bg-black rounded-2xl shadow-2xl overflow-hidden relative">
                    {/* Free Time Label */}
                    <div
                        className="absolute pointer-events-none select-none z-[99] bg-black px-2 py-0.5 text-zinc-400 font-normal text-sm"
                        style={{ left: '50%', top: '9px', transform: 'translateX(-50%)' }}
                    >
                        Free Time
                    </div>
                    {/* Scrollable Timeline Viewport */}
                        <div 
                            ref={containerRef}
                            className="w-full overflow-x-auto overflow-y-hidden custom-scrollbar pb-2"
                        >
                            {/* Scrollable Track Content (Scales with zoom) */}
                            <div 
                                className="relative flex flex-col pt-3 pb-4 pr-8 pl-[24px]"
                                style={{ width: `${timelineWidth + 56}px` }}
                            >
                                {/* The Track */}
                                <div 
                                    className="relative w-full"
                                    style={{ 
                                        height: `${trackHeight}px`, 
                                        width: '100%',
                                        backgroundImage: 'radial-gradient(circle, #ffffff25 1px, transparent 1px)',
                                        backgroundSize: '20px 20px',
                                        backgroundPosition: '0 0'
                                    }}
                                >
                                    {blocks.map(block => {
                                        const isPreviewed = previewColor && previewColor.blockId === block.id;
                                        const displayBlock = isPreviewed ? { ...block, color: previewColor.color } : block;
                                        return (
                                            <ActionBlock
                                                key={block.id}
                                                block={displayBlock}
                                                scale={scale}
                                                timelineStart={startTime}
                                                hasMusicTrack={hasMusicTrack}
                                                onUpdate={(updates) => updateBlock(block.id, updates)}
                                                onContextMenu={handleBlockContextMenu}
                                                onInteract={() => setLastInteractedBlockId(block.id)}
                                                onMusicClick={(configuredSongs) => {
                                                    if (!configuredSongs || configuredSongs.length === 0) {
                                                        setMusicSelectionTarget(block.id);
                                                    } else {
                                                        setMusicConfigTarget({ blockId: block.id, selection: configuredSongs });
                                                    }
                                                }}
                                                readOnly={readOnly}
                                            />
                                        );
                                    })}
                                </div>

                            {/* Hover Indicator Line & Tooltip */}
                            {hoverInfo && (
                                <div 
                                    className="absolute pointer-events-none z-30 flex flex-col items-center"
                                    style={{ 
                                        left: `${hoverInfo.x}px`, 
                                        height: `${trackHeight}px`, 
                                        top: '12px',
                                        transform: 'translateX(-50%)' 
                                    }}
                                >
                                    {/* Vertical Line */}
                                    <div className="w-px h-full bg-white/60" />
                                    
                                    {/* Tooltip Badge at the bottom (sitting above the ruler) */}
                                    <div className="bg-zinc-950 text-white text-[10px] font-bold px-2.5 py-1 rounded-lg shadow-xl border border-white/20 -mt-1 select-none whitespace-nowrap z-40">
                                        {hoverInfo.timeStr}
                                    </div>
                                </div>
                            )}

                            {/* Time Ruler Axis (below the track) */}
                            <div 
                                className="relative h-8 mt-0 border-t border-zinc-700/80 w-full select-none pointer-events-auto"
                                onMouseMove={handleTimelineMouseMove}
                                onMouseLeave={handleTimelineMouseLeave}
                            >
                                {rulerMarks.map((date, idx) => {
                                    const minutesFromStart = (date.getTime() - startTime.getTime()) / 60000;
                                    const x = minutesFromStart * scale;
                                    return (
                                        <div 
                                            key={date.getTime()} 
                                            className="absolute top-0 flex flex-col items-center"
                                            style={{ left: `${x}px`, transform: 'translateX(-50%)' }}
                                        >
                                            {/* Tick mark extending equally top and bottom */}
                                            <div className="w-px h-3 bg-zinc-500 -mt-[6px]" />
                                            <div 
                                                className="text-[10px] text-zinc-400 font-semibold mt-1.5 select-none whitespace-nowrap"
                                                style={{
                                                    transform: idx === rulerMarks.length - 1 ? 'translateX(-50%)' : 'none'
                                                }}
                                            >
                                                {formatRulerTime(date)}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                </div>
            </div>

            {/* Absolute Context Menu (hoisted to the root container level to prevent overflow clipping) */}
            {contextMenu && (() => {
                const block = blocks.find(b => b.id === contextMenu.blockId);
                if (!block) return null;
                return (
                    <div 
                        ref={contextMenuRef}
                        className="absolute bg-zinc-950/95 border border-zinc-800/90 text-white rounded-2xl shadow-2xl p-3 w-max z-50 flex flex-col gap-2 animate-in fade-in zoom-in-95 duration-150 backdrop-blur-xl max-h-[85vh] overflow-y-auto custom-scrollbar"
                        style={{ 
                            left: `${contextMenu.x}px`, 
                            top: `${contextMenu.y}px` 
                        }}
                        onClick={(e) => e.stopPropagation()}
                    >
                        {contextMenu.subBlockId === null && (
                            <>
                                {!['bg-red-600', 'bg-yellow-500', 'bg-amber-500', 'bg-emerald-600'].includes(block.color) && (
                                    <div className="flex flex-col gap-2">
                                        <div className="flex flex-col gap-1">
                                            <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">Task Name</span>
                                            <input 
                                                type="text"
                                                defaultValue={block.title}
                                                maxLength={20}
                                                className="w-full bg-zinc-900 border border-zinc-800/80 rounded-lg px-2 py-1.5 text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all font-medium"
                                                onChange={(e) => {
                                                    updateBlock(block.id, { title: e.target.value });
                                                }}
                                            />
                                        </div>
                                        {/* Android Notification Toggles — custom blocks only */}
                                        <div className="flex flex-col gap-1">
                                            <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">📱 Android Alerts</span>
                                            <div className="flex gap-1.5">
                                                <button
                                                    onClick={() => updateBlock(block.id, { notifyStart: !block.notifyStart })}
                                                    className={`flex-1 px-2 py-1.5 rounded-lg text-[10px] font-semibold transition-all border flex items-center justify-center gap-1 ${
                                                        block.notifyStart
                                                            ? 'bg-blue-600 border-blue-500 text-white'
                                                            : 'bg-zinc-900 border-zinc-800/80 text-zinc-400 hover:border-blue-500/40 hover:text-blue-400'
                                                    }`}
                                                >
                                                    {block.notifyStart ? '✓' : '○'} On Start
                                                </button>
                                                <button
                                                    onClick={() => updateBlock(block.id, { notifyEnd: !block.notifyEnd })}
                                                    className={`flex-1 px-2 py-1.5 rounded-lg text-[10px] font-semibold transition-all border flex items-center justify-center gap-1 ${
                                                        block.notifyEnd
                                                            ? 'bg-blue-600 border-blue-500 text-white'
                                                            : 'bg-zinc-900 border-zinc-800/80 text-zinc-400 hover:border-blue-500/40 hover:text-blue-400'
                                                    }`}
                                                >
                                                    {block.notifyEnd ? '✓' : '○'} On End
                                                </button>
                                            </div>
                                        </div>
                                        <div className="flex flex-col gap-1.5">
                                            <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">Colour Theme</span>
                                            <div className="grid grid-cols-8 gap-1">
                                                {CUSTOM_COLOR_PRESETS.map(preset => {
                                                    const isSelected = block.color === `custom-${preset.id}` ||
                                                        (!block.color.startsWith('custom-') && preset.id === 'sky');
                                                    return (
                                                        <button
                                                            key={preset.id}
                                                            title={preset.name}
                                                            onClick={() => {
                                                                updateBlock(block.id, { color: `custom-${preset.id}` });
                                                                setContextMenu(null);
                                                                setPreviewColor(null);
                                                            }}
                                                            onMouseEnter={() => setPreviewColor({ blockId: block.id, color: `custom-${preset.id}` })}
                                                            onMouseLeave={() => setPreviewColor(null)}
                                                            className={`w-[18px] h-[18px] rounded-full transition-all border-2 ${
                                                                isSelected
                                                                    ? 'border-white scale-110 shadow-lg'
                                                                    : 'border-transparent hover:border-white/40 hover:scale-105'
                                                            }`}
                                                            style={{ backgroundColor: preset.hex }}
                                                        />
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <div className="grid grid-cols-2 gap-2">
                                    <div className="flex flex-col gap-1">
                                        <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">Start Time</span>
                                        <input 
                                            type="time" 
                                            defaultValue={dateToTimeString24(block.startTime)}
                                            className="w-full bg-zinc-900 border border-zinc-800/80 rounded-lg px-2 py-1.5 text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all [color-scheme:dark] font-medium"
                                            onChange={(e) => {
                                                const newStart = timeString24ToDate(e.target.value, block.startTime);
                                                if (block.endTime > newStart) {
                                                    updateBlock(block.id, { startTime: newStart });
                                                }
                                            }}
                                        />
                                    </div>
                                    <div className="flex flex-col gap-1">
                                        <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">End Time</span>
                                        <input 
                                            type="time" 
                                            defaultValue={dateToTimeString24(block.endTime)}
                                            className="w-full bg-zinc-900 border border-zinc-800/80 rounded-lg px-2 py-1.5 text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all [color-scheme:dark] font-medium"
                                            onChange={(e) => {
                                                const newEnd = timeString24ToDate(e.target.value, block.endTime);
                                                if (newEnd > block.startTime) {
                                                    updateBlock(block.id, { endTime: newEnd });
                                                }
                                            }}
                                        />
                                    </div>
                                </div>
                            </>
                        )}

                        {block.color === 'bg-red-600' && (() => {
                            const sBlocks = block.subBlocks || [
                                {
                                    id: `sub-default-${block.id}`,
                                    type: 'study',
                                    subject: 'Permutations & Combinations (Class 11 Math)'
                                }
                            ];
                            const lastSub = sBlocks[sBlocks.length - 1];
                            const targetSub = sBlocks.find(s => s.id === contextMenu.subBlockId) || sBlocks.find(s => s.type === 'study') || sBlocks[sBlocks.length - 1];
                            
                            const isParentRightClick = contextMenu.subBlockId === null;
                            const isLastBreak = lastSub && lastSub.type === 'break';

                            return (
                                <>
                                    {isParentRightClick && <div className="h-px bg-zinc-800/60 my-0.5" />}
                                    <div className="flex flex-col gap-1.5">
                                        
                                        {/* Android Notification Toggles — study sub-blocks (shown when sub is right-clicked) */}
                                        {!isParentRightClick && targetSub && (
                                            <div className="flex flex-col gap-1">
                                                <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">📱 Android Alerts</span>
                                                <div className="flex gap-1.5">
                                                    <button
                                                        onClick={() => {
                                                            const updated = sBlocks.map(s => s.id === targetSub.id ? { ...s, notifyStart: !s.notifyStart } : s);
                                                            updateBlock(block.id, { subBlocks: updated });
                                                        }}
                                                        className={`flex-1 px-2 py-1.5 rounded-lg text-[10px] font-semibold transition-all border flex items-center justify-center gap-1 ${
                                                            targetSub.notifyStart
                                                                ? 'bg-blue-600 border-blue-500 text-white'
                                                                : 'bg-zinc-900 border-zinc-800/80 text-zinc-400 hover:border-blue-500/40 hover:text-blue-400'
                                                        }`}
                                                    >
                                                        {targetSub.notifyStart ? '✓' : '○'} On Start
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            const updated = sBlocks.map(s => s.id === targetSub.id ? { ...s, notifyEnd: !s.notifyEnd } : s);
                                                            updateBlock(block.id, { subBlocks: updated });
                                                        }}
                                                        className={`flex-1 px-2 py-1.5 rounded-lg text-[10px] font-semibold transition-all border flex items-center justify-center gap-1 ${
                                                            targetSub.notifyEnd
                                                                ? 'bg-blue-600 border-blue-500 text-white'
                                                                : 'bg-zinc-900 border-zinc-800/80 text-zinc-400 hover:border-blue-500/40 hover:text-blue-400'
                                                        }`}
                                                    >
                                                        {targetSub.notifyEnd ? '✓' : '○'} On End
                                                    </button>
                                                </div>
                                            </div>
                                        )}

                                        {/* 1. Take a Break */}
                                        {!isParentRightClick && lastSub && lastSub.type === 'study' && (
                                            <button
                                                onClick={() => {
                                                    const newSub = {
                                                        id: `sub-${Date.now()}`,
                                                        type: 'break'
                                                    };
                                                    updateBlock(block.id, { subBlocks: [...sBlocks, newSub] });
                                                    setContextMenu(null);
                                                }}
                                                className="w-full px-2.5 py-1.5 text-center bg-zinc-900 hover:bg-zinc-800 text-emerald-400 rounded-lg text-xs font-semibold transition-all border border-zinc-800/80"
                                            >
                                                Take a Break
                                            </button>
                                        )}

                                        {/* 2. Edit Subject (Only for targeted Study sub-block) */}
                                        {!isParentRightClick && targetSub && targetSub.type === 'study' && (
                                            <button
                                                onClick={() => {
                                                    setActiveSubjectSelect({
                                                        blockId: block.id,
                                                        subBlockId: targetSub.id,
                                                        mode: 'edit'
                                                    });
                                                    setContextMenu(null);
                                                }}
                                                className="w-full px-2.5 py-1.5 text-center bg-zinc-900 hover:bg-zinc-800 text-blue-400 rounded-lg text-xs font-semibold transition-all border border-zinc-800/80"
                                            >
                                                Edit Subject
                                            </button>
                                        )}

                                        {/* 3. Change Subject / Add Study Sub-block */}
                                        <button
                                            onClick={() => {
                                                setActiveSubjectSelect({
                                                    blockId: block.id,
                                                    mode: 'add'
                                                });
                                                setContextMenu(null);
                                            }}
                                            className="w-full px-2.5 py-1.5 text-center bg-zinc-900 hover:bg-zinc-800 text-yellow-400 rounded-lg text-xs font-semibold transition-all border border-zinc-800/80"
                                        >
                                            {isLastBreak ? 'Add Study Sub-block' : 'Change Subject'}
                                        </button>

                                        {/* 4. Delete Sub-block */}
                                        {!isParentRightClick && sBlocks.length > 1 && targetSub && (
                                            <button
                                                onClick={() => {
                                                    const updated = sBlocks.filter(s => s.id !== targetSub.id);
                                                    updateBlock(block.id, { subBlocks: updated });
                                                    setContextMenu(null);
                                                }}
                                                className="w-full px-2.5 py-1.5 text-center bg-zinc-900 hover:bg-red-950/40 hover:text-red-400 text-red-500 rounded-lg text-xs font-semibold transition-all border border-zinc-800/80"
                                            >
                                                Delete Sub-block
                                            </button>
                                        )}
                                    </div>
                                    {isParentRightClick && <div className="h-px bg-zinc-800/60 my-0.5" />}
                                </>
                            );
                        })()}

                        {(block.color === 'bg-yellow-500' || block.color === 'bg-amber-500') && (() => {
                            const sBlocks = block.subBlocks || [
                                {
                                    id: `sub-default-${block.id}`,
                                    type: 'game',
                                    subject: 'Flappy bird'
                                }
                            ];
                            const lastSub = sBlocks[sBlocks.length - 1];
                            const targetSub = sBlocks.find(s => s.id === contextMenu.subBlockId) || sBlocks.find(s => s.type === 'game') || sBlocks[sBlocks.length - 1];
                            
                            const isParentRightClick = contextMenu.subBlockId === null;
                            const isLastBreak = lastSub && lastSub.type === 'break';

                            return (
                                <>
                                    {isParentRightClick && <div className="h-px bg-zinc-800/60 my-0.5" />}
                                    <div className="flex flex-col gap-1.5">
                                        
                                        {/* Android Notification Toggles — game sub-blocks (shown when sub is right-clicked) */}
                                        {!isParentRightClick && targetSub && (
                                            <div className="flex flex-col gap-1">
                                                <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">📱 Android Alerts</span>
                                                <div className="flex gap-1.5">
                                                    <button
                                                        onClick={() => {
                                                            const updated = sBlocks.map(s => s.id === targetSub.id ? { ...s, notifyStart: !s.notifyStart } : s);
                                                            updateBlock(block.id, { subBlocks: updated });
                                                        }}
                                                        className={`flex-1 px-2 py-1.5 rounded-lg text-[10px] font-semibold transition-all border flex items-center justify-center gap-1 ${
                                                            targetSub.notifyStart
                                                                ? 'bg-blue-600 border-blue-500 text-white'
                                                                : 'bg-zinc-900 border-zinc-800/80 text-zinc-400 hover:border-blue-500/40 hover:text-blue-400'
                                                        }`}
                                                    >
                                                        {targetSub.notifyStart ? '✓' : '○'} On Start
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            const updated = sBlocks.map(s => s.id === targetSub.id ? { ...s, notifyEnd: !s.notifyEnd } : s);
                                                            updateBlock(block.id, { subBlocks: updated });
                                                        }}
                                                        className={`flex-1 px-2 py-1.5 rounded-lg text-[10px] font-semibold transition-all border flex items-center justify-center gap-1 ${
                                                            targetSub.notifyEnd
                                                                ? 'bg-blue-600 border-blue-500 text-white'
                                                                : 'bg-zinc-900 border-zinc-800/80 text-zinc-400 hover:border-blue-500/40 hover:text-blue-400'
                                                        }`}
                                                    >
                                                        {targetSub.notifyEnd ? '✓' : '○'} On End
                                                    </button>
                                                </div>
                                            </div>
                                        )}

                                        {/* 1. Take a Break */}
                                        {!isParentRightClick && lastSub && lastSub.type === 'game' && (
                                            <button
                                                onClick={() => {
                                                    const newSub = {
                                                        id: `sub-${Date.now()}`,
                                                        type: 'break'
                                                    };
                                                    updateBlock(block.id, { subBlocks: [...sBlocks, newSub] });
                                                    setContextMenu(null);
                                                }}
                                                className="w-full px-2.5 py-1.5 text-center bg-zinc-900 hover:bg-zinc-800 text-emerald-400 rounded-lg text-xs font-semibold transition-all border border-zinc-800/80"
                                            >
                                                Take a Break
                                            </button>
                                        )}

                                        {/* 2. Edit/Change Game (select from 4 games) */}
                                        {!isParentRightClick && targetSub && targetSub.type === 'game' && (
                                            <div className="flex flex-col gap-1 bg-zinc-900/40 p-2 rounded-xl border border-zinc-800/80">
                                                <span className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider text-center">
                                                    {sBlocks.length > 1 ? 'Change Game' : 'Edit Game'}
                                                </span>
                                                <div className="grid grid-cols-2 gap-1.5">
                                                    {['Flappy bird', 'Tic-Tac-Toe', 'Chess', 'Ludo'].map(gameName => {
                                                        const isCurrent = targetSub.subject === gameName;
                                                        return (
                                                            <button
                                                                key={gameName}
                                                                onClick={() => {
                                                                    const updated = sBlocks.map(s => 
                                                                        s.id === targetSub.id 
                                                                            ? { ...s, subject: gameName } 
                                                                            : s
                                                                    );
                                                                    updateBlock(block.id, { subBlocks: updated });
                                                                    setContextMenu(null);
                                                                }}
                                                                className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-all border ${
                                                                    isCurrent 
                                                                        ? 'bg-yellow-500/20 border-yellow-500 text-yellow-300' 
                                                                        : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800/80 text-zinc-400'
                                                                }`}
                                                            >
                                                                {gameName}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}

                                        {/* 3. Add Game Sub-block */}
                                        <button
                                            onClick={() => {
                                                const games = ['Flappy bird', 'Tic-Tac-Toe', 'Chess', 'Ludo'];
                                                const lastGame = lastSub ? lastSub.subject : null;
                                                const availableGames = games.filter(g => g !== lastGame);
                                                const randomGame = availableGames[Math.floor(Math.random() * availableGames.length)];

                                                const newSub = {
                                                    id: `sub-${Date.now()}`,
                                                    type: 'game',
                                                    subject: randomGame
                                                };
                                                updateBlock(block.id, { subBlocks: [...sBlocks, newSub] });
                                                setContextMenu(null);
                                            }}
                                            className="w-full px-2.5 py-1.5 text-center bg-zinc-900 hover:bg-zinc-800 text-yellow-400 rounded-lg text-xs font-semibold transition-all border border-zinc-800/80"
                                        >
                                            {isLastBreak ? 'Add Game Sub-block' : 'Change Game'}
                                        </button>

                                        {/* 4. Delete Sub-block */}
                                        {!isParentRightClick && sBlocks.length > 1 && targetSub && (
                                            <button
                                                onClick={() => {
                                                    const updated = sBlocks.filter(s => s.id !== targetSub.id);
                                                    updateBlock(block.id, { subBlocks: updated });
                                                    setContextMenu(null);
                                                }}
                                                className="w-full px-2.5 py-1.5 text-center bg-zinc-900 hover:bg-red-950/40 hover:text-red-400 text-red-500 rounded-lg text-xs font-semibold transition-all border border-zinc-800/80"
                                            >
                                                Delete Sub-block
                                            </button>
                                        )}
                                    </div>
                                    {isParentRightClick && <div className="h-px bg-zinc-800/60 my-0.5" />}
                                </>
                            );
                        })()}

                        {contextMenu.subBlockId === null && (
                            <div className="flex flex-col gap-0.5">
                                {/* Study block goal field */}
                                {block.color === 'bg-red-600' && (
                                    <div className="px-1 pb-1.5">
                                        <div className="flex items-center justify-between mb-1">
                                            <span className="text-[10px] text-zinc-400 font-semibold uppercase tracking-widest">Block Goal</span>
                                            <span className={`text-[10px] font-mono ${(block.goal || '').length > 90 ? 'text-red-400' : 'text-zinc-600'}`}>
                                                {(block.goal || '').length}/100
                                            </span>
                                        </div>
                                        <textarea
                                            className="w-full bg-zinc-900 border border-zinc-700 focus:border-red-500/60 rounded-lg px-2.5 py-2 text-xs text-zinc-200 placeholder-zinc-600 resize-none outline-none transition-colors"
                                            placeholder="Optional: What do you want to achieve? (100 chars)"
                                            rows={2}
                                            maxLength={100}
                                            value={block.goal || ''}
                                            onChange={e => updateBlock(block.id, { goal: e.target.value })}
                                            onClick={e => e.stopPropagation()}
                                            onMouseDown={e => e.stopPropagation()}
                                        />
                                    </div>
                                )}

                                {block.color === 'bg-emerald-600' && (
                                    <button 
                                        onClick={() => {
                                            const nextTrack = (block.track || 'primary') === 'music' ? 'primary' : 'music';
                                            const preferredDuration = block.endTime.getTime() - block.startTime.getTime();
                                            const space = findFreeSpace(nextTrack, preferredDuration, block.id);
                                            if (!space || space.duration < preferredDuration) {
                                                showWarning(`Please make some free space on the ${nextTrack} track to move this block`);
                                                setContextMenu(null);
                                                return;
                                            }

                                            // Auto-scroll to center the moved block
                                            const minutesFromStart = (space.startTime.getTime() - startTime.getTime()) / 60000;
                                            const targetX = minutesFromStart * scale;
                                            if (containerRef.current) {
                                                const viewportWidth = containerRef.current.clientWidth;
                                                const blockWidthPx = (space.duration / 60000) * scale;
                                                const scrollLeftTarget = targetX + (blockWidthPx / 2) - viewportWidth / 2;
                                                containerRef.current.scrollTo({
                                                    left: Math.max(0, scrollLeftTarget),
                                                    behavior: 'smooth'
                                                });
                                            }

                                            setTimeout(() => {
                                                updateBlock(block.id, {
                                                    track: nextTrack,
                                                    startTime: space.startTime,
                                                    endTime: new Date(space.startTime.getTime() + space.duration)
                                                });
                                            }, 500);

                                            setContextMenu(null);
                                        }}
                                        className="w-full px-2.5 py-1.5 text-center hover:bg-zinc-800/60 hover:text-white text-zinc-300 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-2"
                                    >
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                        {(block.track || 'primary') === 'music' ? 'Move to Primary Track' : 'Move to Music Track'}
                                    </button>
                                )}

                                <button 
                                    onClick={() => {
                                        handleAddBlock(block.title, block.color, block.subBlocks, block.track);
                                        setContextMenu(null);
                                    }}
                                    className="w-full px-2.5 py-1.5 text-center hover:bg-zinc-800/60 hover:text-white text-zinc-300 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-2"
                                >
                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                                    Duplicate Block
                                </button>
                                
                                <button 
                                    onClick={() => {
                                        handleDeleteBlock(block.id);
                                        setContextMenu(null);
                                    }}
                                    className="w-full px-2.5 py-1.5 text-center hover:bg-red-950/40 hover:text-red-400 text-red-500 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-2"
                                >
                                    <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                                    Delete Block
                                </button>
                            </div>
                        )}


                    </div>
                );
            })()}



            {/* Subject Selector Modal */}
            {activeSubjectSelect && (() => {
                const block = blocks.find(b => b.id === activeSubjectSelect.blockId);
                if (!block) return null;
                const sBlocks = block.subBlocks || [];
                const targetSub = activeSubjectSelect.mode === 'edit' 
                    ? sBlocks.find(s => s.id === activeSubjectSelect.subBlockId)
                    : null;
                
                const subjectsList = [];
                if (syllabusData) {
                    Object.entries(syllabusData).forEach(([subjKey, classes]) => {
                        Object.entries(classes).forEach(([classKey, chapters]) => {
                            const isClass11 = classKey === 'class11';
                            const className = isClass11 ? 'Class 11' : 'Class 12';
                            const subjName = subjKey === 'math' ? 'Math' : (subjKey === 'physics' ? 'Physics' : 'Chemistry');
                            chapters.forEach(chap => {
                                subjectsList.push({
                                    id: chap.id,
                                    name: chap.name,
                                    subjectKey: subjKey,
                                    classKey: classKey,
                                    className,
                                    subjName
                                });
                            });
                        });
                    });
                }

                const filteredSubjects = subjectsList.filter(sub => {
                    const matchesTab = selectedSubjectTab === 'all' || sub.subjectKey === selectedSubjectTab;
                    const matchesSearch = sub.name.toLowerCase().includes(subjectModalSearch.toLowerCase()) ||
                                          sub.subjName.toLowerCase().includes(subjectModalSearch.toLowerCase()) ||
                                          sub.className.toLowerCase().includes(subjectModalSearch.toLowerCase());
                    return matchesTab && matchesSearch;
                });

                const class11Subjects = filteredSubjects.filter(sub => sub.classKey === 'class11');
                const class12Subjects = filteredSubjects.filter(sub => sub.classKey === 'class12');

                return createPortal(
                    <div 
                        className="fixed inset-0 bg-black/85 backdrop-blur-md z-[60] flex items-center justify-center p-4 animate-in fade-in duration-200"
                        onClick={() => setActiveSubjectSelect(null)}
                    >
                        <div 
                            className="w-full max-w-5xl h-[80vh] bg-zinc-950/95 border border-zinc-800/80 rounded-3xl flex flex-col shadow-2xl overflow-hidden backdrop-blur-xl animate-in zoom-in-95 duration-200"
                            onClick={(e) => e.stopPropagation()}
                        >
                            {/* Header */}
                            <div className="p-6 border-b border-zinc-800/60 flex items-center justify-between">
                                <div>
                                    <h3 className="text-xl font-bold text-white tracking-tight">
                                        {activeSubjectSelect.mode === 'edit' ? 'Edit Subject' : 'Add Study Sub-block'}
                                    </h3>
                                    <p className="text-xs text-zinc-400 mt-1">
                                        {activeSubjectSelect.mode === 'edit' ? (
                                            <>
                                                Select a syllabus topic to replace. Currently assigned: <span className="text-white font-semibold">{targetSub?.subject ? targetSub.subject.split('(')[0].trim() : 'Permutations & Combinations'}</span>
                                            </>
                                        ) : (
                                            "Select a syllabus topic to assign to the new study sub-block."
                                        )}
                                    </p>
                                </div>
                                <button 
                                    onClick={() => setActiveSubjectSelect(null)}
                                    className="px-4 py-2 bg-zinc-900 hover:bg-zinc-800/60 text-zinc-400 hover:text-white rounded-xl text-xs font-semibold border border-zinc-800 transition-colors"
                                >
                                    Cancel
                                </button>
                            </div>
                            
                            {/* Toolbar: Tabs & Search */}
                            <div className="px-6 py-4 border-b border-zinc-800/40 bg-zinc-900/20 flex flex-col sm:flex-row gap-4 justify-between items-center">
                                {/* Subject Tabs */}
                                <div className="flex gap-1.5 bg-zinc-950 p-1 rounded-2xl border border-zinc-800">
                                    {[
                                        { id: 'all', label: 'All Subjects', activeClass: 'bg-zinc-800 text-white shadow-md' },
                                        { id: 'physics', label: 'Physics', activeClass: 'bg-rose-600 text-white shadow-md shadow-rose-600/10' },
                                        { id: 'chemistry', label: 'Chemistry', activeClass: 'bg-emerald-600 text-white shadow-md shadow-emerald-600/10' },
                                        { id: 'math', label: 'Math', activeClass: 'bg-amber-500 text-white shadow-md shadow-amber-500/10' }
                                    ].map(tab => {
                                        const isActive = selectedSubjectTab === tab.id;
                                        return (
                                            <button
                                                key={tab.id}
                                                onClick={() => setSelectedSubjectTab(tab.id)}
                                                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                                                    isActive 
                                                        ? tab.activeClass 
                                                        : 'text-zinc-500 hover:text-zinc-300'
                                                }`}
                                            >
                                                {tab.label}
                                            </button>
                                        );
                                    })}
                                </div>

                                {/* Search Input */}
                                <div className="relative w-full sm:w-80">
                                    <input
                                        type="text"
                                        placeholder="Search syllabus chapters..."
                                        value={subjectModalSearch}
                                        onChange={(e) => setSubjectModalSearch(e.target.value)}
                                        className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2 text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all placeholder:text-zinc-600 font-medium"
                                    />
                                </div>
                            </div>

                            {/* Organized Two-Column Scroll Area */}
                            <div className="flex-1 overflow-y-auto custom-scrollbar p-6 grid grid-cols-1 md:grid-cols-2 gap-6 bg-zinc-950/20">
                                
                                {/* Class 11 Section */}
                                <div className="flex flex-col gap-4">
                                    <div className="flex justify-between items-center border-b border-zinc-800/80 pb-2">
                                        <h4 className="text-sm font-bold text-white flex items-center gap-2">
                                            <span className="w-1.5 h-3 rounded-full bg-blue-500 animate-pulse" />
                                            Class 11 Syllabus
                                        </h4>
                                        <span className="text-[10px] bg-zinc-900 border border-zinc-800 px-2.5 py-0.5 rounded-full text-zinc-400 font-medium">
                                            {class11Subjects.length} chapters
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-1 gap-2.5 max-h-[48vh] overflow-y-auto custom-scrollbar pr-1">
                                        {class11Subjects.length === 0 ? (
                                            <div className="text-zinc-600 text-xs py-8 text-center bg-zinc-900/10 rounded-2xl border border-dashed border-zinc-800/40">No chapters found</div>
                                        ) : (
                                            class11Subjects.map(sub => {
                                                const theme = sub.subjectKey === 'physics' 
                                                    ? 'hover:border-rose-500/40 hover:bg-rose-950/10 border-rose-500/10 bg-rose-500/5 text-rose-350'
                                                    : (sub.subjectKey === 'chemistry'
                                                        ? 'hover:border-emerald-500/40 hover:bg-emerald-950/10 border-emerald-500/10 bg-emerald-500/5 text-emerald-350'
                                                        : 'hover:border-amber-500/40 hover:bg-amber-950/10 border-amber-500/10 bg-amber-500/5 text-amber-350');
                                                const tagColor = sub.subjectKey === 'physics'
                                                    ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                                    : (sub.subjectKey === 'chemistry'
                                                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                                        : 'bg-amber-500/10 text-amber-400 border border-amber-500/20');
                                                
                                                return (
                                                    <button
                                                        key={sub.id}
                                                        onClick={() => {
                                                            if (activeSubjectSelect.mode === 'edit') {
                                                                const updated = sBlocks.map(s => 
                                                                    s.id === targetSub.id 
                                                                        ? { ...s, subject: `${sub.name} (${sub.className} ${sub.subjName})` } 
                                                                        : s
                                                                );
                                                                updateBlock(block.id, { subBlocks: updated });
                                                            } else {
                                                                const newSub = {
                                                                    id: `sub-${Date.now()}`,
                                                                    type: 'study',
                                                                    subject: `${sub.name} (${sub.className} ${sub.subjName})`
                                                                };
                                                                updateBlock(block.id, { subBlocks: [...sBlocks, newSub] });
                                                            }
                                                            setActiveSubjectSelect(null);
                                                            setSubjectModalSearch('');
                                                        }}
                                                        className={`text-left p-3.5 rounded-2xl border transition-all duration-200 flex justify-between items-center gap-4 group/item ${theme}`}
                                                    >
                                                        <span className="text-xs font-bold text-zinc-100 group-hover/item:text-white transition-colors leading-tight">
                                                            {sub.name}
                                                        </span>
                                                        <span className={`text-[8.5px] px-2 py-0.5 rounded-md font-extrabold shrink-0 uppercase tracking-wider ${tagColor}`}>
                                                            {sub.subjName.slice(0, 4)}
                                                        </span>
                                                    </button>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>

                                {/* Class 12 Section */}
                                <div className="flex flex-col gap-4">
                                    <div className="flex justify-between items-center border-b border-zinc-800/80 pb-2">
                                        <h4 className="text-sm font-bold text-white flex items-center gap-2">
                                            <span className="w-1.5 h-3 rounded-full bg-emerald-500 animate-pulse" />
                                            Class 12 Syllabus
                                        </h4>
                                        <span className="text-[10px] bg-zinc-900 border border-zinc-800 px-2.5 py-0.5 rounded-full text-zinc-400 font-medium">
                                            {class12Subjects.length} chapters
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-1 gap-2.5 max-h-[48vh] overflow-y-auto custom-scrollbar pr-1">
                                        {class12Subjects.length === 0 ? (
                                            <div className="text-zinc-650 text-xs py-8 text-center bg-zinc-900/10 rounded-2xl border border-dashed border-zinc-800/40">No chapters found</div>
                                        ) : (
                                            class12Subjects.map(sub => {
                                                const theme = sub.subjectKey === 'physics' 
                                                    ? 'hover:border-rose-500/40 hover:bg-rose-950/10 border-rose-500/10 bg-rose-500/5 text-rose-350'
                                                    : (sub.subjectKey === 'chemistry'
                                                        ? 'hover:border-emerald-500/40 hover:bg-emerald-950/10 border-emerald-500/10 bg-emerald-500/5 text-emerald-350'
                                                        : 'hover:border-amber-500/40 hover:bg-amber-950/10 border-amber-500/10 bg-amber-500/5 text-amber-350');
                                                const tagColor = sub.subjectKey === 'physics'
                                                    ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                                                    : (sub.subjectKey === 'chemistry'
                                                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                                        : 'bg-amber-500/10 text-amber-400 border border-amber-500/20');
                                                
                                                return (
                                                    <button
                                                        key={sub.id}
                                                        onClick={() => {
                                                            if (activeSubjectSelect.mode === 'edit') {
                                                                const updated = sBlocks.map(s => 
                                                                    s.id === targetSub.id 
                                                                        ? { ...s, subject: `${sub.name} (${sub.className} ${sub.subjName})` } 
                                                                        : s
                                                                );
                                                                updateBlock(block.id, { subBlocks: updated });
                                                            } else {
                                                                const newSub = {
                                                                    id: `sub-${Date.now()}`,
                                                                    type: 'study',
                                                                    subject: `${sub.name} (${sub.className} ${sub.subjName})`
                                                                };
                                                                updateBlock(block.id, { subBlocks: [...sBlocks, newSub] });
                                                            }
                                                            setActiveSubjectSelect(null);
                                                            setSubjectModalSearch('');
                                                        }}
                                                        className={`text-left p-3.5 rounded-2xl border transition-all duration-200 flex justify-between items-center gap-4 group/item ${theme}`}
                                                    >
                                                        <span className="text-xs font-bold text-zinc-100 group-hover/item:text-white transition-colors leading-tight">
                                                            {sub.name}
                                                        </span>
                                                        <span className={`text-[8.5px] px-2 py-0.5 rounded-md font-extrabold shrink-0 uppercase tracking-wider ${tagColor}`}>
                                                            {sub.subjName.slice(0, 4)}
                                                        </span>
                                                    </button>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>
                                
                            </div>
                        </div>
                    </div>,
                    document.body
                );
            })()}

            {/* Music Modals */}
            {musicSelectionTarget && (() => {
                const blockId = typeof musicSelectionTarget === 'string' 
                    ? musicSelectionTarget 
                    : musicSelectionTarget.blockId;
                const initialSelection = typeof musicSelectionTarget === 'string' 
                    ? [] 
                    : (musicSelectionTarget.initialSelection || []);

                return createPortal(
                    <MusicSelectionModal
                        isOpen={true}
                        initialSelection={initialSelection}
                        onClose={() => setMusicSelectionTarget(null)}
                        onSelect={(selection) => {
                            setMusicSelectionTarget(null);
                            setMusicConfigTarget({ blockId, selection });
                        }}
                    />,
                    document.body
                );
            })()}
            {musicConfigTarget && createPortal(
                <MusicConfigModal
                    isOpen={true}
                    onClose={() => setMusicConfigTarget(null)}
                    initialSelection={musicConfigTarget.selection}
                    onAddMore={(currentSongs) => {
                        const blockId = musicConfigTarget.blockId;
                        setMusicConfigTarget(null);
                        const initialSelection = (currentSongs || []).map(s => ({
                            type: 'song',
                            id: s.track.id,
                            item: s.track
                        }));
                        setMusicSelectionTarget({ blockId, initialSelection });
                    }}
                    onSave={(configuredSongs) => {
                        // Only update the playlist — do NOT touch the block's endTime.
                        // The block's timeline span is now user-controlled, independent of song durations.
                        updateBlock(musicConfigTarget.blockId, { 
                            subBlocks: configuredSongs
                        });
                        setMusicConfigTarget(null);
                    }}
                />,
                document.body
            )}

            {/* Time Conflict Warning Modal */}
            {timeConflictModal && createPortal(
                <div
                    className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-md"
                    onClick={(e) => { if (e.target === e.currentTarget) setTimeConflictModal(null); }}
                >
                    <div className="relative w-full max-w-md mx-4 bg-zinc-900 border border-zinc-700/60 rounded-2xl shadow-2xl shadow-black/60 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-300">
                        {/* Header gradient strip - Red/Rose theme for blocking conflict */}
                        <div className="h-1 w-full bg-gradient-to-r from-red-600 via-rose-500 to-orange-500" />
                        <div className="p-6">
                            {/* Icon + title */}
                            <div className="flex items-start gap-4 mb-4">
                                <div className="w-11 h-11 rounded-xl bg-red-500/15 flex items-center justify-center flex-shrink-0 text-2xl">
                                    ⏰
                                </div>
                                <div>
                                    <h3 className="text-base font-bold text-white mb-0.5">Adjust Block Start Times</h3>
                                    <p className="text-xs text-zinc-500">Cannot save because a block has already started</p>
                                </div>
                            </div>

                            {/* Message */}
                            <p className="text-sm text-zinc-300 leading-relaxed bg-zinc-800/60 rounded-xl px-4 py-3 border border-zinc-700/40">
                                {timeConflictModal.message}
                            </p>

                            {/* Actions */}
                            <div className="flex gap-3 mt-5">
                                <button
                                    onClick={() => setTimeConflictModal(null)}
                                    className="flex-1 px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 hover:text-white border border-zinc-700 text-zinc-300 text-sm font-semibold transition-all text-center"
                                >
                                    Got it, I'll Adjust
                                </button>
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Plan Check Warning Modal */}
            {planCheckModal && createPortal(
                <div
                    className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-md"
                    onClick={(e) => { if (e.target === e.currentTarget) setPlanCheckModal(null); }}
                >
                    <div className="relative w-full max-w-md mx-4 bg-zinc-900 border border-zinc-700/60 rounded-2xl shadow-2xl shadow-black/60 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-300">
                        {/* Header gradient strip */}
                        <div className="h-1 w-full bg-gradient-to-r from-amber-500 via-orange-400 to-yellow-500" />
                        <div className="p-6">
                            {/* Icon + title */}
                            <div className="flex items-start gap-4 mb-4">
                                <div className="w-11 h-11 rounded-xl bg-amber-500/15 flex items-center justify-center flex-shrink-0 text-2xl">
                                    🎮
                                </div>
                                <div>
                                    <h3 className="text-base font-bold text-white mb-0.5">Heads up about your game time!</h3>
                                    <p className="text-xs text-zinc-500">Your plan looks great — just a small thing to note</p>
                                </div>
                            </div>

                            {/* Message */}
                            <p className="text-sm text-zinc-300 leading-relaxed bg-zinc-800/60 rounded-xl px-4 py-3 border border-zinc-700/40">
                                {planCheckModal.message}
                            </p>

                            {/* Actions */}
                            <div className="flex gap-3 mt-5">
                                <button
                                    onClick={() => setPlanCheckModal(null)}
                                    className="flex-1 px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white text-sm font-semibold border border-zinc-700 transition-all"
                                >
                                    Got it, I'll Adjust
                                </button>
                                <button
                                    onClick={planCheckModal.onConfirm}
                                    className="flex-1 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-all shadow-md shadow-blue-900/30"
                                >
                                    Save Anyway
                                </button>
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
});

export default TimelineCanvas;
