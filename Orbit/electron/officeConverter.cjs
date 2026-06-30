'use strict';

/**
 * officeConverter.cjs
 * ──────────────────────────────────────────────────────────────────────────────
 * Converts .docx / .pptx files to PDF using a two-layer pipeline:
 *
 *  Layer 1 – Local (primary)
 *    Silently drives the machine's own Microsoft Word / PowerPoint via COM
 *    automation inside a hidden PowerShell process.
 *    No window, no taskbar icon, no dialogs ever shown to the user.
 *
 *  Layer 2 – Cloud fallback (automatic, silent)
 *    If local conversion fails for ANY reason (Office not installed, not licensed,
 *    COM error, timeout), the raw file buffer is POSTed to the Cloudflare Worker
 *    endpoint defined in public/Credentials.env → CLOUDFLARE_WORKER_URL.
 *    The returned PDF buffer is written to disk at the resolved output path.
 *
 *  Final error
 *    Only surfaced to the UI when BOTH layers fail.
 *    Message format: "Microsoft Office is not installed locally, and the Cloud
 *    Fallback server also failed to process the document: <reason>"
 *
 * ── Silence stack (Layer 1) ──────────────────────────────────────────────────
 *  • spawn({ windowsHide: true })            – OS-level window suppression
 *  • -NonInteractive -NoProfile              – no prompts, no profile scripts
 *  • -WindowStyle Hidden                     – belt-and-suspenders
 *  • $app.Visible        = $false            – Word / PowerPoint invisible
 *  • $app.DisplayAlerts  = 0                 – wdAlertsNone / ppAlertsNone
 *  • Documents.Open(… Visible=$false)        – no document window (Word)
 *  • Presentations.Open(… WithWindow=$false) – no presentation window (PPT)
 *  • OpenAfterExport = $false                – PDF viewer never pops up
 *
 * ── Quality / optimization mode (Layer 1) ────────────────────────────────────
 *  .docx → PDF
 *    Text-only (no embedded media) : OptimizeFor = 0  (wdExportOptimizeForOnScreen → minimum size)
 *    Has images / media            : OptimizeFor = 1  (wdExportOptimizeForPrint    → standard)
 *    Detection done via adm-zip on the word/media/ folder — no Word process needed.
 *
 *  .pptx → PDF
 *    Always                        : Intent = 1 (ppFixedFormatIntentScreen → minimum size)
 *
 * ── Cloud endpoint spec ──────────────────────────────────────────────────────
 *  URL    : CLOUDFLARE_WORKER_URL from public/Credentials.env
 *  Method : POST
 *  Body   : raw file buffer
 *  Headers: Content-Type: application/octet-stream
 *  Query  : ?filename=<basename>          – always
 *           &pptx=true                    – only for .pptx
 *  Response: raw PDF buffer (application/pdf) on success, non-2xx on error
 *
 * ── Error codes (Layer 1 result; never exposed directly if fallback succeeds) ─
 *  WORD_NOT_FOUND          – Word.Application COM class not registered
 *  POWERPOINT_NOT_FOUND    – PowerPoint.Application COM class not registered
 *  WORD_NOT_LICENSED       – Word in reduced-functionality mode
 *  POWERPOINT_NOT_LICENSED – PowerPoint in reduced-functionality mode
 *  FILE_NOT_FOUND          – Input file does not exist
 *  UNSUPPORTED_FORMAT      – Extension is neither .docx nor .pptx
 *  CONVERSION_FAILED       – COM export threw an exception
 *  TIMEOUT                 – PowerShell process exceeded deadline
 *  CLOUD_FALLBACK_FAILED   – Both local and cloud conversion failed
 *
 * ── Public API ───────────────────────────────────────────────────────────────
 *  convertDocxToPdf(inputPath, outputPath?, timeoutMs?) → Promise<ConversionResult>
 *  convertPptxToPdf(inputPath, outputPath?, timeoutMs?) → Promise<ConversionResult>
 *
 *  ConversionResult:
 *    { success: true,  outputPath: string, via: 'local'|'cloud' }
 *    { success: false, errorCode: string,  error: string }
 *
 * ── IPC channels ─────────────────────────────────────────────────────────────
 *  'office:docx-to-pdf'  payload: { inputPath, outputPath?, timeoutMs? }
 *  'office:pptx-to-pdf'  payload: { inputPath, outputPath?, timeoutMs? }
 * ──────────────────────────────────────────────────────────────────────────────
 */

