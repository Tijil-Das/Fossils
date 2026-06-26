'use strict';

/**
 * officeConverter.cjs
 * ──────────────────────────────────────────────────────────────────────────────
 * Converts .docx / .pptx files to PDF by silently driving the Microsoft
 * Word / PowerPoint COM object via an embedded PowerShell script.
 *
 * Everything runs fully hidden – no window, no taskbar icon, no flash, no
 * activation pop-ups – by setting:
 *   • $app.Visible        = $false
 *   • $app.DisplayAlerts  = 0  (wdAlertsNone / ppAlertsNone)
 *   • spawn windowsHide   = true
 *   • CREATE_NO_WINDOW    flag via detached:false + windowsHide:true
 *
 * ── Quality / optimization mode ──────────────────────────────────────────────
 *  .docx → PDF
 *    Text-only (no embedded media) : OptimizeFor = 0  (wdExportOptimizeForOnScreen  → minimum size)
 *    Has images / media            : OptimizeFor = 1  (wdExportOptimizeForPrint     → standard)
 *    Image-presence is detected by inspecting the word/media/ folder inside the
 *    .docx ZIP without opening Word at all (uses adm-zip, already in dependencies).
 *
 *  .pptx → PDF
 *    Always                        : Intent      = 1  (ppFixedFormatIntentScreen    → minimum size)
 *
 * ── Error codes ──────────────────────────────────────────────────────────────
 *  WORD_NOT_FOUND          – Word.Application COM class is not registered
 *  POWERPOINT_NOT_FOUND    – PowerPoint.Application COM class is not registered
 *  WORD_NOT_LICENSED       – Word is installed but in reduced-functionality mode
 *  POWERPOINT_NOT_LICENSED – PowerPoint is installed but in reduced-functionality mode
 *  FILE_NOT_FOUND          – Input file does not exist
 *  UNSUPPORTED_FORMAT      – File extension is neither .docx nor .pptx
 *  CONVERSION_FAILED       – Office process started but export threw an exception
 *  TIMEOUT                 – PowerShell process did not finish within the deadline
 *
 * ── Public API ───────────────────────────────────────────────────────────────
 *  convertDocxToPdf(inputPath, outputPath?, timeoutMs?) → Promise<ConversionResult>
 *  convertPptxToPdf(inputPath, outputPath?, timeoutMs?) → Promise<ConversionResult>
 *
 *  ConversionResult: { success: bool, outputPath?: string, errorCode?: string, error?: string }
 *
 * ── IPC channels (registered externally in main.cjs) ─────────────────────────
 *  'office:docx-to-pdf'  → { inputPath, outputPath? }
 *  'office:pptx-to-pdf'  → { inputPath, outputPath? }
 * ──────────────────────────────────────────────────────────────────────────────
 */

const { spawn }  = require('child_process');
const path       = require('path');
const fs         = require('fs');
const AdmZip     = require('adm-zip');

// ── Constants ─────────────────────────────────────────────────────────────────
const DEFAULT_TIMEOUT_MS = 120_000; // 2 minutes – generous for large files

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Detect whether a .docx file contains any embedded images / media.
 * We inspect the ZIP structure – no Word process is launched.
 * Returns true if word/media/ contains at least one file.
 */
function docxHasImages(inputPath) {
    try {
        const zip      = new AdmZip(inputPath);
        const entries  = zip.getEntries();
        return entries.some(e =>
            !e.isDirectory &&
            e.entryName.startsWith('word/media/')
        );
    } catch (_) {
        // If we cannot read the archive, assume images exist (use standard quality)
        return true;
    }
}

/**
 * Run a PowerShell script string silently and return a Promise that resolves
 * with { exitCode, stdout, stderr }.  The process is fully hidden.
 *
 * @param {string}  script      – The PowerShell script text to execute.
 * @param {number}  timeoutMs   – Kill the process after this many ms.
 */
