const f = require('./electron/geminiChat.cjs');
const db = require('./electron/db.cjs');
const km = require('./electron/keyManager.cjs');

db.init(() => 'Account 1');
f.init(() => 'Account 1');

(async () => {
    try {
        const key = await km.getProviderKey('openrouter');
        console.log('Key length:', key?.length);
        const prompt = 'Hello, AI! Please teach me about space.' + '\n\n---\nBased on this conversation, generate a concise 4-5 word title for this chat. Append it at the very end of your response as a JSON block in this exact format: {"chat_title": "..."}';
        
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
            body: JSON.stringify({ model: 'moonshotai/kimi-k2-instruct', messages: [{role: 'user', content: prompt }] })
        });
        
        const data = await res.json();
        const fullResponse = data.choices[0].message.content;
        console.log('--- FULL RESPONSE START ---');
        console.log(fullResponse);
        console.log('--- FULL RESPONSE END ---');

        const titleMatch = fullResponse.match(/```(?:json)?\s*(\{[\s\S]*?"chat_title"\s*:\s*"[^"]+"[\s\S]*?\})\s*```\s*$/i) || 
                           fullResponse.match(/(\{[\s\S]*?"chat_title"\s*:\s*"[^"]+"[\s\S]*?\})\s*$/i);

        console.log('REGEX DID MATCH:', !!titleMatch);
    } catch (e) {
        console.error(e);
    }
})();
