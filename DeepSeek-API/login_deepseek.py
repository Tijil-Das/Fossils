"""Persistent Chrome login helper to extract DeepSeek userToken into config.json."""
import json
import os

from playwright.sync_api import sync_playwright

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROFILE_DIR = os.path.join(BASE_DIR, ".chrome_profile_deepseek")
CONFIG_PATH = os.path.join(BASE_DIR, "config.json")


def main():
    with sync_playwright() as p:
        context = p.chromium.launch_persistent_context(
            user_data_dir=PROFILE_DIR,
            channel="chrome",
            headless=False,
            ignore_default_args=["--enable-automation", "--no-sandbox"],
        )
        page = context.pages[0] if context.pages else context.new_page()
        page.goto("https://chat.deepseek.com/")
        print("1. Sign in to DeepSeek in the opened Chrome window.")
        print("2. Press Enter here once you are logged in...")
        input()

        token = page.evaluate("() => localStorage.getItem('userToken')")
        context.close()

    if token:
        try:
            parsed = json.loads(token)
            token = parsed.get("value", token) if isinstance(parsed, dict) else token
        except Exception:
            pass
        with open(CONFIG_PATH, "w", encoding="utf-8") as f:
            json.dump({"user_token": token}, f, indent=2)
        print(f"Saved user_token to {CONFIG_PATH}")
    else:
        print("Could not find userToken in localStorage.")


if __name__ == "__main__":
    main()
