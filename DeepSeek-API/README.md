# DeepSeek API

OpenAI-compatible DeepSeek Web inference servers with persistent SQLite state, Chrome TLS impersonation (`curl_cffi`), WASM Proof-of-Work solving, and real-Chrome CDP authentication.

## Variants

| Folder | Purpose | Key Features |
| :--- | :--- | :--- |
| **[DeepSeek API - General](./DeepSeek%20API%20-%20General/README.md)** | General-purpose inference API | DeepThink (`thinking_enabled` / `deep_think`), Web Search (`search_enabled` / `search`), File/Image uploads (`/v1/files`), Chat management (`/v1/chats`), Message editing (`/v1/messages/edit`), Real-Chrome CDP auth (`/v1/auth/login`), 20-edit first-message reuse |
| **[DeepSeek API - Coding Harnesses](./DeepSeek%20API%20-%20Coding%20Harnesses/README.md)** | Tailored for coding harnesses (OpenCode, Cline, Roo Code, Aider) | Everything in General **plus** OpenAI `tools` / `tool_calls` (including `<tool_call>` and DeepSeek `<｜DSML｜...>` parsing), `usage` reporting (`stream_options.include_usage`), and `reasoning_effort` |

## Quick Start

```powershell
pip install curl_cffi playwright
cd "DeepSeek API - General"   # or "DeepSeek API - Coding Harnesses"
python server.py
```

Both servers listen on `http://127.0.0.1:8082/v1` and store persistent state (`user_token`, `device_id`, `current_chat_id`, `edit_count`, and `__pycache__`) in `%LOCALAPPDATA%\DeepSeekAPI\`.
