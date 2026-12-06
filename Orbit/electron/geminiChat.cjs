'use strict';

const { ipcMain, app } = require('electron');
const path = require('path');
const Store = require('electron-store');
const keyManager = require('./keyManager.cjs');
const db = require('./db.cjs');
const activeLearner = require('./activeLearner.cjs');
const { getProvider, PROVIDER_ORDER, PROVIDERS } = require('./aiProviders.cjs');
const {
    injectContext, summarizeAndTrim,
    buildVisionContent, geminiHistoryToMessages,
    parseRetryAfterMs, parseUniversalRateLimitHeaders,
    buildExponentialBackoff,
} = require('./universalContext.cjs');
const { runAgentLoop } = require('./agent/AgentLoop.cjs');
const {
    GEMINI_MAX_RETRIES,
    API_VALIDATION_TIMEOUT_MS,
    API_VALIDATION_PROBE_TIMEOUT_MS,
    API_MODEL_FETCH_TIMEOUT_MS
} = require('./values.cjs');
const TITLE_INSTRUCTION = '\n\n---\nBased on this conversation, generate a concise 4-5 word title. At the very end of your response append ONLY this JSON on its own line, with no extra text after it: {"chat_title": "..."}';
// ── Per-account config store (lazy) ──────────────────────────────────────────
let _getAccount = () => 'Account 1';
let _store = null;
let _storeAccount = null;

/** Called from main.cjs → app.whenReady. */
function init(getAccountFn) { _getAccount = getAccountFn; }

function _getStore() {
    const acct = _getAccount();
    if (_store && _storeAccount === acct) return _store;
    _store = new Store({
        name: 'gemini-config',
        cwd: path.join(app.getPath('userData'), 'Data', acct),
    });
    _storeAccount = acct;
    return _store;
}

// ── One-time key migration (old plaintext store → keyManager vault) ───────────
(async () => {
    try {
        await new Promise(r => setTimeout(r, 500)); // wait for app ready
        const s = _getStore();
        const legacyKey = s.get('apiKey', '');
        if (legacyKey) { await keyManager.saveApiKey(legacyKey); s.delete('apiKey'); }
    } catch (_) { }
})();


const SYSTEM_INSTRUCTION = "You are Orbit AI, a professional and helpful educational assistant integrated directly into the student's Orbit app. Communicate clearly and concisely. Format responses in Markdown when helpful. Help with studying, note-taking, planning, and general knowledge.";
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const EXCLUDE_MODEL_PATTERNS = ['tts', 'audio', 'imagen', 'veo', 'embedding', 'aqa', 'robotics', 'computer-use', 'nano-banana', 'deep-research'];

// ── In-memory state ───────────────────────────────────────────────────────────
// Session-scoped history Map: sessionId → { history: [], pendingSummary: bool }
// Replaces the old single global conversationHistory to eliminate race conditions
// when multiple chat sessions are open or switching rapidly.
const sessionHistories = new Map();
let activeSessionId = null;   // UI convenience hint — read by get-gemini-history only
let activeAbortController = null; // for stream cancellation

function generateId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function getActiveModel() { return _getStore().get('activeModel', 'gemini-2.5-flash'); }
function getActiveModelLimit() { return _getStore().get('activeModelTokenLimit', 1000000); }
// null means unknown/not set — callers should fall back to providerCfg.supportsVision
function getActiveModelVision() { return _getStore().get('activeModelSupportsVision', null); }
// Reads activeModelProvider (set alongside model), falls back to legacy aiProvider key
function getActiveProvider() {
    return _getStore().get('activeModelProvider', _getStore().get('aiProvider', 'gemini'));
}

// ── Provider-agnostic key retrieval ───────────────────────────────────────────
async function getApiKeyForActiveProvider() {
    const provider = getActiveProvider();
    if (provider === 'puter') {
        const globalStore = new Store({ name: 'orbit-global' });
        const token = globalStore.get('puter_auth_token');
        if (!token) {
            const msg = 'Not signed into Puter. Please sign in via Settings → AI Centre.';
            const err = new Error(msg);
            err.structured = { friendly: msg, raw: msg };
            throw err;
        }
        return token;
    }
    if (provider === 'gemini') {
        return keyManager.getApiKey(); // throws if not set
    }
    const key = await keyManager.getProviderKey(provider);
    if (!key) {
        const msg = `No API key found for ${getProvider(provider).name}. Please add your key in Settings → Orbit AI.`;
        const err = new Error(msg);
        err.structured = { friendly: msg, raw: msg };
        throw err;
    }
    return key;
}

// ── Session persistence (SQLite) ──────────────────────────────────────────────
function saveCurrentSession(sessionId, tokenCount = 0, overrideTitle = null) {
    const entry = sessionHistories.get(sessionId);
    const history = entry?.history || [];
    if (!history.length) return;

    const existing = db.listSessions().find(s => s.id === sessionId);

    let rawTitle = overrideTitle;
    if (!rawTitle) {
        // Priority: 1) in-memory entry title, 2) DB existing title, 3) first message fallback
        rawTitle = entry?.title || existing?.title;
        if (!rawTitle || rawTitle === 'New Chat') {
            const firstUser = history.find(m => m.role === 'user');
            const firstUserText = firstUser?.parts?.find(p => p.text)?.text;
            rawTitle = firstUserText || 'Untitled chat';
        }
    }
    
    // Sync back to memory if we just resolved it
    if (entry && rawTitle) entry.title = rawTitle;
    const title = rawTitle.length > 60 ? rawTitle.slice(0, 57) + '\u2026' : rawTitle;
    const now = new Date().toISOString();
    const model = getActiveModel();
    const provider = getActiveProvider();
    const msgCount = history.filter(m => m.role === 'user').length;

    db.saveSession({
        id: sessionId,
        title,
        model,
        provider,
        createdAt: existing?.created_at || now,
        updatedAt: now,
        tokenCount,
        messageCount: msgCount,
        contextWindow: getActiveModelLimit(),
    }, history);
}

// ── Daily request self-tracker ────────────────────────────────────────────────
function getTodayKey() { return new Date().toISOString().slice(0, 10); }
function incrementDailyRequests() {
    const today = getTodayKey();
    const saved = _getStore().get('dailyRequests', { date: '', count: 0 });
    const count = saved.date === today ? saved.count + 1 : 1;
    _getStore().set('dailyRequests', { date: today, count });
    return count;
}
function getDailyRequests() {
    const today = getTodayKey();
    const saved = _getStore().get('dailyRequests', { date: '', count: 0 });
    return saved.date === today ? saved.count : 0;
}

// ── Quota headers ─────────────────────────────────────────────────────────────
function parseRateLimitHeaders(response) {
    const h = response.headers;
    const remainingReq = h.get('x-ratelimit-remaining-requests') ?? h.get('x-ratelimit-remaining');
    const limitReq = h.get('x-ratelimit-limit-requests') ?? h.get('x-ratelimit-limit');
    const resetReq = h.get('x-ratelimit-reset-requests') ?? h.get('x-ratelimit-reset');
    const remainingTok = h.get('x-ratelimit-remaining-tokens');
    const limitTok = h.get('x-ratelimit-limit-tokens');
    const resetTok = h.get('x-ratelimit-reset-tokens');
    const allHeaders = {};
    h.forEach((v, k) => { if (k.includes('ratelimit') || k.includes('quota')) allHeaders[k] = v; });
    if (Object.keys(allHeaders).length) console.log('[Gemini] Rate-limit headers:', allHeaders);
    if (remainingReq !== null || remainingTok !== null) {
        return {
            source: 'api',
            remainingRequests: remainingReq !== null ? parseInt(remainingReq) : null,
            limitRequests: limitReq !== null ? parseInt(limitReq) : null,
            resetRequests: resetReq,
            remainingTokens: remainingTok !== null ? parseInt(remainingTok) : null,
            limitTokens: limitTok !== null ? parseInt(limitTok) : null,
            resetTokens: resetTok,
        };
    }
    return null;
}

// ── API key (Gemini-only path, unchanged) ─────────────────────────────────────
async function getApiKey() { return keyManager.getApiKey(); }

// ── Error formatting ──────────────────────────────────────────────────────────
function friendlyApiError(httpStatus, errorJson, rawText) {
    const apiStatus = errorJson?.error?.status || '';
    const apiMessage = errorJson?.error?.message || '';
    const apiCode = errorJson?.error?.code || httpStatus;
    const raw = rawText || JSON.stringify(errorJson, null, 2);

    let retryHint = '';
    const retryDelay = errorJson?.error?.details?.find(d => d.retryDelay)?.retryDelay;
    if (retryDelay) {
        const secs = Math.ceil(parseFloat(retryDelay));
        retryHint = secs > 0 ? ` Try again in about ${secs} second${secs !== 1 ? 's' : ''}.` : '';
    } else {
        const m = apiMessage.match(/retry in (\d+(?:\.\d+)?)s/i);
        if (m) retryHint = ` Try again in about ${Math.ceil(parseFloat(m[1]))} seconds.`;
    }

    if (apiCode === 403 || apiStatus === 'PERMISSION_DENIED') {
        if (/billing|paid|payment|plan/i.test(apiMessage))
            return { friendly: 'This model requires a paid Gemini API plan.', upgradeUrl: 'https://aistudio.google.com/billing', raw };
        return { friendly: 'Access denied. Your API key may not have permission to use this model.', upgradeUrl: 'https://aistudio.google.com/billing', raw };
    }
    if (apiCode === 401 || apiStatus === 'UNAUTHENTICATED' || /API_KEY_INVALID|invalid api key/i.test(apiMessage))
        return { friendly: 'Your Gemini API key is invalid. Please update it in Settings → Orbit AI.', raw };
    if (apiCode === 429 || apiStatus === 'RESOURCE_EXHAUSTED') {
        const violations = errorJson?.error?.details?.find(d => d['@type']?.includes('QuotaFailure'))?.violations || [];
        const hasZeroLimit = violations.some(v => v.quotaValue === 0 || v.limit === 0) || /limit: 0/i.test(apiMessage);
        if (hasZeroLimit) return { friendly: 'This model is not available on your current plan.', upgradeUrl: 'https://aistudio.google.com/billing', raw };
        const hasDailyLimit = violations.some(v => /PerDay/i.test(v.quotaId || ''));
        if (hasDailyLimit) return { friendly: "You've hit your daily request limit. Your quota resets at midnight UTC.", raw };
        if (/free.tier|free_tier/i.test(apiMessage)) return { friendly: `You've reached your per-minute request limit.${retryHint || ' Please wait a moment.'}`, raw };
        return { friendly: `Request quota exceeded.${retryHint || ' Please wait before sending another message.'}`, raw };
    }
    if (apiCode === 503 || apiStatus === 'UNAVAILABLE')
        return { friendly: 'Orbit AI is currently experiencing high demand. Please try again shortly.', raw };
    if (apiCode === 400 || apiStatus === 'INVALID_ARGUMENT') {
        if (/MIME type|unsupported.*type/i.test(apiMessage))
            return { friendly: 'One of the files you attached has an unsupported format.', raw };
        return { friendly: `Invalid request: ${apiMessage || 'Please check your input and try again.'}`, raw };
    }
    return { friendly: 'Something went wrong while communicating with Orbit AI. Please try again.', raw };
}

/** Maps an HTTP status code to a structured validation result for the validate-provider-key handler. */
function parseValidationStatus(providerName, httpStatus, errorJson, raw) {
    const apiMsg = errorJson?.error?.message || errorJson?.message || '';
    if (httpStatus === 401)
        return { valid: false, status: 'invalid_key', friendly: `Key rejected — double-check your ${providerName} key.` };
    if (httpStatus === 403) {
        if (/billing|credit|plan/i.test(apiMsg))
            return { valid: false, status: 'no_credits', friendly: `Key valid but your ${providerName} account has no credits or lacks access to this model.` };
        return { valid: false, status: 'no_permission', friendly: `Key valid but lacks permissions on ${providerName}. Check the key's scopes.` };
    }
    if (httpStatus === 429)
        return { valid: true, status: 'rate_limited', friendly: `Key is valid but rate-limited by ${providerName}. Wait a moment and try again.` };
    if (httpStatus === 402)
        return { valid: false, status: 'no_credits', friendly: `Your ${providerName} account has insufficient credits.` };
    if (httpStatus >= 500)
        return { valid: true, status: 'provider_down', friendly: `${providerName} is having server issues. Your key is probably fine — try again later.` };
    return { valid: false, status: 'unknown', friendly: `Unexpected response from ${providerName} (HTTP ${httpStatus}). ${apiMsg || ''}`.trim() };
}

/**
 * User-friendly error messages for non-Gemini (OpenAI-compatible + Anthropic) providers.
 * Keeps parity with the Gemini version above.
 */