const { spawn }  = require('child_process');
const path       = require('path');
const fs         = require('fs');
const https      = require('https');
const http       = require('http');
const { URL }    = require('url');
const AdmZip     = require('adm-zip');
const { getEnv } = require('./env.cjs');

// ── Constants ─────────────────────────────────────────────────────────────────
const DEFAULT_TIMEOUT_MS       = 120_000; // 2 min for local COM
const CLOUD_TIMEOUT_MS         = 180_000; // 3 min for cloud upload + render

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Detect whether a .docx file contains any embedded images / media.
 * Inspects the ZIP structure – no Word process is launched.
 */
function docxHasImages(inputPath) {
    try {
        const zip     = new AdmZip(inputPath);
        const entries = zip.getEntries();
        return entries.some(e =>
            !e.isDirectory &&
            e.entryName.startsWith('word/media/')
        );
    } catch (_) {
        return true; // assume images exist → use standard quality
    }
}

/**
 * Run a PowerShell script string in a fully hidden process.
 * Resolves with { exitCode, stdout, stderr, timedOut }.
 */
function runPowerShell(script, timeoutMs) {
    return new Promise((resolve) => {
        const encoded = Buffer.from(script, 'utf16le').toString('base64');

        const ps = spawn('powershell.exe', [
            '-NonInteractive',
            '-NoProfile',
            '-WindowStyle', 'Hidden',
            '-EncodedCommand', encoded
        ], {
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
        });

        let stdout = '';
        let stderr = '';
        ps.stdout.on('data', d => { stdout += d.toString(); });
        ps.stderr.on('data', d => { stderr += d.toString(); });

        let killed = false;
        const timer = setTimeout(() => {
            killed = true;
            try { ps.kill('SIGKILL'); } catch (_) {}
        }, timeoutMs);

        ps.on('close', (code) => {
            clearTimeout(timer);
            resolve({
                exitCode: killed ? -9 : (code ?? -1),
                stdout:   stdout.trim(),
                stderr:   stderr.trim(),
                timedOut: killed
            });
        });
    });
}

/**
 * Parse the ORBIT_RESULT JSON line emitted by the PowerShell scripts.
 */
function parseScriptResult(stdout) {
    const line = stdout.split('\n').find(l => l.startsWith('ORBIT_RESULT:'));
    if (!line) return null;
    try {
        return JSON.parse(line.replace('ORBIT_RESULT:', '').trim());
    } catch (_) {
        return null;
    }
}

/**
 * Derive a default output path (same dir, same stem, .pdf extension).
 */
function deriveOutputPath(inputPath) {
    const dir  = path.dirname(inputPath);
    const base = path.basename(inputPath, path.extname(inputPath));
    return path.join(dir, `${base}.pdf`);
}

/**
 * Validate input path exists and has the expected extension.
 */
function preflightCheck(inputPath, expectedExt) {
    if (!fs.existsSync(inputPath)) {
        return { ok: false, errorCode: 'FILE_NOT_FOUND', error: `Input file not found: ${inputPath}` };
    }
    const ext = path.extname(inputPath).toLowerCase();
    if (ext !== expectedExt) {
        return { ok: false, errorCode: 'UNSUPPORTED_FORMAT', error: `Expected ${expectedExt} but got ${ext}` };
    }
    return { ok: true };
}

// ── PowerShell script builders ────────────────────────────────────────────────

