# DeepSeek Inference API

A clean, OpenAI-compatible HTTP inference API for `chat.deepseek.com` with persistent SQLite state, Chrome TLS impersonation (`curl_cffi`), WASM Proof-of-Work solving, and real-Chrome CDP authentication.

## Features

- **DeepThink (`thinking_enabled` / `deep_think`)**: Separates `reasoning_content` from final `content` in both streaming SSE and non-streaming responses.
- **Web Search (`search_enabled` / `search`)**: Toggle web search with citations independently or alongside DeepThink.
- **File & Image Attachments**: Upload PDF, Word, PowerPoint, and image files via `POST /v1/files` or inline base64 `image_url` / `file` parts in `POST /v1/chat/completions`.
- **Chat Management**: Create (`POST /v1/chats`) and delete (`DELETE /v1/chats/{chat_id}`) DeepSeek chats.
- **20-Edit First-Message Reuse**: Reuses the active `chat_id` by re-branching from the first message (`parent_message_id: null`) up to 20 times, then deletes the old chat and rotates to a new one.
- **Real-Chrome CDP Sign-In**: `POST /v1/auth/login` launches your installed Chrome with `--remote-debugging-port=9222` (no `webdriver` flag), waits for sign-in, and extracts `userToken` from `localStorage`.
- **Persistent State**: Stores `user_token`, stable `device_id` (UUID v4), `current_chat_id`, `edit_count`, and Python `__pycache__` in `%LOCALAPPDATA%\DeepSeekAPI\`.

## Quick Start

```powershell
pip install curl_cffi playwright
python server.py
```

The server listens on `http://127.0.0.1:8082/v1` (override port with `PORT`).

## Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Health check |
| `GET` | `/v1/models` | List available models (`deepseek-chat`, `deepseek-reasoner`, `deepseek-search`, `deepseek-reasoner-search`) |
| `POST` | `/v1/auth/login` | Launch real Chrome to sign in and persist `user_token` |
| `GET` | `/v1/auth/status` | Check auth status, `device_id`, `current_chat_id`, and `edit_count` |
| `POST` | `/v1/chat/completions` | OpenAI-compatible chat completions (streaming & non-streaming) |
| `POST` | `/v1/files` | Multipart file/image upload (`file` field) |
| `POST` | `/v1/chats` | Create a new DeepSeek chat |
| `DELETE` | `/v1/chats/{chat_id}` | Delete a DeepSeek chat |
| `POST` | `/v1/messages/edit` | Edit/re-branch a message in a specific `chat_id` |

If `user_token` is missing or revoked (`40003` / `401`), endpoints return HTTP `401` with:
```json
{"error": {"message": "User_Token expired! Login again and retry.", "code": "token_expired"}}
```

## Variants

- **`DeepSeek API - General`**: Clean general-purpose inference API (DeepThink, Search, Files, Chat management, Auth).
- **`DeepSeek API - Coding Harnesses`**: Adds OpenAI `tools` / `tool_calls` (including `<｜DSML｜...>` parsing), `usage` reporting, and `reasoning_effort` for OpenCode, Cline, Roo Code, etc.