function friendlyApiErrorUniversal(providerName, httpStatus, errorJson, rawText) {
    const raw = rawText || JSON.stringify(errorJson, null, 2);
    const apiMsg = errorJson?.error?.message || errorJson?.message || '';

    if (httpStatus === 401)
        return { friendly: `Your ${providerName} API key is invalid or has been revoked. Please update it in Settings → Orbit AI.\n\nProvider Error: ${apiMsg || raw}`, raw };
    if (httpStatus === 403) {
        if (/billing|credit|payment|plan|quota/i.test(apiMsg))
            return { friendly: `Your ${providerName} account doesn't have access to this model. Check your plan or credits.`, raw };
        return { friendly: `Your ${providerName} key lacks permission for this request. Check the key's scopes.`, raw };
    }
    if (httpStatus === 429) {
        if (/credit|balance|insufficient/i.test(apiMsg))
            return { friendly: `Your ${providerName} account has run out of credits. Top up your account to continue.`, raw };
        return { friendly: `You've hit ${providerName}'s rate limit. Wait a moment and try again.`, raw };
    }
    if (httpStatus === 402)
        return { friendly: `Your ${providerName} account has insufficient credits. Top up your account to continue.`, raw };
    if (httpStatus >= 500)
        return { friendly: `${providerName} is currently experiencing issues. Please try again shortly.`, raw };
    if (httpStatus === 400) {
        if (/context length|max_tokens|token/i.test(apiMsg))
            return { friendly: `Your message is too long for this model. Try a shorter input or switch to a model with a larger context window.`, raw };
        if (apiMsg) return { friendly: `Request error from ${providerName}: ${apiMsg}`, raw };
        return { friendly: `Bad request to ${providerName}: Please check your input.`, raw };
    }
    return { friendly: `Something went wrong with ${providerName}. Please try again. ${apiMsg ? '(' + apiMsg + ')' : ''}`.trim(), raw };
}

// ── Think-tag stripper ───────────────────────────────────────────────────────
// Strips <think>...</think> reasoning blocks from streamed AI responses.
// Because the tags may arrive split across multiple chunks, this class maintains
// state across calls and only emits text that lies outside those blocks.
class ThinkStripper {
    constructor() {
        this._buf = '';   // accumulated un-emitted text
        this._inThink = false; // currently inside a <think> block
    }

    /**
     * Feed a new chunk of text. Returns the portion safe to display (may be '').
     */
    feed(text) {
        this._buf += text;
        let out = '';

        while (true) {
            if (this._inThink) {
                // Look for closing tag
                const closeIdx = this._buf.indexOf('</think>');
                if (closeIdx === -1) {
                    // Still inside <think>, buffer everything and wait
                    break;
                }
                // Skip past the closing tag
                this._buf = this._buf.slice(closeIdx + 8);
                this._inThink = false;
                // Strip a single leading newline that models often emit after the tag
                if (this._buf.startsWith('\n')) this._buf = this._buf.slice(1);
            } else {
                // Look for opening tag
                const openIdx = this._buf.indexOf('<think>');
                if (openIdx === -1) {
                    // No <think> in the buffer.
                    // We only need to hold back characters that could potentially form the start of '<think>'.
                    // For simplicity and safety, we check if the end of the buffer matches a prefix of '<think>'.
                    let hold = 0;
                    for (let i = Math.min(6, this._buf.length); i > 0; i--) {
                        if ('<think>'.startsWith(this._buf.slice(-i))) {
                            hold = i;
                            break;
                        }
                    }
                    if (this._buf.length > hold) {
                        out += this._buf.slice(0, this._buf.length - hold);
                        this._buf = this._buf.slice(this._buf.length - hold);
                    }
                    break;
                }
                // Emit everything before <think>
                out += this._buf.slice(0, openIdx);
                this._buf = this._buf.slice(openIdx + 7); // skip '<think>'
                this._inThink = true;
            }
        }

        return out;
    }

    /** Flush remaining buffered text (call at stream end). */
    flush() {
        if (this._inThink) { this._buf = ''; this._inThink = false; return ''; }
        const out = this._buf;
        if (out === '<think>' || out.startsWith('<think>')) return '';
        this._buf = '';
        return out;
    }
}

/** Strip <think>...</think> blocks from an already-complete (non-streamed) string. */
function stripThinkTags(text) {
    return (text || '').replace(/<think>[\s\S]*?<\/think>\n?/g, '').trim();
}

// ── User parts builder ────────────────────────────────────────────────────────
function buildUserParts(text, attachments = []) {
    const parts = [];
    if (text && text.trim()) parts.push({ text });
    for (const att of attachments)
        parts.push({ inline_data: { mime_type: att.mimeType, data: att.data } });
    return parts;
}

// ── Model filtering ───────────────────────────────────────────────────────────
function isChatModel(model) {
    const id = (model.name || '').replace('models/', '');
    if (EXCLUDE_MODEL_PATTERNS.some(p => id.includes(p))) return false;
    return (model.supportedGenerationMethods || []).includes('generateContent');
}