function buildWordScript(inputPath, outputPath, optimizeFor) {
    const esc = s => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

    return `
$ErrorActionPreference = 'Stop'

function Emit-Result($obj) {
    Write-Host ("ORBIT_RESULT:" + ($obj | ConvertTo-Json -Compress))
}

# ── 1. Detect Word ──────────────────────────────────────────────────────
$comRegistered = $false
try {
    $null = [System.Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application')
    $comRegistered = $true
} catch {}
if (-not $comRegistered) {
    try {
        $type = [System.Type]::GetTypeFromProgID('Word.Application')
        $comRegistered = ($type -ne $null)
    } catch {}
}
if (-not $comRegistered) {
    Emit-Result @{ success=$false; errorCode='WORD_NOT_FOUND'; error='Word.Application COM class is not registered on this machine.' }
    exit 1
}

# ── 2. Launch Word hidden ───────────────────────────────────────────────
$word = $null
try {
    $word = New-Object -ComObject Word.Application
} catch {
    Emit-Result @{ success=$false; errorCode='WORD_NOT_FOUND'; error=("Failed to create Word COM object: " + $_.Exception.Message) }
    exit 1
}

$word.Visible        = $false
$word.DisplayAlerts  = 0   # wdAlertsNone

# ── 3. License / activation check ──────────────────────────────────────
$appPath = ''
try { $appPath = $word.Path } catch {}
if ([string]::IsNullOrWhiteSpace($appPath)) {
    try { $word.Quit() } catch {}
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
    [System.GC]::Collect()
    Emit-Result @{ success=$false; errorCode='WORD_NOT_LICENSED'; error='Word appears to be in reduced-functionality or deactivated mode (Application.Path is empty).' }
    exit 1
}

# ── 4. Open document ────────────────────────────────────────────────────
$doc = $null
try {
    $doc = $word.Documents.Open(
        "${esc(inputPath)}",
        $false,
        $true,
        $false,
        '',
        '',
        $true,
        '',
        '',
        [System.Reflection.Missing]::Value,
        '',
        $false,
        $false,
        [System.Reflection.Missing]::Value,
        $false,
        [System.Reflection.Missing]::Value
    )
} catch {
    try { $word.Quit() } catch {}
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
    [System.GC]::Collect()
    Emit-Result @{ success=$false; errorCode='CONVERSION_FAILED'; error=("Failed to open document: " + $_.Exception.Message) }
    exit 1
}

# ── 5. Export to PDF ────────────────────────────────────────────────────
# ExportFormat : 17 = wdExportFormatPDF
# OptimizeFor  :  0 = wdExportOptimizeForOnScreen (minimum size)
#                 1 = wdExportOptimizeForPrint     (standard)
try {
    $doc.ExportAsFixedFormat(
        "${esc(outputPath)}",
        17,
        $false,
        ${optimizeFor}
    )
} catch {
    $errMsg = $_.Exception.Message
    try { $doc.Close($false) } catch {}
    try { $word.Quit() } catch {}
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
    [System.GC]::Collect()
    if ($errMsg -match 'reduc|activ|licen|trial') {
        Emit-Result @{ success=$false; errorCode='WORD_NOT_LICENSED'; error=$errMsg }
    } else {
        Emit-Result @{ success=$false; errorCode='CONVERSION_FAILED'; error=$errMsg }
    }
    exit 1
}

# ── 6. Cleanup ──────────────────────────────────────────────────────────
try { $doc.Close($false) } catch {}
try { $word.Quit() }       catch {}
[System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
[System.GC]::Collect()

Emit-Result @{ success=$true; outputPath="${esc(outputPath)}" }
exit 0
`;
}

