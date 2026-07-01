/**
 * ResourceHtmlViewer.jsx
 *
 * Renders a local .html file in a sandboxed iframe using a file:// URL.
 * The iframe is sandboxed to allow-same-origin + allow-scripts so embedded
 * JS in the HTML can run, but it cannot navigate the parent window or access
 * Electron APIs.
 *
 * Using a file:// iframe is the correct approach for local HTML display in
 * Electron without requiring webviewTag: true in the window options.
 */

export default function ResourceHtmlViewer({ filePath }) {
    if (!filePath) {
        return (
            <div className="grv-center">
                <p className="grv-status-msg">No file path provided.</p>
            </div>
        );
    }

    // Convert Windows backslashes and produce a file:// URL
    const fileUrl = filePath.startsWith('file://')
        ? filePath
        : `file:///${filePath.replace(/\\/g, '/')}`;

    return (
        <div className="grv-html-root">
            <iframe
                src={fileUrl}
                title="Resource HTML Viewer"
                className="grv-html-frame"
                sandbox="allow-same-origin allow-scripts"
                referrerPolicy="no-referrer"
            />
        </div>
    );
}
