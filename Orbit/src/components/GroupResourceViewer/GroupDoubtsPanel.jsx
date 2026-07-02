/**
 * GroupDoubtsPanel.jsx
 *
 * Inline doubts sidebar rendered within GroupResourceViewer when the
 * "Doubts" header button is active. Shows a threaded list of doubts
 * and their answers for the current resource, plus a text input to
 * post a new doubt with an optional citation.
 *
 * Props:
 *   res              - the resource object (resId, resName, etc.)
 *   groupId          - group or chat userId for IPC calls
 *   currentUserId    - current logged-in user id
 *   isChannel        - true to submit-chat-doubt / submit-chat-answer
 *   prefillCitation  - citation string from text selection, auto-filled on open
 *   onNavigateToCitation(citation) - called when a citation chip is clicked
 *   onClose          - close the doubts panel
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { getWallClockTime } from '../../wallClock.js';

function timeAgo(ts) {
    const diff = Date.now() - ts;
    if (diff < 60_000) return 'just now';
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
    return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function CitationChip({ citation, onClick }) {
    if (!citation) return null;
    let display = citation;
    if (citation.startsWith('p') && citation.includes(':')) {
        const [pg, txt] = citation.split(':');
        display = `${pg.toUpperCase()} · ${txt}`;
    } else if (citation.includes(',')) {
        const parts = citation.split(',');
        if (parts.length >= 3) display = parts.slice(2).join(',');
    }
    const truncated = display.length > 70 ? display.slice(0, 67) + '\u2026' : display;
    return (
        <button className="gdp-citation-chip" onClick={onClick} title="Jump to this citation in the resource">
            <span className="gdp-citation-icon">"</span>
            <span className="gdp-citation-text">{truncated}</span>
        </button>
    );
}

function AnswerBlock({ ans, userNames }) {
    return (
        <div className="gdp-answer">
            <div className="gdp-answer-header">
                <span className="gdp-answer-author">{userNames[ans.userId] || ans.userId}</span>
                <span className="gdp-answer-time">{timeAgo(ans.timestamp)}</span>
            </div>
            <p className="gdp-answer-text">{ans.ansValue}</p>
        </div>
    );
}

function DoubtCard({ dbt, answers, userNames, onAnswer, onNavigateToCitation }) {
    const [expanded, setExpanded] = useState(false);
    const dbtAnswers = answers.filter(a => a.dbtId === dbt.dbtId);
    return (
        <div className="gdp-doubt-card">
            <div className="gdp-doubt-header">
                <span className="gdp-doubt-author">{userNames[dbt.userId] || dbt.userId}</span>
                <span className="gdp-doubt-time">{timeAgo(dbt.timestamp)}</span>
            </div>
            {dbt.citation && (
                <CitationChip citation={dbt.citation} onClick={() => onNavigateToCitation(dbt.citation)} />
            )}
            <p className="gdp-doubt-text">{dbt.dbtValue}</p>
            <div className="gdp-doubt-footer">
                {dbtAnswers.length > 0 && (
                    <button className="gdp-toggle-answers" onClick={() => setExpanded(e => !e)}>
                        {expanded ? '\u25be' : '\u25b8'} {dbtAnswers.length} {dbtAnswers.length === 1 ? 'answer' : 'answers'}
                    </button>
                )}
                <button className="gdp-answer-btn" onClick={() => onAnswer(dbt)}>Answer</button>
            </div>
            {expanded && dbtAnswers.length > 0 && (
                <div className="gdp-answers-list">
                    {dbtAnswers.map(ans => <AnswerBlock key={ans.ansId} ans={ans} userNames={userNames} />)}
                </div>
            )}
        </div>
    );
}

export default function GroupDoubtsPanel({ res, groupId, currentUserId, isChannel, prefillCitation, onNavigateToCitation, onClose }) {
    const [doubts, setDoubts] = useState([]);
    const [answers, setAnswers] = useState([]);
    const [userNames, setUserNames] = useState({});
    const [loading, setLoading] = useState(true);
    const [doubtText, setDoubtText] = useState('');
    const [pendingCitation, setPendingCitation] = useState(null);
    const [posting, setPosting] = useState(false);
    const [answeringDoubt, setAnsweringDoubt] = useState(null);
    const [answerText, setAnswerText] = useState('');
    const [postingAnswer, setPostingAnswer] = useState(false);
    const textareaRef = useRef(null);

    useEffect(() => {
        if (prefillCitation) {
            setPendingCitation(prefillCitation);
            setDoubtText('');
            setTimeout(() => textareaRef.current?.focus(), 80);
        }
    }, [prefillCitation]);

    const loadData = useCallback(async () => {
        if (!groupId || !res?.resId) return;
        setLoading(true);
        try {
            const allDoubts = await window.electron.invoke('get-group-doubts', groupId);
            const resDoubts = (allDoubts || []).filter(d => d.resourceId === res.resId);
            setDoubts(resDoubts);
            const allAnswers = [];
            await Promise.all(resDoubts.map(async dbt => {
                const ans = await window.electron.invoke('get-answers-for-doubt', dbt.dbtId);
                if (ans) allAnswers.push(...ans);
            }));
            setAnswers(allAnswers);
            const uIds = new Set([...resDoubts.map(d => d.userId), ...allAnswers.map(a => a.userId)]);
            if (uIds.size > 0) {
                const names = await window.electron.invoke('fetch-user-names', [...uIds]);
                setUserNames(names || {});
            }
        } catch (e) {
            console.error('[GroupDoubtsPanel] loadData error:', e);
        } finally {
            setLoading(false);
        }
    }, [groupId, res?.resId]);

    useEffect(() => { loadData(); }, [loadData]);

    const handlePostDoubt = async () => {
        if (!doubtText.trim()) return;
        setPosting(true);
        try {
            const utcDateStr = await getWallClockTime();
            const ts = new Date(utcDateStr).getTime();
            const ipcName = isChannel ? 'submit-chat-doubt' : 'submit-doubt';
            const payload = isChannel
                ? { chatUserId: groupId, resourceId: res.resId, userId: currentUserId, dbtValue: doubtText.trim(), citation: pendingCitation || null, utcTimestamp: ts }
                : { groupId, resourceId: res.resId, userId: currentUserId, dbtValue: doubtText.trim(), citation: pendingCitation || null, utcTimestamp: ts };
            const result = await window.electron.invoke(ipcName, payload);
            if (!result.success) throw new Error(result.error);
            setDoubtText('');
            setPendingCitation(null);
            await loadData();
        } catch (e) {
            console.error('[GroupDoubtsPanel] post doubt error:', e);
        } finally {
            setPosting(false);
        }
    };

    const handlePostAnswer = async () => {
        if (!answerText.trim() || !answeringDoubt) return;
        setPostingAnswer(true);
        try {
            const utcDateStr = await getWallClockTime();
            const ts = new Date(utcDateStr).getTime();
            const ipcName = isChannel ? 'submit-chat-answer' : 'submit-answer';
            const payload = isChannel
                ? { chatUserId: groupId, dbtId: answeringDoubt.dbtId, userId: currentUserId, ansValue: answerText.trim(), utcTimestamp: ts }
                : { groupId, dbtId: answeringDoubt.dbtId, userId: currentUserId, ansValue: answerText.trim(), utcTimestamp: ts };
            const result = await window.electron.invoke(ipcName, payload);
            if (!result.success) throw new Error(result.error);
            setAnswerText('');
            setAnsweringDoubt(null);
            await loadData();
        } catch (e) {
            console.error('[GroupDoubtsPanel] post answer error:', e);
        } finally {
            setPostingAnswer(false);
        }
    };

    return (
        <div className="gdp-root">
            <div className="gdp-header">
                <div className="gdp-header-title">
                    <span className="gdp-header-icon">&#x1F4AC;</span>
                    <span>Doubts</span>
                    {doubts.length > 0 && <span className="gdp-doubt-count">{doubts.length}</span>}
                </div>
                <button className="gdp-close-btn" onClick={onClose} aria-label="Close doubts panel">&#x2715;</button>
            </div>

            <div className="gdp-list">
                {loading ? (
                    <div className="gdp-empty">
                        <div className="grv-spinner" style={{ margin: '0 auto' }} />
                    </div>
                ) : doubts.length === 0 ? (
                    <div className="gdp-empty">
                        <span className="gdp-empty-icon">&#x1F64B;</span>
                        <p>No doubts yet for this resource.</p>
                        <p className="gdp-empty-sub">Be the first to ask!</p>
                    </div>
                ) : (
                    doubts.map(dbt => (
                        <DoubtCard
                            key={dbt.dbtId}
                            dbt={dbt}
                            answers={answers}
                            userNames={userNames}
                            onAnswer={d => { setAnsweringDoubt(d); setAnswerText(''); }}
                            onNavigateToCitation={onNavigateToCitation}
                        />
                    ))
                )}
            </div>

            {answeringDoubt && (
                <div className="gdp-answer-composer">
                    <div className="gdp-answer-composer-header">
                        <span>Answering: <em>{answeringDoubt.dbtValue.slice(0, 60)}{answeringDoubt.dbtValue.length > 60 ? '\u2026' : ''}</em></span>
                        <button onClick={() => setAnsweringDoubt(null)} className="gdp-cancel-btn">&#x2715;</button>
                    </div>
                    <div className="gdp-input-row">
                        <textarea
                            className="gdp-textarea"
                            rows={2}
                            placeholder="Type your answer..."
                            value={answerText}
                            onChange={e => setAnswerText(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handlePostAnswer(); }}
                        />
                        <button className="gdp-post-btn" onClick={handlePostAnswer} disabled={postingAnswer || !answerText.trim()}>
                            {postingAnswer ? '...' : 'Post'}
                        </button>
                    </div>
                </div>
            )}

            <div className="gdp-input-area">
                <p className="gdp-cite-hint">
                    Highlight text in the resource and click <strong>Ask a Doubt</strong> to cite your doubt directly from the content.
                </p>
                {pendingCitation && (
                    <div className="gdp-pending-citation">
                        <CitationChip citation={pendingCitation} onClick={() => onNavigateToCitation(pendingCitation)} />
                        <button className="gdp-remove-citation" onClick={() => setPendingCitation(null)} title="Remove citation">&#x2715;</button>
                    </div>
                )}
                <div className="gdp-input-row">
                    <textarea
                        ref={textareaRef}
                        className="gdp-textarea"
                        rows={3}
                        placeholder="Ask your doubt about this resource..."
                        value={doubtText}
                        onChange={e => setDoubtText(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handlePostDoubt(); }}
                    />
                    <button className="gdp-post-btn gdp-post-btn--primary" onClick={handlePostDoubt} disabled={posting || !doubtText.trim()}>
                        {posting ? '...' : 'Post'}
                    </button>
                </div>
                <p className="gdp-input-hint">Ctrl+Enter to post</p>
            </div>
        </div>
    );
}