function buildPptScript(inputPath, outputPath) {
    const esc = s => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

    return `
$ErrorActionPreference = 'Stop'

function Emit-Result($obj) {
    Write-Host ("ORBIT_RESULT:" + ($obj | ConvertTo-Json -Compress))
}

# ── 1. Detect PowerPoint ────────────────────────────────────────────────
$comRegistered = $false
try {
    $null = [System.Runtime.InteropServices.Marshal]::GetActiveObject('PowerPoint.Application')
    $comRegistered = $true
} catch {}
if (-not $comRegistered) {
    try {
        $type = [System.Type]::GetTypeFromProgID('PowerPoint.Application')
        $comRegistered = ($type -ne $null)
    } catch {}
}
if (-not $comRegistered) {
    Emit-Result @{ success=$false; errorCode='POWERPOINT_NOT_FOUND'; error='PowerPoint.Application COM class is not registered on this machine.' }
    exit 1
}

# ── 2. Launch PowerPoint hidden ─────────────────────────────────────────
$ppt = $null
try {
    $ppt = New-Object -ComObject PowerPoint.Application
} catch {
    Emit-Result @{ success=$false; errorCode='POWERPOINT_NOT_FOUND'; error=("Failed to create PowerPoint COM object: " + $_.Exception.Message) }
    exit 1
}

try { $ppt.DisplayAlerts = 0 } catch {}

# ── 3. License / activation check ──────────────────────────────────────
$appPath = ''
try { $appPath = $ppt.Path } catch {}
if ([string]::IsNullOrWhiteSpace($appPath)) {
    try { $ppt.Quit() } catch {}
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null
    [System.GC]::Collect()
    Emit-Result @{ success=$false; errorCode='POWERPOINT_NOT_LICENSED'; error='PowerPoint appears to be in reduced-functionality or deactivated mode (Application.Path is empty).' }
    exit 1
}

# ── 4. Open presentation (hidden) ───────────────────────────────────────
$pres = $null
try {
    $pres = $ppt.Presentations.Open(
        "${esc(inputPath)}",
        [Microsoft.Office.Core.MsoTriState]::msoTrue,
        [Microsoft.Office.Core.MsoTriState]::msoFalse,
        [Microsoft.Office.Core.MsoTriState]::msoFalse
    )
} catch {
    try { $ppt.Quit() } catch {}
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null
    [System.GC]::Collect()
    Emit-Result @{ success=$false; errorCode='CONVERSION_FAILED'; error=("Failed to open presentation: " + $_.Exception.Message) }
    exit 1
}

# ── 5. Export to PDF (minimum size / screen intent) ─────────────────────
# FixedFormatType : 2 = ppFixedFormatTypePDF
# Intent          : 1 = ppFixedFormatIntentScreen (minimum size)
try {
    $pres.ExportAsFixedFormat(
        "${esc(outputPath)}",
        2,
        1
    )
} catch {
    $errMsg = $_.Exception.Message
    try { $pres.Close() } catch {}
    try { $ppt.Quit() }   catch {}
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null
    [System.GC]::Collect()
    if ($errMsg -match 'reduc|activ|licen|trial') {
        Emit-Result @{ success=$false; errorCode='POWERPOINT_NOT_LICENSED'; error=$errMsg }
    } else {
        Emit-Result @{ success=$false; errorCode='CONVERSION_FAILED'; error=$errMsg }
    }
    exit 1
}

# ── 6. Cleanup ──────────────────────────────────────────────────────────
try { $pres.Close() } catch {}
try { $ppt.Quit() }   catch {}
[System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null
[System.GC]::Collect()

Emit-Result @{ success=$true; outputPath="${esc(outputPath)}" }
exit 0
`;
}

// ── Local conversion helpers ──────────────────────────────────────────────────

/**
 * Run the Word PowerShell script and return a ConversionResult.
 * Never throws — all errors are returned as { success: false, ... }.
 */
async function runLocalDocxConversion(inputPath, resolvedOutput, timeoutMs) {
    const hasImages   = docxHasImages(inputPath);
    const optimizeFor = hasImages ? 1 : 0;

    console.log(`[OfficeConverter] [local] docx→pdf | images: ${hasImages} | optimizeFor: ${optimizeFor}`);

    const script = buildWordScript(inputPath, resolvedOutput, optimizeFor);
    const result = await runPowerShell(script, timeoutMs);

    if (result.timedOut) {
        return { success: false, errorCode: 'TIMEOUT', error: 'Word did not finish within the allowed time.' };
    }

    const parsed = parseScriptResult(result.stdout);
    if (!parsed) {
        const raw = [result.stdout, result.stderr].filter(Boolean).join('\n');
        return { success: false, errorCode: 'CONVERSION_FAILED', error: raw || 'Word script produced no output.' };
    }

    return parsed;
}

