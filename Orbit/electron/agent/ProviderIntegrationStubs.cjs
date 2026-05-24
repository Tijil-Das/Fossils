/* eslint-env node */
/**
 * Real LLM provider integration for the Agent Loop.
 * Supports Gemini (via generateContent) and OpenAI-compatible providers
 * (Groq, Mistral, OpenRouter) with tool/function calling.
 */

const {
  AGENT_LLM_MAX_TOKENS,
  AGENT_LLM_TIMEOUT_MS
} = require('../values.cjs');

/**
 * @param {Array} conversationHistory  - Array of { role, content, tool_calls?, tool_call_id? } messages
 * @param {Array} tools                - OpenAI-format tool schema array
 * @param {Function} onStreamToken     - Callback to stream text tokens to UI
 * @param {object} providerConfig      - { provider, apiKey, model, providerCfg }
 * @returns {Promise<{ message: object, tool_calls: Array }>}
 */
async function callLLMProvider(conversationHistory, tools, onStreamToken, providerConfig) {
  const { provider, apiKey, model, providerCfg } = providerConfig;

  if (provider === 'gemini') {
    return callGemini(conversationHistory, tools, onStreamToken, apiKey, model);
  } else {
    return callOpenAICompatible(conversationHistory, tools, onStreamToken, apiKey, model, providerCfg);
  }
}

// ── Gemini via generateContent ───────────────────────────────────────────────
async function callGemini(conversationHistory, tools, onStreamToken, apiKey, model) {
  const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

  // Convert OpenAI message format → Gemini format
  const systemMsg = conversationHistory.find(m => m.role === 'system');
  const systemInstruction = systemMsg ? { parts: [{ text: systemMsg.content }] } : undefined;

  const contents = conversationHistory
    .filter(m => m.role !== 'system')
    .map(m => {
      if (m.role === 'user') {
        return { role: 'user', parts: [{ text: m.content }] };
      }
      if (m.role === 'assistant') {
        if (m.tool_calls && m.tool_calls.length > 0) {
          // assistant wants to call a tool
          return {
            role: 'model',
            parts: m.tool_calls.map(tc => ({
              functionCall: {
                name: tc.function.name,
                args: JSON.parse(tc.function.arguments || '{}'),
              }
            }))
          };
        }
        return { role: 'model', parts: [{ text: m.content || '' }] };
      }
      if (m.role === 'tool') {
        // Gemini expects function results as 'user' role with functionResponse part
        return {
          role: 'user',
          parts: [{
            functionResponse: {
              name: m.name,
              response: { content: m.content },
            }
          }]
        };
      }
      return null;
    })
    .filter(Boolean);

  // Convert OpenAI tool schema → Gemini function declarations
  const functionDeclarations = tools.map(t => ({
    name: t.function.name,
    description: t.function.description,
    parameters: t.function.parameters,
  }));

  const body = {
    contents,
    tools: [{ functionDeclarations }],
    generationConfig: { maxOutputTokens: AGENT_LLM_MAX_TOKENS },
    ...(systemInstruction ? { systemInstruction } : {}),
  };

  const res = await fetch(
    `${GEMINI_API_BASE}/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(AGENT_LLM_TIMEOUT_MS),
    }
  );

  if (!res.ok) {
    const raw = await res.text();
    throw new Error(`Gemini agent error ${res.status}: ${raw}`);
  }

  const data = await res.json();
  const candidate = data.candidates?.[0];
  const parts = candidate?.content?.parts || [];

  // Check for function call parts
  const fnParts = parts.filter(p => p.functionCall);
  if (fnParts.length > 0) {
    const tool_calls = fnParts.map((p, i) => ({
      id: `gemini_call_${Date.now()}_${i}`,
      type: 'function',
      function: {
        name: p.functionCall.name,
        arguments: JSON.stringify(p.functionCall.args || {}),
      }
    }));

    const message = {
      role: 'assistant',
      content: null,
      tool_calls,
    };
    return { message, tool_calls };
  }

  // Text response — stream it
  const text = parts.map(p => p.text || '').join('');
  if (text) onStreamToken(text);

  return {
    message: { role: 'assistant', content: text, tool_calls: [] },
    tool_calls: [],
  };
}

// ── OpenAI-compatible (Groq, Mistral, OpenRouter) ────────────────────────────
async function callOpenAICompatible(conversationHistory, tools, onStreamToken, apiKey, model, providerCfg) {
  const baseURL = providerCfg?.baseURL;
  if (!baseURL) throw new Error('No baseURL for provider');

  // Map history to standard OpenAI format (already in that format)
  const messages = conversationHistory.map(m => {
    if (m.role === 'assistant' && m.tool_calls) {
      return { role: 'assistant', content: m.content || null, tool_calls: m.tool_calls };
    }
    if (m.role === 'tool') {
      return { role: 'tool', tool_call_id: m.tool_call_id, name: m.name, content: m.content };
    }
    return { role: m.role, content: m.content };
  });

  const extraHeaders = {};
  if (providerCfg?.id === 'openrouter') {
    extraHeaders['HTTP-Referer'] = 'https://orbitstudy.app';
    extraHeaders['X-Title'] = 'Orbit Study';
  }

  const res = await fetch(`${baseURL}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      messages,
      tools,
      tool_choice: 'auto',
      max_tokens: AGENT_LLM_MAX_TOKENS,
      stream: false, // non-streaming for tool calling — streaming with tools is messy
    }),
    signal: AbortSignal.timeout(AGENT_LLM_TIMEOUT_MS),
  });

  if (!res.ok) {
    const raw = await res.text();
    throw new Error(`Agent LLM error ${res.status}: ${raw}`);
  }

  const data = await res.json();
  const choice = data.choices?.[0];
  const msg = choice?.message;

  if (!msg) throw new Error('No message in LLM response');

  const tool_calls = msg.tool_calls || [];

  if (tool_calls.length > 0) {
    return {
      message: { role: 'assistant', content: msg.content || null, tool_calls },
      tool_calls,
    };
  }

  // Final text answer
  const text = msg.content || '';
  if (text) onStreamToken(text);

  return {
    message: { role: 'assistant', content: text, tool_calls: [] },
    tool_calls: [],
  };
}

module.exports = { callLLMProvider };
