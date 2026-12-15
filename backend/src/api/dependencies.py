"""Shared API dependencies and in-process chatbot sessions."""

from threading import Lock

from src.services.chat import Chatbot


class ChatbotSessions:
    """Keep conversation and draft-order state for active API sessions.

    This is intentionally process-local. For multiple workers or durable
    conversations, replace this store with Redis or a database-backed store.
    """

    def __init__(self) -> None:
        self._bots: dict[tuple[str, str], Chatbot] = {}
        self._lock = Lock()

    def get(self, user_id: str, session_id: str) -> Chatbot:
        key = (user_id.strip(), session_id.strip())
        with self._lock:
            if key not in self._bots:
                self._bots[key] = Chatbot(user_id=key[0], session_id=key[1])
            return self._bots[key]


sessions = ChatbotSessions()
