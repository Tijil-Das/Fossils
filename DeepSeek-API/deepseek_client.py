"""Direct curl_cffi client for chat.deepseek.com with Chrome TLS impersonation & session reuse."""
import json
import mimetypes
import threading
from typing import Iterator
from curl_cffi import CurlMime
from curl_cffi.requests import Session
from pow import solve_pow

BASE_URL = "https://chat.deepseek.com/api/v0"
MAX_MSGS_PER_CHAT = 20

_STATE_LOCK = threading.Lock()
_TOKEN_STATES: dict[str, dict] = {}


class DeepSeekClient:
    def __init__(self, user_token: str, timeout: int = 120):
        self.user_token = user_token
        self.timeout = timeout
        self.base_headers = {
            "Authorization": f"Bearer {user_token}",
            "Content-Type": "application/json",
            "Origin": "https://chat.deepseek.com",
            "Referer": "https://chat.deepseek.com/",
            "x-app-version": "20241129.1",
            "x-client-locale": "en_US",
            "x-client-platform": "web",
            "x-client-version": "1.6.1",
        }

    def _get_state(self) -> dict:
        with _STATE_LOCK:
            state = _TOKEN_STATES.get(self.user_token)
            if state is None:
                state = {
                    "http": Session(impersonate="chrome", timeout=self.timeout),
                    "session_id": None,
                    "msg_count": 0,
                    "lock": threading.Lock(),
                }
                _TOKEN_STATES[self.user_token] = state
            return state

    def create_session(self, http: Session) -> str:
        r = http.post(
            f"{BASE_URL}/chat_session/create",
            json={"character_id": None},
            headers=self.base_headers,
        )
        r.raise_for_status()
        payload = r.json()
        data = payload.get("data")
        if not data or "biz_data" not in data:
            raise RuntimeError(f"DeepSeek create_session failed: {payload}")
        biz = data["biz_data"]
        return biz["chat_session"]["id"] if "chat_session" in biz else biz["id"]

    def delete_session(self, http: Session, session_id: str) -> None:
        try:
            http.post(
                f"{BASE_URL}/chat_session/delete",
                json={"chat_session_id": session_id},
                headers=self.base_headers,
            )
        except Exception:
            pass

    def _acquire_chat_session(self, state: dict) -> str:
        http: Session = state["http"]
        if state["session_id"] and state["msg_count"] < MAX_MSGS_PER_CHAT:
            state["msg_count"] += 1
            return state["session_id"]

        if state["session_id"]:
            self.delete_session(http, state["session_id"])

        new_id = self.create_session(http)
        state["session_id"] = new_id
        state["msg_count"] = 1
        return new_id

    def get_pow_header(self, http: Session, target_path: str = "/api/v0/chat/completion") -> str:
        r = http.post(
            f"{BASE_URL}/chat/create_pow_challenge",
            json={"target_path": target_path},
            headers=self.base_headers,
        )
        r.raise_for_status()
        payload = r.json()
        data = payload.get("data")
        if not data or "biz_data" not in data:
            raise RuntimeError(f"DeepSeek create_pow_challenge failed: {payload}")
        challenge = data["biz_data"]["challenge"]
        return solve_pow(challenge)

    def upload_file(self, data: bytes, filename: str, mime_type: str | None = None) -> dict:
        """Upload a file or image to chat.deepseek.com and return its metadata (including id)."""
        if not mime_type:
            mime_type = mimetypes.guess_type(filename)[0] or "application/octet-stream"
        state = self._get_state()
        with state["lock"]:
            http: Session = state["http"]
            pow_header = self.get_pow_header(http, "/api/v0/file/upload_file")
            headers = {k: v for k, v in self.base_headers.items() if k != "Content-Type"}
            headers["x-ds-pow-response"] = pow_header
            mp = CurlMime()
            mp.addpart(
                name="file",
                content_type=mime_type,
                filename=filename,
                data=data,
            )
            try:
                r = http.post(f"{BASE_URL}/file/upload_file", multipart=mp, headers=headers)
                r.raise_for_status()
                return r.json().get("data", {}).get("biz_data", {})
            finally:
                mp.close()

    def chat_completion_events(
        self,
        prompt: str,
        thinking_enabled: bool = False,
        search_enabled: bool = False,
        ref_file_ids: list[str] | None = None,
    ) -> Iterator[tuple[str, str]]:
        """Yield (kind, text) tuples where kind is 'thinking' or 'content'."""
        state = self._get_state()
        with state["lock"]:
            http: Session = state["http"]
            session_id = self._acquire_chat_session(state)
            pow_header = self.get_pow_header(http)
            headers = dict(self.base_headers)
            headers["x-ds-pow-response"] = pow_header

            # parent_message_id=None re-branches from the 1st message of the reused chat
            body = {
                "chat_session_id": session_id,
                "parent_message_id": None,
                "prompt": prompt,
                "ref_file_ids": ref_file_ids or [],
                "thinking_enabled": thinking_enabled,
                "search_enabled": search_enabled,
            }
            current_kind = "content"
            resp = http.post(f"{BASE_URL}/chat/completion", json=body, headers=headers, stream=True)
            try:
                resp.raise_for_status()
                for raw_line in resp.iter_lines():
                    line = raw_line.decode("utf-8", errors="replace") if isinstance(raw_line, bytes) else raw_line
                    if not line.startswith("data: "):
                        continue
                    raw = line[6:].strip()
                    if not raw or raw == "[DONE]":
                        continue
                    try:
                        obj = json.loads(raw)
                    except Exception:
                        continue
                    p = obj.get("p", "")
                    if p == "response/status":
                        continue
                    if "thinking" in p or p == "response/fragments/0/content":
                        current_kind = "thinking"
                    elif p == "response/content" or (
                        p.startswith("response/fragments/") and p != "response/fragments/-1/content"
                    ):
                        current_kind = "content"

                    v = obj.get("v")
                    if isinstance(v, str) and v:
                        yield (current_kind, v)
                    elif isinstance(v, list):
                        for frag in v:
                            if not isinstance(frag, dict):
                                continue
                            ftype = (frag.get("type") or "").upper()
                            if ftype:
                                current_kind = "thinking" if ftype == "THINK" else "content"
                            c = frag.get("content")
                            if isinstance(c, str) and c:
                                yield (current_kind, c)
                    elif isinstance(v, dict):
                        frags = v.get("response", {}).get("fragments") or []
                        for frag in frags:
                            ftype = (frag.get("type") or "").upper()
                            if ftype:
                                current_kind = "thinking" if ftype == "THINK" else "content"
                            c = frag.get("content")
                            if isinstance(c, str) and c:
                                yield (current_kind, c)
            finally:
                resp.close()

    def chat_completion_stream(
        self,
        prompt: str,
        thinking_enabled: bool = False,
        search_enabled: bool = False,
        ref_file_ids: list[str] | None = None,
    ) -> Iterator[str]:
        for kind, text in self.chat_completion_events(
            prompt, thinking_enabled, search_enabled, ref_file_ids
        ):
            if kind == "content":
                yield text

    def chat_completion(
        self,
        prompt: str,
        thinking_enabled: bool = False,
        search_enabled: bool = False,
        ref_file_ids: list[str] | None = None,
    ) -> str:
        return "".join(
            self.chat_completion_stream(prompt, thinking_enabled, search_enabled, ref_file_ids)
        )
