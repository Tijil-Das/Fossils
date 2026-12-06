/**
 * activeLearner.cjs — Active Learning System for model token limits.
 *
 * MAIN PROCESS ONLY — requires app.getPath('userData').
 * Never require this from renderer or preload code.
 *
 * Three components:
 *   Learner    — records per-model token stats after each API call
 *   Registry   — getEffectiveLimit(modelId) returns a safe budget
 *   Persistence — reads/writes {userData}/orbit-learned-limits/model-stats.json
 *                 debounced to max one write per 5 seconds
 */

'use strict';

const path = require('path');
const fs   = require('fs');
const {
    ACTIVE_LEARNER_MAX_SAMPLES,
    ACTIVE_LEARNER_WRITE_DEBOUNCE_MS,
    ACTIVE_LEARNER_FALLBACK_BUDGET,
} = require('./values.cjs');

// ── Internal minimal safe default ─────────────────────────────────────────────
// Used only when the learner store is completely empty and no model data exists.
// Intentionally conservative: 4000 tokens ≈ ~3 pages of text.
const ABSOLUTE_FALLBACK_BUDGET = ACTIVE_LEARNER_FALLBACK_BUDGET;
const MAX_SAMPLES              = ACTIVE_LEARNER_MAX_SAMPLES;
const WRITE_DEBOUNCE_MS        = ACTIVE_LEARNER_WRITE_DEBOUNCE_MS;

// ── Storage ───────────────────────────────────────────────────────────────────
/** @type {{ [modelId: string]: ModelStats }} */
let store = {};
let _dataDir = null;
let _statsFile = null;
let _writeTimer = null;
let _initialized = false;

/**
 * @typedef {Object} ModelStats
 * @property {number[]} samples         - Array of charsPerToken samples (last MAX_SAMPLES)
 * @property {number}   maxTokensSeen   - Highest prompt_tokens ever recorded
 * @property {number}   minContextSuccess - Smallest token count that succeeded
 * @property {number|null} lastKnownOverflowAt - Token count of last failed payload
 * @property {string}   lastUpdated     - ISO timestamp
 */

// ── Initialization ────────────────────────────────────────────────────────────

function _ensureInit() {
    if (_initialized) return;
    _initialized = true;
    try {
        const { app } = require('electron');
        _dataDir   = path.join(app.getPath('userData'), 'orbit-learned-limits');
        _statsFile = path.join(_dataDir, 'model-stats.json');
        fs.mkdirSync(_dataDir, { recursive: true });

        if (fs.existsSync(_statsFile)) {
            const raw = fs.readFileSync(_statsFile, 'utf8');
            store = JSON.parse(raw);
            console.log(`[ActiveLearner] Loaded stats for ${Object.keys(store).length} model(s)`);
        }
    } catch (e) {
        console.error('[ActiveLearner] Failed to initialize stats file:', e.message);
        store = {};
    }
}

// ── Persistence ───────────────────────────────────────────────────────────────

function _scheduleWrite() {
    if (_writeTimer) return;
    _writeTimer = setTimeout(() => {
        _writeTimer = null;
        _persistNow();
    }, WRITE_DEBOUNCE_MS);
}

function _persistNow() {
    if (!_statsFile) return;
    try {
        fs.writeFileSync(_statsFile, JSON.stringify(store, null, 2), 'utf8');
    } catch (e) {
        console.error('[ActiveLearner] Failed to persist stats:', e.message);
    }
}

// ── Learner ───────────────────────────────────────────────────────────────────

/**
 * Record observed token usage for a model.
 *
 * @param {string} modelId        - Exact model ID string (no normalization)
 * @param {object} payload
 * @param {number} [payload.promptTokens]   - Actual tokens consumed (from API usage)
 * @param {number} [payload.charLength]     - Total character length of the payload sent
 * @param {number} [payload.overflowAt]     - Token count of a payload that triggered a 400
 */
function learn(modelId, { promptTokens, charLength, overflowAt } = {}) {
    _ensureInit();
    if (!modelId) return;

    if (!store[modelId]) {
        store[modelId] = {
            samples: [],
            maxTokensSeen: 0,
            minContextSuccess: Infinity,
            lastKnownOverflowAt: null,
            lastUpdated: new Date().toISOString(),
        };
    }

    const entry = store[modelId];
    entry.lastUpdated = new Date().toISOString();

    // Record overflow event
    if (overflowAt != null && overflowAt > 0) {
        entry.lastKnownOverflowAt = overflowAt;
        _scheduleWrite();
        return;
    }

    // Record successful call stats
    if (promptTokens != null && promptTokens > 0) {
        if (promptTokens > entry.maxTokensSeen) {
            entry.maxTokensSeen = promptTokens;
        }
        if (promptTokens < entry.minContextSuccess) {
            entry.minContextSuccess = promptTokens;
        }

        // Compute chars-per-token ratio and add to rolling window
        if (charLength != null && charLength > 0 && promptTokens > 0) {
            const ratio = charLength / promptTokens;
            entry.samples.push(ratio);
            // Drop oldest samples beyond the window
            if (entry.samples.length > MAX_SAMPLES) {
                entry.samples = entry.samples.slice(entry.samples.length - MAX_SAMPLES);
            }
        }
    }

    _scheduleWrite();
}

