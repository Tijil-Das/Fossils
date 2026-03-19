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
        keyPlaceholder: 'AIza…',
        keyHint: 'Get your key at: aistudio.google.com/apikey',
        keyHintUrl: 'https://aistudio.google.com/apikey',
        keyPattern: '^AIza[A-Za-z0-9_-]{35,}$',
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
        keyPattern: '^gsk_[A-Za-z0-9_-]{40,}$',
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
        keyPattern: '^[A-Za-z0-9]{32,}$',
        supportsModelList: true,
        supportsVision: true,         // pixtral-* models support vision
        supportsWebSearch: true,
        supportsStreamOptions: true,  // Mistral supports stream_options: { include_usage: true }
        supportsMindMap: true,
        supportsSystemPrompt: true,
        icon: 'mistralai.png',
    },

    openrouter: {
        id: 'openrouter',
        name: 'OpenRouter',
        baseURL: 'https://openrouter.ai/api/v1',
        format: 'openai',
        defaultModel: 'openai/gpt-4o-mini',
        keyPlaceholder: 'sk-or-v1-...',
        keyHint: 'Get your key at: openrouter.ai/keys',
        keyHintUrl: 'https://openrouter.ai/keys',
        keyPattern: '^sk-or-v1-[a-zA-Z0-9]+$',
        supportsModelList: false, // User adds custom models from OpenRouter catalog in Manage Models (up to 40)
        supportsVision: true,    // Varies by model
        supportsWebSearch: false,
        supportsStreamOptions: true,
        supportsMindMap: true,
        supportsSystemPrompt: true,
        icon: 'openrouter.png',
    },

};

/** The ordered list for display in Settings */
const PROVIDER_ORDER = ['gemini', 'groq', 'mistral', 'openrouter'];

function getProvider(id) {
    return PROVIDERS[id] || PROVIDERS.gemini;
}

module.exports = { PROVIDERS, PROVIDER_ORDER, getProvider };
