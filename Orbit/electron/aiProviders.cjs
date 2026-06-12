'use strict';

/**
 * aiProviders.cjs — Static registry of AI provider configurations.
 *
 * format values:
 *   'gemini'    → uses native Google Gemini REST API
 *   'openai'    → OpenAI-compatible /chat/completions endpoint
 *   'anthropic' → Anthropic Messages API (custom headers + body)
 *
 * Capability flags:
 *   supportsVision        — can accept base64 image content parts
 *   supportsStreamOptions — safe to send stream_options.include_usage
 *   supportsWebSearch     — native web-search tool support
 *   supportsMindMap       — can generate mind maps via the HTML prompt
 *   supportsSystemPrompt  — supports a top-level system/instruction field
 */

const PROVIDERS = {
    gemini: {
        id: 'gemini',
        name: 'Gemini (Google AI Studio)',
        baseURL: 'https://generativelanguage.googleapis.com/v1beta',
        format: 'gemini',
        defaultModel: 'gemini-2.0-flash',
        keyPlaceholder: 'AIza… or AQ…',
        keyHint: 'Get your key at: aistudio.google.com/apikey',
        keyHintUrl: 'https://aistudio.google.com/apikey',
        supportsModelList: true,
        supportsVision: true,
        supportsWebSearch: true,
        supportsStreamOptions: false, // Gemini uses its own streaming format
        supportsMindMap: true,
        supportsSystemPrompt: true,
        icon: 'googleaistudio.png',
    },

    groq: {
        id: 'groq',
        name: 'Groq',
        baseURL: 'https://api.groq.com/openai/v1',
        format: 'openai',
        defaultModel: 'llama-3.3-70b-versatile',
        keyPlaceholder: 'gsk_…',
        keyHint: 'Get your key at: console.groq.com/keys',
        keyHintUrl: 'https://console.groq.com/keys',
        supportsModelList: true,
        supportsVision: true,        // llama-3.2-vision family
        supportsWebSearch: false,
        supportsStreamOptions: true,
        supportsMindMap: true,
        supportsSystemPrompt: true,
        icon: 'groq.png',
    },

    mistral: {
        id: 'mistral',
        name: 'Mistral AI',
        baseURL: 'https://api.mistral.ai/v1',
        format: 'openai',
        defaultModel: 'mistral-small-latest',
        keyPlaceholder: 'your-key',
        keyHint: 'Get your key at: admin.mistral.ai/organization/api-keys',
        keyHintUrl: 'https://admin.mistral.ai/organization/api-keys',
        supportsModelList: true,
        supportsVision: true,         // pixtral-* models support vision
        supportsWebSearch: true,
        supportsStreamOptions: true,  // Mistral supports stream_options: { include_usage: true }
        supportsMindMap: true,
        supportsSystemPrompt: true,
        icon: 'mistralai.png',
    },
};

const PROVIDER_ORDER = ['gemini', 'groq', 'mistral'];

function getProvider(id) {
    return PROVIDERS[id] || PROVIDERS.gemini;
}

module.exports = { PROVIDERS, PROVIDER_ORDER, getProvider };
