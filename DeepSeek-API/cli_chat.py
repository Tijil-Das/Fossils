"""Streaming CLI chat client for DeepSeek Web2API (port 8082)."""
import json
import sys
import urllib.error
import urllib.request

BASE_URL = "http://127.0.0.1:8082/v1/chat/completions"
MODEL = "deepseek-chat"


def main():
    model = sys.argv[1] if len(sys.argv) > 1 else MODEL
    messages = []
    print(f"DeepSeek CLI Chat ({model}) — type 'exit' or 'quit' to stop.\n")

    while True:
        try:
            user_input = input("You: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nBye!")
            break

        if not user_input:
            continue
        if user_input.lower() in ("exit", "quit"):
            print("Bye!")
            break

        messages.append({"role": "user", "content": user_input})
        req = urllib.request.Request(
            BASE_URL,
            data=json.dumps({"model": model, "messages": messages, "stream": True}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
        )
        try:
            print("\nDeepSeek: ", end="", flush=True)
            full_reply = []
            with urllib.request.urlopen(req, timeout=120) as resp:
                for raw_line in resp:
                    line = raw_line.decode("utf-8", errors="replace").strip()
                    if not line.startswith("data: "):
                        continue
                    payload = line[6:]
                    if payload == "[DONE]":
                        break
                    chunk = json.loads(payload)
                    delta = chunk["choices"][0]["delta"].get("content", "")
                    if delta:
                        print(delta, end="", flush=True)
                        full_reply.append(delta)
            print("\n")
            messages.append({"role": "assistant", "content": "".join(full_reply)})
        except urllib.error.URLError as e:
            print(f"\n[Error] Could not reach server at {BASE_URL}: {e}\n")
            messages.pop()
        except Exception as e:
            print(f"\n[Error] {e}\n")
            messages.pop()


if __name__ == "__main__":
    main()