// ── IPC setup ─────────────────────────────────────────────────────────────────
function setupGeminiChat() {

    // ── One-time SQLite migration from electron-store ──────────────────────
    try {
        const oldSessions = _getStore().get('chatSessions', []);
        if (oldSessions.length > 0) {
            const migrated = db.migrateFromStore(oldSessions);
            if (migrated > 0) _getStore().delete('chatSessions'); // clear after successful migration
        }
    } catch (e) { console.warn('[Chat] Migration failed:', e.message); }

    // ── API key management ─────────────────────────────────────────────────
    ipcMain.handle('has-gemini-api-key', async () => keyManager.hasApiKey());
    ipcMain.handle('get-gemini-api-key', async () => {
        try {
            return await keyManager.getApiKey();
        } catch {
            return '';
        }
    });
    ipcMain.handle('set-gemini-api-key', async (_, key) => {
        if (typeof key !== 'string' || !key.trim()) {
            // Handle removal
            if (key === '') {
                await keyManager.deleteApiKey();
                _getStore().delete('apiKey');
                return { success: true };
            }
            return { success: false, error: 'Invalid key' };
        }
        const result = await keyManager.saveApiKey(key);
        _getStore().delete('apiKey');
        return result;
    });
    ipcMain.handle('delete-gemini-api-key', async () => keyManager.deleteApiKey());

    // ── Model management ──────────────────────────────────────────────────────
    ipcMain.handle('get-gemini-probe-setting', () => _getStore().get('probeGeminiModels', true));
    ipcMain.handle('set-gemini-probe-setting', (_, val) => _getStore().set('probeGeminiModels', val));
    ipcMain.handle('get-gemini-model', () => getActiveModel());
    ipcMain.handle('set-gemini-model', (_, modelId, opts = {}) => {
        if (typeof modelId !== 'string') return { success: false };
        const preserveHistory = opts?.preserveHistory === true;
        const inputTokenLimit = opts?.inputTokenLimit;
        
        // Find the provider for this model to ensure activeModelProvider is accurate
        let provider = opts?.provider;
        if (!provider) {
            // Find which provider claims this model in fallback list, default to gemini
            const { PROVIDERS, PROVIDER_ORDER } = require('./aiProviders.cjs');
            provider = 'gemini';
            for (const pid of PROVIDER_ORDER) {
                if (pid === 'gemini') continue;
                const p = PROVIDERS[pid];
                if (p && p.fallbackModels && p.fallbackModels.some(m => m.id === modelId)) {
                    provider = pid; break;
                }
            }
        }
        
        _getStore().set('activeModel', modelId);
        _getStore().set('activeModelProvider', provider);
        if (inputTokenLimit != null) _getStore().set('activeModelTokenLimit', inputTokenLimit);
        if (opts?.supportsVision != null) {
            _getStore().set('activeModelSupportsVision', opts.supportsVision);
        } else {
            _getStore().delete('activeModelSupportsVision');
        }
        
        if (!preserveHistory) {
            // Hard clear: remove session from Map so new conversation starts fresh
            if (activeSessionId) {
                sessionHistories.delete(activeSessionId);
                activeSessionId = null;
            }
        } else if (activeSessionId && sessionHistories.has(activeSessionId)) {
            // Model switched mid-chat: mark session as needing summary re-evaluation
            // against the new model's budget on the next message send.
            const entry = sessionHistories.get(activeSessionId);
            entry.pendingSummary = true;
            console.log(`[Chat] Model switched to ${modelId} — session ${activeSessionId} marked for budget re-evaluation`);
        }
        return { success: true };
    });

    // \u2500\u2500 List models from ALL providers with saved keys (aggregated) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
    ipcMain.handle('list-available-models', async () => {
        const allModels = [];

        // Helper: Format raw model ID to human readable official name
        function formatModelName(id, originalName) {
            if (!id) return originalName || '';
            let name = id;

            // Known specific ones
            if (name.includes('gpt-4o-mini')) return 'GPT-4o Mini';
            if (name.includes('gpt-4o')) return 'GPT-4o';
            if (name.includes('gpt-4-turbo')) return 'GPT-4 Turbo';
            if (name.includes('gpt-4')) return 'GPT-4';
            if (name.includes('gpt-3.5')) return 'GPT-3.5 Turbo';
            if (name.includes('claude-3-5-sonnet')) return 'Claude 3.5 Sonnet';
            if (name.includes('claude-3-opus')) return 'Claude 3 Opus';
            if (name.includes('claude-3-sonnet')) return 'Claude 3 Sonnet';
            if (name.includes('claude-3-haiku')) return 'Claude 3 Haiku';
            if (name.match(/^gemini-1\.5-pro/i)) return 'Gemini 1.5 Pro';
            if (name.match(/^gemini-1\.5-flash/i)) return 'Gemini 1.5 Flash';
            if (name.match(/^gemini-1\.0-pro/i)) return 'Gemini 1.0 Pro';
            if (name.includes('mixtral-8x7b')) return 'Mixtral 8x7B';
            if (name.includes('mixtral-8x22b')) return 'Mixtral 8x22B';
            if (name.match(/llama-?3\.1-?70b/i)) return 'Llama 3.1 70B';
            if (name.match(/llama-?3\.1-?8b/i)) return 'Llama 3.1 8B';
            if (name.match(/llama-?3\.3-?70b/i)) return 'Llama 3.3 70B';
            if (name.match(/llama-?4-scout/i)) return 'Llama 4 Scout ' + (name.match(/(\d+b)/i)?.[0]?.toUpperCase() || '');
            if (name.match(/llama-?3-?70b/i)) return 'Llama 3 70B';
            if (name.match(/llama-?3-?8b/i)) return 'Llama 3 8B';
            if (name.match(/deepseek-chat/i)) return 'DeepSeek Chat';
            if (name.match(/deepseek-coder/i)) return 'DeepSeek Coder';
            if (name.includes('gemma-7b')) return 'Gemma 7B';
            if (name.includes('gemma-2b')) return 'Gemma 2B';
            if (name.includes('qwen3')) return 'Qwen 3 ' + (name.match(/(\d+b)/i)?.[0]?.toUpperCase() || '');
            if (name.includes('kimi-k2')) return 'Kimi K2';
            if (name.includes('orpheus-v1')) return 'Orpheus v1';
            if (name.includes('gpt-oss')) return 'GPT OSS ' + (name.match(/(\d+b)/i)?.[0]?.toUpperCase() || '');
            if (name.includes('compound-mini')) return 'Compound Mini';
            if (name.includes('compound')) return 'Compound';

            // General cleanup fallback
            // Strip org prefix like meta-llama/
            if (name.includes('/')) name = name.split('/').pop();

            name = name
                .replace(/-/g, ' ')
                .replace(/_/g, ' ')
                .replace(/\b(preview|instruct|chat|hf|\d{4}-\d{2}-\d{2}|\d{8}|\d{4,})\b/gi, '') // Remove dates like 20240229, suffix trailing numbers (like groq 8192)
                .trim()
                .replace(/\s+/g, ' ');

            // Title Case
            name = name.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

            return name || originalName || id;
        }

        // Helper: fetch OpenAI-compatible model list for a provider
        async function fetchOpenAIModels(providerCfg, apiKey) {
            if (!providerCfg.supportsModelList) return [];

            // Patterns that identify non-chat models across all providers (used for non-Mistral)
            const EXCLUDE_PATTERNS = [
                'whisper', 'tts', 'dall-e', 'embedding', 'embed', 'moderation',
                'audio', 'asr', 'speech', 'transcri', 'translate', 'vision-only',
                'rerank', 'guard', 'safety', 'reward', 'ocr', 'codestral', 'ministral',
                'image-alpha', 'pixtral-12b',
            ];
            const isChatCapable = (id = '') => {
                const lower = id.toLowerCase();
                return !EXCLUDE_PATTERNS.some(p => lower.includes(p));
            };

            try {
                const res = await fetch(`${providerCfg.baseURL}/models`, {
                    headers: { 'Authorization': `Bearer ${apiKey}` },
                    signal: AbortSignal.timeout(API_MODEL_FETCH_TIMEOUT_MS),
                });
                if (!res.ok) {
                    console.error(`[DEBUG] API fetch failed for ${providerCfg.id}: ${res.status} ${res.statusText}`);
                    try { const errBody = await res.text(); console.error(`[DEBUG] Err body: ${errBody}`); } catch {}
                    return [];
                }
                const data = await res.json();
                const rawModels = data.data || data.models || data.results || [];
                if (!rawModels.length) return [];
                return rawModels
                    .filter(m => {
                        const id = m.id || m.name || '';
                        if (providerCfg.id === 'mistral') {
                            // Use Mistral's structured capability flags instead of string-pattern exclusions.
                            if (m.archived === true) return false;                      // retired model
                            if (m.deprecation != null) return false;                    // deprecated — skip entirely
                            if (m.capabilities?.completion_chat === false) return false; // FIM/embedding/non-chat
                            return true;
                        }
                        if (!isChatCapable(id)) return false;
                        if (providerCfg.id === 'together') return /(chat|instruct|causal)/i.test(m.display_type || m.type || 'chat');
                        return true;
                    })
                    .map(m => {
                        const rawId = m.id || m.name || m.model_name;
                        const originalName = m.display_name || rawId;
                        const entry = {
                            id: rawId,
                            displayName: formatModelName(rawId, originalName),
                            inputTokenLimit: m.max_context_length || m.context_length || m.context_window || m.max_tokens || null,
                            outputTokenLimit: m.max_completion_tokens || m.max_output_tokens || null,
                            available: true,
                            
                            // UI Tooltip Capability Fields
                            description: m.description || null,
                            webSearch: null,
                            mediaImageIn: null,
                            mediaImageOut: null,
                            mediaOtherIn: null,
                            mediaOtherOut: null,
                        };
                        
                        // Parse Mistral capabilities if present
                        if (providerCfg.id === 'mistral') {
                            const caps = m.capabilities || {};
                            entry.supportsVision = caps.vision === true;
                            entry.mediaImageIn = caps.vision === true;
                            entry.mediaImageOut = false;          
                            entry.webSearch = false;              
                            entry.mediaOtherIn = false;           
                            entry.mediaOtherOut = false;
                        } else if (providerCfg.id === 'openai' || rawId.includes('gpt-4o') || rawId.includes('o1') || rawId.includes('o3')) {
                            const isVision = rawId.includes('gpt-4o') || rawId.includes('gpt-4-turbo');
                            entry.supportsVision = isVision;
                            entry.mediaImageIn = isVision;
                            entry.mediaImageOut = false;
                            entry.webSearch = false;
                            entry.mediaOtherIn = false;
                            entry.mediaOtherOut = false;
                        } else if (providerCfg.id === 'anthropic' || rawId.includes('claude-3')) {
                            entry.supportsVision = true;
                            entry.mediaImageIn = true;
                            entry.mediaImageOut = false;
                            entry.webSearch = false;
                            entry.mediaOtherIn = false;
                            entry.mediaOtherOut = false;
                        } else if (providerCfg.id === 'groq') {
                            entry.supportsVision = rawId.includes('vision') || rawId.includes('pixtral') || rawId.includes('llama-3.2');
                            entry.mediaImageIn = entry.supportsVision;
                            entry.mediaImageOut = false;
                            entry.webSearch = false;
                            entry.mediaOtherIn = false;
                            entry.mediaOtherOut = false;
                        } else {
                            // Default configuration for generic fallback models
                            entry.supportsVision = providerCfg.supportsVision === true || rawId.includes('vision');
                            entry.mediaImageIn = entry.supportsVision;
                            entry.mediaImageOut = false;
                            entry.webSearch = false;
                            entry.mediaOtherIn = false;
                            entry.mediaOtherOut = false;
                        }
                        return entry;
                    })
                    .filter(m => m.id);
            } catch {
                return [];
            }
        }

        // Helper: Probe a single OpenAI-compatible or Anthropic model to ensure it is functional
        async function probeOpenAIModel(model, providerCfg, apiKey) {
            try {
                let url, body, headers;
                
                if (providerCfg.format === 'anthropic') {
                    url = `${providerCfg.baseURL}/v1/messages`;
                    headers = {
                        'x-api-key': apiKey,
                        'anthropic-version': '2023-06-01',
                        'content-type': 'application/json'
                    };
                    body = JSON.stringify({
                        model: model.id,
                        messages: [{ role: 'user', content: '.' }],
                        max_tokens: 1
                    });
                } else {
                    url = `${providerCfg.baseURL}/chat/completions`;
                    headers = {
                        'Authorization': `Bearer ${apiKey}`,
                        'content-type': 'application/json'
                    };
                    body = JSON.stringify({
                        model: model.id,
                        messages: [{ role: 'user', content: '.' }],
                        max_tokens: 1
                    });
                }

                const r = await fetch(url, { 
                    method: 'POST', 
                    headers, 
                    body, 
                    signal: AbortSignal.timeout(API_VALIDATION_PROBE_TIMEOUT_MS || 5000) 
                });
                
                if (r.ok) return { ...model, available: true, provider: providerCfg.id, providerName: providerCfg.name };
                
                const raw = await r.text();
                let errJson = {};
                try { errJson = JSON.parse(raw); } catch (_) {}
                const code = r.status;
                const message = errJson?.error?.message || '';

                if (code === 404) return null;
                if (code === 401 || code === 403) return null; // Invalid key or forbidden
                
                // Rate limits usually mean the model is functional but we are over quota. 
                // We keep it unless it explicitly says we have 0 quota.
                if (code === 429) {
                    if (/limit: 0/i.test(message) || /insufficient_quota/i.test(errJson?.error?.code)) return null;
                    return { ...model, available: true, provider: providerCfg.id, providerName: providerCfg.name };
                }
                
                // If it failed for another reason (e.g. 400 Bad Request, context length, invalid payload),
                // it means Authentication SUCCEEDED but our minimal payload was rejected.
                // Since the key is valid and connected, we assume the model is functional!
                return { ...model, available: true, provider: providerCfg.id, providerName: providerCfg.name };
            } catch {
                // Timeouts or network errors: conservatively keep the model
                return { ...model, available: true, provider: providerCfg.id, providerName: providerCfg.name };
            }
        }

        // \u2500\u2500 GEMINI (unchanged probe logic) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
        let geminiKey = null;
        try { geminiKey = await keyManager.getApiKey(); } catch { /* no key */ }
        if (geminiKey) {
            try {
                const res = await fetch(`${GEMINI_API_BASE}/models?key=${geminiKey}&pageSize=200`);
                const data = await res.json();
                const geminiRaw = (data.models || [])
                    .filter(m => !m.name.endsWith('-latest'))
                    .filter(m => isChatModel(m))
                    .map(m => {
                        const rawId = m.name.replace('models/', '');
                        return {
                            id: rawId,
                            displayName: formatModelName(rawId, m.displayName || rawId),
                            inputTokenLimit: m.inputTokenLimit || 1000000,
                            outputTokenLimit: m.outputTokenLimit || 8192,
                            supportsSystemInstruction: !(m.name || '').includes('gemma'),
                            
                            // UI Tooltip Capability Fields
                            description: m.description || null,
                            // Grounding with Google Search is supported via the Gemini API
                            webSearch: rawId.includes('gemma') ? false : true,
                            // All Gemini 1.5+ and 2.0+ models support multimodal input
                            mediaImageIn: rawId.includes('gemma') ? false : true, 
                            mediaImageOut: false, // Standard endpoint doesn't return generated images natively yet
                            // Gemini natively supports Audio & Video understanding
                            mediaOtherIn: rawId.includes('gemma') ? false : 'Audio, Video',
                            mediaOtherOut: false,
                        };
                    });

                // Probe each Gemini model (existing behaviour)
                async function probeOne(model) {
                    try {
                        const r = await fetch(
                            `${GEMINI_API_BASE}/models/${model.id}:generateContent?key=${geminiKey}`,
                            { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: '.' }] }], generationConfig: { maxOutputTokens: 1, temperature: 0 } }), signal: AbortSignal.timeout(API_VALIDATION_PROBE_TIMEOUT_MS) }
                        );
                        if (r.ok) return { ...model, available: true, provider: 'gemini', providerName: 'Gemini' };
                        const raw = await r.text(); let errJson = {};
                        try { errJson = JSON.parse(raw); } catch (_) { }
                        const status = errJson?.error?.status || ''; const code = errJson?.error?.code || r.status; const message = errJson?.error?.message || '';
                        if (code === 404 || status === 'NOT_FOUND') return null;
                        if ((code === 403 || status === 'PERMISSION_DENIED') && /billing|paid|payment|plan/i.test(message)) return null;
                        if (code === 429 || status === 'RESOURCE_EXHAUSTED') {
                            const violations = errJson?.error?.details?.find(d => d['@type']?.includes('QuotaFailure'))?.violations || [];
                            const hasZeroLimit = violations.some(v => v.quotaValue === 0 || v.limit === 0) || /limit: 0/i.test(message);
                            return hasZeroLimit ? null : { ...model, available: true, provider: 'gemini', providerName: 'Gemini' };
                        }
                        return { ...model, available: true, provider: 'gemini', providerName: 'Gemini' };
                    } catch { return { ...model, available: true, provider: 'gemini', providerName: 'Gemini' }; }
                }

                const probeSetting = _getStore().get('probeGeminiModels', true);
                if (probeSetting) {
                    const probeResults = await Promise.allSettled(geminiRaw.map(m => probeOne(m)));
                    const probed = probeResults.filter(r => r.status === 'fulfilled' && r.value !== null).map(r => r.value);
                    allModels.push(...probed);
                } else {
                    allModels.push(...geminiRaw.map(m => ({ ...m, available: true, provider: 'gemini', providerName: 'Gemini' })));
                }
            } catch (e) { console.warn('[AI] Gemini model list failed:', e.message); }
        }

        // \u2500\u2500 All other providers (parallel) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
        const nonGeminiProviders = PROVIDER_ORDER.filter(id => id !== 'gemini').map(id => PROVIDERS[id]);
        await Promise.allSettled(nonGeminiProviders.map(async (providerCfg) => {
            const apiKey = await keyManager.getProviderKey(providerCfg.id).catch(() => null);
            if (!apiKey) return; // no key saved for this provider, skip

            let models = [];
            if (providerCfg.format === 'anthropic') {
                // Anthropic has a live GET /v1/models endpoint (requires custom headers)
                try {
                    // Paginate to get all models (default limit is 20, max 1000)
                    let allAnthropicModels = [];
                    let afterId = null;
                    const EXCLUDE_PATTERNS_ANTHROPIC = ['legacy', 'test', 'instant'];
                    do {
                        const url = new URL(`${providerCfg.baseURL}/v1/models`);
                        url.searchParams.set('limit', '100');
                        if (afterId) url.searchParams.set('after_id', afterId);
                        
                        const res = await fetch(url.toString(), {
                            headers: {
                                'x-api-key': apiKey,
                                'anthropic-version': '2023-06-01',
                            },
                            signal: AbortSignal.timeout(API_MODEL_FETCH_TIMEOUT_MS),
                        });
                        if (!res.ok) break;
                        const data = await res.json();
                        const batch = (data.data || []).filter(m => {
                            const id = (m.id || '').toLowerCase();
                            return !EXCLUDE_PATTERNS_ANTHROPIC.some(p => id.includes(p));
                        }).map(m => ({
                            id: m.id,
                            displayName: m.display_name || formatModelName(m.id, m.id),
                            inputTokenLimit: null, // Anthropic API doesn't return this per-model
                            outputTokenLimit: null,
                            available: true,
                        }));
                        allAnthropicModels.push(...batch);
                        afterId = data.has_more ? data.last_id : null;
                    } while (afterId);
                    
                    models = allAnthropicModels.length > 0 ? allAnthropicModels : [];
                } catch {
                    models = [];
                }
            } else {
                models = await fetchOpenAIModels(providerCfg, apiKey);
            }

            // Probe each model to ensure connectivity
            const pLimit = 5; // Process in small batches to respect basic rate limits
            for (let i = 0; i < models.length; i += pLimit) {
                const batch = models.slice(i, i + pLimit);
                const probeResults = await Promise.allSettled(batch.map(m => probeOpenAIModel(m, providerCfg, apiKey)));
                const probed = probeResults.filter(r => r.status === 'fulfilled' && r.value !== null).map(r => r.value);
                allModels.push(...probed);
            }
        }));

        return allModels;
    });

    // \u2500\u2500 Validate a provider key (format regex + live connectivity check) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
    ipcMain.handle('validate-provider-key', async (_, { provider, key }) => {
        // [TESTING_BYPASS] Temporarily bypass validation for deepseek
        if (provider === 'deepseek') {
            return { valid: true, status: 'connected', friendly: 'Validation bypassed for testing.' };
        }

        if (!key || typeof key !== 'string' || !key.trim()) {
            return { valid: false, status: 'empty', friendly: 'Please enter an API key.' };
        }
        const trimmed = key.trim();
        const providerCfg = getProvider(provider);

        // 1. Format check (instant, no network)
        if (providerCfg.keyPattern) {
            const pattern = new RegExp(providerCfg.keyPattern);
            if (!pattern.test(trimmed)) {
                return {
                    valid: false,
                    status: 'bad_format',
                    friendly: `This doesn\u2019t look like a valid ${providerCfg.name} key. Expected format: ${providerCfg.keyPlaceholder}`,
                };
            }
        }

        // 2. Live connectivity check
        try {
            if (provider === 'gemini') {
                // Cheapest Gemini call: list models
                const res = await fetch(`${GEMINI_API_BASE}/models?key=${trimmed}&pageSize=1`, { signal: AbortSignal.timeout(API_VALIDATION_TIMEOUT_MS) });
                if (res.ok) return { valid: true, status: 'connected', friendly: 'Connected \u2014 key is valid!' };
                const raw = await res.text(); let errJson = {};
                try { errJson = JSON.parse(raw); } catch (_) { }
                const code = errJson?.error?.code || res.status;
                if (code === 401 || code === 400) return { valid: false, status: 'invalid_key', friendly: 'Key rejected by Google \u2014 double-check it.' };
                if (code === 403) return { valid: false, status: 'no_permission', friendly: 'Key valid but lacks API access \u2014 enable Gemini API at aistudio.google.com.' };
                if (code === 429) return { valid: true, status: 'rate_limited', friendly: 'Key is valid but currently rate-limited. Try again in a moment.' };
                if (code >= 500) return { valid: true, status: 'provider_down', friendly: 'Google AI is having issues \u2014 your key is probably fine.' };
                return { valid: true, status: 'connected', friendly: 'Key accepted.' };

            } else if (providerCfg.format === 'anthropic') {
                // Cheapest Anthropic call: minimal POST (no public /models endpoint)
                const res = await fetch(`${providerCfg.baseURL}/v1/messages`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-api-key': trimmed,
                        'anthropic-version': '2023-06-01',
                    },
                    body: JSON.stringify({
                        model: 'claude-3-5-haiku-20241022',
                        max_tokens: 1,
                        messages: [{ role: 'user', content: 'Hi' }],
                    }),
                    signal: AbortSignal.timeout(API_VALIDATION_PROBE_TIMEOUT_MS),
                });
                if (res.ok || res.status === 400) return { valid: true, status: 'connected', friendly: 'Connected \u2014 key is valid!' };
                const raw = await res.text(); let errJson = {};
                try { errJson = JSON.parse(raw); } catch (_) { }
                return parseValidationStatus(providerCfg.name, res.status, errJson, raw);

            } else if (providerCfg.id === 'openrouter') {
                // OpenRouter blocks /models without proper auth or sometimes returns weird statuses.
                // We'll validate using a minimal dummy chat completion instead.
                const res = await fetch(`${providerCfg.baseURL}/chat/completions`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${trimmed}`,
                        'HTTP-Referer': 'https://orbitstudy.app', 
                        'X-Title': 'Orbit Study'
                    },
                    body: JSON.stringify({
                        model: providerCfg.defaultModel,
                        max_tokens: 1,
                        messages: [{ role: 'user', content: 'Hi' }],
                    }),
                    signal: AbortSignal.timeout(API_VALIDATION_PROBE_TIMEOUT_MS),
                });
                
                // HTTP 400 "Bad Request", HTTP 404 "Not Found", or HTTP 422 "Unprocessable Entity" usually means the payload/model was bad, but the key auth SUCCEEDED
                if (res.ok || res.status === 400 || res.status === 404 || res.status === 422) return { valid: true, status: 'connected', friendly: 'Connected \u2014 key is valid!' };
                const raw = await res.text(); let errJson = {};
                try { errJson = JSON.parse(raw); } catch (_) { }
                return parseValidationStatus(providerCfg.name, res.status, errJson, raw);

            } else {
                // OpenAI-compatible standard fallback: GET /models is free and returns 401 on bad key
                const res = await fetch(`${providerCfg.baseURL}/models`, {
                    headers: { 'Authorization': `Bearer ${trimmed}` },
                    signal: AbortSignal.timeout(API_VALIDATION_TIMEOUT_MS),
                });
                if (res.ok) return { valid: true, status: 'connected', friendly: `Connected \u2014 ${providerCfg.name} key is valid!` };
                const raw = await res.text(); let errJson = {};
                try { errJson = JSON.parse(raw); } catch (_) { }
                return parseValidationStatus(providerCfg.name, res.status, errJson, raw);
            }
        } catch (e) {
            const isTimeout = e.name === 'TimeoutError' || e.name === 'AbortError';
            const statusMsg = isTimeout
                ? `Couldn’t reach ${providerCfg.name} — request timed out.`
                : `Couldn’t reach ${providerCfg.name}.`;

            if (trimmed.length >= 20) {
                return {
                    valid: true,
                    status: 'unreachable',
                    friendly: `${statusMsg} Saved offline!`
                };
            }

            return {
                valid: false,
                status: 'unreachable',
                friendly: `${statusMsg} Check your internet connection.`
            };
        }
    });



    // ── Token counting ─────────────────────────────────────────────────────
    // For Gemini: use the official countTokens API (exact).
    // For all other providers: use the Active Learner's estimated ratio.
    ipcMain.handle('count-gemini-tokens', async (_, { text = '', attachments = [], sessionId } = {}) => {
        const provider = getActiveProvider();
        const sid = sessionId || activeSessionId;
        const history = (sid && sessionHistories.get(sid)?.history) || [];
        if (provider === 'gemini') {
            try {
                const apiKey = await getApiKey(); const model = getActiveModel();
                const extraParts = buildUserParts(text, attachments);
                const contents = extraParts.length > 0 ? [...history, { role: 'user', parts: extraParts }] : history;
                const res = await fetch(`${GEMINI_API_BASE}/models/${model}:countTokens?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents }) });
                const data = await res.json();
                const count = data.totalTokens || 0;
                // Feed this exact count to the learner as a pre-call sample
                const charLen = JSON.stringify(contents).length;
                if (count > 0) activeLearner.learn(model, { promptTokens: count, charLength: charLen });
                return { totalTokens: count, exact: true };
            } catch (e) {
                // Rough estimate fallback using learner ratio
                const model = getActiveModel();
                const charLen = JSON.stringify(history).length;
                const est = activeLearner.estimateTokens(model, charLen);
                return { totalTokens: est ?? 0, exact: false };
            }
        }
        // Non-Gemini: estimate using learner ratio
        const model = getActiveModel();
        const extraParts = buildUserParts(text, attachments);
        const fullHistory = extraParts.length > 0 ? [...history, { role: 'user', parts: extraParts }] : history;
        const charLen = JSON.stringify(fullHistory).length;
        const est = activeLearner.estimateTokens(model, charLen);
        return { totalTokens: est ?? 0, exact: false };
    });

    ipcMain.handle('start-gemini-chat', async () => {
        try {
            await getApiKeyForActiveProvider(); // works for all providers, not just Gemini
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    });

    // ── Cancel active stream ───────────────────────────────────────────────────
    ipcMain.on('cancel-gemini-message', () => {
        if (activeAbortController) {
            activeAbortController.abort();
            activeAbortController = null;
        }
    });

    // ── Edit message: truncate history and re-run send pipeline ───────────────
    ipcMain.handle('edit-message', async (event, { sessionId, messageIndex, newContent }) => {
        const send = (ch, data) => { if (!event.sender.isDestroyed()) event.sender.send(ch, data); };

        // 1) Get session entry — reload from DB if evicted from memory
        if (!sessionHistories.has(sessionId)) {
            const loaded = db.loadSession(sessionId);
            if (!loaded) {
                return { success: false, error: 'Session not found in memory' };
            }
            sessionHistories.set(sessionId, { history: loaded.history || [], pendingSummary: false });
        }
        const entry = sessionHistories.get(sessionId);

        // 2) Truncate history to messageIndex (exclusive) and append new user message
        const truncated = entry.history.slice(0, messageIndex);
        truncated.push({ role: 'user', parts: [{ text: newContent }] });
        entry.history = truncated;
        sessionHistories.set(sessionId, entry);
        activeSessionId = sessionId;

        // 3) Persist truncated history to SQLite immediately
        saveCurrentSession(sessionId, 0);

        // 4) Invalidate stale context summary if the edit predates the cutoff
        const summaryCutoff = db.getSummaryCutoff(sessionId);
        if (summaryCutoff !== null && messageIndex <= summaryCutoff) {
            db.saveSessionSummary(sessionId, null);
            db.saveSummaryCutoff(sessionId, null);
        }

        // 5) Re-emit the send event to go through the exact same send pipeline,
        //    passing sessionId so the handler picks up our already-truncated history.
        //    We fake the IPC event's sender with the real one so chunk events go to the right window.
        event.sender.emit('send-gemini-message-internal'); // noop, just for clarity
        const fakePayload = { text: newContent, attachments: [], useWebSearch: false, sessionId };

        // Directly invoke the same logic that send-gemini-message uses
        // by emitting on ipcMain — but that would require a second listener,
        // so instead we capture the handler function via a module-level ref.
        if (typeof _sendMessageHandler === 'function') {
            _sendMessageHandler(event, fakePayload);
        }

        return { success: true };
    });

// ── Title Extraction Helper ──────────────────────────────────────────────────

/**
 * Given the full AI response, extracts the chat_title JSON block,
 * saves the title, and returns the cleaned response (title block removed).
 * Returns the original string unchanged if no title block is found.
 */
function tryExtractLazyTitle(fullResponse, entry, sessionId, tokenCount, sendFn) {
    if (!fullResponse || entry.titleExtracted) return fullResponse;

    // Match the JSON block with or without fenced code block wrapper.
    // Accepts both {"chat_title":".."} and ```json\n{..}\n``` forms.
    // We grab the LAST occurrence so conversational preamble doesn't confuse us.
    let match = null;

    // 1) Try fenced block first: ```(json)?\n{...}\n```
    const fencedRe = /```(?:json)?\s*(\{[^{}]*"chat_title"\s*:\s*"([^"]+)"[^{}]*\})\s*```/gi;
    let m;
    while ((m = fencedRe.exec(fullResponse)) !== null) match = m;

    // 2) Fall back to bare JSON object
    if (!match) {
        const bareRe = /(\{[^{}]*"chat_title"\s*:\s*"([^"]+)"[^{}]*\})/gi;
        while ((m = bareRe.exec(fullResponse)) !== null) match = m;
    }

    if (!match) return fullResponse;

    try {
        const jsonText = match[1];
        const parsed = JSON.parse(jsonText);
        const title = (parsed.chat_title || '').trim();
        if (!title) return fullResponse;

        entry.titleExtracted = true;
        entry.title = title;

        // Clean response: find our separator "\n---" before the match and strip from there to the end.
        // This removes the separator itself, any conversational filler ("Here is your title:"),
        // the JSON block, AND any trailing text the model might have appended.
        let cutIndex = match.index;
        const lastSep = fullResponse.lastIndexOf('\n---', match.index);
        
        // Only strip from separator if it's reasonably close to the title block (within 500 chars)
        // to avoid accidentally cutting off a real markdown horizontal rule from earlier.
        if (lastSep !== -1 && (match.index - lastSep) < 500) {
            cutIndex = lastSep;
        }

        const cleaned = fullResponse.slice(0, cutIndex).trim();
        
        saveCurrentSession(sessionId, tokenCount, title);
        sendFn('gemini-session-title-update', { sessionId, title });
        return cleaned;
    } catch (e) {
        console.warn('[Chat] Title JSON parse failed:', e.message);
        return fullResponse;
    }
}

    // ── Send message: routes to Gemini or Universal path ─────────────────────
    // Captured in module-level var so edit-message can re-invoke without duplication.
    let _sendMessageHandler;
    _sendMessageHandler = async (event, payload) => {
        const send = (ch, data) => { if (!event.sender.isDestroyed()) event.sender.send(ch, data); };
        const provider = getActiveProvider();

        // ──────────────────────────────────────────────────────
        // GEMINI PATH — completely unchanged
        // ──────────────────────────────────────────────────────
        if (provider === 'gemini') {
            try {
                const apiKey = await getApiKey();
                const model = getActiveModel();

                const text = typeof payload === 'string' ? payload : (payload.text || '');
                const attachments = typeof payload === 'object' && payload.attachments ? payload.attachments : [];
                const supportsWebSearch = !(model || '').includes('gemma');
                const useWebSearch = typeof payload === 'object' && !!payload.useWebSearch && supportsWebSearch;
                const sessionId = (typeof payload === 'object' && payload.sessionId) || activeSessionId || generateId();

                // Ensure session entry exists
                if (!sessionHistories.has(sessionId)) {
                    sessionHistories.set(sessionId, { history: [], pendingSummary: false });
                }
                activeSessionId = sessionId;
                const entry = sessionHistories.get(sessionId);
                entry.titleExtracted = entry.titleExtracted || false;
                entry.title = entry.title || null;
                let history = entry.history;

                const supportsSystemInstruction = !model.startsWith('gemma');
                const isFirstExchangeGemini = entry.history.length === 0;

                const userMsgCount = entry.history.filter(m => m.role === 'user').length + 1;
                const appendTitleReq = !entry.titleExtracted && userMsgCount === 1;
                let effectiveText = text;
                if (appendTitleReq) effectiveText += TITLE_INSTRUCTION;
                effectiveText = supportsSystemInstruction ? effectiveText : `${SYSTEM_INSTRUCTION}\n\n${effectiveText}`;
                const userParts = buildUserParts(effectiveText, attachments);

                const systemInstruction = supportsSystemInstruction
                    ? { parts: [{ text: SYSTEM_INSTRUCTION }] } : null;

                // ── Instant title on first message (quick placeholder) ─────────────────
                if (isFirstExchangeGemini && text && !entry.titleExtracted) {
                    const quickTitle = text.split(/\s+/).slice(0, 6).join(' ') + (text.split(/\s+/).length > 6 ? '...' : '');
                    entry.title = quickTitle;
                    db.saveSession({
                        id: sessionId,
                        title: quickTitle,
                        model: getActiveModel(),
                        provider: getActiveProvider(),
                        createdAt: new Date().toISOString(),
                        updatedAt: new Date().toISOString(),
                        tokenCount: 0,
                        messageCount: 0,
                        contextWindow: getActiveModelLimit(),
                    }, []);
                    send('gemini-session-title-update', { sessionId, title: quickTitle });
                }

                // Set up cancellation controller for this request
                activeAbortController = new AbortController();
                const { signal } = activeAbortController;

                // 1) Pre-call: exact token count for current history + new message
                let preCallTokens = 0;
                try {
                    const contentsForCount = [...history, { role: 'user', parts: userParts }];
                    const countRes = await fetch(
                        `${GEMINI_API_BASE}/models/${model}:countTokens?key=${apiKey}`,
                        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: contentsForCount }) }
                    );
                    const countData = await countRes.json();
                    preCallTokens = countData.totalTokens || 0;
                    // Feed to learner immediately (pre-call sample)
                    const charLen = JSON.stringify(contentsForCount).length;
                    if (preCallTokens > 0) activeLearner.learn(model, { promptTokens: preCallTokens, charLength: charLen });
                    send('gemini-token-count-update', { count: preCallTokens, exact: true });
                } catch (_) { }

                // 2) Context management: inject (trim) or summarize if over budget
                const { safeInputBudget, confidence } = activeLearner.getEffectiveLimit(model);
                let inContextCount = null;
                let primedChunks = 0;
                let pendingSummary = entry.pendingSummary;

                if (preCallTokens > safeInputBudget || pendingSummary) {
                    // Attempt summarization first, fall back to hard trim
                    const storedSummary = db.getSessionSummary(sessionId);
                    const needNewSummary = preCallTokens > safeInputBudget || pendingSummary;
                    if (needNewSummary) {
                        send('gemini-priming-progress', { step: 1, total: 1, phase: 'priming' });
                        const { trimmedHistory, summaryText, cutoffIndex } = await summarizeAndTrim({
                            modelId: model, apiKey, history,
                            budget: safeInputBudget,
                            format: 'gemini', geminiApiBase: GEMINI_API_BASE,
                        });
                        if (summaryText) {
                            db.saveSessionSummary(sessionId, summaryText);
                            if (cutoffIndex !== null) db.saveSummaryCutoff(sessionId, cutoffIndex);
                        }
                        // NOTE: intentionally NOT mutating entry.history here — full history
                        // is preserved so switching to a larger model later can use it.
                        entry.pendingSummary = false;
                        history = trimmedHistory; // only the API call sees the trimmed view
                        inContextCount = trimmedHistory.length + 2;
                        primedChunks = 1;
                    }
                }

                send('gemini-priming-done', { inContextCount, primedChunks });

                // 3) Build final contents: system prompt's context_summary prepended if available
                const storedSummary = db.getSessionSummary(sessionId);
                const effectiveHistory = storedSummary
                    ? [{ role: 'user', parts: [{ text: `[Context Summary from earlier in this conversation]\n${storedSummary}` }] }, { role: 'model', parts: [{ text: 'Understood, I have that context.' }] }, ...history]
                    : history;
                // Strip custom properties like 'sources' before sending to Gemini API
                const mappedHistory = effectiveHistory.map(m => ({ role: m.role, parts: m.parts }));
                const contents = [...mappedHistory, { role: 'user', parts: userParts }];

                // 4) Send to Gemini API
                const body = {
                    contents,
                    ...(systemInstruction && { systemInstruction }),
                    ...(useWebSearch && { tools: [{ google_search: {} }] }),
                    generationConfig: { temperature: 0.7, maxOutputTokens: 8192 },
                };

                const response = await fetch(
                    `${GEMINI_API_BASE}/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`,
                    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal }
                );

                if (!response.ok) {
                    const rawText = await response.text();
                    let errJson = {};
                    try { errJson = JSON.parse(rawText); } catch (_) { }
                    // Record overflow for future budget learning
                    if (response.status === 400 && /token|context|limit|too.*long/i.test(errJson?.error?.message || '')) {
                        if (preCallTokens > 0) activeLearner.recordOverflow(model, preCallTokens);
                    }
                    const structured = friendlyApiError(response.status, errJson, rawText);
                    send('gemini-chat-error', structured);
                    return;
                }

                // Quota headers
                const quota = parseRateLimitHeaders(response);
                const dailyCount = incrementDailyRequests();
                send('gemini-quota-update', quota ? { ...quota, localDailyCount: dailyCount } : { source: 'local', localDailyCount: dailyCount });

                // 5) Stream the response
                const reader = response.body.getReader();
                const decoder = new TextDecoder();
                let fullResponse = '';
                let groundingSources = [];
                const thinkStripper = new ThinkStripper();
                let streamBuffer = '';


                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    streamBuffer += decoder.decode(value, { stream: true });
                    let newlineIdx;
                    while ((newlineIdx = streamBuffer.indexOf('\n')) !== -1) {
                        const line = streamBuffer.slice(0, newlineIdx);
                        streamBuffer = streamBuffer.slice(newlineIdx + 1);
                        if (!line.startsWith('data: ')) continue;
                        const jsonStr = line.slice(6).trim();
                        if (!jsonStr || jsonStr === '[DONE]') continue;
                        try {
                            const parsed = JSON.parse(jsonStr);
                            const t = parsed?.candidates?.[0]?.content?.parts?.[0]?.text;
                            if (t) {
                                fullResponse += t;
                                const visible = thinkStripper.feed(t);
                                if (visible) send('gemini-chat-chunk', { text: visible, isDone: false });
                            }
                            const gm = parsed?.candidates?.[0]?.groundingMetadata;
                            if (gm) {
                                groundingSources = (gm.groundingChunks || [])
                                    .filter(c => c.web?.uri)
                                    .map(c => ({ title: c.web.title || c.web.uri, uri: c.web.uri }));
                            }
                        } catch (_) { }
                    }
                }
                const geminiFlush = thinkStripper.flush();
                if (geminiFlush) send('gemini-chat-chunk', { text: geminiFlush, isDone: false });

                // 6) Lazy Title Extraction + Clean Response for History
                const finalResponse = tryExtractLazyTitle(fullResponse, entry, sessionId, preCallTokens, send);

                // 7) Append response to session history in Map (store clean text, no title JSON)
                entry.history.push(
                    { role: 'user', parts: buildUserParts(text, attachments) },
                    { role: 'model', parts: [{ text: finalResponse }], sources: groundingSources }
                );

                // 8) Post-call: exact token count for updated history (feeds learner again)
                let sessionTokenCount = preCallTokens;
                try {
                    const countRes2 = await fetch(
                        `${GEMINI_API_BASE}/models/${model}:countTokens?key=${apiKey}`,
                        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: entry.history }) }
                    );
                    const countData2 = await countRes2.json();
                    sessionTokenCount = countData2.totalTokens || 0;
                    const charLen2 = JSON.stringify(entry.history).length;
                    if (sessionTokenCount > 0) activeLearner.learn(model, { promptTokens: sessionTokenCount, charLength: charLen2 });
                    send('gemini-token-count-update', { count: sessionTokenCount, exact: true });
                } catch (_) { }

                if (finalResponse !== fullResponse) {
                    send('gemini-chat-chunk', { text: finalResponse, isDone: true, replaceText: true, sources: groundingSources });
                } else {
                    send('gemini-chat-chunk', { text: '', isDone: true, sources: groundingSources });
                }
                saveCurrentSession(sessionId, sessionTokenCount);

            } catch (error) {
                activeAbortController = null;
                console.error('[Gemini] Streaming error:', error);
                if (error.name === 'AbortError') {
                    const finalResponse = tryExtractLazyTitle(fullResponse, entry, sessionId, 0, send);
                    if (finalResponse !== fullResponse) {
                        send('gemini-chat-chunk', { text: finalResponse, isDone: true, replaceText: true, cancelled: true });
                    } else {
                        send('gemini-chat-chunk', { text: '', isDone: true, cancelled: true });
                    }
                    return;
                }
                const structured = error.structured || { friendly: 'Something went wrong while communicating with Orbit AI. Please try again.', raw: error.message || String(error) };
                send('gemini-chat-error', structured);
            }
            return; // end of Gemini path
        } // end if (provider === 'gemini')
        // ──────────────────────────────────────────────────────
        // UNIVERSAL PATH (OpenAI / Anthropic / all non-Gemini)
        // Features mirrored from Gemini path:
        //   context trimming, vision/attachments, AbortController cancel,
        //   429 + overflow retry, rate-limit quota headers, real token counts,
        //   auto session titling after first exchange
        // ──────────────────────────────────────────────────────
        try {
            const providerCfg = getProvider(provider);
            const apiKey = await getApiKeyForActiveProvider();
            const model = getActiveModel();
            const inputTokenLimit = getActiveModelLimit();

            const text = typeof payload === 'string' ? payload : (payload.text || '');
            const attachments = typeof payload === 'object' && payload.attachments ? payload.attachments : [];
            const useWebSearch = typeof payload === 'object' && !!payload.useWebSearch;
            const sessionId = (typeof payload === 'object' && payload.sessionId) || activeSessionId || generateId();

            // Ensure session entry exists in Map
            if (!sessionHistories.has(sessionId)) {
                sessionHistories.set(sessionId, { history: [], pendingSummary: false });
            }
            activeSessionId = sessionId;
            const entry = sessionHistories.get(sessionId);
            entry.titleExtracted = entry.titleExtracted || false;
            entry.title = entry.title || null;

            const isFirstExchange = entry.history.length === 0;

            // ── Instant title on first message (quick placeholder) ─────────────────
            if (isFirstExchange && text && !entry.titleExtracted) {
                const quickTitle = text.split(/\s+/).slice(0, 6).join(' ') + (text.split(/\s+/).length > 6 ? '...' : '');
                entry.title = quickTitle;
                db.saveSession({
                    id: sessionId, title: quickTitle,
                    model: getActiveModel(), provider: getActiveProvider(),
                    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
                    tokenCount: 0, messageCount: 0, contextWindow: getActiveModelLimit(),
                }, []);
                send('gemini-session-title-update', { sessionId, title: quickTitle });
            }

            // 1) Context injection — trim oldest pairs until history fits budget
            const modelVision = getActiveModelVision();
            const effectiveSupportsVision = modelVision !== null ? modelVision : providerCfg.supportsVision;

            const userMsgCount = entry.history.filter(m => m.role === 'user').length + 1;
            const appendTitleReq = !entry.titleExtracted && userMsgCount === 1;
            let effectiveText = text;
            if (appendTitleReq) effectiveText += TITLE_INSTRUCTION;

            const newUserParts = buildUserParts(effectiveText, attachments);

            // Check for pending summary from model switch
            if (entry.pendingSummary) {
                send('gemini-priming-progress', { step: 1, total: 1, phase: 'priming' });
                const { trimmedHistory, summaryText } = await summarizeAndTrim({
                    modelId: model, apiKey, providerCfg, history: entry.history,
                    budget: activeLearner.getEffectiveLimit(model).safeInputBudget,
                    format: providerCfg.format || 'openai',
                });
                if (summaryText) db.saveSessionSummary(sessionId, summaryText);
                // NOTE: intentionally NOT mutating entry.history — full history stays intact
                // so the user can switch back to a model with a larger context window later.
                // The trimmed view is used only for this API call via injectContext below.
                entry.pendingSummary = false;
            }

            const { historyMessages, wasTrimmed, keptCount, totalCount } = injectContext({
                modelId: model,
                history: entry.history,
                newUserParts,
                format: providerCfg.format || 'openai',
                supportsVision: effectiveSupportsVision,
            });

            send('gemini-priming-done', {
                inContextCount: wasTrimmed ? keptCount + 2 : null,
                primedChunks: wasTrimmed ? Math.floor((totalCount - keptCount) / 2) : 0,
            });

            // 2) Build user content (with vision attachments if supported)
            // ⚠️ Must use effectiveText (includes TITLE_INSTRUCTION on first message), NOT raw text
            const userContent = buildVisionContent(effectiveText, attachments, providerCfg.format, effectiveSupportsVision);

            let fullResponse = '';
            let realTokenCount = 0;

            // 3) Retry loop: handles 429 rate-limit and context-overflow 400s
            const MAX_RETRIES = GEMINI_MAX_RETRIES;
            let currentHistoryMessages = historyMessages;
            for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
                activeAbortController = new AbortController();
                const { signal } = activeAbortController;

                let res;
                if (providerCfg.format === 'anthropic') {
                    res = await fetch(`${providerCfg.baseURL}/v1/messages`, {
                        method: 'POST', signal,
                        headers: {
                            'Content-Type': 'application/json',
                            'x-api-key': apiKey,
                            'anthropic-version': '2023-06-01',
                            'Accept': 'text/event-stream'
                        },
                        body: JSON.stringify({
                            model,
                            system: SYSTEM_INSTRUCTION,
                            messages: [...currentHistoryMessages, { role: 'user', content: userContent }],
                            max_tokens: 8192,
                            stream: true,
                        }),
                    });
                } else {
                    const headers = {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${apiKey}`,
                        'Accept': 'text/event-stream'
                    };
                    if (provider === 'openrouter') {
                        headers['HTTP-Referer'] = 'https://orbit-app.local';
                        headers['X-Title'] = 'Orbit AI';
                    }
                    const body = {
                        model,
                        messages: [
                            { role: 'system', content: SYSTEM_INSTRUCTION },
                            ...currentHistoryMessages,
                            { role: 'user', content: userContent },
                        ],
                        stream: true,
                        temperature: 0.7,
                        max_tokens: 8192,
                    };
                    if (providerCfg.supportsStreamOptions) {
                        body.stream_options = { include_usage: true };
                    }
                    if (useWebSearch && providerCfg.supportsWebSearch) {
                        if (provider === 'mistral') {
                            body.tools = [{ type: 'web_search' }];
                        }
                    }
                    res = await fetch(`${providerCfg.baseURL}/chat/completions`, {
                        method: 'POST', headers, body: JSON.stringify(body), signal,
                    });
                }

                // Handle non-OK responses
                if (!res.ok) {
                    const raw = await res.text();
                    let errJson = {};
                    try { errJson = JSON.parse(raw); } catch (_) { }

                    // 429 — wait exponential backoff and retry
                    if (res.status === 429 && attempt < MAX_RETRIES - 1) {
                        const waitMs = parseRetryAfterMs(res, errJson) ?? buildExponentialBackoff(attempt);
                        send('gemini-priming-retry', { attempt: attempt + 1, waitMs, reason: 'rate_limit' });
                        await new Promise(r => setTimeout(r, waitMs));
                        continue;
                    }

                    // Context overflow — record overflow, tighten via injectContext and retry
                    const errMsg = (errJson?.error?.message || errJson?.message || raw || '').toLowerCase();
                    const isOverflow = res.status === 400 && (
                        errMsg.includes('context') || errMsg.includes('token') ||
                        errMsg.includes('length') || errMsg.includes('too long')
                    );
                    if (isOverflow && currentHistoryMessages.length >= 2 && attempt < MAX_RETRIES - 1) {
                        // Record overflow and shrink budget so future calls are safer
                        const estTokens = activeLearner.estimateTokens(model, JSON.stringify(currentHistoryMessages).length);
                        if (estTokens) activeLearner.recordOverflow(model, estTokens);
                        activeLearner.shrinkBudget(model);
                        // Re-inject with the now-reduced budget
                        const retry = injectContext({
                            modelId: model, history: entry.history,
                            newUserParts: buildUserParts(text, attachments),
                            format: providerCfg.format || 'openai',
                            supportsVision: effectiveSupportsVision,
                        });
                        currentHistoryMessages = retry.historyMessages;
                        send('gemini-priming-retry', { attempt: attempt + 1, waitMs: 0, reason: 'context_overflow' });
                        continue;
                    }

                    const structured = friendlyApiErrorUniversal(providerCfg.name, res.status, errJson, raw);
                    send('gemini-chat-error', structured);
                    return;
                }

                // 4) Parse rate-limit headers — same display as Gemini path
                const quotaHeaders = parseUniversalRateLimitHeaders(res);
                const dailyCount = incrementDailyRequests();
                send('gemini-quota-update', quotaHeaders
                    ? { ...quotaHeaders, localDailyCount: dailyCount }
                    : { source: 'local', localDailyCount: dailyCount });

                // 5) Stream the response
                fullResponse = '';
                realTokenCount = 0;
                const reader = res.body.getReader();
                const decoder = new TextDecoder();

                if (providerCfg.format === 'anthropic') {
                    const thinkStripper = new ThinkStripper();
                    let inTokens = 0, outTokens = 0;
                    let streamBuffer = '';
                    try {
                        while (true) {
                            const { done, value } = await reader.read();
                            if (done) break;
                            streamBuffer += decoder.decode(value, { stream: true });
                            
                            let newlineIdx;
                            while ((newlineIdx = streamBuffer.indexOf('\n')) !== -1) {
                                const line = streamBuffer.slice(0, newlineIdx);
                                streamBuffer = streamBuffer.slice(newlineIdx + 1);
                                
                                if (!line.startsWith('data: ')) continue;
                                const jsonStr = line.slice(6).trim();
                                if (!jsonStr) continue;
                                try {
                                    const p = JSON.parse(jsonStr);
                                    if (p.type === 'message_start' && p.message?.usage)
                                        inTokens = p.message.usage.input_tokens || 0;
                                    if (p.type === 'message_delta' && p.usage)
                                        outTokens = p.usage.output_tokens || 0;
                                    if (p.type === 'content_block_delta' && p.delta?.type === 'text_delta' && p.delta.text) {
                                        fullResponse += p.delta.text;
                                        const vis = thinkStripper.feed(p.delta.text);
                                        if (vis) send('gemini-chat-chunk', { text: vis, isDone: false });
                                    }
                                } catch (_) { }
                            }
                        }
                    } catch (e) {
                        if (e.name === 'AbortError') {
                            send('gemini-chat-chunk', { text: '', isDone: true, sources: [], cancelled: true });
                            return;
                        }
                        throw e;
                    }
                    const flush = thinkStripper.flush();
                    if (flush) send('gemini-chat-chunk', { text: flush, isDone: false });
                    if (inTokens + outTokens > 0) realTokenCount = inTokens + outTokens;
                } else {
                    // OpenAI-compatible
                    const thinkStripper = new ThinkStripper();
                    let streamBuffer = '';
                    try {
                        while (true) {
                            const { done, value } = await reader.read();
                            if (done) break;
                            streamBuffer += decoder.decode(value, { stream: true });
                            
                            let newlineIdx;
                            while ((newlineIdx = streamBuffer.indexOf('\n')) !== -1) {
                                const line = streamBuffer.slice(0, newlineIdx);
                                streamBuffer = streamBuffer.slice(newlineIdx + 1);
                                
                                if (!line.startsWith('data: ')) continue;
                                const jsonStr = line.slice(6).trim();
                                if (!jsonStr || jsonStr === '[DONE]') continue;
                                try {
                                    const p = JSON.parse(jsonStr);
                                    if (p?.usage?.total_tokens) realTokenCount = p.usage.total_tokens;
                                    const t = p?.choices?.[0]?.delta?.content;
                                    if (t) {
                                        fullResponse += t;
                                        const vis = thinkStripper.feed(t);
                                        if (vis) send('gemini-chat-chunk', { text: vis, isDone: false });
                                    }
                                } catch (_) { }
                            }
                        }
                    } catch (e) {
                        if (e.name === 'AbortError') {
                            send('gemini-chat-chunk', { text: '', isDone: true, sources: [], cancelled: true });
                            return;
                        }
                        throw e;
                    }
                    const flush = thinkStripper.flush();
                    if (flush) send('gemini-chat-chunk', { text: flush, isDone: false });
                }

                activeAbortController = null;
                break; // success — exit retry loop
            }

            // 6) Lazy Title Extraction + Clean Response for History
            const extractedResponse = tryExtractLazyTitle(fullResponse, entry, sessionId, 0, send);

            // 7) Store clean user text in history (never store effectiveText with title instruction)
            const uniUserParts = [
                ...(text ? [{ text }] : []),
                ...attachments.map(a => ({ inline_data: { mime_type: a.mimeType, data: a.data } })),
            ];
            entry.history.push(
                { role: 'user', parts: uniUserParts },
                { role: 'model', parts: [{ text: extractedResponse }] }
            );

            // 8) Token count — feed real usage into learner for future budget estimates
            const isExact = realTokenCount > 0;
            const finalTokenCount = isExact ? realTokenCount : 0;
            if (isExact) {
                const charLen = JSON.stringify(entry.history).length;
                activeLearner.learn(model, { promptTokens: realTokenCount, charLength: charLen });
            }
            send('gemini-token-count-update', { count: finalTokenCount, exact: isExact });

            if (extractedResponse !== fullResponse) {
                send('gemini-chat-chunk', { text: extractedResponse, isDone: true, replaceText: true, sources: [] });
            } else {
                send('gemini-chat-chunk', { text: '', isDone: true, sources: [] });
            }
            saveCurrentSession(sessionId, finalTokenCount);

        } catch (error) {
            activeAbortController = null;
            if (error.name === 'AbortError') {
                const catchEntry = sessionHistories.get(sessionId);
                const extractedResponse = tryExtractLazyTitle(fullResponse, catchEntry, sessionId, 0, send);
                if (extractedResponse !== fullResponse) {
                    send('gemini-chat-chunk', { text: extractedResponse, isDone: true, replaceText: true, sources: [], cancelled: true });
                } else {
                    send('gemini-chat-chunk', { text: '', isDone: true, sources: [], cancelled: true });
                }
                return;
            }
            console.error('[AI] Universal streaming error:', error);
            const structured = error.structured || {
                friendly: 'Something went wrong while communicating with Orbit AI. Please try again.',
                raw: error.message || String(error),
            };
            send('gemini-chat-error', structured);
        }
    }; // end _sendMessageHandler
    ipcMain.on('send-gemini-message', _sendMessageHandler);

    // ── Get in-memory history (UI hint — not concurrent-sensitive) ─────────
    ipcMain.handle('get-gemini-history', async () => {
        const history = (activeSessionId && sessionHistories.get(activeSessionId)?.history) || [];
        return history.map(msg => ({
            role: msg.role,
            sources: msg.sources || [],
            parts: (msg.parts || []).map(p => {
                if (p.text !== undefined) return { text: p.text };
                if (p.inline_data) return { inline_data: { mime_type: p.inline_data.mime_type, data: p.inline_data.data } };
                return p;
            })
        }));
    });

    // ── Clear conversation ─────────────────────────────────────────────────
    ipcMain.handle('clear-gemini-chat', async () => {
        if (activeSessionId) sessionHistories.delete(activeSessionId);
        activeSessionId = null;
        return true;
    });

    // ── Session list ───────────────────────────────────────────────────────
    ipcMain.handle('list-chat-sessions', () => {
        if (activeSessionId) saveCurrentSession(activeSessionId, 0);
        
        const rawSessions = db.listSessions();
        const validSessions = [];
        for (const s of rawSessions) {
            if (s.message_count === 0 && s.id !== activeSessionId) {
                db.deleteSession(s.id);
                sessionHistories.delete(s.id); // also clean up in-memory if present
            } else {
                validSessions.push(s);
            }
        }
        
        return validSessions.map(s => ({
            id: s.id, title: s.title, model: s.model,
            createdAt: s.created_at, updatedAt: s.updated_at,
            messageCount: s.message_count, tokenCount: s.token_count,
            lastUserMessage: s.last_user_message,
            isPinned: s.is_pinned === 1,
            ownerAccount: null,
        }));
    });

    // ── Load session ───────────────────────────────────────────────────────
    ipcMain.handle('load-chat-session', (_, sessionId) => {
        const loaded = db.loadSession(sessionId);
        if (!loaded) return { success: false, error: 'Session not found' };

        const { session, history } = loaded;

        // Prune stale session from Map to avoid memory leaks
        if (activeSessionId && activeSessionId !== sessionId) {
            sessionHistories.delete(activeSessionId);
        }
        sessionHistories.set(sessionId, { history: history || [], pendingSummary: false });
        activeSessionId = sessionId;

        if (session.model) {
            _getStore().set('activeModel', session.model);
            if (session.context_window) _getStore().set('activeModelTokenLimit', session.context_window);
            let providerToSet = session.provider;
            if (!providerToSet) {
                providerToSet = 'gemini';
                for (const pid of PROVIDER_ORDER) {
                    if (pid === 'gemini') continue;
                    const p = PROVIDERS[pid];
                    if (p && p.fallbackModels && p.fallbackModels.some(m => m.id === session.model)) {
                        providerToSet = pid; break;
                    }
                }
            }
            _getStore().set('activeModelProvider', providerToSet);
        }

        return {
            success: true,
            history: (history || []).map(msg => ({
                role: msg.role,
                sources: msg.sources || [],
                parts: (msg.parts || []).map(p => {
                    if (p.text !== undefined) return { text: p.text };
                    if (p.inline_data) return { inline_data: { mime_type: p.inline_data.mime_type, data: p.inline_data.data } };
                    return p;
                })
            })),
            model: session.model,
            title: session.title,
            tokenCount: session.token_count || 0,
            isPinned: session.is_pinned === 1,
        };
    });

    // ── Delete session ─────────────────────────────────────────────────────
    ipcMain.handle('delete-chat-session', (_, sessionId) => {
        db.deleteSession(sessionId);
        sessionHistories.delete(sessionId);
        if (activeSessionId === sessionId) activeSessionId = null;
        return { success: true };
    });

    // ── Rename session ─────────────────────────────────────────────────────
    ipcMain.handle('rename-chat-session', (_, { sessionId, title }) => {
        db.renameSession(sessionId, title);
        const entry = sessionHistories.get(sessionId);
        if (entry) {
            entry.title = title;
            entry.titleExtracted = true; // prevent auto-titling from overwriting
        }
        return { success: true };
    });

    // ── Toggle session pin ─────────────────────────────────────────────────
    ipcMain.handle('toggle-chat-pin', (_, { sessionId, isPinned }) => {
        db.pinSession(sessionId, isPinned);
        return { success: true };
    });

    // ── Update stored token count (from frontend live count) ───────────────
    ipcMain.handle('save-session-token-count', (_, tokenCount) => {
        if (activeSessionId && typeof tokenCount === 'number') {
            db.updateSessionTokens(activeSessionId, tokenCount);
        }
    });

    // ── Daily count ────────────────────────────────────────────────────────
    ipcMain.handle('get-gemini-daily-count', () => ({ localDailyCount: getDailyRequests(), date: getTodayKey() }));

    // ── Mind Map (provider-aware) ──────────────────────────────────────────────
    ipcMain.handle('generate-mind-map', async (_, { prompt }) => {
        try {
            const provider = getActiveProvider();
            const model = getActiveModel();
            const instruction = "You are an expert at creating beautiful, interactive, and professional mind maps using HTML, CSS, and JS. Analyze the user's content and generate a complete, stand-alone HTML file that renders a graphically appealing mind map. Return ONLY the raw HTML code inside an ```html markdown block.";

            let text = '';

            if (provider === 'gemini') {
                // ── Original Gemini path (unchanged) ──
                const apiKey = await getApiKey();
                const supportsSystemInstruction = !model.startsWith('gemma');
                const effectivePrompt = supportsSystemInstruction ? prompt : `${instruction}\n\n${prompt}`;
                const response = await fetch(`${GEMINI_API_BASE}/models/${model}:generateContent?key=${apiKey}`, {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: effectivePrompt }] }], ...(supportsSystemInstruction && { systemInstruction: { parts: [{ text: instruction }] } }), generationConfig: { temperature: 0.2, maxOutputTokens: 8192 } })
                });
                if (!response.ok) { const t = await response.text(); throw new Error(`Mind Map error ${response.status}: ${t}`); }
                const data = await response.json();
                text = stripThinkTags(data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
                const match = text.match(/```(?:html)?\s*([\s\S]*?)```/);
                if (match) text = match[1].trim(); else text = text.trim();
                const dailyCount = incrementDailyRequests();
                const quota = parseRateLimitHeaders(response);
                return { success: true, html: text, quota: quota ? { ...quota, localDailyCount: dailyCount } : { source: 'local', localDailyCount: dailyCount } };
            }

            // ── Universal path (OpenAI / Anthropic) ──
            const providerCfg = getProvider(provider);
            const apiKey = await getApiKeyForActiveProvider();

            if (providerCfg.format === 'anthropic') {
                const res = await fetch(`${providerCfg.baseURL}/v1/messages`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
                    body: JSON.stringify({ model, system: instruction, messages: [{ role: 'user', content: prompt }], max_tokens: 8192 }),
                });
                if (!res.ok) throw new Error(`Anthropic error ${res.status}`);
                const data = await res.json();
                text = stripThinkTags(data?.content?.[0]?.text || '');
            } else {
                const headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` };
                const res = await fetch(`${providerCfg.baseURL}/chat/completions`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ model, messages: [{ role: 'system', content: instruction }, { role: 'user', content: prompt }], temperature: 0.2, max_tokens: 8192 }),
                });
                if (!res.ok) throw new Error(`${providerCfg.name} error ${res.status}`);
                const data = await res.json();
                text = stripThinkTags(data?.choices?.[0]?.message?.content || '');
            }

            const match = text.match(/```(?:html)?\s*([\s\S]*?)```/);
            if (match) text = match[1].trim(); else text = text.trim();
            const dailyCount = incrementDailyRequests();
            return { success: true, html: text, quota: { source: 'local', localDailyCount: dailyCount } };

        } catch (e) { console.error('[AI] Mind Map error:', e); return { success: false, error: e.message }; }
    });

    // ── Universal AI provider management (MISSING HANDLERS — these were never registered) ──

    /** Proxy fetch for mindmap webviews to bypass CORS */
    ipcMain.handle('proxy-ai-fetch', async (_, { url, method, headers, body }) => {
        try {
            const res = await fetch(url, { method, headers, body });
            const data = await res.json();
            return { ok: res.ok, status: res.status, data };
        } catch (e) {
            return { ok: false, error: e.message };
        }
    });

    /** Get the static provider list for Settings UI */
    ipcMain.handle('get-all-providers', () => {
        return PROVIDER_ORDER.map(id => {
            const p = PROVIDERS[id];
            return {
                id: p.id,
                name: p.name,
                baseURL: p.baseURL,
                format: p.format,
                keyPlaceholder: p.keyPlaceholder,
                keyHint: p.keyHint,
                keyHintUrl: p.keyHintUrl,
                icon: p.icon,
            };
        });
    });

    /** Check if a specific provider has a key saved */
    ipcMain.handle('has-ai-provider-key', async (_, providerId) => {
        if (!providerId) return { hasKey: false };
        if (providerId === 'gemini') return keyManager.hasApiKey();
        return keyManager.hasProviderKey(providerId);
    });

    /** Get a provider's key (masked) for display — never returns the full key */
    ipcMain.handle('get-ai-provider-key', async (_, providerId) => {
        if (!providerId) return { key: null };
        try {
            let key;
            if (providerId === 'gemini') {
                key = await keyManager.getApiKey?.().catch?.(() => null);
            } else {
                key = await keyManager.getProviderKey(providerId);
            }
            if (!key) return { key: null };
            const masked = `${key.slice(0, 8)}••••••••${key.slice(-4)}`;
            return { key: masked };
        } catch {
            return { key: null };
        }
    });

    /** Get a provider's raw key (unmasked) for editing */
    ipcMain.handle('get-raw-ai-provider-key', async (_, providerId) => {
        if (!providerId) return { key: null };
        try {
            let key;
            if (providerId === 'gemini') {
                key = await keyManager.getApiKey?.().catch?.(() => null);
            } else {
                key = await keyManager.getProviderKey(providerId);
            }
            if (!key) return { key: null };
            return { key };
        } catch {
            return { key: null };
        }
    });

    /** Save a key for a provider. For Gemini, uses the legacy keyManager.saveApiKey path for backwards compatibility. */
    ipcMain.handle('set-ai-provider-key', async (_, { provider, key }) => {
        if (!provider || typeof key !== 'string' || !key.trim()) {
            return { success: false, error: 'Invalid arguments' };
        }
        try {
            if (provider === 'gemini') {
                return await keyManager.saveApiKey(key.trim());
            }
            return await keyManager.saveProviderKey(provider, key.trim());
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    /** Delete a provider's stored key */
    ipcMain.handle('delete-ai-provider-key', async (_, providerId) => {
        if (!providerId) return { success: false };
        try {
            if (providerId === 'gemini') return await keyManager.deleteApiKey();
            return await keyManager.deleteProviderKey(providerId);
        } catch (e) {
            return { success: false, error: e.message };
        }
    });

    /** Get the currently active provider ID */
    ipcMain.handle('get-ai-provider', () => getActiveProvider());

    /** Set the active provider (does not require a key — just updates the active model's stored provider) */
    ipcMain.handle('set-ai-provider', (_, provider) => {
        if (typeof provider !== 'string') return { success: false };
        _getStore().set('aiProvider', provider);
        return { success: true };
    });

    // ── Check if any provider has a key saved ──────────────────────────────

    ipcMain.handle('has-any-provider-key', async () => {
        // Gemini (original slot)
        try { const k = await keyManager.getApiKey(); if (k) return true; } catch { /* no key */ }
        // All other providers
        for (const id of PROVIDER_ORDER.filter(x => x !== 'gemini')) {
            const k = await keyManager.getProviderKey(id).catch(() => null);
            if (k) return true;
        }
        return false;
    });

    // \u2500\u2500 Agentic AI Trigger \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
    ipcMain.on('agent:start-task', async (event, userPrompt) => {
        const win = require('electron').BrowserWindow.fromWebContents(event.sender);
        if (!win) return;

        // Resolve real provider config for this user's active model/key
        let providerConfig;
        try {
            const provider = getActiveProvider();
            const model = getActiveModel();
            const apiKey = await getApiKeyForActiveProvider();
            const providerCfg = getProvider(provider);
            providerConfig = { provider, apiKey, model, providerCfg };
        } catch (e) {
            event.sender.send('agent:stream-reply', `[Agent Error]: Could not resolve API key — ${e.message}`);
            return;
        }

        // --- Persistence Logic ---
        const sessionId = activeSessionId || `session-${Date.now()}`;
        if (!sessionHistories.has(sessionId)) {
            sessionHistories.set(sessionId, { history: [], pendingSummary: false });
        }
        activeSessionId = sessionId;
        const entry = sessionHistories.get(sessionId);

        // Generate a title if the chat is completely fresh
        entry.titleExtracted = entry.titleExtracted || false;
        entry.title = entry.title || null;
        if (entry.history.length === 0 && userPrompt && !entry.titleExtracted) {
            const quickTitle = userPrompt.split(/\s+/).slice(0, 6).join(' ') + (userPrompt.split(/\s+/).length > 6 ? '...' : '');
            entry.title = quickTitle;
            db.saveSession({
                id: sessionId, title: quickTitle,
                model: getActiveModel(), provider: getActiveProvider(),
                createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
                tokenCount: 0, messageCount: 0, contextWindow: getActiveModelLimit(),
            }, []);
            event.sender.send('gemini-session-title-update', { sessionId, title: quickTitle });
        }

        // Push User Message
        entry.history.push({ role: 'user', parts: [{ text: userPrompt }] });

        let accumulatedAgentText = "";

        runAgentLoop(win, userPrompt, (text) => {
            accumulatedAgentText += text;
            event.sender.send('agent:stream-reply', text);
        }, providerConfig).then(() => {
            // Push Model Message safely
            entry.history.push({ role: 'model', parts: [{ text: accumulatedAgentText }] });
            saveCurrentSession(sessionId, 0); 
        }).catch(e => {
            console.error('[Agent Error]', e);
            accumulatedAgentText += `\n[Fatal Error]: ${e.message}`;
            entry.history.push({ role: 'model', parts: [{ text: accumulatedAgentText }] });
            saveCurrentSession(sessionId, 0); 
        });
    });
}

function clearChatContext() {
    if (activeSessionId) sessionHistories.delete(activeSessionId);
    activeSessionId = null;
}

/** Exposes the current session ID and history for cross-account save routing */
function getSessionState() {
    const history = (activeSessionId && sessionHistories.get(activeSessionId)?.history) || [];
    return { sessionId: activeSessionId, history };
}

/** Allows external callers (main.cjs) to force a save of the current session */
function forceSaveCurrentSession(tokenCount = 0) {
    if (activeSessionId) saveCurrentSession(activeSessionId, tokenCount);
}

// ── Chess AI Move Handler ──────────────────────────────────────────────────────
// Handles chess:ai-move IPC — called from ChessGame.jsx.
// Uses the user's currently connected AI provider.
// Token budget: max_tokens=256 (tool calls are compact), FEN + last 5 moves only.
// Always uses tool_choice to force a move call (no wasted prose tokens).

const CHESS_SYSTEM_PROMPT = 'You are a grandmaster-level chess engine. You will be given the current board position as a FEN string, recent moves, and the list of legal moves. Your ONLY job is to call the make_move tool with the single best move. Think like Stockfish: evaluate material, king safety, pawn structure, piece activity, and positional advantages. Do not explain your thinking. Do not output text. Just call the tool.';

const CHESS_TOOLS_OPENAI = [
    {
        type: 'function',
        function: {
            name: 'make_move',
            description: 'Play a chess move on the board. Must be one of the provided legal moves.',
            parameters: {
                type: 'object',
                properties: {
                    move: { type: 'string', description: 'The move in Standard Algebraic Notation (SAN). Must exactly match one of the legal_moves provided.' },
                    reasoning: { type: 'string', description: 'One brief sentence (max 15 words) explaining the strategic intent.' }
                },
                required: ['move']
            }
        }
    }
];

const CHESS_TOOLS_ANTHROPIC = [
    {
        name: 'make_move',
        description: 'Play a chess move on the board. Must be one of the provided legal moves.',
        input_schema: {
            type: 'object',
            properties: {
                move: { type: 'string', description: 'The move in Standard Algebraic Notation (SAN). Must exactly match one of the legal_moves provided.' },
                reasoning: { type: 'string', description: 'One brief sentence (max 15 words) explaining the strategic intent.' }
            },
            required: ['move']
        }
    }
];

const CHESS_TOOLS_GEMINI = [
    {
        functionDeclarations: [
            {
                name: 'make_move',
                description: 'Play a chess move on the board. Must be one of the provided legal moves.',
                parameters: {
                    type: 'OBJECT',
                    properties: {
                        move: { type: 'STRING', description: 'The move in Standard Algebraic Notation (SAN). Must exactly match one of the legal_moves provided.' },
                        reasoning: { type: 'STRING', description: 'One brief sentence (max 15 words) explaining the strategic intent.' }
                    },
                    required: ['move']
                }
            }
        ]
    }
];

ipcMain.handle('chess:ai-move', async (_, { fen, legalMoves, recentMoves }) => {
    try {
        const provider = getActiveProvider();
        let providerCfg = getProvider(provider);
        if (provider === 'puter') {
            providerCfg = { id: 'puter', name: 'Puter', baseURL: 'https://api.puter.com/puterai/openai/v1', format: 'openai' };
        }
        const apiKey = await getApiKeyForActiveProvider();
        let model = getActiveModel();
        if (provider === 'puter' && model.startsWith('puter:')) {
            model = model.replace(/^puter:/, '');
        }

        const userMessage = [
            `FEN: ${fen}`,
            `Recent moves: ${(recentMoves || []).slice(-5).join(', ') || 'none'}`,
            `Legal moves: ${(legalMoves || []).join(', ')}`
        ].join('\n');

        let move = null;
        let reasoning = '';

        if (provider === 'gemini') {
            // Gemini function calling
            const url = `${GEMINI_API_BASE}/models/${model}:generateContent?key=${apiKey}`;
            const body = {
                systemInstruction: { parts: [{ text: CHESS_SYSTEM_PROMPT }] },
                contents: [{ role: 'user', parts: [{ text: userMessage }] }],
                tools: CHESS_TOOLS_GEMINI,
                toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['make_move'] } },
                generationConfig: { maxOutputTokens: 256, temperature: 0.3 }
            };
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                const t = await res.text();
                return { success: false, error: `Gemini error ${res.status}: ${t}` };
            }
            const data = await res.json();
            const parts = data?.candidates?.[0]?.content?.parts || [];
            const funcCall = parts.find(p => p.functionCall?.name === 'make_move');
            if (!funcCall) return { success: false, error: 'AI did not return a move (Gemini).' };
            move = funcCall.functionCall.args?.move;
            reasoning = funcCall.functionCall.args?.reasoning || '';

        } else if (providerCfg.format === 'anthropic') {
            // Anthropic tool use
            const res = await fetch(`${providerCfg.baseURL}/v1/messages`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': apiKey,
                    'anthropic-version': '2023-06-01',
                },
                body: JSON.stringify({
                    model,
                    max_tokens: 256,
                    system: CHESS_SYSTEM_PROMPT,
                    tools: CHESS_TOOLS_ANTHROPIC,
                    tool_choice: { type: 'any' },
                    messages: [{ role: 'user', content: userMessage }]
                }),
            });
            if (!res.ok) {
                const t = await res.text();
                return { success: false, error: `Anthropic error ${res.status}: ${t}` };
            }
            const data = await res.json();
            const toolUse = (data.content || []).find(b => b.type === 'tool_use' && b.name === 'make_move');
            if (!toolUse) return { success: false, error: 'AI did not return a move (Anthropic).' };
            move = toolUse.input?.move;
            reasoning = toolUse.input?.reasoning || '';

        } else {
            // OpenAI-compatible (Groq, Mistral, OpenRouter)
            const headers = {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            };
            if (provider === 'openrouter') {
                headers['HTTP-Referer'] = 'https://orbit-app.local';
                headers['X-Title'] = 'Orbit Chess';
            }
            const res = await fetch(`${providerCfg.baseURL}/chat/completions`, {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    model,
                    max_tokens: 256,
                    temperature: 0.3,
                    tools: CHESS_TOOLS_OPENAI,
                    tool_choice: { type: 'function', function: { name: 'make_move' } },
                    messages: [
                        { role: 'system', content: CHESS_SYSTEM_PROMPT },
                        { role: 'user', content: userMessage }
                    ]
                }),
            });
            if (!res.ok) {
                const t = await res.text();
                return { success: false, error: `${providerCfg.name} error ${res.status}: ${t}` };
            }
            const data = await res.json();
            const toolCalls = data?.choices?.[0]?.message?.tool_calls || [];
            const tc = toolCalls.find(t => t.function?.name === 'make_move');
            if (!tc) return { success: false, error: `AI did not return a move (${providerCfg.name}).` };
            try {
                const args = JSON.parse(tc.function.arguments || '{}');
                move = args.move;
                reasoning = args.reasoning || '';
            } catch {
                return { success: false, error: 'Failed to parse AI move response.' };
            }
        }

        if (!move) return { success: false, error: 'AI returned empty move.' };
        return { success: true, move, reasoning };

    } catch (err) {
        console.error('[Chess AI] Error:', err);
        return { success: false, error: err.message || 'Unknown AI error' };
    }
});

// ── Ludo AI Move Handler ──────────────────────────────────────────────────────
const LUDO_SYSTEM_PROMPT = 'You are a highly strategic Ludo AI opponent. You are given the current board state, your color, the current dice roll, and the legal moves available to you. Your ONLY job is to call the make_move tool with the ID of the token you want to move. Think about token safety, capturing opponents, and reaching the home area. Do not explain your thinking. Do not output text. Just call the tool.';

const LUDO_TOOLS_OPENAI = [
    {
        type: 'function',
        function: {
            name: 'make_move',
            description: 'Play a Ludo move. Must select one of the provided legal moves.',
            parameters: {
                type: 'object',
                properties: {
                    token_id: { type: 'string', description: 'The ID of the token to move (must be one of the legal_moves tokenIds).' },
                    reasoning: { type: 'string', description: 'One brief sentence (max 15 words) explaining the strategic intent.' }
                },
                required: ['token_id']
            }
        }
    }
];

const LUDO_TOOLS_ANTHROPIC = [
    {
        name: 'make_move',
        description: 'Play a Ludo move. Must select one of the provided legal moves.',
        input_schema: {
            type: 'object',
            properties: {
                token_id: { type: 'string', description: 'The ID of the token to move (must be one of the legal_moves tokenIds).' },
                reasoning: { type: 'string', description: 'One brief sentence (max 15 words) explaining the strategic intent.' }
            },
            required: ['token_id']
        }
    }
];

const LUDO_TOOLS_GEMINI = [
    {
        functionDeclarations: [
            {
                name: 'make_move',
                description: 'Play a Ludo move. Must select one of the provided legal moves.',
                parameters: {
                    type: 'OBJECT',
                    properties: {
                        token_id: { type: 'STRING', description: 'The ID of the token to move (must be one of the legal_moves tokenIds).' },
                        reasoning: { type: 'STRING', description: 'One brief sentence (max 15 words) explaining the strategic intent.' }
                    },
                    required: ['token_id']
                }
            }
        ]
    }
];

ipcMain.handle('ludo:ai-move', async (_, { gameState, color, diceRoll, legalMoves }) => {
    try {
        const provider = getActiveProvider();
        let providerCfg = getProvider(provider);
        if (provider === 'puter') {
            providerCfg = { id: 'puter', name: 'Puter', baseURL: 'https://api.puter.com/puterai/openai/v1', format: 'openai' };
        }
        const apiKey = await getApiKeyForActiveProvider();
        let model = getActiveModel();
        if (provider === 'puter' && model.startsWith('puter:')) {
            model = model.replace(/^puter:/, '');
        }

        const userMessage = [
            `You are playing as ${color}.`,
            `The dice roll is: ${diceRoll}`,
            `Board state: ${JSON.stringify(gameState)}`,
            `Legal moves available for tokens: ${(legalMoves || []).map(m => `Token ID: ${m.tokenId}`).join(', ')}`
        ].join('\n');

        let tokenId = null;
        let reasoning = '';

        if (provider === 'gemini') {
            const url = `${GEMINI_API_BASE}/models/${model}:generateContent?key=${apiKey}`;
            const body = {
                systemInstruction: { parts: [{ text: LUDO_SYSTEM_PROMPT }] },
                contents: [{ role: 'user', parts: [{ text: userMessage }] }],
                tools: LUDO_TOOLS_GEMINI,
                toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['make_move'] } },
                generationConfig: { maxOutputTokens: 256, temperature: 0.3 }
            };
            const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            if (!res.ok) { const t = await res.text(); return { success: false, error: `Gemini error ${res.status}: ${t}` }; }
            const data = await res.json();
            const parts = data?.candidates?.[0]?.content?.parts || [];
            const funcCall = parts.find(p => p.functionCall?.name === 'make_move');
            if (!funcCall) return { success: false, error: 'AI did not return a move (Gemini).' };
            tokenId = funcCall.functionCall.args?.token_id;
            reasoning = funcCall.functionCall.args?.reasoning || '';
        } else if (providerCfg.format === 'anthropic') {
            const res = await fetch(`${providerCfg.baseURL}/v1/messages`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
                body: JSON.stringify({
                    model, max_tokens: 256, system: LUDO_SYSTEM_PROMPT, tools: LUDO_TOOLS_ANTHROPIC, tool_choice: { type: 'any' },
                    messages: [{ role: 'user', content: userMessage }]
                }),
            });
            if (!res.ok) { const t = await res.text(); return { success: false, error: `Anthropic error ${res.status}: ${t}` }; }
            const data = await res.json();
            const toolUse = (data.content || []).find(b => b.type === 'tool_use' && b.name === 'make_move');
            if (!toolUse) return { success: false, error: 'AI did not return a move (Anthropic).' };
            tokenId = toolUse.input?.token_id;
            reasoning = toolUse.input?.reasoning || '';
        } else {
            const headers = { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` };
            if (provider === 'openrouter') { headers['HTTP-Referer'] = 'https://orbit-app.local'; headers['X-Title'] = 'Orbit Ludo'; }
            const res = await fetch(`${providerCfg.baseURL}/chat/completions`, {
                method: 'POST', headers,
                body: JSON.stringify({
                    model, max_tokens: 256, temperature: 0.3, tools: LUDO_TOOLS_OPENAI, tool_choice: { type: 'function', function: { name: 'make_move' } },
                    messages: [{ role: 'system', content: LUDO_SYSTEM_PROMPT }, { role: 'user', content: userMessage }]
                }),
            });
            if (!res.ok) { const t = await res.text(); return { success: false, error: `${providerCfg.name} error ${res.status}: ${t}` }; }
            const data = await res.json();
            const toolCalls = data?.choices?.[0]?.message?.tool_calls || [];
            const tc = toolCalls.find(t => t.function?.name === 'make_move');
            if (!tc) return { success: false, error: `AI did not return a move (${providerCfg.name}).` };
            try {
                const args = JSON.parse(tc.function.arguments || '{}');
                tokenId = args.token_id;
                reasoning = args.reasoning || '';
            } catch { return { success: false, error: 'Failed to parse AI move response.' }; }
        }

        if (tokenId === null || tokenId === undefined) return { success: false, error: 'AI returned empty move.' };
        return { success: true, token_id: tokenId, reasoning };
    } catch (err) {
        console.error('[Ludo AI] Error:', err);
        return { success: false, error: err.message || 'Unknown AI error' };
    }
});

module.exports = { setupGeminiChat, init, clearChatContext, getSessionState, forceSaveCurrentSession };
