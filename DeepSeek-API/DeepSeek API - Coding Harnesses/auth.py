"""Real-Chrome CDP authentication helper for chat.deepseek.com."""
import os
import shutil
import subprocess
import time
from playwright.sync_api import sync_playwright

from db import set_token

CDP_PORT = 9229
DEEPSEEK_URL = "https://chat.deepseek.com"


def _find_chrome() -> str:
    candidates = [
        shutil.which("chrome"),
        shutil.which("chrome.exe"),
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
    ]
    for path in candidates:
        if path and os.path.exists(path):
            return path
    raise FileNotFoundError("Google Chrome executable not found.")


def login_via_real_chrome(timeout_seconds: int = 180) -> dict:
    """Launch an app-owned, persistent real Chrome profile, wait for login, extract userToken."""
    chrome_path = _find_chrome()
    base_data = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
    user_data_dir = os.path.join(base_data, "DeepSeekAPI", "chrome_profile")
    os.makedirs(user_data_dir, exist_ok=True)

    proc = subprocess.Popen(
        [
            chrome_path,
            f"--remote-debugging-port={CDP_PORT}",
            f"--user-data-dir={user_data_dir}",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-blink-features=AutomationControlled",
            DEEPSEEK_URL,
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    deadline = time.time() + timeout_seconds
    token = ""
    try:
        with sync_playwright() as p:
            browser = None
            while time.time() < deadline:
                try:
                    browser = p.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP_PORT}")
                    break
                except Exception:
                    time.sleep(0.5)

            if not browser:
                raise TimeoutError("Timed out connecting to Chrome CDP.")

            while time.time() < deadline:
                for ctx in browser.contexts:
                    for page in ctx.pages:
                        if "chat.deepseek.com" in (page.url or ""):
                            try:
                                val = page.evaluate(
                                    """() => {
                                        const raw = localStorage.getItem('userToken');
                                        if (!raw) return '';
                                        try { return JSON.parse(raw).value || ''; }
                                        catch { return raw; }
                                    }"""
                                )
                                if isinstance(val, str) and len(val) > 20:
                                    token = val
                                    break
                            except Exception:
                                pass
                    if token:
                        break
                if token:
                    break
                time.sleep(1.0)
            try:
                for ctx in browser.contexts:
                    for page in ctx.pages:
                        page.close()
                browser.close()
            except Exception:
                pass
    finally:
        try:
            proc.terminate()
        except Exception:
            pass

    if not token:
        raise TimeoutError("Login timed out before userToken appeared in localStorage.")

    return set_token(token)
