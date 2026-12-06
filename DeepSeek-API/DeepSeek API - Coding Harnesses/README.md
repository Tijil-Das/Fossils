# DeepSeek API — Coding Harnesses

OpenAI-compatible DeepSeek Web inference server tailored for coding harnesses (**OpenCode**, **Cline**, **Roo Code**, **Aider**, etc.), built on top of the hardened DeepSeek API core.

## Coding-Harness Features

- **Tool / Function Calling (`tools` → `tool_calls`)**: Injects OpenAI `tools` schemas, serializes `assistant.tool_calls` and `tool` role history, and parses both `<tool_call>` and DeepSeek `<｜DSML｜...>` blocks into OpenAI `tool_calls` (`finish_reason: "tool_calls"`).
- **Token `usage` Reporting**: Returns `usage` (`prompt_tokens`, `completion_tokens`, `total_tokens`) in non-streaming responses and in the final SSE chunk when `stream_options.include_usage` is `true`.
- **DeepThink & `reasoning_effort`**: Separates `reasoning_content` from `content` in streaming and non-streaming responses; supports `thinking_enabled`, `deep_think`, `thinking`, and `reasoning_effort`.
- **Web Search & Attachments**: Toggle `search_enabled` / `search`, upload PDF/Word/PowerPoint/images via `POST /v1/files`, or pass inline base64 `image_url` / `file` parts.
- **Persistent State & Auth**: Real-Chrome CDP sign-in (`POST /v1/auth/login`), 20-edit first-message chat reuse, and SQLite + `__pycache__` stored in `%LOCALAPPDATA%\DeepSeekAPI\`.

## Quick Start

```powershell
pip install curl_cffi playwright
python server.py
```

Point your coding harness `baseURL` to `http://127.0.0.1:8082/v1` (with any dummy API key like `sk-dummy`), then sign in once via `POST http://127.0.0.1:8082/v1/auth/login`.