/**
 * Run the PowerPoint PowerShell script and return a ConversionResult.
 * Never throws.
 */
async function runLocalPptxConversion(inputPath, resolvedOutput, timeoutMs) {
    console.log(`[OfficeConverter] [local] pptx→pdf | in: ${inputPath}`);

    const script = buildPptScript(inputPath, resolvedOutput);
    const result = await runPowerShell(script, timeoutMs);

    if (result.timedOut) {
        return { success: false, errorCode: 'TIMEOUT', error: 'PowerPoint did not finish within the allowed time.' };
    }

    const parsed = parseScriptResult(result.stdout);
    if (!parsed) {
        const raw = [result.stdout, result.stderr].filter(Boolean).join('\n');
        return { success: false, errorCode: 'CONVERSION_FAILED', error: raw || 'PowerPoint script produced no output.' };
    }

    return parsed;
}

// ── Cloud fallback ────────────────────────────────────────────────────────────

/**
 * Send the file buffer to the Cloudflare Worker and write the returned PDF
 * to resolvedOutput.
 *
 * URL structure:
 *   POST <CLOUDFLARE_WORKER_URL>?filename=<basename>[&pptx=true]
 *   Content-Type: application/octet-stream
 *   Body: raw file buffer
 *
 * @param {string}  inputPath       – Absolute path to the source file.
 * @param {string}  resolvedOutput  – Absolute path where the PDF should be saved.
 * @param {boolean} isPptx          – true for .pptx, false for .docx
 * @returns {Promise<ConversionResult>}
 */
async function cloudFallbackConversion(inputPath, resolvedOutput, isPptx) {
    const env        = getEnv();
    const workerUrl  = env['CLOUDFLARE_WORKER_URL'];

    if (!workerUrl || workerUrl.trim() === '') {
        return {
            success: false,
            errorCode: 'CLOUD_FALLBACK_FAILED',
            error: 'CLOUDFLARE_WORKER_URL is not configured in Credentials.env — cloud fallback is unavailable.'
        };
    }

    console.log(`[OfficeConverter] [cloud] Initiating cloud fallback for: ${path.basename(inputPath)}`);

    let fileBuffer;
    try {
        fileBuffer = fs.readFileSync(inputPath);
    } catch (readErr) {
        return {
            success: false,
            errorCode: 'CLOUD_FALLBACK_FAILED',
            error: `Failed to read input file for cloud upload: ${readErr.message}`
        };
    }

    // Build the request URL with query parameters
    let targetUrl;
    try {
        let urlStr = workerUrl.trim();
        if (!/^https?:\/\//i.test(urlStr)) {
            urlStr = 'https://' + urlStr;
        }
        targetUrl = new URL(urlStr);
        targetUrl.searchParams.set('filename', path.basename(inputPath));
        if (isPptx) targetUrl.searchParams.set('pptx', 'true');
    } catch (urlErr) {
        return {
            success: false,
            errorCode: 'CLOUD_FALLBACK_FAILED',
            error: `Invalid CLOUDFLARE_WORKER_URL: ${urlErr.message}`
        };
    }

    // POST the file buffer and collect the response
    try {
        const pdfBuffer = await new Promise((resolve, reject) => {
            const transport = targetUrl.protocol === 'https:' ? https : http;

            const options = {
                hostname: targetUrl.hostname,
                port:     targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
                path:     targetUrl.pathname + targetUrl.search,
                method:   'POST',
                headers: {
                    'Content-Type':   'application/octet-stream',
                    'Content-Length': fileBuffer.length
                },
                timeout: CLOUD_TIMEOUT_MS
            };

            const req = transport.request(options, (res) => {
                const chunks = [];
                res.on('data',  chunk  => chunks.push(chunk));
                res.on('end',   ()     => {
                    const body = Buffer.concat(chunks);
                    if (res.statusCode >= 200 && res.statusCode < 300) {
                        resolve(body);
                    } else {
                        reject(new Error(
                            `Cloud worker returned HTTP ${res.statusCode}: ${body.toString('utf8').slice(0, 300)}`
                        ));
                    }
                });
                res.on('error', reject);
            });

            req.on('error',   reject);
            req.on('timeout', () => {
                req.destroy();
                reject(new Error(`Cloud request timed out after ${CLOUD_TIMEOUT_MS / 1000}s`));
            });

            req.write(fileBuffer);
            req.end();
        });

        // Write the PDF to disk
        fs.writeFileSync(resolvedOutput, pdfBuffer);
        console.log(`[OfficeConverter] [cloud] PDF written: ${resolvedOutput} (${pdfBuffer.length} bytes)`);
        return { success: true, outputPath: resolvedOutput, via: 'cloud' };

    } catch (cloudErr) {
        console.error('[OfficeConverter] [cloud] Request failed:', cloudErr.message);
        return {
            success: false,
            errorCode: 'CLOUD_FALLBACK_FAILED',
            error: cloudErr.message
        };
    }
}

