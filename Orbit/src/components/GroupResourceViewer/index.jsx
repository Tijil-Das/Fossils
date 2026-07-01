/**
 * GroupResourceViewer/index.jsx
 *
 * Shell component for displaying a group network resource.
 * Fetches the file from Google Drive, then dispatches to the correct sub-viewer
 * based on resType: 'pdf' → ResourcePdfViewer, 'md' → ResourceMdViewer, 'html' → ResourceHtmlViewer.
 * Legacy rows with resType='file' fall back to the PDF viewer.
 */

import { useState, useEffect } from 'react';
import ResourcePdfViewer from './ResourcePdfViewer';
import ResourceMdViewer from './ResourceMdViewer';
import ResourceHtmlViewer from './ResourceHtmlViewer';
import './GroupResourceViewer.css';

export default function GroupResourceViewer({ res, onClose }) {
    const [state, setState] = useState('loading'); // 'loading' | 'ready' | 'error'
    const [tempPath, setTempPath] = useState(null);
    const [resType, setResType] = useState(null);
    const [errorMsg, setErrorMsg] = useState('');

    useEffect(() => {
        if (!res) return;
        setState('loading');
        setTempPath(null);
        setErrorMsg('');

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

    const resourceName = res?.resName || 'Resource';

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

        // 'ready' — dispatch to sub-viewer
        const type = resType || 'pdf';

        if (type === 'md') {
            return <ResourceMdViewer filePath={tempPath} />;
        }
        if (type === 'html') {
            return <ResourceHtmlViewer filePath={tempPath} />;
        }
        // pdf or legacy 'file'
        return <ResourcePdfViewer filePath={tempPath} />;
    };

    return (
        <div className="grv-root">
            {/* Header bar */}
            <div className="grv-header">
                <div className="grv-header-meta">
                    <span className="grv-badge">{(resType || res?.resType || 'pdf').toUpperCase()}</span>
                    <span className="grv-title">{resourceName}</span>
                </div>
                {onClose && (
                    <button className="grv-close-btn" onClick={onClose} aria-label="Close viewer">
                        ✕
                    </button>
                )}
            </div>

            {/* Content */}
            <div className="grv-body">
                {renderContent()}
            </div>
        </div>
    );
}
