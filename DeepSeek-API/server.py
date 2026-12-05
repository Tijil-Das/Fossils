"""OpenAI-compatible API server for DeepSeek Web (port 8082)."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import time
import uuid

from deepseek_client import DeepSeekClient

CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "config.json")
PORT = 8082

MODELS = {
    "deepseek-chat": {"thinking": False, "search": False},
    "deepseek-reasoner": {"thinking": True, "search": False},
    "deepseek-search": {"thinking": False, "search": True},
}


def _load_token() -> str:
    if os.path.exists(CONFIG_PATH):
        with open(CONFIG_PATH, encoding="utf-8") as f:
            return json.load(f).get("user_token", "")
    return os.environ.get("DEEPSEEK_USER_TOKEN", "")


def _format_messages(messages: list[dict]) -> str:
    if len(messages) == 1:
        return str(messages[0].get("content", ""))
    parts = []
    for m in messages:
        role = m.get("role", "user")
        content = m.get("content", "")
        parts.append(f"[{role}]\n{content}")
    return "\n\n".join(parts)


class Handler(BaseHTTPRequestHandler):
    def _send_json(self, obj: dict, code: int = 200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.rstrip("/") == "/v1/models":
            self._send_json({
                "object": "list",
                "data": [{"id": m, "object": "model", "owned_by": "deepseek"} for m in MODELS],
            })
        else:
            self._send_json({"error": {"message": "Not found"}}, 404)

    def do_POST(self):
        if self.path.rstrip("/") != "/v1/chat/completions":
            self._send_json({"error": {"message": "Not found"}}, 404)
            return

        length = int(self.headers.get("Content-Length", "0"))
        req = json.loads(self.rfile.read(length).decode("utf-8"))
        model = req.get("model", "deepseek-chat")
        cfg = MODELS.get(model, MODELS["deepseek-chat"])
        stream = bool(req.get("stream", False))
        prompt = _format_messages(req.get("messages", []))

        token = _load_token()
        if not token:
            self._send_json({"error": {"message": "Missing user_token. Run python login_deepseek.py first."}}, 401)
            return

        client = DeepSeekClient(token)
        cid = f"chatcmpl-{uuid.uuid4().hex[:12]}"
        created = int(time.time())

        if stream:
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            try:
                for delta in client.chat_completion_stream(prompt, cfg["thinking"], cfg["search"]):
                    chunk = {
                        "id": cid,
                        "object": "chat.completion.chunk",
                        "created": created,
                        "model": model,
                        "choices": [{"index": 0, "delta": {"content": delta}, "finish_reason": None}],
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
                self.wfile.write(f"data: {json.dumps(done)}\n\ndata: [DONE]\n\n".encode("utf-8"))
                self.wfile.flush()
            except Exception as e:
                print(f"[Stream error] {e}")
            return

        try:
            text = client.chat_completion(prompt, cfg["thinking"], cfg["search"])
        except Exception as e:
            self._send_json({"error": {"message": f"upstream error: {e}"}}, 502)
            return

        self._send_json({
            "id": cid,
            "object": "chat.completion",
            "created": created,
            "model": model,
            "choices": [{"index": 0, "message": {"role": "assistant", "content": text}, "finish_reason": "stop"}],
        })


if __name__ == "__main__":
    print(f"DeepSeek Web2API listening on http://127.0.0.1:{PORT}/v1")
    print(f"Models: {', '.join(MODELS.keys())}")
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
