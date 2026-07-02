/**
 * GroupResourceViewer/index.jsx
 *
 * Shell component for displaying a group network resource.
 * Fetches the file from Google Drive, then dispatches to the correct sub-viewer
 * based on resType: 'pdf' → ResourcePdfViewer, 'md' → ResourceMdViewer, 'html' → ResourceHtmlViewer.
 * Legacy rows with resType='file' fall back to the PDF viewer.
 *
 * Includes an inline "Doubts" panel that can be toggled from the header bar.
 */

import { useState, useEffect, useRef } from 'react';
import ResourcePdfViewer from './ResourcePdfViewer';
import ResourceMdViewer from './ResourceMdViewer';
import ResourceHtmlViewer from './ResourceHtmlViewer';
import GroupDoubtsPanel from './GroupDoubtsPanel';
import './GroupResourceViewer.css';

export default function GroupResourceViewer({ res, onClose }) {
    const [state, setState] = useState('loading'); // 'loading' | 'ready' | 'error'
    const [tempPath, setTempPath] = useState(null);
    const [resType, setResType] = useState(null);
    const [errorMsg, setErrorMsg] = useState('');

    // Doubts panel state
    const [showDoubts, setShowDoubts] = useState(false);
    const [prefillCitation, setPrefillCitation] = useState(null);

    // Refs into sub-viewers for highlight navigation
    const mdViewerRef = useRef(null);
    const pdfViewerRef = useRef(null);

    // Context injected by dispatch site (GroupInterface / ChatInterface)
    const groupId = res?._groupId || null;
    const currentUserId = res?._currentUserId || 'unknown';
    const isChannel = res?._isChannel || false;

    useEffect(() => {
        if (!res) return;
        setState('loading');
        setTempPath(null);
        setErrorMsg('');
        setShowDoubts(false);
        setPrefillCitation(null);

        const { driveNo, driveId, resType: rt, resId } = res;

        window.electron.fetchResourceFromDrive({
            driveNo,
            driveFileId: driveId,
            resType: rt || 'pdf',
            resId
        }).then((result) => {
            if (!result.success) {
                setState('error');
                setErrorMsg(result.error || 'Failed to fetch resource from Google Drive.');
            } else {
                setTempPath(result.tempPath);
                setResType(result.resType);
                setState('ready');
            }
        }).catch((err) => {
            setState('error');
            setErrorMsg(err.message || 'Unknown error fetching resource.');
        });
    }, [res?.resId]);

    // Called by sub-viewers when user selects text and clicks "Ask a Doubt"
    const handleAskDoubtFromSelection = (citation) => {
        setPrefillCitation(citation);
        setShowDoubts(true);
    };

    // Called by GroupDoubtsPanel when a citation chip is clicked
    const handleNavigateToCitation = (citation) => {
        if (mdViewerRef.current?.navigateToCitation) {
            mdViewerRef.current.navigateToCitation(citation);
        } else if (pdfViewerRef.current?.navigateToCitation) {
            pdfViewerRef.current.navigateToCitation(citation);
        }
    };

    const resourceName = res?.resName || 'Resource';
    const effectiveResType = resType || res?.resType || 'pdf';

    const renderContent = () => {
        if (state === 'loading') {
            return (
                <div className="grv-center">
                    <div className="grv-spinner" />
                    <p className="grv-status-msg">Fetching from Google Drive…</p>
                </div>
            );
        }
        if (state === 'error') {
            return (
                <div className="grv-center">
                    <div className="grv-error-card">
                        <span className="grv-error-icon">⚠</span>
                        <p className="grv-error-title">Could not load resource</p>
                        <p className="grv-error-msg">{errorMsg}</p>
                    </div>
                </div>
            );
        }

        const type = resType || 'pdf';

        if (type === 'md') {
            return (
                <ResourceMdViewer
                    ref={mdViewerRef}
                    filePath={tempPath}
                    onAskDoubtFromSelection={handleAskDoubtFromSelection}
                />
            );
        }
        if (type === 'html') {
            return (
                <ResourceHtmlViewer
                    filePath={tempPath}
                    onAskDoubtFromSelection={handleAskDoubtFromSelection}
                />
            );
        }
        // pdf or legacy 'file'
        return (
            <ResourcePdfViewer
                ref={pdfViewerRef}
                filePath={tempPath}
                onAskDoubtFromSelection={handleAskDoubtFromSelection}
            />
        );
    };

    return (
        <div className={`grv-root${showDoubts ? ' grv-root--split' : ''}`}>
            {/* Header bar */}
            <div className="grv-header">
                <div className="grv-header-meta">
                    <span className="grv-badge">{effectiveResType.toUpperCase()}</span>
                    <span className="grv-title">{resourceName}</span>
                </div>
                <div className="grv-header-actions">
                    {groupId && (
                        <button
                            className={`grv-doubts-toggle-btn${showDoubts ? ' active' : ''}`}
                            onClick={() => setShowDoubts(v => !v)}
                            title="Toggle doubts panel"
                        >
                            💬 Doubts
                        </button>
                    )}
                    {onClose && (
                        <button className="grv-close-btn" onClick={onClose} aria-label="Close viewer">
                            ✕
                        </button>
                    )}
                </div>
            </div>

            {/* Content row — resource viewer + optional doubts panel */}
            <div className="grv-content-row">
                {/* Resource body */}
                <div className="grv-body">
                    {renderContent()}
                </div>

                {/* Doubts panel (inline column) */}
                {showDoubts && groupId && (
                    <GroupDoubtsPanel
                        res={res}
                        groupId={groupId}
                        currentUserId={currentUserId}
                        isChannel={isChannel}
                        prefillCitation={prefillCitation}
                        onNavigateToCitation={handleNavigateToCitation}
                        onClose={() => setShowDoubts(false)}
                    />
                )}
            </div>
        </div>
    );
}
