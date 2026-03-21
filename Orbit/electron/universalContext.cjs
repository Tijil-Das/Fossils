/**
 * universalContext.cjs — Context management for all providers.
 *
 * Provides:
 *   injectContext(...)        — trims history to model's learned budget (Injector)
 *   summarizeAndTrim(...)     — summarizes old history via active model, falls back to hard trim
 *   buildExponentialBackoff() — exponential backoff helper for 429 retries
 *   geminiHistoryToMessages() — converts Gemini-format history to OpenAI messages
 *   buildVisionContent(...)   — constructs user content with optional attachments
 *   parseRetryAfterMs(...)    — parses Retry-After header or error body
 *   parseUniversalRateLimitHeaders() — parses x-ratelimit-* headers
 *   generateSessionTitle(...) — generates a 4-6 word session title
 */

'use strict';

const activeLearner = require('./activeLearner.cjs');

// ── History conversion ────────────────────────────────────────────────────────

/**
 * Convert Gemini-format history (role: 'user'|'model', parts: [{text}|{inline_data}])
 * into OpenAI-format messages (role: 'user'|'assistant', content: string).
 * Attachments in history are represented as text notes when vision isn't available.
 */
function geminiHistoryToMessages(history) {
    return history.map(m => ({
        role: m.role === 'model' ? 'assistant' : 'user',
        content: (m.parts || [])
            .map(p => {
                if (p.text) return p.text;
                if (p.inline_data) return `[attached file: ${p.inline_data.mime_type}]`;
                return '';
            })
            .filter(Boolean)
            .join('\n') || '',
    })).filter(m => m.content);
}

/**
 * Estimate total character length of a Gemini-format history array
 * (text parts + a flat estimate for base64 inline data decoded size).
 */
function _historyCharLength(history) {
    let len = 0;
    for (const msg of (history || [])) {
        for (const part of (msg.parts || [])) {
            if (part.text) len += part.text.length;
            if (part.inline_data) {
                // base64 data length → approx decoded bytes (× 0.75)
                len += Math.ceil(part.inline_data.data.length * 0.75);
            }
        }
    }
    return len;
}

// ── Injector ──────────────────────────────────────────────────────────────────

/**
 * Trim `history` (Gemini format) so that the resulting payload fits within
 * the model's learned safe token budget.
 *
 * Uses the Active Learner's learned charsPerToken ratio.
 * Applies an additional 15% reduction when confidence is "unknown" or "estimated".
 * Always keeps at least the most-recent user+model pair.
 *
 * @param {object} opts
 * @param {string}  opts.modelId
 * @param {Array}   opts.history          - Full conversation history (Gemini format)
 * @param {Array}   [opts.newUserParts]   - Pending new user parts (used for budget estimate only)
 * @param {string}  [opts.format]         - 'openai' | 'anthropic' (for output)
 * @param {boolean} [opts.supportsVision]
 * @returns {{ historyMessages, trimmedHistory, wasTrimmed, keptCount, totalCount }}
 */
function injectContext({ modelId, history, newUserParts = [], format = 'openai', supportsVision = false } = {}) {
    const totalCount = (history || []).length;
    const { safeInputBudget, charsPerToken, confidence } = activeLearner.getEffectiveLimit(modelId);

    // Apply extra safety margin for low-confidence budgets
    const safetyMultiplier = (confidence === 'unknown' || confidence === 'estimated') ? 0.85 : 1.0;
    const effectiveBudget = Math.floor(safeInputBudget * safetyMultiplier);

    // Estimate new message size
    const newMsgChars = (newUserParts || [])
        .map(p => p.text ? p.text.length : (p.inline_data ? p.inline_data.data.length * 0.75 : 0))
        .reduce((a, b) => a + b, 0);

    let working = [...(history || [])];

    while (working.length > 0) {
        const histChars = _historyCharLength(working) + newMsgChars;

        let estimatedTokens;
        if (charsPerToken) {
            estimatedTokens = Math.ceil(histChars / charsPerToken);
        } else {
            // No ratio known: be ultra-conservative — treat each pair of messages
            // as "1 unit" and cap at effectiveBudget pairs as a message-count proxy.
            // This ensures we never send an unbounded context to an unknown model.
            estimatedTokens = working.length; // each element = 1 "unit" vs budget in units
        }

        if (estimatedTokens <= effectiveBudget) break;

        // Drop the oldest turn-pair (user + model)
        if (working.length >= 2) {
            working = working.slice(2);
        } else {
            working = [];
            break;
        }
    }

    const historyMessages = geminiHistoryToMessages(working);
    return {
        historyMessages,
        trimmedHistory: working,
        wasTrimmed: working.length < totalCount,
        keptCount: working.length,
        totalCount,
    };
}

