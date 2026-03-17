/**
 * contextPrimer.cjs — Context priming engine + adaptive retry.
 *
 * Two entry points:
 *   primeAndSend(options)          — main call from send-gemini-message
 *   sendWithAdaptiveRetry(...)     — lower-level retry loop (exported for token counting)
 *
 * Strategy:
 *   1. Rough-estimate history tokens (~3.5 chars/token).
 *   2. If history fits inside SAFE_RATIO of inputTokenLimit → send directly.
 *   3. Otherwise split old history into PRIME_CHUNK_RATIO-sized chunks, send
 *      each via a non-streaming "acknowledge" call, building up primedContents.
 *      Then send [primedContents + verbatimHistory + newMsg] for the real call.
 *   4. Both prime calls and the real call go through sendWithAdaptiveRetry,
 *      which bisects history and respects retry-after on 429 errors.
 */

'use strict';

const SAFE_RATIO = 1.0;  // try 100% of history first; prime only if it overflows
const PRIME_CHUNK_RATIO = 0.38;  // each prime chunk ≤ 38 % of context window
const VERBATIM_RATIO = 0.28;  // keep most-recent 28 % of window verbatim in real call
const ESTIMATE_MARGIN = 1500;  // small buffer for rough-estimate inaccuracy only

// ── Token estimation ─────────────────────────────────────────────────────────

function roughTokens(text) {
    return Math.ceil((text || '').length / 3.5);
}

function roughHistoryTokens(history) {
    let total = 0;
    for (const msg of (history || [])) {
        for (const part of (msg.parts || [])) {
            if (part.text) total += roughTokens(part.text);
            // base64 image: approximate decoded bytes ÷ 3.5
            if (part.inline_data) total += Math.ceil(part.inline_data.data.length * 0.75 / 3.5);
        }
    }
    return total;
}

// ── History utilities ─────────────────────────────────────────────────────────

/** Drop the oldest half of turn-pairs, always keeping the last turn. */
function bisect(contents) {
    if (contents.length <= 2) return contents;
    // Find the midpoint and align to a user turn (even index from start)
    let start = Math.ceil(contents.length / 2);
    if (start % 2 !== 0) start += 1; // align to pair boundary
    return contents.slice(Math.min(start, contents.length - 2));
}

/** Split history into chunks that each fit within tokenBudget (rough estimate). */
function chunkHistory(history, tokenBudget) {
    const chunks = [];
    let current = [];
    let currentTokens = 0;
    for (const msg of history) {
        const t = roughHistoryTokens([msg]);
        if (currentTokens + t > tokenBudget && current.length > 0) {
            chunks.push(current);
            current = [];
            currentTokens = 0;
        }
        current.push(msg);
        currentTokens += t;
    }
    if (current.length > 0) chunks.push(current);
    return chunks;
}

/** Format a slice of history as readable text for a prime message. */
function formatChunkAsText(chunk) {
    return chunk.map(msg => {
        const text = msg.parts?.find(p => p.text)?.text?.slice(0, 4000) || '[attachment]';
        return `${msg.role === 'user' ? 'User' : 'AI'}: ${text}`;
    }).join('\n\n');
}

// ── Core send with retry ──────────────────────────────────────────────────────

/**
 * Send a streaming generateContent request with adaptive retry.
 * On 429: wait retry-after seconds, then bisect history.
 * On 400 token overflow: bisect immediately.
 * Returns { response, actualContents } on success, { error, actualContents } on failure.
 */
