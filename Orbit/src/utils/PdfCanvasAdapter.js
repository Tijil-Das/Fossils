
import { rgb, radians } from 'pdf-lib';

// Safe DOM-based color resolver (handles Hex, RGB, HSL, Named, Vars, Alpha)
const colorCache = new Map();

const parseColorAndAlpha = (colorStr) => {
    if (!colorStr) return { color: rgb(0, 0, 0), alpha: 1 };

    // Handle Gradient/Pattern Objects (Fallback)
    if (typeof colorStr === 'object') {
        if (colorStr.color) return parseColorAndAlpha(colorStr.color);
        return { color: rgb(0, 0, 0), alpha: 1 };
    }

    if (typeof colorStr !== 'string') return { color: rgb(0, 0, 0), alpha: 1 };

    // Check cache
    if (colorCache.has(colorStr)) return colorCache.get(colorStr);

    let r = 0, g = 0, b = 0, a = 1;

    try {
        // Use browser's computed style to normalize color
        const div = document.createElement('div');
        div.style.color = colorStr;
        div.style.display = 'none'; // Ensure not visible
        document.body.appendChild(div);
        const computed = window.getComputedStyle(div).color;
        document.body.removeChild(div);

        // computed is usually "rgb(r, g, b)" or "rgba(r, g, b, a)"
        const match = computed.match(/[\d.]+/g);
        if (match && match.length >= 3) {
            r = parseFloat(match[0]) / 255;
            g = parseFloat(match[1]) / 255;
            b = parseFloat(match[2]) / 255;
            if (match.length >= 4) {
                a = parseFloat(match[3]);
            }
        }
    } catch (e) {
        console.warn('Color Parse Error:', e);
    }

    const result = { color: rgb(r, g, b), alpha: a };
    colorCache.set(colorStr, result);
    return result;
};



export class PdfCanvasAdapter {
    constructor(pdfPage, fonts, dummyCtx, pdfDoc) {
        this.page = pdfPage;
        this.pdfDoc = pdfDoc; // For embedding images
        this.fonts = fonts; // Object containing variants: { regular, bold, italic, boldItalic }
        this.dummyCtx = dummyCtx;

        this.width = pdfPage.getWidth();
        this.height = pdfPage.getHeight();
        this.canvas = { width: this.width, height: this.height };

        this.stateStack = [];
        this.currentState = {
            transform: [1, 0, 0, 1, 0, 0], // Identity
            fillStyle: '#000000',
            strokeStyle: '#000000',
            lineWidth: 1,
            lineCap: 'butt',
            lineJoin: 'miter',
            font: '10px sans-serif',
            globalAlpha: 1,
            dashArray: undefined
        };

        this.path = [];
        this.imageQueue = []; // Queue for async image processing
    }

    // --- Properties ---
    get fillStyle() { return this.currentState.fillStyle; }
    set fillStyle(v) { this.currentState.fillStyle = v; }

    get strokeStyle() { return this.currentState.strokeStyle; }
    set strokeStyle(v) { this.currentState.strokeStyle = v; }

    get lineWidth() { return this.currentState.lineWidth; }
    set lineWidth(v) { this.currentState.lineWidth = v; }

    get font() { return this.currentState.font; }
    set font(v) { this.currentState.font = v; }

    get globalAlpha() { return this.currentState.globalAlpha; }
    set globalAlpha(v) { this.currentState.globalAlpha = v; }

    get lineCap() { return this.currentState.lineCap; }
    set lineCap(v) { this.currentState.lineCap = v; }

    get lineJoin() { return this.currentState.lineJoin; }
    set lineJoin(v) { this.currentState.lineJoin = v; }

    // --- Transforms ---
    applyTransform(x, y) {
        const [sx, ky, kx, sy, tx, ty] = this.currentState.transform;
        return {
            x: x * sx + y * kx + tx,
            y: x * ky + y * sy + ty
        };
    }

    scale(x, y) {
        const [a, b, c, d, e, f] = this.currentState.transform;
        this.currentState.transform = [a * x, b * x, c * y, d * y, e, f];
    }