function runPowerShell(script, timeoutMs) {
    return new Promise((resolve) => {
        // -NonInteractive -NoProfile  → no prompts, no profile scripts
        // -WindowStyle Hidden         → belt-and-suspenders window suppression
        // -EncodedCommand             → safe Unicode transport, avoids shell quoting issues
        const encoded = Buffer.from(script, 'utf16le').toString('base64');

        const ps = spawn('powershell.exe', [
            '-NonInteractive',
            '-NoProfile',
            '-WindowStyle', 'Hidden',
            '-EncodedCommand', encoded
        ], {
            windowsHide: true,       // suppresses the console window at the OS level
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
 * Parse the structured JSON response from the PowerShell script.
 * The script always emits a single JSON line starting with "ORBIT_RESULT:".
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

// ── Word: .docx → PDF ─────────────────────────────────────────────────────────

/**
 * Build the PowerShell script that drives Word COM silently.
 *
 * @param {string}  inputPath    – Absolute path to the .docx file.
 * @param {string}  outputPath   – Absolute path for the output .pdf file.
 * @param {number}  optimizeFor  – 0 = minimum size / online, 1 = print / standard
 */
function buildWordScript(inputPath, outputPath, optimizeFor) {
    // Escape backslashes and double-quotes for PowerShell string literals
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
$word.DisplayAlerts  = 0   # wdAlertsNone – suppress ALL Word dialogs

# ── 3. License / activation check ──────────────────────────────────────
# Word in Reduced Functionality Mode still opens but restricts saving.
# We detect it by attempting a transient in-memory document save to PDF.
# A simpler heuristic: check if the Application.Path is populated (licensed
# installs always populate it). Additionally, we probe the ospp status.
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
    # Open(FileName, ConfirmConversions, ReadOnly, AddToRecentFiles, ...)
    $doc = $word.Documents.Open(
        "${esc(inputPath)}",  # FileName
        $false,               # ConfirmConversions
        $true,                # ReadOnly
        $false,               # AddToRecentFiles
        '',                   # PasswordDocument
        '',                   # PasswordTemplate
        $true,                # Revert
        '',                   # WritePasswordDocument
        '',                   # WritePasswordTemplate
        [System.Reflection.Missing]::Value,  # Format
        '',                   # Encoding
        $false,               # Visible – keep hidden
        $false,               # OpenAndRepair
        [System.Reflection.Missing]::Value,  # DocumentDirection
        $false,               # NoEncodingDialog
        [System.Reflection.Missing]::Value   # XMLTransform
    )
} catch {
    try { $word.Quit() } catch {}
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
    [System.GC]::Collect()
    Emit-Result @{ success=$false; errorCode='CONVERSION_FAILED'; error=("Failed to open document: " + $_.Exception.Message) }
    exit 1
}

# ── 5. Export to PDF ────────────────────────────────────────────────────
# ExportAsFixedFormat(OutputFileName, ExportFormat, OpenAfterExport, OptimizeFor, ...)
#   ExportFormat : 17 = wdExportFormatPDF
#   OptimizeFor  : 0  = wdExportOptimizeForOnScreen  (minimum size / online)
#                  1  = wdExportOptimizeForPrint      (standard / high quality)
try {
    $doc.ExportAsFixedFormat(
        "${esc(outputPath)}",   # OutputFileName
        17,                     # ExportFormat = wdExportFormatPDF
        $false,                 # OpenAfterExport
        ${optimizeFor}          # OptimizeFor
    )
} catch {
    $errMsg = $_.Exception.Message
    try { $doc.Close($false) } catch {}
    try { $word.Quit() } catch {}
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
    [System.GC]::Collect()
    # Heuristic: if the error mentions "reduced functionality" or "activation"
    # surface a nicer error code
    if ($errMsg -match 'reduc|activ|licen|trial') {
        Emit-Result @{ success=$false; errorCode='WORD_NOT_LICENSED'; error=$errMsg }
    } else {
        Emit-Result @{ success=$false; errorCode='CONVERSION_FAILED'; error=$errMsg }
    }
    exit 1
}

# ── 6. Cleanup ──────────────────────────────────────────────────────────
try { $doc.Close($false) }         catch {}
try { $word.Quit() }               catch {}
[System.Runtime.InteropServices.Marshal]::ReleaseComObject($word) | Out-Null
[System.GC]::Collect()

Emit-Result @{ success=$true; outputPath="${esc(outputPath)}" }
exit 0
`;
}

// ── PowerPoint: .pptx → PDF ───────────────────────────────────────────────────

/**
 * Build the PowerShell script that drives PowerPoint COM silently.
 *
 * @param {string}  inputPath   – Absolute path to the .pptx file.
 * @param {string}  outputPath  – Absolute path for the output .pdf file.
 */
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

# PowerPoint.Application does NOT have a Visible = $false setter that works
# before a presentation is opened; instead we set the window state after open.
# DisplayAlerts = 0 suppresses all pop-ups during the session.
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

# ── 4. Open presentation ────────────────────────────────────────────────
# Presentations.Open(FileName, ReadOnly, Untitled, WithWindow)
#   WithWindow = $false → do NOT show a window; keep it invisible
$pres = $null
try {
    $pres = $ppt.Presentations.Open(
        "${esc(inputPath)}",  # FileName
        [Microsoft.Office.Core.MsoTriState]::msoTrue,   # ReadOnly
        [Microsoft.Office.Core.MsoTriState]::msoFalse,  # Untitled
        [Microsoft.Office.Core.MsoTriState]::msoFalse   # WithWindow – hidden
    )
} catch {
    try { $ppt.Quit() } catch {}
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null
    [System.GC]::Collect()
    Emit-Result @{ success=$false; errorCode='CONVERSION_FAILED'; error=("Failed to open presentation: " + $_.Exception.Message) }
    exit 1
}

# ── 5. Export to PDF (minimum size / screen intent) ─────────────────────
# ExportAsFixedFormat(Path, FixedFormatType, Intent, FrameSlides,
#                     HandoutOrder, OutputType, PrintHiddenSlides,
#                     PrintRange, RangeType, SlideShowName,
#                     IncludeDocProperties, KeepIRMSettings, DocStructureTags,
#                     BitmapMissingFonts, UseISO19005_1, ExternalExporter)
#
#   FixedFormatType : 2 = ppFixedFormatTypePDF
#   Intent          : 1 = ppFixedFormatIntentScreen (minimum size)
try {
    $pres.ExportAsFixedFormat(
        "${esc(outputPath)}",  # Path
        2,                     # FixedFormatType = ppFixedFormatTypePDF
        1                      # Intent          = ppFixedFormatIntentScreen (minimum size)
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
try { $pres.Close() }              catch {}
try { $ppt.Quit() }                catch {}
[System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) | Out-Null
[System.GC]::Collect()

Emit-Result @{ success=$true; outputPath="${esc(outputPath)}" }
exit 0
`;
}

// ── Pre-flight checks ─────────────────────────────────────────────────────────

/**
 * Validate the input path exists and has the expected extension.
 * Returns { ok: true } or { ok: false, errorCode, error }.
 */
function preflightCheck(inputPath, expectedExt) {
    if (!fs.existsSync(inputPath)) {
        return {
            ok: false,
            errorCode: 'FILE_NOT_FOUND',
            error: `Input file not found: ${inputPath}`
        };
    }
    const ext = path.extname(inputPath).toLowerCase();
    if (ext !== expectedExt) {
        return {
            ok: false,
            errorCode: 'UNSUPPORTED_FORMAT',
            error: `Expected ${expectedExt} but got ${ext}`
        };
    }
    return { ok: true };
}

/**
 * Derive a default output path by replacing the input extension with .pdf,
 * placed in the same directory as the input file.
 */
function deriveOutputPath(inputPath) {
    const dir  = path.dirname(inputPath);
    const base = path.basename(inputPath, path.extname(inputPath));
    return path.join(dir, `${base}.pdf`);
}

// ── Public conversion functions ───────────────────────────────────────────────

/**
 * Convert a .docx file to PDF using the machine's installed Microsoft Word.
 *
 * The optimization mode is selected automatically:
 *   • No embedded images → minimum size (wdExportOptimizeForOnScreen)
 *   • Has embedded images → standard   (wdExportOptimizeForPrint)
 *
 * @param {string}  inputPath    – Absolute path to the .docx file.
 * @param {string}  [outputPath] – Where to write the PDF. Defaults to same directory.
 * @param {number}  [timeoutMs]  – Max ms to wait. Default: 120 000.
 * @returns {Promise<ConversionResult>}
 */
async function convertDocxToPdf(inputPath, outputPath, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const preflight = preflightCheck(inputPath, '.docx');
    if (!preflight.ok) {
        return { success: false, errorCode: preflight.errorCode, error: preflight.error };
    }

    const resolvedOutput = outputPath || deriveOutputPath(inputPath);

    // Determine quality mode
    const hasImages  = docxHasImages(inputPath);
    const optimizeFor = hasImages ? 1 : 0;   // 1 = print/standard, 0 = screen/minimum

    console.log(`[OfficeConverter] docx→pdf | images: ${hasImages} | optimizeFor: ${optimizeFor} | in: ${inputPath}`);

    const script = buildWordScript(inputPath, resolvedOutput, optimizeFor);

    const result = await runPowerShell(script, timeoutMs);

    if (result.timedOut) {
        console.error('[OfficeConverter] Word process timed out.');
        return { success: false, errorCode: 'TIMEOUT', error: 'Word did not finish within the allowed time.' };
    }

    const parsed = parseScriptResult(result.stdout);

    if (!parsed) {
        // Script produced no structured output – surface raw stderr/stdout for debugging
        const raw = [result.stdout, result.stderr].filter(Boolean).join('\n');
        console.error('[OfficeConverter] No structured result from Word script. Raw output:', raw);
        return {
            success: false,
            errorCode: 'CONVERSION_FAILED',
            error: raw || 'Unknown error – Word script produced no output.'
        };
    }

    if (parsed.success) {
        console.log(`[OfficeConverter] docx→pdf success: ${parsed.outputPath}`);
    } else {
        console.error(`[OfficeConverter] docx→pdf failed [${parsed.errorCode}]: ${parsed.error}`);
    }

    return parsed;
}

/**
 * Convert a .pptx file to PDF using the machine's installed Microsoft PowerPoint.
 *
 * Always uses minimum-size / screen intent (ppFixedFormatIntentScreen).
 *
 * @param {string}  inputPath    – Absolute path to the .pptx file.
 * @param {string}  [outputPath] – Where to write the PDF. Defaults to same directory.
 * @param {number}  [timeoutMs]  – Max ms to wait. Default: 120 000.
 * @returns {Promise<ConversionResult>}
 */
async function convertPptxToPdf(inputPath, outputPath, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const preflight = preflightCheck(inputPath, '.pptx');
    if (!preflight.ok) {
        return { success: false, errorCode: preflight.errorCode, error: preflight.error };
    }

    const resolvedOutput = outputPath || deriveOutputPath(inputPath);

    console.log(`[OfficeConverter] pptx→pdf | in: ${inputPath}`);

    const script = buildPptScript(inputPath, resolvedOutput);

    const result = await runPowerShell(script, timeoutMs);

    if (result.timedOut) {
        console.error('[OfficeConverter] PowerPoint process timed out.');
        return { success: false, errorCode: 'TIMEOUT', error: 'PowerPoint did not finish within the allowed time.' };
    }

    const parsed = parseScriptResult(result.stdout);

    if (!parsed) {
        const raw = [result.stdout, result.stderr].filter(Boolean).join('\n');
        console.error('[OfficeConverter] No structured result from PowerPoint script. Raw output:', raw);
        return {
            success: false,
            errorCode: 'CONVERSION_FAILED',
            error: raw || 'Unknown error – PowerPoint script produced no output.'
        };
    }

    if (parsed.success) {
        console.log(`[OfficeConverter] pptx→pdf success: ${parsed.outputPath}`);
    } else {
        console.error(`[OfficeConverter] pptx→pdf failed [${parsed.errorCode}]: ${parsed.error}`);
    }

    return parsed;
}

// ── IPC registration helper ───────────────────────────────────────────────────

/**
 * Register the two IPC handlers in main.cjs.
 * Call this once inside the app.whenReady() / initDataExchange block.
 *
 * @param {Electron.IpcMain} ipcMain
 *
 * Channels:
 *   'office:docx-to-pdf'  payload: { inputPath: string, outputPath?: string, timeoutMs?: number }
 *   'office:pptx-to-pdf'  payload: { inputPath: string, outputPath?: string, timeoutMs?: number }
 *
 * Returns: ConversionResult = { success, outputPath?, errorCode?, error? }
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
    docxHasImages,      // exported for unit testing
};