// ── Utility ───────────────────────────────────────────────────────────────────

function _average(arr) {
    if (!arr || arr.length === 0) return null;
    return arr.reduce((a, b) => a + b, 0) / arr.length;
}

/**
 * Estimate token count for a given text length using learned ratio for modelId.
 * Returns null if no ratio is known yet.
 *
 * @param {string} modelId
 * @param {number} charLength
 * @returns {number|null}
 */
function estimateTokens(modelId, charLength) {
    _ensureInit();
    const entry = store[modelId];
    if (!entry || entry.samples.length === 0) return null;
    const ratio = _average(entry.samples);
    if (!ratio) return null;
    return Math.ceil(charLength / ratio);
}

// ── Registry ──────────────────────────────────────────────────────────────────

/**
 * Returns the effective safe budget and confidence level for a model.
 *
 * Priority:
 *   1. ≥5 samples   → use learned average, confidence "learned"
 *   2. 1–4 samples  → use learned average with 30% safety margin, confidence "estimated"
 *   3. Has overflowAt only → 70% of overflow value, confidence "estimated"
 *   4. No data      → lowest maxTokensSeen across all models; if none, ABSOLUTE_FALLBACK_BUDGET
 *
 * @param {string} modelId
 * @returns {{ safeInputBudget: number, charsPerToken: number|null, confidence: 'learned'|'estimated'|'unknown' }}
 */
function getEffectiveLimit(modelId) {
    _ensureInit();

    const entry = store[modelId];

    // Tier 1: enough samples for a reliable learned limit
    if (entry && entry.samples.length >= 5) {
        const ratio = _average(entry.samples);
        // Use maxTokensSeen as the budget ceiling — subtract a 10% headroom
        const budget = Math.floor(entry.maxTokensSeen * 0.90);
        return {
            safeInputBudget: Math.max(budget, ABSOLUTE_FALLBACK_BUDGET),
            charsPerToken: ratio,
            confidence: 'learned',
        };
    }

    // Tier 2: some samples but not enough to be confident → add 30% safety margin
    if (entry && entry.samples.length > 0) {
        const ratio = _average(entry.samples);
        const budget = entry.maxTokensSeen > 0
            ? Math.floor(entry.maxTokensSeen * 0.90 * 0.70) // extra 30% reduction
            : ABSOLUTE_FALLBACK_BUDGET;
        return {
            safeInputBudget: Math.max(budget, ABSOLUTE_FALLBACK_BUDGET),
            charsPerToken: ratio,
            confidence: 'estimated',
        };
    }

    // Tier 3: have seen an overflow but no successful samples
    if (entry && entry.lastKnownOverflowAt) {
        return {
            safeInputBudget: Math.max(Math.floor(entry.lastKnownOverflowAt * 0.70), ABSOLUTE_FALLBACK_BUDGET),
            charsPerToken: null,
            confidence: 'estimated',
        };
    }

    // Tier 4: completely unknown — use lowest maxTokensSeen across ALL known models as a conservative proxy
    const allModels = Object.values(store);
    const lowestMax = allModels
        .map(m => m.maxTokensSeen)
        .filter(v => v > 0)
        .sort((a, b) => a - b)[0];

    return {
        safeInputBudget: lowestMax ? Math.floor(lowestMax * 0.70) : ABSOLUTE_FALLBACK_BUDGET,
        charsPerToken: null,
        confidence: 'unknown',
    };
}

/**
 * Record that a context overflow occurred for a model (400 error).
 * Sets lastKnownOverflowAt and reduces future budget derived from maxTokensSeen.
 *
 * @param {string} modelId
 * @param {number} estimatedTokenCount - Estimated tokens of the payload that caused the 400
 */
function recordOverflow(modelId, estimatedTokenCount) {
    learn(modelId, { overflowAt: estimatedTokenCount });
}

/**
 * After a 400 overflow, reduce the internal cap by 25% and persist.
 * Called when we want to actively worsen the model's budget before a retry.
 *
 * @param {string} modelId
 */
function shrinkBudget(modelId) {
    _ensureInit();
    const entry = store[modelId];
    if (!entry) return;
    if (entry.maxTokensSeen > 0) {
        entry.maxTokensSeen = Math.floor(entry.maxTokensSeen * 0.75);
        entry.lastUpdated = new Date().toISOString();
        _scheduleWrite();
        console.log(`[ActiveLearner] Shrunk budget for ${modelId} to maxTokensSeen=${entry.maxTokensSeen}`);
    }
}

// ── Flush on process exit ─────────────────────────────────────────────────────
// Ensure in-flight debounced writes are flushed if the process exits cleanly.
process.on('exit', () => {
    if (_writeTimer) {
        clearTimeout(_writeTimer);
        _persistNow();
    }
});

// ── Exports ───────────────────────────────────────────────────────────────────
module.exports = {
    learn,
    getEffectiveLimit,
    estimateTokens,
    recordOverflow,
    shrinkBudget,
};
