import { MODEL_PRIORITY } from '../../public/Chatbot_Model_Priority.js';

/**
 * Discovered Data Shape for `availableModels`:
 * 
 * The models are fetched from the backend via the `list-available-models` IPC handler.
 * They are returned and stored in the frontend state as a flat array of objects (not per-provider maps).
 * 
 * Shape:
 * Array<{
 *   id: string,               // e.g., 'gemini-1.5-pro', 'gpt-4o'
 *   displayName: string,      // e.g., 'Gemini 1.5 Pro', 'GPT-4o'
 *   provider: string,         // e.g., 'gemini', 'openai', 'anthropic', 'mistral'
 *   providerName: string,     // e.g., 'Google AI Studio', 'OpenAI', 'Anthropic'
 *   inputTokenLimit: number | null,
 *   outputTokenLimit: number | null,
 *   available: boolean,
 *   supportsVision: boolean,
 *   description: string | null,
 *   webSearch: boolean,
 *   mediaImageIn: boolean | null,
 *   mediaImageOut: boolean | null,
 *   mediaOtherIn: boolean | string | null,
 *   mediaOtherOut: boolean | string | null
 * }>
 */

/**
 * Normalizes a string for fuzzy matching.
 * - Lowercases the string
 * - Removes common separator characters and replaces them with a single space
 * - Removes noise words
 * - Removes isolated version suffixes like v0, v1 (if followed by nothing or date)
 */
