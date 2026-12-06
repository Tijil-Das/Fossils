"""OpenAI-compatible API server for DeepSeek Web (port 8082)."""
import base64
from email.parser import BytesParser
from email.policy import default as email_policy
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
import time
import uuid

from deepseek_client import DeepSeekClient

CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")
PORT = int(os.environ.get("PORT", "8082"))

MODELS = {
    "deepseek-chat": {"thinking": False, "search": False},
    "deepseek-reasoner": {"thinking": True, "search": False},
    "deepseek-r1": {"thinking": True, "search": False},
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


def _load_token() -> str:
    if os.path.exists(CONFIG_PATH):
        with open(CONFIG_PATH, encoding="utf-8") as f:
            return json.load(f).get("user_token", "")
    return os.environ.get("DEEPSEEK_USER_TOKEN", "")


def _extract_token_from_headers(headers) -> str:
    auth = headers.get("Authorization", "")
    if auth.startswith("Bearer "):
        candidate = auth[7:].strip()
        # Allow passing real DeepSeek user_token as Bearer, otherwise fall back to config.json
        if candidate and candidate not in ("sk-dummy", "dummy", "opencode", "none"):
            return _load_token() or candidate
    return _load_token()


def _resolve_flags(req: dict, model: str) -> tuple[bool, bool]:
    cfg = MODELS.get(model, MODELS["deepseek-chat"])
    thinking = cfg["thinking"]
    search = cfg["search"]

    if "thinking_enabled" in req:
        thinking = bool(req["thinking_enabled"])
    elif isinstance(req.get("thinking"), dict):
        t = req["thinking"].get("type")
        if t == "enabled":
            thinking = True
        elif t == "disabled":
            thinking = False
    elif "reasoning_effort" in req:
        effort = str(req["reasoning_effort"]).lower()
        thinking = effort not in ("none", "off", "false", "0")

    if "search_enabled" in req:
        search = bool(req["search_enabled"])

    return thinking, search


def _parse_data_uri(uri: str) -> tuple[bytes, str] | None:
    if not uri.startswith("data:"):
        return None
    header, _, b64 = uri.partition(",")
    if ";base64" not in header:
        return None
    mime = header[5:].split(";")[0] or "application/octet-stream"
    return base64.b64decode(b64), mime


def _extract_content_and_files(content, client: DeepSeekClient, ref_file_ids: list[str]) -> str:
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return str(content or "")

    text_parts = []
    for part in content:
        if not isinstance(part, dict):
            text_parts.append(str(part))
            continue
        ptype = part.get("type", "")
        if ptype in ("text", "input_text"):
            text_parts.append(part.get("text", ""))
        elif ptype == "image_url":
            url = (part.get("image_url") or {}).get("url", "")
            parsed = _parse_data_uri(url)
            if parsed:
                data, mime = parsed
                ext = mime.split("/")[-1].split("+")[0] or "png"
                biz = client.upload_file(data, f"image_{uuid.uuid4().hex[:8]}.{ext}", mime)
                if biz.get("id"):
                    ref_file_ids.append(biz["id"])
            elif url:
                text_parts.append(f"[Image: {url}]")
        elif ptype in ("file", "input_file"):
            fobj = part.get("file") or part
            fid = fobj.get("file_id")
            if fid:
                ref_file_ids.append(fid)
            elif fobj.get("file_data"):
                parsed = _parse_data_uri(fobj["file_data"])
                if parsed:
                    data, mime = parsed
                    fname = fobj.get("filename", f"file_{uuid.uuid4().hex[:8]}")
                    biz = client.upload_file(data, fname, mime)
                    if biz.get("id"):
                        ref_file_ids.append(biz["id"])
    return "\n".join(p for p in text_parts if p)


def _format_tools_instruction(tools: list[dict]) -> str:
    specs = []
    for t in tools:
        fn = t.get("function") if t.get("type") == "function" else t
        if not isinstance(fn, dict):
            continue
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


def _format_messages(messages: list[dict], tools: list[dict] | None, client: DeepSeekClient) -> tuple[str, list[str]]:
    ref_file_ids: list[str] = []
    parts: list[str] = []

    if tools:
        parts.append(f"[system]\n{_format_tools_instruction(tools)}")

    for m in messages:
        role = m.get("role", "user")
        text = _extract_content_and_files(m.get("content", ""), client, ref_file_ids)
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


class Handler(BaseHTTPRequestHandler):
    def _send_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

    def _send_json(self, obj: dict, code: int = 200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

    def do_GET(self):
        path = self.path.split("?")[0].rstrip("/")
        if path == "/health":
            self._send_json({"status": "ok"})
        elif path in ("/v1/models", "/models"):
            now = int(time.time())
            self._send_json({
                "object": "list",
                "data": [
                    {"id": m, "object": "model", "created": now, "owned_by": "deepseek"}
                    for m in MODELS
                ],
            })
        else:
            self._send_json({"error": {"message": "Not found"}}, 404)

    def _handle_file_upload(self, token: str):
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
            self._send_json({"error": {"message": "Missing 'file' field in multipart body"}}, 400)
            return

        client = DeepSeekClient(token)
        try:
            biz = client.upload_file(file_bytes, filename, mime_type)
        except Exception as e:
            self._send_json({"error": {"message": f"upload failed: {e}"}}, 502)
            return

        self._send_json({
            "id": biz.get("id", ""),
            "object": "file",
            "bytes": len(file_bytes),
            "created_at": int(time.time()),
            "filename": filename,
            "purpose": "assistants",
        })

    def do_POST(self):
        path = self.path.split("?")[0].rstrip("/")
        token = _extract_token_from_headers(self.headers)
        if not token:
            self._send_json({"error": {"message": "Missing user_token. Run python login_deepseek.py first."}}, 401)
            return

        if path in ("/v1/files", "/files"):
            self._handle_file_upload(token)
            return

        if path not in ("/v1/chat/completions", "/chat/completions"):
            self._send_json({"error": {"message": "Not found"}}, 404)
            return

        length = int(self.headers.get("Content-Length", "0"))
        req = json.loads(self.rfile.read(length).decode("utf-8"))
        model = req.get("model", "deepseek-chat")
        thinking, search = _resolve_flags(req, model)
        stream = bool(req.get("stream", False))
        tools = req.get("tools")
        include_usage = bool((req.get("stream_options") or {}).get("include_usage", False))

        client = DeepSeekClient(token)
        try:
            prompt, ref_file_ids = _format_messages(req.get("messages", []), tools, client)
        except Exception as e:
            self._send_json({"error": {"message": f"file/message processing error: {e}"}}, 400)
            return

        cid = f"chatcmpl-{uuid.uuid4().hex[:12]}"
        created = int(time.time())
        prompt_tokens = _estimate_tokens(prompt)

        if stream and not tools:
            self.send_response(200)
            self._send_cors_headers()
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            completion_chars = 0
            try:
                for kind, delta in client.chat_completion_events(prompt, thinking, search, ref_file_ids):
                    completion_chars += len(delta)
                    delta_obj = {"reasoning_content": delta} if kind == "thinking" else {"content": delta}
                    chunk = {
                        "id": cid,
                        "object": "chat.completion.chunk",
                        "created": created,
                        "model": model,
                        "choices": [{"index": 0, "delta": delta_obj, "finish_reason": None}],
                    }
                    self.wfile.write(f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n".encode("utf-8"))
                    self.wfile.flush()
                done = {
                    "id": cid,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": model,
                    "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
                }
                if include_usage:
                    ctok = max(1, completion_chars // 4)
                    done["usage"] = {
                        "prompt_tokens": prompt_tokens,
                        "completion_tokens": ctok,
                        "total_tokens": prompt_tokens + ctok,
                    }
                self.wfile.write(f"data: {json.dumps(done)}\n\ndata: [DONE]\n\n".encode("utf-8"))
                self.wfile.flush()
            except Exception as e:
                print(f"[Stream error] {e}")
            return

        try:
            thinking_parts, content_parts = [], []
            for kind, delta in client.chat_completion_events(prompt, thinking, search, ref_file_ids):
                if kind == "thinking":
                    thinking_parts.append(delta)
                else:
                    content_parts.append(delta)
            reasoning_text = "".join(thinking_parts)
            text = "".join(content_parts)
        except Exception as e:
            self._send_json({"error": {"message": f"upstream error: {e}"}}, 502)
            return

        tool_calls = []
        finish_reason = "stop"
        if tools:
            text, tool_calls = _parse_tool_calls(text)
            if tool_calls:
                finish_reason = "tool_calls"

        if stream:
            self.send_response(200)
            self._send_cors_headers()
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            if reasoning_text:
                self.wfile.write(f"data: {json.dumps({'id': cid, 'object': 'chat.completion.chunk', 'created': created, 'model': model, 'choices': [{'index': 0, 'delta': {'reasoning_content': reasoning_text}, 'finish_reason': None}]}, ensure_ascii=False)}\n\n".encode("utf-8"))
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
            self.wfile.write(f"data: {json.dumps(done)}\n\ndata: [DONE]\n\n".encode("utf-8"))
            self.wfile.flush()
            return

        message: dict = {"role": "assistant", "content": text or None}
        if reasoning_text:
            message["reasoning_content"] = reasoning_text
        if tool_calls:
            message["tool_calls"] = tool_calls

        completion_tokens = _estimate_tokens(reasoning_text + text)
        self._send_json({
            "id": cid,
            "object": "chat.completion",
            "created": created,
            "model": model,
            "choices": [{"index": 0, "message": message, "finish_reason": finish_reason}],
            "usage": {
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "total_tokens": prompt_tokens + completion_tokens,
            },
        })


if __name__ == "__main__":
    print(f"DeepSeek Web2API listening on http://127.0.0.1:{PORT}/v1")
    print(f"Models: {', '.join(MODELS.keys())}")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
