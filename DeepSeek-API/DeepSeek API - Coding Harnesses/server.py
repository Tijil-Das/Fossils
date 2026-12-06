"""Hardened, OpenAI-compatible DeepSeek Web Inference API Server."""
import os
import sys

sys.pycache_prefix = os.path.join(
    os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"),
    "DeepSeekAPI",
    "pycache",
)

import base64
from email.parser import BytesParser
from email.policy import default as email_policy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import re
import time
import uuid

from auth import login_via_real_chrome
from db import clear_token, get_state, init_db
from deepseek_client import DeepSeekClient, TokenExpiredError

PORT = int(os.environ.get("PORT", "8082"))

MODELS = {
    "deepseek-chat": {"thinking": False, "search": False},
    "deepseek-reasoner": {"thinking": True, "search": False},
    "deepseek-search": {"thinking": False, "search": True},
    "deepseek-reasoner-search": {"thinking": True, "search": True},
}

TOOL_CALL_RE = re.compile(r"<tool_call>\s*(\{.*?\})\s*</tool_call>", re.DOTALL)
DSML_TAG_PREFIX = r"<\s*(?:[|｜]\s*)+DSML\s*(?:[|｜]\s*)+"
DSML_CLOSE_PREFIX = r"</\s*(?:[|｜]\s*)+DSML\s*(?:[|｜]\s*)+"
DSML_BLOCK_RE = re.compile(
    rf"{DSML_TAG_PREFIX}(?:function_)?calls\s*>(.*?){DSML_CLOSE_PREFIX}(?:function_)?calls\s*>",
    re.DOTALL,
)
DSML_INVOKE_RE = re.compile(
    rf'{DSML_TAG_PREFIX}invoke\s+name="([^"]+)"\s*>(.*?){DSML_CLOSE_PREFIX}invoke\s*>',
    re.DOTALL,
)
DSML_PARAM_RE = re.compile(
    rf'{DSML_TAG_PREFIX}parameter\s+name="([^"]+)"(?:\s+string="(true|false)")?\s*>(.*?){DSML_CLOSE_PREFIX}parameter\s*>',
    re.DOTALL,
)


def _resolve_flags(req: dict, model: str) -> tuple[bool, bool]:
    cfg = MODELS.get(model, MODELS["deepseek-chat"])
    thinking = cfg["thinking"]
    search = cfg["search"]

    if "thinking_enabled" in req:
        thinking = bool(req["thinking_enabled"])
    elif "deep_think" in req:
        thinking = bool(req["deep_think"])
    elif isinstance(req.get("thinking"), dict):
        t = req["thinking"].get("type")
        if t == "enabled":
            thinking = True
        elif t == "disabled":
            thinking = False
    elif "reasoning_effort" in req:
        thinking = str(req["reasoning_effort"]).lower() not in ("none", "off", "false", "0")

    if "search_enabled" in req:
        search = bool(req["search_enabled"])
    elif "search" in req:
        search = bool(req["search"])

    return thinking, search


def _parse_data_uri(uri: str) -> tuple[bytes, str] | None:
    if not uri.startswith("data:"):
        return None
    header, _, b64 = uri.partition(",")
    if ";base64" not in header:
        return None
    mime = header[5:].split(";")[0] or "application/octet-stream"
    return base64.b64decode(b64), mime


def _format_tools_instruction(tools: list[dict]) -> str:
    specs = []
    for t in tools:
        fn = t.get("function") if t.get("type") == "function" else t
        if isinstance(fn, dict):
            specs.append({
                "name": fn.get("name"),
                "description": fn.get("description", ""),
                "parameters": fn.get("parameters", {}),
            })
    return (
        "You have access to the following tools. To call a tool, respond with one or more "
        "<tool_call> blocks containing valid JSON with \"name\" and \"arguments\" keys, like:\n"
        "<tool_call>{\"name\": \"tool_name\", \"arguments\": {\"arg\": \"value\"}}</tool_call>\n"
        "Only output <tool_call> blocks when calling a tool.\n\n"
        f"Available tools:\n{json.dumps(specs, ensure_ascii=False)}"
    )


