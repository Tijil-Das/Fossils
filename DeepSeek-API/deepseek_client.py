"""Hardened DeepSeek Web client with curl_cffi, SQLite state, and 20-edit chat rotation."""
import json
import mimetypes
import threading
from typing import Iterator
from curl_cffi import CurlMime
from curl_cffi.requests import Session

from db import get_state, update_chat_state
from pow import solve_pow

BASE_URL = "https://chat.deepseek.com/api/v0"
MAX_EDITS_PER_CHAT = 20

_HTTP_LOCK = threading.Lock()
_HTTP_SESSIONS: dict[str, Session] = {}
_CLIENT_LOCK = threading.Lock()


class TokenExpiredError(RuntimeError):
    """Raised when DeepSeek rejects the user_token (40003 / 401)."""


class DeepSeekClient:
    def __init__(self, timeout: int = 120):
        self.timeout = timeout

    def _require_state(self) -> dict:
        state = get_state()
        if not state.get("user_token"):
            raise TokenExpiredError("User_Token expired! Login again and retry.")
        return state

    def _headers(self, state: dict, include_json: bool = True) -> dict:
        h = {
            "Authorization": f"Bearer {state['user_token']}",
            "Origin": "https://chat.deepseek.com",
            "Referer": "https://chat.deepseek.com/",
            "x-app-version": "20241129.1",
            "x-client-locale": "en_US",
            "x-client-platform": "web",
            "x-client-version": "1.6.1",
            "x-device-id": state["device_id"],
            "x-device-model": "",
        }
        if include_json:
            h["Content-Type"] = "application/json"
        return h

    def _http(self, token: str) -> Session:
        with _HTTP_LOCK:
            sess = _HTTP_SESSIONS.get(token)
            if sess is None:
                sess = Session(impersonate="chrome", timeout=self.timeout)
                _HTTP_SESSIONS[token] = sess
            return sess

    def _check_payload(self, resp, action: str) -> dict:
        if resp.status_code == 401:
            raise TokenExpiredError("User_Token expired! Login again and retry.")
        resp.raise_for_status()
        payload = resp.json()
        code = payload.get("code", 0)
        if code == 40003 or payload.get("msg") == "INVALID_TOKEN":
            raise TokenExpiredError("User_Token expired! Login again and retry.")
        data = payload.get("data")
        if not data or "biz_data" not in data:
            raise RuntimeError(f"DeepSeek {action} failed: {payload}")
        return data["biz_data"]

    def verify_token(self) -> bool:
        """Return True if current user_token is valid, raise TokenExpiredError if not."""
        cid = self.create_chat()
        self.delete_chat(cid)
        return True

    def create_chat(self) -> str:
        state = self._require_state()
        http = self._http(state["user_token"])
        r = http.post(
            f"{BASE_URL}/chat_session/create",
            json={"character_id": None},
            headers=self._headers(state),
        )
        biz = self._check_payload(r, "create_chat")
        return biz["chat_session"]["id"] if "chat_session" in biz else biz["id"]

    def delete_chat(self, chat_id: str) -> None:
        if not chat_id:
            return
        state = self._require_state()
        http = self._http(state["user_token"])
        r = http.post(
            f"{BASE_URL}/chat_session/delete",
            json={"chat_session_id": chat_id},
            headers=self._headers(state),
        )
        if r.status_code == 401:
            raise TokenExpiredError("User_Token expired! Login again and retry.")

    def _acquire_chat_for_edit(self, state: dict) -> str:
        chat_id = state.get("current_chat_id", "")
        edit_count = int(state.get("edit_count", 0))

        if chat_id and edit_count < MAX_EDITS_PER_CHAT:
            update_chat_state(chat_id, edit_count + 1)
            return chat_id

        if chat_id:
            try:
                self.delete_chat(chat_id)
            except Exception:
                pass

        new_id = self.create_chat()
        update_chat_state(new_id, 1)
        return new_id

    def _pow_header(self, state: dict, target_path: str = "/api/v0/chat/completion") -> str:
        http = self._http(state["user_token"])
        r = http.post(
            f"{BASE_URL}/chat/create_pow_challenge",
            json={"target_path": target_path},
            headers=self._headers(state),
        )
        biz = self._check_payload(r, "create_pow_challenge")
        return solve_pow(biz["challenge"])

    def upload_file(self, data: bytes, filename: str, mime_type: str | None = None) -> dict:
        """Upload PDF, Word, PowerPoint, image, or text file to DeepSeek."""
        if not mime_type:
            mime_type = mimetypes.guess_type(filename)[0] or "application/octet-stream"
        with _CLIENT_LOCK:
            state = self._require_state()
            http = self._http(state["user_token"])
            headers = self._headers(state, include_json=False)
            headers["x-ds-pow-response"] = self._pow_header(state, "/api/v0/file/upload_file")

            mp = CurlMime()
            mp.addpart(name="file", content_type=mime_type, filename=filename, data=data)
            try:
                r = http.post(f"{BASE_URL}/file/upload_file", multipart=mp, headers=headers)
                return self._check_payload(r, "upload_file")
            finally:
                mp.close()

    def chat_completion_events(
        self,
        prompt: str,
        thinking_enabled: bool = False,
        search_enabled: bool = False,
        ref_file_ids: list[str] | None = None,
        chat_id: str | None = None,
        parent_message_id: str | None = None,
    ) -> Iterator[tuple[str, str]]:
        """Stream (kind, text) events where kind is 'thinking' or 'content'."""
        with _CLIENT_LOCK:
            state = self._require_state()
            http = self._http(state["user_token"])
            target_chat = chat_id or self._acquire_chat_for_edit(state)

            headers = self._headers(state)
            headers["x-ds-pow-response"] = self._pow_header(state, "/api/v0/chat/completion")

            body = {
                "chat_session_id": target_chat,
                "parent_message_id": parent_message_id,
                "prompt": prompt,
                "ref_file_ids": ref_file_ids or [],
                "thinking_enabled": thinking_enabled,
                "search_enabled": search_enabled,
            }

            current_kind = "content"
            resp = http.post(f"{BASE_URL}/chat/completion", json=body, headers=headers, stream=True)
            try:
                if resp.status_code == 401:
                    raise TokenExpiredError("User_Token expired! Login again and retry.")
                resp.raise_for_status()
                for raw_line in resp.iter_lines():
                    line = raw_line.decode("utf-8", errors="replace") if isinstance(raw_line, bytes) else raw_line
                    if not line.startswith("data: "):
                        if line.strip().startswith("{"):
                            try:
                                err = json.loads(line.strip())
                                if err.get("code") == 40003 or err.get("msg") == "INVALID_TOKEN":
                                    raise TokenExpiredError("User_Token expired! Login again and retry.")
                            except TokenExpiredError:
                                raise
                            except Exception:
                                pass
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