    translate(x, y) {
        const [a, b, c, d, e, f] = this.currentState.transform;
        this.currentState.transform = [a, b, c, d, e + a * x + c * y, f + b * x + d * y];
    }

    rotate(angle) {
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const [a, b, c, d, e, f] = this.currentState.transform;
        // Multiply [a b c d e f] * [cos sin -sin cos 0 0]
        this.currentState.transform = [
            a * cos + c * sin,
            b * cos + d * sin,
            a * -sin + c * cos,
            b * -sin + d * cos,
            e,
            f
        ];
    }

    setTransform(a, b, c, d, e, f) {
        this.currentState.transform = [a, b, c, d, e, f];
    }

    // --- State ---
    save() {
        this.stateStack.push(JSON.parse(JSON.stringify(this.currentState)));
        this.dummyCtx.save();
    }

    restore() {
        if (this.stateStack.length > 0) {
            this.currentState = this.stateStack.pop();
        }
        this.dummyCtx.restore();
    }

    // --- Path ---
    beginPath() { this.path = []; }

    moveTo(x, y) { this.path.push({ type: 'M', x, y }); }

    lineTo(x, y) { this.path.push({ type: 'L', x, y }); }

    closePath() { this.path.push({ type: 'Z' }); }

    rect(x, y, w, h) {
        this.moveTo(x, y);
        this.lineTo(x + w, y);
        this.lineTo(x + w, y + h);
        this.lineTo(x, y + h);
        this.lineTo(x, y); // Close
    }

    arc(x, y, radius, startAngle, endAngle) {
        // Polyline approximation
        const steps = 32;
        const totalAngle = endAngle - startAngle;
        const step = totalAngle / steps;

        for (let i = 0; i <= steps; i++) {
            const theta = startAngle + i * step;
            const px = x + Math.cos(theta) * radius;
            const py = y + Math.sin(theta) * radius;
            if (i === 0 && this.path.length === 0) this.moveTo(px, py);
            else this.lineTo(px, py);
        }
    }

    ellipse(x, y, radiusX, radiusY, rotation, startAngle, endAngle) {
        const steps = 32;
        const totalAngle = endAngle - startAngle;
        const step = totalAngle / steps;
        const cosRot = Math.cos(rotation);
        const sinRot = Math.sin(rotation);

        for (let i = 0; i <= steps; i++) {
            const theta = startAngle + i * step;
            // Ellipse Parametric Equation with Rotation
            // u = rx * cos(theta), v = ry * sin(theta)
            // x' = x + u*cos(rot) - v*sin(rot)
            // y' = y + u*sin(rot) + v*cos(rot)

            const u = radiusX * Math.cos(theta);
            const v = radiusY * Math.sin(theta);

            const px = x + u * cosRot - v * sinRot;
            const py = y + u * sinRot + v * cosRot;

            if (i === 0 && this.path.length === 0) this.moveTo(px, py);
            else this.lineTo(px, py);
        }
    }

    bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y) {
        // pdf-lib SvgPath supports cubic bezier 'C'
        this.path.push({ type: 'C', cp1x, cp1y, cp2x, cp2y, x, y });
    }

    quadraticCurveTo(cpx, cpy, x, y) {
        // 'Q'
        this.path.push({ type: 'Q', cpx, cpy, x, y });
    }

    // --- Drawing ---
    getSvgPathString() {
        let d = '';
        this.path.forEach(op => {
            if (op.type === 'Z') {
                d += 'Z ';
                return;
            }

            const p = this.applyTransform(op.x, op.y);
            const pdfY = this.height - p.y;

            if (op.type === 'M') {
                d += `M ${p.x} ${pdfY} `;
            } else if (op.type === 'L') {
                d += `L ${p.x} ${pdfY} `;
            } else if (op.type === 'C') {
                const cp1 = this.applyTransform(op.cp1x, op.cp1y);
                const cp2 = this.applyTransform(op.cp2x, op.cp2y);
                d += `C ${cp1.x} ${this.height - cp1.y} ${cp2.x} ${this.height - cp2.y} ${p.x} ${pdfY} `;
            } else if (op.type === 'Q') {
                const cp = this.applyTransform(op.cpx, op.cpy);
                d += `Q ${cp.x} ${this.height - cp.y} ${p.x} ${pdfY} `;
            }
        });
        return d;
    }

    stroke(path) {
        if (path && path.ops) {
            this.beginPath();
            path.ops.forEach(op => {
                if (op.type === 'M') this.moveTo(op.x, op.y);
                else if (op.type === 'L') this.lineTo(op.x, op.y);
                else if (op.type === 'C') this.bezierCurveTo(op.cp1x, op.cp1y, op.cp2x, op.cp2y, op.x, op.y);
                else if (op.type === 'Q') this.quadraticCurveTo(op.cpx, op.cpy, op.x, op.y);
                else if (op.type === 'A') this.arc(op.x, op.y, op.radius, op.startAngle, op.endAngle);
                else if (op.type === 'Z') this.closePath();
            });
        }

        if (this.path.length === 0) return;

        // STROKE STYLE
        const { color: strokeColor, alpha: strokeAlpha } = parseColorAndAlpha(this.currentState.strokeStyle);
        const [sx, , , sy] = this.currentState.transform;
        const scale = Math.sqrt(sx * sx + sy * sy) / Math.sqrt(2); // Average scale
        const thickness = this.currentState.lineWidth * scale;
        const opacity = this.currentState.globalAlpha * strokeAlpha;

        // Collect all transformed points for the path
        const points = [];
        let firstPoint = null;
        let isClosed = false;

        this.path.forEach(op => {
            if (op.type === 'Z') {
                isClosed = true;
                return;
            }
            if (op.x === undefined) return;
            const p = this.applyTransform(op.x, op.y);
            const pt = { x: p.x, y: this.height - p.y };
            points.push(pt);
            if (!firstPoint) firstPoint = pt;
        });

        if (points.length < 2) return;

        // For closed paths (rectangles, triangles, etc.) with thick borders,
        // detect and use drawRectangle for proper corners on axis-aligned rects.
        if (isClosed && points.length >= 4 && points.length <= 5) {
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            for (const pt of points) {
                minX = Math.min(minX, pt.x);
                maxX = Math.max(maxX, pt.x);
                minY = Math.min(minY, pt.y);
                maxY = Math.max(maxY, pt.y);
            }
            // Check if all points lie on the bounding box edges (axis-aligned rect)
            const isAxisAligned = points.every(pt =>
                (Math.abs(pt.x - minX) < 1 || Math.abs(pt.x - maxX) < 1) &&
                (Math.abs(pt.y - minY) < 1 || Math.abs(pt.y - maxY) < 1)
            );
            if (isAxisAligned) {
                this.page.drawRectangle({
                    x: minX,
                    y: minY,
                    width: maxX - minX,
                    height: maxY - minY,
                    borderColor: strokeColor,
                    borderWidth: thickness,
                    borderOpacity: opacity,
                    color: undefined,
                    opacity: 0
                });
                return;
            }
        }

        // General case: draw line segments with lineCap='square' so endpoints
        // extend past corners by half lineWidth, ensuring connected joins.
        for (let i = 1; i < points.length; i++) {
            this.page.drawLine({
                start: points[i - 1],
                end: points[i],
                color: strokeColor,
                thickness: thickness,
                opacity: opacity,
                lineCap: 1 // LineCapStyle.Square (pdf-lib enum value)
            });
        }

        // Close path: draw line from last to first
        if (isClosed && firstPoint && points.length >= 2) {
            this.page.drawLine({
                start: points[points.length - 1],
                end: firstPoint,
                color: strokeColor,
                thickness: thickness,
                opacity: opacity,
                lineCap: 1
            });
        }
    }

    fill(path) {
        if (path && path.ops) {
            this.beginPath();
            path.ops.forEach(op => {
                if (op.type === 'M') this.moveTo(op.x, op.y);
                else if (op.type === 'L') this.lineTo(op.x, op.y);
                else if (op.type === 'C') this.bezierCurveTo(op.cp1x, op.cp1y, op.cp2x, op.cp2y, op.x, op.y);
                else if (op.type === 'Q') this.quadraticCurveTo(op.cpx, op.cpy, op.x, op.y);
                else if (op.type === 'A') this.arc(op.x, op.y, op.radius, op.startAngle, op.endAngle);
                else if (op.type === 'Z') this.closePath();
            });
        }

        // For fill, we need to draw a polygon. 
        // pdf-lib doesn't have drawPolygon, so we'll use drawRectangle for simple cases
        // or fall back to no-op for complex paths (shapes will need special handling)
        if (this.path.length === 0) return;

        // For simple rectangular paths, use drawRectangle
        // For circular paths (from arc), use drawCircle
        // This is a simplified implementation

        const { color, alpha } = parseColorAndAlpha(this.currentState.fillStyle);
        const opacity = this.currentState.globalAlpha * alpha;

        // Check if this is a circular path (from arc)
        if (this.path.length >= 16) { // arc creates many segments
            // Try to detect circle: find bounds
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            this.path.forEach(op => {
                if (op.type !== 'Z' && op.x !== undefined) {
                    const p = this.applyTransform(op.x, op.y);
                    minX = Math.min(minX, p.x);
                    maxX = Math.max(maxX, p.x);
                    minY = Math.min(minY, p.y);
                    maxY = Math.max(maxY, p.y);
                }
            });

            const width = maxX - minX;
            const height = maxY - minY;

            // If roughly circular (width ≈ height), draw as circle
            if (Math.abs(width - height) < width * 0.2) {
                const cx = (minX + maxX) / 2;
                const cy = (minY + maxY) / 2;
                const radius = width / 2;

                this.page.drawCircle({
                    x: cx,
                    y: this.height - cy,
                    size: radius,
                    color: color,
                    opacity: opacity
                });
                return;
            }

            // Otherwise draw as rectangle
            this.page.drawRectangle({
                x: minX,
                y: this.height - maxY,
                width: width,
                height: height,
                color: color,
                opacity: opacity
            });
            return;
        }

        // For 4-5 point paths (rectangle), use drawRectangle
        if (this.path.length >= 4 && this.path.length <= 6) {
            let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
            this.path.forEach(op => {
                if (op.type !== 'Z' && op.x !== undefined) {
                    const p = this.applyTransform(op.x, op.y);
                    minX = Math.min(minX, p.x);
                    maxX = Math.max(maxX, p.x);
                    minY = Math.min(minY, p.y);
                    maxY = Math.max(maxY, p.y);
                }
            });

            this.page.drawRectangle({
                x: minX,
                y: this.height - maxY,
                width: maxX - minX,
                height: maxY - minY,
                color: color,
                opacity: opacity
            });
        }
    }

    fillRect(x, y, w, h) {
        // Optimization: Use drawRectangle for axis-aligned rects (Robustness)
        const [sx, ky, kx, sy] = this.currentState.transform;

        // Tolerance for floating point zero
        if (Math.abs(ky) < 1e-6 && Math.abs(kx) < 1e-6) {
            const p = this.applyTransform(x, y);
            const scaledW = w * sx;
            const scaledH = h * sy;
            const { color, alpha } = parseColorAndAlpha(this.currentState.fillStyle);
            const opacity = this.currentState.globalAlpha * alpha;

            // PDF Y is bottom-up. p.y is top of rect.
            // PDF drawRectangle y is bottom of rect.
            // We assume No Flip in Y Scale (sy > 0), so visual Y increases Down.
            // p.y = top.
            const pdfY = (this.height - p.y) - scaledH;

            this.page.drawRectangle({
                x: p.x,
                y: pdfY,
                width: scaledW,
                height: scaledH,
                color: color,
                opacity: opacity,
                borderWidth: 0
            });
            return;
        }

        this.beginPath();
        this.rect(x, y, w, h);
        this.fill();
    }

    strokeRect(x, y, w, h) {
        this.beginPath();
        this.rect(x, y, w, h);
        this.stroke();
    }

    clearRect() { } // No-op

    clip() {
        // Not supported in easy adapter yet
    }

    createLinearGradient() {
        return {
            fallback: true,
            color: '#000000',
            addColorStop: function (stop, color) {
                if (stop === 0) this.color = color;
            }
        };
    }


    // --- Text ---

    // --- Text ---

    measureText(text) {
        this.dummyCtx.font = this.currentState.font;
        return this.dummyCtx.measureText(text);
    }

    fillText(text, x, y) {
        const p = this.applyTransform(x, y);
        const pdfY = this.height - p.y;

        // Font Style extraction (bold, italic, size, family)
        const fontStr = this.currentState.font.toLowerCase();

        // 1. Detect Bold
        const isBold = fontStr.includes('bold') ||
            fontStr.includes('black') ||
            fontStr.includes('heavy') ||
            fontStr.includes('700') ||
            fontStr.includes('800') ||
            fontStr.includes('900');

        // 2. Detect Italic
        const isItalic = fontStr.includes('italic') || fontStr.includes('oblique');

        // 3. Detect Family and Map to Standard PDF Fonts
        let familyGroup = 'helvetica';
        const lowerFont = fontStr;

        // Serif Mapping
        if (lowerFont.includes('times') ||
            lowerFont.includes('serif') ||
            lowerFont.includes('georgia') ||
            lowerFont.includes('palatino') ||
            lowerFont.includes('garamond') ||
            lowerFont.includes('cambria')) {
            familyGroup = 'times';
        }
        // Monospace Mapping
        else if (lowerFont.includes('courier') ||
            lowerFont.includes('mono') ||
            lowerFont.includes('console') ||
            lowerFont.includes('code') ||
            lowerFont.includes('fixed')) {
            familyGroup = 'courier';
        }
        // Sans-serif Mapping (Exhaustive)
        else if (lowerFont.includes('arial') ||
            lowerFont.includes('verdana') ||
            lowerFont.includes('tahoma') ||
            lowerFont.includes('trebuchet') ||
            lowerFont.includes('helvetica') ||
            lowerFont.includes('gill sans') ||
            lowerFont.includes('calibri') ||
            lowerFont.includes('roboto') ||
            lowerFont.includes('open sans') ||
            lowerFont.includes('segoe ui') ||
            lowerFont.includes('franklin gothic') ||
            lowerFont.includes('impact') ||
            lowerFont.includes('comic sans')) {
            familyGroup = 'helvetica';
        }

        let size = 12;
        const parts = this.currentState.font.split(' ');
        for (let part of parts) {
            if (part.endsWith('px')) {
                size = parseFloat(part);
                break;
            }
        }

        // Select font variant from the correct family
        const familyFonts = this.fonts[familyGroup] || this.fonts['helvetica'] || this.fonts;
        let selectedFont = familyFonts.regular;

        if (isBold && isItalic) {
            selectedFont = familyFonts.boldItalic || familyFonts.bold || familyFonts.italic || familyFonts.regular;
        } else if (isBold) {
            selectedFont = familyFonts.bold || familyFonts.regular;
        } else if (isItalic) {
            selectedFont = familyFonts.italic || familyFonts.regular;
        }

        // Scale size
        const [sx, ky, kx, sy] = this.currentState.transform;
        const scaleFactor = Math.sqrt(kx * kx + sy * sy);
        const finalSize = size * scaleFactor;

        // Rotation
        const rotationAngle = Math.atan2(ky, sx);

        const { color, alpha } = parseColorAndAlpha(this.currentState.fillStyle);
        const opacity = this.currentState.globalAlpha * alpha;

        try {
            this.page.drawText(text, {
                x: p.x,
                y: pdfY,
                size: finalSize,
                font: selectedFont,
                color: color,
                opacity: opacity,
                rotate: radians(-rotationAngle)
            });
        } catch (e) {
            console.warn('PDF Text Error:', e);
        }
    }

    roundRect(x, y, w, h, radii) {
        let r = 0;
        if (typeof radii === 'number') r = radii;
        else if (Array.isArray(radii)) r = radii[0] || 0; // Simplified

        this.beginPath();
        this.moveTo(x + r, y);
        this.lineTo(x + w - r, y);
        this.quadraticCurveTo(x + w, y, x + w, y + r);
        this.lineTo(x + w, y + h - r);
        this.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        this.lineTo(x + r, y + h);
        this.quadraticCurveTo(x, y + h, x, y + h - r);
        this.lineTo(x, y + r);
        this.quadraticCurveTo(x, y, x + r, y);
        this.closePath();
    }

    // --- Misc ---
    setLineDash(param) { this.currentState.dashArray = param; }
    getLineDash() { return this.currentState.dashArray || []; }

    drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh) {
        // Handle different call signatures
        // 3 args: drawImage(image, dx, dy)
        // 5 args: drawImage(image, dx, dy, dw, dh)
        // 9 args: drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh)

        let destX, destY, destW, destH;

        if (arguments.length === 3) {
            destX = sx; destY = sy;
            destW = image.width || 100;
            destH = image.height || 100;
        } else if (arguments.length === 5) {
            destX = sx; destY = sy;
            destW = sw; destH = sh;
        } else {
            destX = dx; destY = dy;
            destW = dw; destH = dh;
        }

        // Get image source (could be HTMLImageElement, HTMLCanvasElement, or data URL)
        let imageSrc = null;
        if (image.src) {
            imageSrc = image.src; // HTMLImageElement
        } else if (image.toDataURL) {
            imageSrc = image.toDataURL('image/png'); // Canvas
        } else if (typeof image === 'string') {
            imageSrc = image; // Data URL string
        }

        if (!imageSrc) return;

        // Apply transform to get PDF coordinates
        const p = this.applyTransform(destX, destY);
        const [sx2, , , sy2] = this.currentState.transform;
        const scaledW = destW * Math.abs(sx2);
        const scaledH = destH * Math.abs(sy2);

        // Queue for async processing
        this.imageQueue.push({
            src: imageSrc,
            x: p.x,
            y: this.height - p.y - scaledH, // PDF Y is bottom-up
            width: scaledW,
            height: scaledH,
            opacity: this.currentState.globalAlpha
        });
    }

    async processImageQueue() {
        for (const img of this.imageQueue) {
            try {
                let embeddedImage;

                if (img.src.startsWith('data:image/png')) {
                    const base64 = img.src.split(',')[1];
                    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
                    embeddedImage = await this.pdfDoc.embedPng(bytes);
                } else if (img.src.startsWith('data:image/jpeg') || img.src.startsWith('data:image/jpg')) {
                    const base64 = img.src.split(',')[1];
                    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
                    embeddedImage = await this.pdfDoc.embedJpg(bytes);
                } else if (img.src.startsWith('http') || img.src.startsWith('file://')) {
                    // Fetch and embed
                    const response = await fetch(img.src);
                    const arrayBuffer = await response.arrayBuffer();
                    const bytes = new Uint8Array(arrayBuffer);

                    if (img.src.endsWith('.png')) {
                        embeddedImage = await this.pdfDoc.embedPng(bytes);
                    } else {
                        embeddedImage = await this.pdfDoc.embedJpg(bytes);
                    }
                }

                if (embeddedImage) {
                    this.page.drawImage(embeddedImage, {
                        x: img.x,
                        y: img.y,
                        width: img.width,
                        height: img.height,
                        opacity: img.opacity
                    });
                }
            } catch (e) {
                console.warn('PDF Image Error:', e);
            }
        }
        this.imageQueue = []; // Clear queue
    }

    createPattern() { return 'black'; } // Fallback
}
