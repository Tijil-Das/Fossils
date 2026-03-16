/**
 * universalContext.cjs — Context management for non-Gemini providers.
 *
 * Mirrors what contextPrimer.cjs does for Gemini:
 *   1. Estimate token usage of the conversation history (rough char-based)
 *   2. Trim oldest message-pairs until everything fits in the context window
 *   3. Build provider-correct content arrays for attachments/vision
 *   4. Generate a short session title via a cheap non-streaming call
 *   5. Retry on 429 and context-overflow errors
 */

'use strict';

// ── Token estimation ──────────────────────────────────────────────────────────
// ~3.5 chars per token is a reliable rough estimate across all tokenizers.
function roughTokens(text) {
    return Math.ceil((text || '').length / 3.5);
}

/**
 * Estimate tokens for an array of OpenAI-format messages
 * { role, content } where content may be a string or an array of content parts.
 */
function roughTokensForMessages(messages) {
    let total = 4; // base overhead
    for (const msg of messages) {
        total += 4; // per-message overhead
        if (typeof msg.content === 'string') {
            total += roughTokens(msg.content);
        } else if (Array.isArray(msg.content)) {
            for (const part of msg.content) {
                if (part.type === 'text') total += roughTokens(part.text);
                else if (part.type === 'image_url') total += 765; // ~765 tokens per image (OpenAI estimate)
                else if (part.type === 'image') total += 765;
            }
        }
    }
    return total;
}

// ── History conversion ────────────────────────────────────────────────────────

/**
 * Convert Gemini-format history (role: 'user'|'model', parts: [{text}|{inline_data}])
 * into OpenAI-format messages (role: 'user'|'assistant', content: string).
 * Attachments in history are represented as text notes when vision isn't available.
 */
function geminiHistoryToMessages(history) {
    return history.map(m => ({
        role: m.role === 'model' ? 'assistant' : 'user',
        content: m.parts
            ?.map(p => {
                if (p.text) return p.text;
                if (p.inline_data) return `[attached file: ${p.inline_data.mime_type}]`;
                return '';
            })
            .filter(Boolean)
            .join('\n') || '',
    })).filter(m => m.content);
}

// ── Context trimming ──────────────────────────────────────────────────────────

/**
 * Trim the oldest message-pairs from `history` (Gemini format) until the
 * resulting OpenAI-format messages + systemTokens + newMsgTokens fit within
 * `tokenBudget`. Always keeps at least the most-recent pair.
 *
 * Returns { trimmedHistory, messages, wasTrimmed, keptCount, totalCount }
 */
function trimToTokenBudget(history, systemTokens, newMsgTokens, tokenBudget) {
    const totalCount = history.length;
    let working = [...history];

    while (working.length > 0) {
        const messages = geminiHistoryToMessages(working);
        const estimate = roughTokensForMessages(messages) + systemTokens + newMsgTokens;
        if (estimate <= tokenBudget) break;

        // Drop the oldest turn-pair (user + model)
        if (working.length >= 2) {
            working = working.slice(2);
        } else {
            working = [];
            break;
        }
    }

    const messages = geminiHistoryToMessages(working);
    return {
        trimmedHistory: working,
        messages,
        wasTrimmed: working.length < totalCount,
        keptCount: working.length,
        totalCount,
    };
}

// ── Vision content builder ────────────────────────────────────────────────────

/**
 * Build the `content` field for the new user message, with optional attachments.
 *
 * @param {string} text — the user's text input
 * @param {Array}  attachments — [{ mimeType, data }] where data is base64
 * @param {string} format — 'openai' | 'anthropic'
 * @param {boolean} supportsVision — whether the active provider+model supports images
 * @returns {string | Array} — the `content` value for the message
 */
function buildVisionContent(text, attachments = [], format, supportsVision) {
    // No attachments or vision not supported → plain string
    if (!attachments.length) return text;

    if (!supportsVision) {
        // Degrade gracefully: note the attachments in text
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
                    source: {
                        type: 'base64',
                        media_type: att.mimeType,
                        data: att.data,
                    },
                });
            } else {
                // Anthropic doesn't support non-image attachments in the same way
                parts.push({ type: 'text', text: `[attached file: ${att.mimeType}]` });
            }
        }
        if (text) parts.push({ type: 'text', text });
        return parts;
    }

    // OpenAI-compatible format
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

// ── Rate-limit helpers ────────────────────────────────────────────────────────

/**
 * Parse retry-after from response headers or an OpenAI-style error body.
 * Returns milliseconds to wait.
 */
function parseRetryAfterMs(res, errJson) {
    // Standard Retry-After header (seconds)
    const headerSecs = res?.headers?.get('retry-after');
    if (headerSecs && !isNaN(Number(headerSecs))) return Number(headerSecs) * 1000;

    // OpenAI error body: "Please try again in 1.234s"
    const msg = errJson?.error?.message || errJson?.message || '';
    const m = msg.match(/try again in ([\d.]+)s/i);
    if (m) return Math.ceil(parseFloat(m[1])) * 1000 + 500;

    return 8000; // safe default
}

/**
 * Parse x-ratelimit-* headers from any OpenAI-compatible provider response.
 * Returns the same shape as the Gemini parseRateLimitHeaders.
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

// ── Auto-title generation ─────────────────────────────────────────────────────

/**
 * Fire a cheap non-streaming call to generate a 4-6 word session title
 * from the first user message + first model reply.
 * Returns the title string, or null on failure.
 */
async function generateSessionTitle(providerCfg, apiKey, firstUserMsg, firstModelReply) {
    const prompt = `Summarize this conversation opener in 4-6 words (title case, no punctuation):\nUser: ${(firstUserMsg || '').slice(0, 300)}\nAssistant: ${(firstModelReply || '').slice(0, 300)}`;
    try {
        if (providerCfg.format === 'anthropic') {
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
            // OpenAI-compatible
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
    roughTokens,
    roughTokensForMessages,
    geminiHistoryToMessages,
    trimToTokenBudget,
    buildVisionContent,
    parseRetryAfterMs,
    parseUniversalRateLimitHeaders,
    generateSessionTitle,
};