function normalizeString(str) {
    let s = str.toLowerCase();
    
    // Unify separators
    s = s.replace(/-/g, ' ').replace(/_/g, ' ').replace(/:/g, ' ').replace(/\//g, ' ').replace(/\\/g, ' ').replace(/\s+/g, ' ').trim();
    
    // Remove noise words
    const noiseWords = ['instruct', 'preview', 'latest', 'free', 'it', 'beta', 'exp', 'the', 'older'];
    const words = s.split(' ').filter(w => !noiseWords.includes(w));
    
    // Remove version suffixes like v0, v1, v1.5 mostly at the end
    let finalWords = [];
    for (let i = 0; i < words.length; i++) {
        const w = words[i];
        if (/^v\d+(\.\d+)?$/.test(w) && i === words.length - 1) {
            continue; // strip terminal vX
        }
        finalWords.push(w);
    }
    
    return finalWords.join(' ');
}

/**
 * Extracts key tokens (numbers, specific size markers) to assist with keyword matching.
 */
function extractMeaningfulTokens(str) {
    const s = normalizeString(str);
    const words = s.split(' ');
    const tokens = new Set();
    
    for (const w of words) {
        // Capture size markers (e.g., 70b, 8b)
        if (/^\d+(\.\d+)?[bm]$/.test(w)) {
            tokens.add(w);
        }
        // Capture distinct version numbers (e.g., 4o, 3.5, 4.6, 2512)
        else if (/^\d+(\.\d+)?[a-z]?$/.test(w) || /^\d{4,8}$/.test(w)) {
            tokens.add(w);
        }
        // Capture names longer than 2 chars
        else if (w.length > 2) {
            tokens.add(w);
        }
    }
    
    return Array.from(tokens);
}

/**
 * Calculates a simple character similarity score (longest common subsequence based or overlap).
 * We'll use a token-based overlap similarity for better robustness.
 */
function calculateSimilarity(str1, str2) {
    const s1 = normalizeString(str1);
    const s2 = normalizeString(str2);
    
    if (s1 === s2) return 1.0;
    
    const set1 = new Set(s1.split(' '));
    const set2 = new Set(s2.split(' '));
    
    // Intersection size
    let intersection = 0;
    for (const w of set1) {
        if (set2.has(w)) intersection++;
    }
    
    // Jaccard similarity or overlap ratio
    const minLen = Math.min(set1.size, set2.size);
    if (minLen === 0) return 0;
    
    return intersection / minLen;
}

/**
 * Tries to match a priority name to an available model ID using 4 strategies.
 * Returns the match strategy name or null.
 */
function getMatchStrategy(priorityName, modelId, modelDisplayName) {
    // a) Exact match
    if (priorityName === modelId || priorityName === modelDisplayName) {
        return 'exact';
    }

    // b) Normalized match
    const normPrio = normalizeString(priorityName);
    const normId = normalizeString(modelId);
    const normDisplay = normalizeString(modelDisplayName);
    
    if (normPrio === normId || normPrio === normDisplay) {
        return 'normalized';
    }
    
    // Check if one is entirely contained within the other normalized string
    // Only allow subset if the subset is at least 5 characters long to avoid matching generic short words.
    if ((normId.length > 4 && normPrio.includes(normId)) || 
        (normPrio.length > 4 && normId.includes(normPrio)) ||
        (normDisplay.length > 4 && normPrio.includes(normDisplay)) ||
        (normPrio.length > 4 && normDisplay.includes(normPrio))) {
         return 'normalized-subset';
    }

    // c) Keyword match (Strict exact token match intersection)
    const prioTokens = extractMeaningfulTokens(priorityName);
    const idTokens = extractMeaningfulTokens(modelId);
    
    // Check if all priority tokens exist exactly in model ID, or vice versa, 
    // but only if there are enough tokens to be meaningful (e.g. at least 2).
    if (prioTokens.length > 1 && idTokens.length > 1) {
        const idHasAllPrio = prioTokens.every(pt => idTokens.includes(pt));
        const prioHasAllId = idTokens.every(it => prioTokens.includes(it));
        
        if (idHasAllPrio || prioHasAllId) {
            return 'keyword';
        }
    }

    // d) Similarity score match (> 0.80)
    const simId = calculateSimilarity(priorityName, modelId);
    const simDisp = calculateSimilarity(priorityName, modelDisplayName);
    
    if (simId > 0.85 || simDisp > 0.85) { // Increased threshold to 0.85 to be safer
        return 'similarity';
    }

    return null;
}

/**
 * Resolves available models against the MODEL_PRIORITY list.
 * 
 * @param {Array<Object>} availableModels Flat array of model objects from the backend
 * @param {Array<string>} customPriorityList Optional array of strings overriding the default priority
 * @returns {Array<Object>} Array of prioritized model entries
 */
export function resolveModelPriorities(availableModels, customPriorityList = null) {
    if (!availableModels || !Array.isArray(availableModels) || availableModels.length === 0) {
        return [];
    }

    const matchedModels = [];
    const usedModelIds = new Set();
    const priorityListToUse = customPriorityList && customPriorityList.length > 0 ? customPriorityList : MODEL_PRIORITY;
    
    // Run through the priority list from top to bottom
    for (let i = 0; i < priorityListToUse.length; i++) {
        const priorityName = priorityListToUse[i];
        
        // Find all potential matches in the available models
        let bestMatch = null;
        let bestStrategy = null;
        let bestStrategyScore = 4; // 1: exact, 2: normalized, 3: keyword, 4: similarity
        
        for (const model of availableModels) {
            // Respect ambiguity rule: "Never duplicate a model in the output"
            // "If multiple priority entries match the same available model ID, only the highest-ranked one counts"
            if (usedModelIds.has(model.id)) continue;
            
            const strategy = getMatchStrategy(priorityName, model.id, model.displayName);
            if (strategy) {
                let score = 4;
                if (strategy === 'exact') score = 1;
                else if (strategy.startsWith('normalized')) score = 2;
                else if (strategy === 'keyword') score = 3;
                
                // Keep the match with the best (lowest) score.
                // If scores are tied, prefer highest specificity (longer ID).
                if (!bestMatch || score < bestStrategyScore || (score === bestStrategyScore && model.id.length > bestMatch.id.length)) {
                    bestMatch = model;
                    bestStrategy = strategy;
                    bestStrategyScore = score;
                }
            }
        }
        
        if (bestMatch) {
            usedModelIds.add(bestMatch.id);
            matchedModels.push({
                rank: i + 1,
                priorityName: priorityName,
                id: bestMatch.id,
                model: bestMatch, // Full original object
                matchStrategy: bestStrategy
            });
        }
    }
    
    return matchedModels;
}

/**
 * Returns the highest priority available model ID.
 * 
 * @param {Array<Object>} availableModels Array of available model objects
 * @param {Array<string>} excludeIds Array of model IDs to ignore (for fallback)
 * @returns {string|null} The single highest-priority available model ID, or null
 */
export function getBestAvailableModel(availableModels, excludeIds = []) {
    const prioritized = resolveModelPriorities(availableModels);
    
    for (const p of prioritized) {
        if (!excludeIds.includes(p.id)) {
            return p.id;
        }
    }
    
    return null;
}