// ── Public conversion functions (with fallback) ───────────────────────────────

/**
 * Convert a .docx file to PDF.
 *
 * Pipeline:
 *   1. Try local Word COM (silent PowerShell).
 *   2. On any local failure → try cloud Cloudflare Worker.
 *   3. If both fail → return { success: false, errorCode: 'CLOUD_FALLBACK_FAILED', error: "<combined>" }
 *
 * Quality mode is auto-selected:
 *   • No embedded images → minimum size (wdExportOptimizeForOnScreen)
 *   • Has embedded images → standard   (wdExportOptimizeForPrint)
 *
 * @param {string}  inputPath    – Absolute path to the .docx file.
 * @param {string}  [outputPath] – Destination PDF path. Defaults to same dir / same stem.
 * @param {number}  [timeoutMs]  – Local COM deadline. Default: 120 000 ms.
 * @returns {Promise<ConversionResult>}
 */
async function convertDocxToPdf(inputPath, outputPath, timeoutMs = DEFAULT_TIMEOUT_MS) {
    // Pre-flight: file existence + extension check (no fallback for these)
    const preflight = preflightCheck(inputPath, '.docx');
    if (!preflight.ok) {
        return { success: false, errorCode: preflight.errorCode, error: preflight.error };
    }

    const resolvedOutput = outputPath || deriveOutputPath(inputPath);

    // ── Layer 1: Local COM ────────────────────────────────────────────────────
    let localResult;
    try {
        localResult = await runLocalDocxConversion(inputPath, resolvedOutput, timeoutMs);
    } catch (unexpectedErr) {
        // Should not happen — runLocalDocxConversion never throws — but be safe
        localResult = { success: false, errorCode: 'CONVERSION_FAILED', error: unexpectedErr.message };
    }

    if (localResult.success) {
        console.log(`[OfficeConverter] docx→pdf success (local): ${localResult.outputPath}`);
        return { ...localResult, via: 'local' };
    }

    // ── Layer 2: Cloud fallback ───────────────────────────────────────────────
    console.warn(`[OfficeConverter] Local docx→pdf failed [${localResult.errorCode}]: ${localResult.error}. Trying cloud fallback…`);

    const cloudResult = await cloudFallbackConversion(inputPath, resolvedOutput, false);

    if (cloudResult.success) {
        console.log(`[OfficeConverter] docx→pdf success (cloud): ${cloudResult.outputPath}`);
        return cloudResult;
    }

    // ── Both failed ───────────────────────────────────────────────────────────
    const combinedError =
        `Microsoft Office is not installed locally, and the Cloud Fallback server also failed to process the document: ${cloudResult.error}`;

    console.error(`[OfficeConverter] docx→pdf: both layers failed. Local: [${localResult.errorCode}] ${localResult.error} | Cloud: ${cloudResult.error}`);

    return {
        success:   false,
        errorCode: 'CLOUD_FALLBACK_FAILED',
        error:     combinedError,
        localError: { errorCode: localResult.errorCode, error: localResult.error },
        cloudError: cloudResult.error
    };
}

