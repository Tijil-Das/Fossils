"""Direct httpx client for chat.deepseek.com."""
import json
import httpx
from pow import solve_pow

BASE_URL = "https://chat.deepseek.com/api/v0"


class DeepSeekClient:
    def __init__(self, user_token: str, timeout: int = 120):
        self.user_token = user_token
        self.timeout = timeout
        self.base_headers = {
            "Authorization": f"Bearer {user_token}",
            "Content-Type": "application/json",
            "Origin": "https://chat.deepseek.com",
            "Referer": "https://chat.deepseek.com/",
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            ),
        }

    def create_session(self, client: httpx.Client) -> str:
        r = client.post(f"{BASE_URL}/chat_session/create", json={"character_id": None}, headers=self.base_headers)
        r.raise_for_status()
        biz = r.json()["data"]["biz_data"]
        return biz["chat_session"]["id"] if "chat_session" in biz else biz["id"]

    def delete_session(self, client: httpx.Client, session_id: str) -> None:
        try:
            client.post(f"{BASE_URL}/chat_session/delete", json={"chat_session_id": session_id}, headers=self.base_headers)
        except Exception:
            pass

    def get_pow_header(self, client: httpx.Client, target_path: str = "/api/v0/chat/completion") -> str:
        r = client.post(
            f"{BASE_URL}/chat/create_pow_challenge",
            json={"target_path": target_path},
            headers=self.base_headers,
        )
        r.raise_for_status()
        challenge = r.json()["data"]["biz_data"]["challenge"]
        return solve_pow(challenge)

    def chat_completion_stream(
        self,
        prompt: str,
        thinking_enabled: bool = False,
        search_enabled: bool = False,
        auto_delete: bool = True,
    ):
        with httpx.Client(timeout=self.timeout) as client:
            session_id = self.create_session(client)
            try:
                pow_header = self.get_pow_header(client)
                headers = dict(self.base_headers)
                headers["x-ds-pow-response"] = pow_header

                body = {
                    "chat_session_id": session_id,
                    "parent_message_id": None,
                    "prompt": prompt,
                    "ref_file_ids": [],
                    "thinking_enabled": thinking_enabled,
                    "search_enabled": search_enabled,
                }
                with client.stream("POST", f"{BASE_URL}/chat/completion", json=body, headers=headers) as resp:
                    resp.raise_for_status()
                    for line in resp.iter_lines():
                        if not line.startswith("data: "):
                            continue
                        raw = line[6:].strip()
                        if not raw or raw == "[DONE]":
                            continue
                        try:
                            obj = json.loads(raw)
                        except Exception:
                            continue
                        if obj.get("p") == "response/status":
                            continue
                        v = obj.get("v")
                        if isinstance(v, str) and v:
                            yield v
                        elif isinstance(v, dict):
                            frags = v.get("response", {}).get("fragments") or []
                            for frag in frags:
                                c = frag.get("content")
                                if isinstance(c, str) and c:
                                    yield c
            finally:
                if auto_delete:
                    self.delete_session(client, session_id)

    def chat_completion(self, prompt: str, thinking_enabled: bool = False, search_enabled: bool = False) -> str:
        return "".join(self.chat_completion_stream(prompt, thinking_enabled, search_enabled))