async function sendWithAdaptiveRetry(contents, model, apiKey, { systemInstruction, tools, generationConfig, baseUrl, onRetry, maxAttempts = 6, signal } = {}) {
    let current = contents;
    let attempt = 0;

    while (attempt < maxAttempts) {
        const body = {
            contents: current,
            ...(systemInstruction && { systemInstruction }),
            ...(tools && { tools }),
            generationConfig: generationConfig || { temperature: 0.7, maxOutputTokens: 8192 },
        };

        const res = await fetch(
            `${baseUrl}/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`,
            { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }
        );

        if (res.ok) return { response: res, actualContents: current };

        const rawText = await res.text();
        let errJson = {};
        try { errJson = JSON.parse(rawText); } catch (_) { }

        const code = errJson?.error?.code || res.status;
        const status = errJson?.error?.status || '';
        const message = errJson?.error?.message || '';

        if (code === 429 || status === 'RESOURCE_EXHAUSTED') {
            // Respect retry-after from the error payload
            let retryMs = 65000;
            const retryDelay = errJson?.error?.details?.find(d => d.retryDelay)?.retryDelay;
            if (retryDelay) retryMs = Math.ceil(parseFloat(retryDelay)) * 1000;
            else {
                const m = message.match(/retry in (\d+(?:\.\d+)?)s/i);
                if (m) retryMs = Math.ceil(parseFloat(m[1])) * 1000;
            }
            if (onRetry) onRetry({ attempt, reason: '429', waitMs: retryMs });
            const delayPromise = new Promise((resolve, reject) => {
                const timer = setTimeout(resolve, retryMs);
                if (signal) {
                    signal.addEventListener('abort', () => {
                        clearTimeout(timer);
                        reject(new Error('AbortError'));
                    }, { once: true });
                    if (signal.aborted) {
                        clearTimeout(timer);
                        reject(new Error('AbortError'));
                    }
                }
            });

            try { await delayPromise; } catch (e) {
                if (e.message === 'AbortError') {
                    const err = new Error('AbortError');
                    err.name = 'AbortError';
                    throw err;
                }
                throw e;
            }
            current = bisect(current);
            attempt++;
            continue;
        }

        if ((code === 400 || status === 'INVALID_ARGUMENT') && /token|context|limit|too.*long/i.test(message)) {
            if (onRetry) onRetry({ attempt, reason: 'overflow' });
            current = bisect(current);
            attempt++;
            continue;
        }

        // Non-retryable error — return for caller to format and surface
        return { error: { code, status, message, raw: rawText, json: errJson }, actualContents: current };
    }

    return { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'Max retries exceeded after repeated 429s.', raw: '', json: {} }, actualContents: current };
}

// ── Prime call (non-streaming, just an "ok" ack) ──────────────────────────────