/**
 * Convert a .pptx file to PDF.
 *
 * Pipeline:
 *   1. Try local PowerPoint COM (silent PowerShell).
 *   2. On any local failure → try cloud Cloudflare Worker.
 *   3. If both fail → return { success: false, errorCode: 'CLOUD_FALLBACK_FAILED', error: "<combined>" }
 *
 * Always uses minimum-size / screen intent (ppFixedFormatIntentScreen).
 *
 * @param {string}  inputPath    – Absolute path to the .pptx file.
 * @param {string}  [outputPath] – Destination PDF path. Defaults to same dir / same stem.
 * @param {number}  [timeoutMs]  – Local COM deadline. Default: 120 000 ms.
 * @returns {Promise<ConversionResult>}
 */
async function convertPptxToPdf(inputPath, outputPath, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const preflight = preflightCheck(inputPath, '.pptx');
    if (!preflight.ok) {
        return { success: false, errorCode: preflight.errorCode, error: preflight.error };
    }

    const resolvedOutput = outputPath || deriveOutputPath(inputPath);

    // ── Layer 1: Local COM ────────────────────────────────────────────────────
    let localResult;
    try {
        localResult = await runLocalPptxConversion(inputPath, resolvedOutput, timeoutMs);
    } catch (unexpectedErr) {
        localResult = { success: false, errorCode: 'CONVERSION_FAILED', error: unexpectedErr.message };
    }

    if (localResult.success) {
        console.log(`[OfficeConverter] pptx→pdf success (local): ${localResult.outputPath}`);
        return { ...localResult, via: 'local' };
    }

    // ── Layer 2: Cloud fallback ───────────────────────────────────────────────
    console.warn(`[OfficeConverter] Local pptx→pdf failed [${localResult.errorCode}]: ${localResult.error}. Trying cloud fallback…`);

    const cloudResult = await cloudFallbackConversion(inputPath, resolvedOutput, true);

    if (cloudResult.success) {
        console.log(`[OfficeConverter] pptx→pdf success (cloud): ${cloudResult.outputPath}`);
        return cloudResult;
    }

    // ── Both failed ───────────────────────────────────────────────────────────
    const combinedError =
        `Microsoft Office is not installed locally, and the Cloud Fallback server also failed to process the document: ${cloudResult.error}`;

    console.error(`[OfficeConverter] pptx→pdf: both layers failed. Local: [${localResult.errorCode}] ${localResult.error} | Cloud: ${cloudResult.error}`);

    return {
        success:   false,
        errorCode: 'CLOUD_FALLBACK_FAILED',
        error:     combinedError,
        localError: { errorCode: localResult.errorCode, error: localResult.error },
        cloudError: cloudResult.error
    };
}

// ── IPC registration ──────────────────────────────────────────────────────────

/**
 * Register the two IPC handlers in main.cjs.
 * Call once inside the app.whenReady() / initDataExchange block.
 *
 * Channels:
 *   'office:docx-to-pdf'  payload: { inputPath, outputPath?, timeoutMs? }
 *   'office:pptx-to-pdf'  payload: { inputPath, outputPath?, timeoutMs? }
 */
function registerOfficeConverterIpc(ipcMain) {
    ipcMain.handle('office:docx-to-pdf', async (_event, { inputPath, outputPath, timeoutMs }) => {
        return convertDocxToPdf(inputPath, outputPath, timeoutMs);
    });

    ipcMain.handle('office:pptx-to-pdf', async (_event, { inputPath, outputPath, timeoutMs }) => {
        return convertPptxToPdf(inputPath, outputPath, timeoutMs);
    });

    console.log('[OfficeConverter] IPC handlers registered: office:docx-to-pdf, office:pptx-to-pdf');
}

module.exports = {
    convertDocxToPdf,
    convertPptxToPdf,
    registerOfficeConverterIpc,
    docxHasImages,              // exported for unit testing
    cloudFallbackConversion,    // exported for direct use / testing
};