def _parse_tool_calls(text: str) -> tuple[str, list[dict]]:
    calls = []
    for match in TOOL_CALL_RE.finditer(text):
        try:
            payload = json.loads(match.group(1))
            name = payload.get("name")
            args = payload.get("arguments", {})
            if not isinstance(args, str):
                args = json.dumps(args, ensure_ascii=False)
            if name:
                calls.append({
                    "id": f"call_{uuid.uuid4().hex[:12]}",
                    "type": "function",
                    "function": {"name": name, "arguments": args},
                })
        except Exception:
            continue

    for block in DSML_BLOCK_RE.finditer(text):
        for inv in DSML_INVOKE_RE.finditer(block.group(1)):
            name = inv.group(1)
            args_dict = {}
            for pm in DSML_PARAM_RE.finditer(inv.group(2)):
                pname, is_str, pval = pm.group(1), pm.group(2), pm.group(3)
                if is_str == "false":
                    try:
                        args_dict[pname] = json.loads(pval)
                    except Exception:
                        args_dict[pname] = pval
                else:
                    args_dict[pname] = pval
            calls.append({
                "id": f"call_{uuid.uuid4().hex[:12]}",
                "type": "function",
                "function": {"name": name, "arguments": json.dumps(args_dict, ensure_ascii=False)},
            })

    cleaned = TOOL_CALL_RE.sub("", text)
    cleaned = DSML_BLOCK_RE.sub("", cleaned).strip() if calls else text
    return cleaned, calls