async function sendPrimeChunk(chunkText, primedSoFar, chunkIndex, totalChunks, model, apiKey, baseUrl, signal) {
    const primeMsg = {
        role: 'user',
        parts: [{ text: `[Context load ${chunkIndex}/${totalChunks}] This is prior conversation history. Reply with "ok" only:\n\n${chunkText}` }],
    };

    let retryMs = 0;
    for (let attempt = 0; attempt < 4; attempt++) {
        if (retryMs) await new Promise(r => setTimeout(r, retryMs));
        try {
            const res = await fetch(
                `${baseUrl}/models/${model}:generateContent?key=${apiKey}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [...primedSoFar, primeMsg],
                        generationConfig: { maxOutputTokens: 8, temperature: 0 },
                    }),
                    // Handle both the timeout and the user's cancel signal
                    signal: signal 
                        ? AbortSignal.any([signal, AbortSignal.timeout(35000)])
                        : AbortSignal.timeout(35000),
                }
            );
            if (res.ok) {
                const data = await res.json();
                return data?.candidates?.[0]?.content?.parts?.[0]?.text || 'ok';
            }
            const raw = await res.text();
            let errJson = {};
            try { errJson = JSON.parse(raw); } catch (_) { }
            const code = errJson?.error?.code || res.status;
            if (code === 429) {
                // Back off and retry the prime call
                const retryDelay = errJson?.error?.details?.find(d => d.retryDelay)?.retryDelay;
                retryMs = retryDelay ? Math.ceil(parseFloat(retryDelay)) * 1000 : 65000;
                continue;
            }
        } catch (e) {
            if (e.name === 'AbortError') throw e; // User cancelled, bubble up immediately
            retryMs = 5000; // brief pause before next attempt
        }
    }
    // Non-fatal: if prime fails, skip this chunk (history won't be loaded but won't crash)
    return null;
}

// ── Main entry point ──────────────────────────────────────────────────────────

/**
 * Prime the conversation context (if needed) then send the real message.
 *
 * @param {object} opts
 *   conversationHistory  - full stored history (Gemini API format)
 *   newUserParts         - parts[] for the new user turn
 *   model, apiKey, inputTokenLimit, baseUrl
 *   systemInstruction, tools, generationConfig
 *   onProgress(step, total, phase)  - 'priming' | 'sending' | 'retry'
 *
 * @returns { response?, error?, actualContents, inContextCount, primedChunks }
 */
async function primeAndSend({ conversationHistory, newUserParts, model, apiKey, inputTokenLimit, systemInstruction, tools, generationConfig, baseUrl, onProgress, signal }) {
    const safeLimit = inputTokenLimit - ESTIMATE_MARGIN;
    const chunkBudget = Math.floor(inputTokenLimit * PRIME_CHUNK_RATIO);
    const verbatimBudget = Math.floor((inputTokenLimit - ESTIMATE_MARGIN) * VERBATIM_RATIO);

    const histTokens = roughHistoryTokens(conversationHistory);
    const newMsgTokens = roughTokens(JSON.stringify(newUserParts));
    const newUserTurn = { role: 'user', parts: newUserParts };

    // ── Happy path: everything fits ───────────────────────────────────────────
    if (histTokens + newMsgTokens <= safeLimit) {
        onProgress(1, 1, 'sending');
        const contents = [...conversationHistory, newUserTurn];
        const result = await sendWithAdaptiveRetry(contents, model, apiKey, {
            systemInstruction, tools, generationConfig, baseUrl, signal,
            onRetry: (r) => onProgress(0, 0, 'retry', r),
        });
        return { ...result, inContextCount: null, primedChunks: 0 };
    }

    // ── Need priming ──────────────────────────────────────────────────────────
    // Split history into: old (to be primed) + verbatim (sent as-is)
    const verbatimHistory = [];
    let vtTokens = 0;
    for (let i = conversationHistory.length - 1; i >= 0; i--) {
        const t = roughHistoryTokens([conversationHistory[i]]);
        if (vtTokens + t > verbatimBudget) break;
        verbatimHistory.unshift(conversationHistory[i]);
        vtTokens += t;
    }
    const oldHistory = conversationHistory.slice(0, conversationHistory.length - verbatimHistory.length);
    const chunks = chunkHistory(oldHistory, chunkBudget);

    // Prime each chunk via a short ack call
    const primedContents = [];
    let successfulChunks = 0;
    for (let i = 0; i < chunks.length; i++) {
        onProgress(i + 1, chunks.length + 1, 'priming');
        const chunkText = formatChunkAsText(chunks[i]);
        const ack = await sendPrimeChunk(chunkText, primedContents, i + 1, chunks.length, model, apiKey, baseUrl, signal);
        if (ack !== null) {
            primedContents.push(
                { role: 'user', parts: [{ text: `[Context ${i + 1}/${chunks.length}]\n\n${chunkText}` }] },
                { role: 'model', parts: [{ text: ack }] }
            );
            successfulChunks++;
        }
    }

    // Real send
    onProgress(chunks.length + 1, chunks.length + 1, 'sending');
    const finalContents = [...primedContents, ...verbatimHistory, newUserTurn];
    const result = await sendWithAdaptiveRetry(finalContents, model, apiKey, {
        systemInstruction, tools, generationConfig, baseUrl, signal,
        onRetry: (r) => onProgress(0, 0, 'retry', r),
    });

    // In UI, inContextCount determines how many messages from the END are kept unblurred.
    // It must include the current turn-pair (+2) that is active.
    const coveredOldTurns = successfulChunks * (oldHistory.length / Math.max(chunks.length, 1));
    const inContextCount = successfulChunks === chunks.length
        ? null  // all covered
        : Math.round(coveredOldTurns + verbatimHistory.length) + 2;

    return { ...result, inContextCount, primedChunks: chunks.length };
}

module.exports = { primeAndSend, sendWithAdaptiveRetry, roughHistoryTokens };
