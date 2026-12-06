"""DeepSeekHashV1 Proof-of-Work solver using DeepSeek's sha3_wasm_bg.wasm via wasmtime."""
import base64
import json
import os
import struct
import wasmtime

_WASM_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sha3_wasm_bg.wasm")
_ENGINE = wasmtime.Engine()
_MODULE = wasmtime.Module.from_file(_ENGINE, _WASM_PATH)


def _wasm_solve(challenge: str, prefix: str, difficulty: float) -> int:
    store = wasmtime.Store(_ENGINE)
    instance = wasmtime.Instance(store, _MODULE, [])
    exports = instance.exports(store)
    memory = exports["memory"]
    add_to_stack = exports["__wbindgen_add_to_stack_pointer"]
    malloc = exports["__wbindgen_export_0"]
    wasm_solve = exports["wasm_solve"]

    def write_str(s: str) -> tuple[int, int]:
        raw = s.encode("utf-8")
        ptr = malloc(store, len(raw), 1)
        memory.write(store, raw, ptr)
        return ptr, len(raw)

    retptr = add_to_stack(store, -16)
    try:
        c_ptr, c_len = write_str(challenge)
        p_ptr, p_len = write_str(prefix)
        wasm_solve(store, retptr, c_ptr, c_len, p_ptr, p_len, float(difficulty))
        out = memory.read(store, retptr, retptr + 16)
        status, val = struct.unpack("<i4xd", out[:16])
        # status != 0 means found, or check val
        if status == 0:
            raise RuntimeError("wasm_solve failed to find PoW solution")
        return int(val)
    finally:
        add_to_stack(store, 16)


def solve_pow(challenge_obj: dict) -> str:
    """Solve DeepSeekHashV1 PoW challenge and return Base64 x-ds-pow-response."""
    algorithm = challenge_obj["algorithm"]
    challenge = challenge_obj["challenge"]
    salt = challenge_obj["salt"]
    expire_at = challenge_obj["expire_at"]
    difficulty = float(challenge_obj.get("difficulty", 144000))
    signature = challenge_obj["signature"]
    target_path = challenge_obj.get("target_path", "/api/v0/chat/completion")

    prefix = f"{salt}_{expire_at}_"
    answer = _wasm_solve(challenge, prefix, difficulty)

    payload = {
        "algorithm": algorithm,
        "challenge": challenge,
        "salt": salt,
        "answer": answer,
        "signature": signature,
        "target_path": target_path,
    }
    return base64.b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")).decode("ascii")