def _estimate_tokens(text: str) -> int:
    return max(1, len(text) // 4) if text else 0


def _extract_prompt_and_files(
    messages: list[dict],
    client: DeepSeekClient,
    extra_file_ids: list[str],
    tools: list[dict] | None = None,
) -> tuple[str, list[str]]:
    ref_file_ids = list(extra_file_ids)
    parts: list[str] = []
    if tools:
        parts.append(f"[system]\n{_format_tools_instruction(tools)}")

    for m in messages:
        role = m.get("role", "user")
        content = m.get("content", "")
        if isinstance(content, str):
            text = content
        elif isinstance(content, list):
            text_chunks = []
            for item in content:
                if not isinstance(item, dict):
                    text_chunks.append(str(item))
                    continue
                itype = item.get("type", "")
                if itype in ("text", "input_text"):
                    text_chunks.append(item.get("text", ""))
                elif itype == "image_url":
                    url = (item.get("image_url") or {}).get("url", "")
                    parsed = _parse_data_uri(url)
                    if parsed:
                        data, mime = parsed
                        ext = mime.split("/")[-1].split("+")[0] or "png"
                        biz = client.upload_file(data, f"image_{uuid.uuid4().hex[:8]}.{ext}", mime)
                        if biz.get("id"):
                            ref_file_ids.append(biz["id"])
                    elif url:
                        text_chunks.append(f"[Image: {url}]")
                elif itype in ("file", "input_file"):
                    fobj = item.get("file") or item
                    if fobj.get("file_id"):
                        ref_file_ids.append(fobj["file_id"])
                    elif fobj.get("file_data"):
                        parsed = _parse_data_uri(fobj["file_data"])
                        if parsed:
                            data, mime = parsed
                            fname = fobj.get("filename", f"file_{uuid.uuid4().hex[:8]}")
                            biz = client.upload_file(data, fname, mime)
                            if biz.get("id"):
                                ref_file_ids.append(biz["id"])
            text = "\n".join(c for c in text_chunks if c)
        else:
            text = str(content or "")

        if role == "assistant" and m.get("tool_calls"):
            calls_str = "\n".join(
                f"<tool_call>{json.dumps({'name': tc['function']['name'], 'arguments': tc['function'].get('arguments', '{}')})}</tool_call>"
                for tc in m["tool_calls"]
                if "function" in tc
            )
            text = f"{text}\n{calls_str}".strip()
        elif role == "tool":
            tc_id = m.get("tool_call_id", "")
            role = f"tool ({tc_id})" if tc_id else "tool"

        parts.append(f"[{role}]\n{text}" if len(messages) > 1 or tools else text)

    return "\n\n".join(parts), ref_file_ids


class Handler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

    def _json(self, obj: dict, code: int = 200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?")[0].rstrip("/")
        if path == "/health":
            self._json({"status": "ok"})
        elif path == "/v1/auth/status":
            s = get_state()
            self._json({
                "authenticated": bool(s.get("user_token")),
                "device_id": s.get("device_id", ""),
                "current_chat_id": s.get("current_chat_id", ""),
                "edit_count": s.get("edit_count", 0),
                "updated_at": s.get("updated_at", ""),
            })
        elif path in ("/v1/models", "/models"):
            now = int(time.time())
            self._json({
                "object": "list",
                "data": [{"id": m, "object": "model", "created": now, "owned_by": "deepseek"} for m in MODELS],
            })
        else:
            self._json({"error": {"message": "Not found"}}, 404)

    def do_DELETE(self):
        path = self.path.split("?")[0].rstrip("/")
        if path.startswith("/v1/chats/"):
            chat_id = path[len("/v1/chats/"):].strip()
            if not chat_id:
                self._json({"error": {"message": "Missing chat_id"}}, 400)
                return
            try:
                DeepSeekClient().delete_chat(chat_id)
                self._json({"deleted": True, "id": chat_id})
            except TokenExpiredError as e:
                self._json({"error": {"message": str(e), "code": "token_expired"}}, 401)
            except Exception as e:
                self._json({"error": {"message": str(e)}}, 502)
        else:
            self._json({"error": {"message": "Not found"}}, 404)

    def _handle_file_upload(self):
        ctype = self.headers.get("Content-Type", "")
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length)
        msg = BytesParser(policy=email_policy).parsebytes(
            f"Content-Type: {ctype}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8") + raw
        )
        file_bytes = None
        filename = "upload.bin"
        mime_type = "application/octet-stream"
        if msg.is_multipart():
            for part in msg.iter_parts():
                if part.get_param("name", header="content-disposition") == "file":
                    filename = part.get_filename() or filename
                    mime_type = part.get_content_type() or mime_type
                    file_bytes = part.get_payload(decode=True)
                    break
        if not file_bytes:
            self._json({"error": {"message": "Missing 'file' field in multipart body"}}, 400)
            return

        try:
            biz = DeepSeekClient().upload_file(file_bytes, filename, mime_type)
            self._json({
                "id": biz.get("id", ""),
                "object": "file",
                "bytes": len(file_bytes),
                "created_at": int(time.time()),
                "filename": filename,
                "purpose": "assistants",
            })
        except TokenExpiredError as e:
            self._json({"error": {"message": str(e), "code": "token_expired"}}, 401)
        except Exception as e:
            self._json({"error": {"message": f"upload failed: {e}"}}, 502)

    def _run_completion(
        self,
        prompt: str,
        model: str,
        thinking: bool,
        search: bool,
        ref_file_ids: list[str],
        stream: bool,
        chat_id: str | None = None,
        parent_message_id: str | None = None,
        tools: list[dict] | None = None,
        include_usage: bool = False,
    ):
        client = DeepSeekClient()
        cid = f"chatcmpl-{uuid.uuid4().hex[:12]}"
        created = int(time.time())
        prompt_tokens = _estimate_tokens(prompt)

        if stream:
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            t_chars, c_chars = 0, 0
            buf = ""
            in_tool = False
            tool_buf = ""
            try:
                for kind, delta in client.chat_completion_events(
                    prompt, thinking, search, ref_file_ids, chat_id, parent_message_id
                ):
                    if kind == "thinking":
                        t_chars += len(delta)
                        chunk = {
                            "id": cid,
                            "object": "chat.completion.chunk",
                            "created": created,
                            "model": model,
                            "choices": [{"index": 0, "delta": {"reasoning_content": delta}, "finish_reason": None}],
                        }
                        self.wfile.write(f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n".encode("utf-8"))
                        self.wfile.flush()
                        continue

                    if not tools:
                        c_chars += len(delta)
                        chunk = {
                            "id": cid,
                            "object": "chat.completion.chunk",
                            "created": created,
                            "model": model,
                            "choices": [{"index": 0, "delta": {"content": delta}, "finish_reason": None}],
                        }
                        self.wfile.write(f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n".encode("utf-8"))
                        self.wfile.flush()
                        continue

                    if in_tool:
                        tool_buf += delta
                        continue

                    buf += delta
                    idx_tc = buf.find("<tool_call>")
                    idx_ds = buf.find("<｜DSML")
                    if idx_ds == -1:
                        idx_ds = buf.find("<|DSML")
                    cut = min([i for i in (idx_tc, idx_ds) if i != -1], default=-1)
                    if cut != -1:
                        emit = buf[:cut]
                        tool_buf = buf[cut:]
                        buf = ""
                        in_tool = True
                        if emit:
                            c_chars += len(emit)
                            chunk = {
                                "id": cid,
                                "object": "chat.completion.chunk",
                                "created": created,
                                "model": model,
                                "choices": [{"index": 0, "delta": {"content": emit}, "finish_reason": None}],
                            }
                            self.wfile.write(f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n".encode("utf-8"))
                            self.wfile.flush()
                    elif "<" not in buf[-16:]:
                        c_chars += len(buf)
                        chunk = {
                            "id": cid,
                            "object": "chat.completion.chunk",
                            "created": created,
                            "model": model,
                            "choices": [{"index": 0, "delta": {"content": buf}, "finish_reason": None}],
                        }
                        self.wfile.write(f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n".encode("utf-8"))
                        self.wfile.flush()
                        buf = ""

                if buf:
                    c_chars += len(buf)
                    chunk = {
                        "id": cid,
                        "object": "chat.completion.chunk",
                        "created": created,
                        "model": model,
                        "choices": [{"index": 0, "delta": {"content": buf}, "finish_reason": None}],
                    }
                    self.wfile.write(f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n".encode("utf-8"))
                    self.wfile.flush()

                finish_reason = "stop"
                if tool_buf:
                    rem, tool_calls = _parse_tool_calls(tool_buf)
                    if rem:
                        c_chars += len(rem)
                        chunk = {
                            "id": cid,
                            "object": "chat.completion.chunk",
                            "created": created,
                            "model": model,
                            "choices": [{"index": 0, "delta": {"content": rem}, "finish_reason": None}],
                        }
                        self.wfile.write(f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n".encode("utf-8"))
                        self.wfile.flush()
                    if tool_calls:
                        finish_reason = "tool_calls"
                        tc_deltas = [{"index": i, **tc} for i, tc in enumerate(tool_calls)]
                        chunk = {
                            "id": cid,
                            "object": "chat.completion.chunk",
                            "created": created,
                            "model": model,
                            "choices": [{"index": 0, "delta": {"tool_calls": tc_deltas}, "finish_reason": None}],
                        }
                        self.wfile.write(f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n".encode("utf-8"))
                        self.wfile.flush()

                done = {
                    "id": cid,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": model,
                    "choices": [{"index": 0, "delta": {}, "finish_reason": finish_reason}],
                }
                if include_usage:
                    ctok = max(1, (t_chars + c_chars) // 4)
                    done["usage"] = {
                        "prompt_tokens": prompt_tokens,
                        "completion_tokens": ctok,
                        "total_tokens": prompt_tokens + ctok,
                    }
                self.wfile.write(f"data: {json.dumps(done)}\n\ndata: [DONE]\n\n".encode("utf-8"))
                self.wfile.flush()
            except TokenExpiredError as e:
                err = {"error": {"message": str(e), "code": "token_expired"}}
                self.wfile.write(f"data: {json.dumps(err)}\n\ndata: [DONE]\n\n".encode("utf-8"))
                self.wfile.flush()
            except Exception as e:
                err = {"error": {"message": str(e)}}
                self.wfile.write(f"data: {json.dumps(err)}\n\ndata: [DONE]\n\n".encode("utf-8"))
                self.wfile.flush()
            return

        try:
            t_parts, c_parts = [], []
            for kind, delta in client.chat_completion_events(
                prompt, thinking, search, ref_file_ids, chat_id, parent_message_id
            ):
                (t_parts if kind == "thinking" else c_parts).append(delta)
            reasoning = "".join(t_parts)
            text = "".join(c_parts)
        except TokenExpiredError as e:
            self._json({"error": {"message": str(e), "code": "token_expired"}}, 401)
            return
        except Exception as e:
            self._json({"error": {"message": f"upstream error: {e}"}}, 502)
            return

        tool_calls = []
        finish_reason = "stop"
        if tools:
            text, tool_calls = _parse_tool_calls(text)
            if tool_calls:
                finish_reason = "tool_calls"

        completion_tokens = _estimate_tokens(reasoning + text)
        usage = {
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
        }

        if stream:
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            if reasoning:
                self.wfile.write(f"data: {json.dumps({'id': cid, 'object': 'chat.completion.chunk', 'created': created, 'model': model, 'choices': [{'index': 0, 'delta': {'reasoning_content': reasoning}, 'finish_reason': None}]}, ensure_ascii=False)}\n\n".encode("utf-8"))
            if text:
                self.wfile.write(f"data: {json.dumps({'id': cid, 'object': 'chat.completion.chunk', 'created': created, 'model': model, 'choices': [{'index': 0, 'delta': {'content': text}, 'finish_reason': None}]}, ensure_ascii=False)}\n\n".encode("utf-8"))
            if tool_calls:
                tc_deltas = [{"index": i, **tc} for i, tc in enumerate(tool_calls)]
                self.wfile.write(f"data: {json.dumps({'id': cid, 'object': 'chat.completion.chunk', 'created': created, 'model': model, 'choices': [{'index': 0, 'delta': {'tool_calls': tc_deltas}, 'finish_reason': None}]}, ensure_ascii=False)}\n\n".encode("utf-8"))
            done = {
                "id": cid,
                "object": "chat.completion.chunk",
                "created": created,
                "model": model,
                "choices": [{"index": 0, "delta": {}, "finish_reason": finish_reason}],
            }
            if include_usage:
                done["usage"] = usage
            self.wfile.write(f"data: {json.dumps(done)}\n\ndata: [DONE]\n\n".encode("utf-8"))
            self.wfile.flush()
            return

        msg: dict = {"role": "assistant", "content": text or None}
        if reasoning:
            msg["reasoning_content"] = reasoning
        if tool_calls:
            msg["tool_calls"] = tool_calls

        self._json({
            "id": cid,
            "object": "chat.completion",
            "created": created,
            "model": model,
            "choices": [{"index": 0, "message": msg, "finish_reason": finish_reason}],
            "usage": usage,
        })

    def do_POST(self):
        path = self.path.split("?")[0].rstrip("/")

        if path == "/v1/auth/logout":
            clear_token()
            self._json({"authenticated": False})
            return

        if path == "/v1/auth/login":
            try:
                req = self._read_json()
                state = get_state()
                if state.get("user_token"):
                    try:
                        DeepSeekClient().verify_token()
                        self._json({
                            "authenticated": True,
                            "message": "Already logged in",
                            "device_id": state["device_id"],
                            "edit_count": state["edit_count"],
                        })
                        return
                    except TokenExpiredError:
                        pass
                state = login_via_real_chrome(timeout_seconds=int(req.get("timeout", 180)))
                self._json({
                    "authenticated": True,
                    "device_id": state["device_id"],
                    "edit_count": state["edit_count"],
                })
            except Exception as e:
                self._json({"error": {"message": f"login failed: {e}"}}, 500)
            return

        if path in ("/v1/files", "/files"):
            self._handle_file_upload()
            return

        if path == "/v1/chats":
            try:
                chat_id = DeepSeekClient().create_chat()
                self._json({"id": chat_id, "object": "chat"})
            except TokenExpiredError as e:
                self._json({"error": {"message": str(e), "code": "token_expired"}}, 401)
            except Exception as e:
                self._json({"error": {"message": str(e)}}, 502)
            return

        if path == "/v1/messages/edit":
            req = self._read_json()
            model = req.get("model", "deepseek-chat")
            thinking, search = _resolve_flags(req, model)
            self._run_completion(
                prompt=req.get("prompt", ""),
                model=model,
                thinking=thinking,
                search=search,
                ref_file_ids=req.get("ref_file_ids") or [],
                stream=bool(req.get("stream", False)),
                chat_id=req.get("chat_id"),
                parent_message_id=req.get("parent_message_id"),
            )
            return

        if path in ("/v1/chat/completions", "/chat/completions"):
            req = self._read_json()
            model = req.get("model", "deepseek-chat")
            thinking, search = _resolve_flags(req, model)
            tools = req.get("tools")
            include_usage = bool((req.get("stream_options") or {}).get("include_usage", False))
            client = DeepSeekClient()
            try:
                prompt, ref_file_ids = _extract_prompt_and_files(
                    req.get("messages", []), client, req.get("ref_file_ids") or [], tools
                )
            except TokenExpiredError as e:
                self._json({"error": {"message": str(e), "code": "token_expired"}}, 401)
                return
            except Exception as e:
                self._json({"error": {"message": f"file/message processing error: {e}"}}, 400)
                return

            self._run_completion(
                prompt=prompt,
                model=model,
                thinking=thinking,
                search=search,
                ref_file_ids=ref_file_ids,
                stream=bool(req.get("stream", False)),
                tools=tools,
                include_usage=include_usage,
            )
            return

        self._json({"error": {"message": "Not found"}}, 404)


if __name__ == "__main__":
    init_db()
    print(f"Hardened DeepSeek API listening on http://127.0.0.1:{PORT}/v1")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
