"""SQLite persistence for DeepSeek API state (token, device_id, chat_id, edit_count)."""
import os
import sqlite3
import threading
import uuid

_DEFAULT_DATA_DIR = os.path.join(
    os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"),
    "DeepSeekAPI",
)
DB_PATH = os.environ.get(
    "DEEPSEEK_API_DB_PATH",
    os.path.join(_DEFAULT_DATA_DIR, "deepseek_api.db"),
)
_LOCK = threading.Lock()


def _connect() -> sqlite3.Connection:
    os.makedirs(os.path.dirname(os.path.abspath(DB_PATH)), exist_ok=True)
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with _LOCK, _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS api_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                user_token TEXT NOT NULL DEFAULT '',
                device_id TEXT NOT NULL DEFAULT '',
                current_chat_id TEXT NOT NULL DEFAULT '',
                edit_count INTEGER NOT NULL DEFAULT 0,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        row = conn.execute("SELECT id FROM api_state WHERE id = 1").fetchone()
        if not row:
            conn.execute(
                "INSERT INTO api_state (id, user_token, device_id, current_chat_id, edit_count) VALUES (1, '', ?, '', 0)",
                (str(uuid.uuid4()),),
            )
        conn.commit()


def get_state() -> dict:
    init_db()
    with _LOCK, _connect() as conn:
        row = conn.execute("SELECT * FROM api_state WHERE id = 1").fetchone()
        return dict(row)


def set_token(user_token: str) -> dict:
    init_db()
    with _LOCK, _connect() as conn:
        row = conn.execute("SELECT device_id FROM api_state WHERE id = 1").fetchone()
        device_id = row["device_id"] if row and row["device_id"] else str(uuid.uuid4())
        conn.execute(
            """
            UPDATE api_state
            SET user_token = ?, device_id = ?, current_chat_id = '', edit_count = 0, updated_at = CURRENT_TIMESTAMP
            WHERE id = 1
            """,
            (user_token, device_id),
        )
        conn.commit()
    return get_state()


def clear_token() -> None:
    init_db()
    with _LOCK, _connect() as conn:
        conn.execute(
            "UPDATE api_state SET user_token = '', current_chat_id = '', edit_count = 0, updated_at = CURRENT_TIMESTAMP WHERE id = 1"
        )
        conn.commit()


def update_chat_state(current_chat_id: str, edit_count: int) -> None:
    init_db()
    with _LOCK, _connect() as conn:
        conn.execute(
            """
            UPDATE api_state
            SET current_chat_id = ?, edit_count = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = 1
            """,
            (current_chat_id, edit_count),
        )
        conn.commit()