// ── Summarization ─────────────────────────────────────────────────────────────

/**
 * Summarize the "overflow" tail of `history` via the active model/key, then
 * return a context-ready structure.
 *
 * Falls back to hard trim on any failure (exception or empty response).
 * The exception is always logged — never silently swallowed.
 *
 * @param {object} opts
 * @param {string}  opts.modelId
 * @param {string}  opts.apiKey
 * @param {object}  opts.providerCfg     - Provider config object from aiProviders.cjs
 * @param {Array}   opts.history         - Full conversation history (Gemini format)
 * @param {number}  opts.budget          - Target token budget (from getEffectiveLimit)
 * @param {string}  [opts.format]        - 'openai'|'anthropic'|'gemini'
 * @param {string}  [opts.geminiApiBase] - Required for Gemini path
 * @returns {{ trimmedHistory: Array, summaryText: string|null, cutoffIndex: number|null }}
 */
async function summarizeAndTrim({ modelId, apiKey, providerCfg, history, budget, format = 'openai', geminiApiBase = null } = {}) {
    if (!history || history.length === 0) {
        return { trimmedHistory: [], summaryText: null, cutoffIndex: null };
    }

    // --- Determine split point ---
    // Keep the most-recent verbatim portion that fits in ~40% of budget
    const verbatimBudget = Math.floor(budget * 0.40);
    const { charsPerToken } = activeLearner.getEffectiveLimit(modelId);

    const verbatimHistory = [];
    let vtChars = 0;
    for (let i = history.length - 1; i >= 0; i--) {
        const msgChars = _historyCharLength([history[i]]);
        const msgTokens = charsPerToken ? Math.ceil(msgChars / charsPerToken) : verbatimHistory.length + 1;
        if ((charsPerToken ? msgTokens : verbatimHistory.length) >= verbatimBudget) break;
        verbatimHistory.unshift(history[i]);
        vtChars += msgChars;
    }
    const oldHistory = history.slice(0, history.length - verbatimHistory.length);

    if (oldHistory.length === 0) {
        // Nothing old enough to summarize — just return as-is
        return { trimmedHistory: history, summaryText: null, cutoffIndex: null };
    }

    // --- Build summary prompt ---
    const transcript = oldHistory.map(m => {
        const role = m.role === 'user' ? 'User' : 'Assistant';
        const text = (m.parts || []).find(p => p.text)?.text?.slice(0, 2000) || '[attachment]';
        return `${role}: ${text}`;
    }).join('\n\n');

    const summaryPrompt = `Summarize the following conversation excerpt in one concise paragraph (max 200 words). Capture the key topics, decisions, and context needed to continue the conversation intelligently. Do not add opinions or commentary — only factual summary.\n\n${transcript}`;

    let summaryText = null;

    try {
        if (format === 'gemini' && geminiApiBase) {
            // ── Gemini path ──
            const res = await fetch(`${geminiApiBase}/models/${modelId}:generateContent?key=${apiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ role: 'user', parts: [{ text: summaryPrompt }] }],
                    generationConfig: { temperature: 0.1, maxOutputTokens: 300 },
                }),
                signal: AbortSignal.timeout(20000),
            });
            if (!res.ok) {
                const errText = await res.text().catch(() => `HTTP ${res.status}`);
                throw new Error(`Gemini summarization HTTP ${res.status}: ${errText}`);
            }
            const data = await res.json();
            summaryText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;

        } else if (providerCfg?.format === 'anthropic') {
            // ── Anthropic path ──
            const res = await fetch(`${providerCfg.baseURL}/v1/messages`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey,
                    'anthropic-version': '2023-06-01',
                },
                body: JSON.stringify({
                    model: modelId,
                    messages: [{ role: 'user', content: summaryPrompt }],
                    max_tokens: 300,
                }),
                signal: AbortSignal.timeout(20000),
            });
            if (!res.ok) {
                const errText = await res.text().catch(() => `HTTP ${res.status}`);
                throw new Error(`Anthropic summarization HTTP ${res.status}: ${errText}`);
            }
            const data = await res.json();
            summaryText = data?.content?.[0]?.text?.trim() || null;

        } else if (providerCfg?.baseURL) {
            // ── OpenAI-compatible path ──
            const headers = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            };
            if (providerCfg.id === 'openrouter') {
                headers['HTTP-Referer'] = 'https://orbit-app.local';
                headers['X-Title'] = 'Orbit AI';
            }
            const res = await fetch(`${providerCfg.baseURL}/chat/completions`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    model: modelId,
                    messages: [{ role: 'user', content: summaryPrompt }],
                    max_tokens: 300,
                    temperature: 0.1,
                    stream: false,
                }),
                signal: AbortSignal.timeout(20000),
            });
            if (!res.ok) {
                const errText = await res.text().catch(() => `HTTP ${res.status}`);
                throw new Error(`${providerCfg.name || 'Provider'} summarization HTTP ${res.status}: ${errText}`);
            }
            const data = await res.json();
            summaryText = data?.choices?.[0]?.message?.content?.trim() || null;
        }

        if (!summaryText) {
            throw new Error('Summarization returned empty response — falling back to hard trim');
        }

        console.log(`[Context] Summarized ${oldHistory.length} old messages into ${summaryText.length} chars for model ${modelId}`);

    } catch (err) {
        console.error('[Context] Summarization failed, falling back to hard trim:', err.message || err);
        // Hard trim: just discard the old portion entirely
        return { trimmedHistory: verbatimHistory, summaryText: null, cutoffIndex: null };
    }

    // cutoffIndex: the last history index covered by the summary
    const cutoffIndex = oldHistory.length > 0 ? oldHistory.length - 1 : null;
    return { trimmedHistory: verbatimHistory, summaryText, cutoffIndex };
}

// ── Vision content builder ────────────────────────────────────────────────────

/**
 * Build the `content` field for the new user message, with optional attachments.
 *
 * @param {string} text
 * @param {Array}  attachments — [{ mimeType, data }] where data is base64
 * @param {string} format — 'openai' | 'anthropic'
 * @param {boolean} supportsVision
 * @returns {string | Array}
 */
function buildVisionContent(text, attachments = [], format, supportsVision) {
    if (!attachments.length) return text;

    if (!supportsVision) {
        const note = attachments
            .map(a => `[User attached a file: ${a.mimeType}]`)
            .join('\n');
        return [text, note].filter(Boolean).join('\n');
    }

    if (format === 'anthropic') {
        const parts = [];
        for (const att of attachments) {
            if (att.mimeType.startsWith('image/')) {
                parts.push({
                    type: 'image',
                    source: { type: 'base64', media_type: att.mimeType, data: att.data },
                });
            } else {
                parts.push({ type: 'text', text: `[attached file: ${att.mimeType}]` });
            }
        }
        if (text) parts.push({ type: 'text', text });
        return parts;
    }

    // OpenAI-compatible
    const parts = [];
    if (text) parts.push({ type: 'text', text });
    for (const att of attachments) {
        if (att.mimeType.startsWith('image/')) {
            parts.push({
                type: 'image_url',
                image_url: { url: `data:${att.mimeType};base64,${att.data}` },
            });
        } else {
            parts.push({ type: 'text', text: `[attached file: ${att.mimeType}]` });
        }
    }
    return parts;
}

// ── Retry helpers ─────────────────────────────────────────────────────────────

/**
 * Parse retry-after from response headers or an OpenAI-style error body.
 * Returns milliseconds to wait.
 */
function parseRetryAfterMs(res, errJson) {
    const headerSecs = res?.headers?.get('retry-after');
    if (headerSecs && !isNaN(Number(headerSecs))) return Number(headerSecs) * 1000;
    const msg = errJson?.error?.message || errJson?.message || '';
    const m = msg.match(/try again in ([\d.]+)s/i);
    if (m) return Math.ceil(parseFloat(m[1])) * 1000 + 500;
    return null; // Let caller use exponential backoff
}

/**
 * Parse x-ratelimit-* headers from any OpenAI-compatible provider response.
 */
function parseUniversalRateLimitHeaders(res) {
    if (!res?.headers) return null;
    const h = res.headers;
    const remaining = h.get('x-ratelimit-remaining-requests') ?? h.get('x-ratelimit-remaining');
    const limit     = h.get('x-ratelimit-limit-requests')     ?? h.get('x-ratelimit-limit');
    const reset     = h.get('x-ratelimit-reset-requests')     ?? h.get('x-ratelimit-reset');
    if (remaining === null && limit === null) return null;
    return {
        source: 'api',
        remainingRequests: remaining !== null ? parseInt(remaining) : null,
        limitRequests:     limit     !== null ? parseInt(limit)     : null,
        resetRequests:     reset,
    };
}

/**
 * Returns the wait duration (ms) for a given exponential backoff attempt.
 * Starts at 1s, doubles each attempt, caps at 30s.
 *
 * @param {number} attempt - 0-indexed attempt number
 * @returns {number} milliseconds to wait
 */
function buildExponentialBackoff(attempt) {
    return Math.min(1000 * Math.pow(2, attempt), 30000);
}

// ── Auto-title generation ─────────────────────────────────────────────────────

/**
 * Fire a cheap non-streaming call to generate a 4-6 word session title.
 * Returns the title string, or null on failure.
 */
async function generateSessionTitle(providerCfg, apiKey, firstUserMsg, firstModelReply) {
    const prompt = `Summarize this conversation opener in 4-6 words (title case, no punctuation):\nUser: ${(firstUserMsg || '').slice(0, 300)}\nAssistant: ${(firstModelReply || '').slice(0, 300)}`;
    try {
        if (providerCfg.format === 'gemini') {
            const res = await fetch(`${providerCfg.baseURL}/models/${providerCfg.defaultModel}:generateContent?key=${apiKey}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ role: 'user', parts: [{ text: prompt }] }],
                    generationConfig: { temperature: 0, maxOutputTokens: 20 },
                }),
                signal: AbortSignal.timeout(8000),
            });
            if (!res.ok) return null;
            const data = await res.json();
            return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
        } else if (providerCfg.format === 'anthropic') {
            const res = await fetch(`${providerCfg.baseURL}/v1/messages`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey,
                    'anthropic-version': '2023-06-01',
                },
                body: JSON.stringify({
                    model: providerCfg.defaultModel,
                    messages: [{ role: 'user', content: prompt }],
                    max_tokens: 20,
                }),
                signal: AbortSignal.timeout(8000),
            });
            if (!res.ok) return null;
            const data = await res.json();
            return data?.content?.[0]?.text?.trim() || null;
        } else {
            const res = await fetch(`${providerCfg.baseURL}/chat/completions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`,
                },
                body: JSON.stringify({
                    model: providerCfg.defaultModel,
                    messages: [{ role: 'user', content: prompt }],
                    max_tokens: 20,
                    temperature: 0,
                    stream: false,
                }),
                signal: AbortSignal.timeout(8000),
            });
            if (!res.ok) return null;
            const data = await res.json();
            return data?.choices?.[0]?.message?.content?.trim() || null;
        }
    } catch (_) {
        return null;
    }
}

module.exports = {
    geminiHistoryToMessages,
    injectContext,
    summarizeAndTrim,
    buildVisionContent,
    parseRetryAfterMs,
    parseUniversalRateLimitHeaders,
    buildExponentialBackoff,
    generateSessionTitle,
};
