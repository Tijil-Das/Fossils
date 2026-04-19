/**
 * ResourcePDFViewer — A clean, robust, read-only PDF viewer for library resources.
 *
 * Uses the native Chromium PDF viewer (PDFium) to guarantee 100% perfect rendering
 * for massive files and complex graphic elements without web-worker crashes.
 *
 * Props:
 *   src       string  — file:// URL of the PDF
 *   onClose   func    — called when the viewer should be dismissed (optional)
 */

export default function ResourcePDFViewer({ src, onClose }) {
    if (!src) {
        return (
            <div className="flex-1 flex items-center justify-center text-zinc-500 bg-[#1a1a1f]">
                <p className="text-sm">No source URL provided.</p>
            </div>
        );
    }

    // Pass the #toolbar=1 hash to explicitly ensure Chromium's native PDF toolbar is active
    const embedSrc = src.includes('#') ? src : `${src}#toolbar=1&navpanes=1`;

    return (
        <div className="flex flex-col h-full w-full bg-[#1a1a1f]">
            {/* Native Chromium PDF Engine */}
            <embed
                src={embedSrc}
                type="application/pdf"
                className="w-full h-full border-none"
                style={{ backgroundColor: '#1a1a1f' }}
            />
        </div>
    );
}
