"""DTOs for recent chat history."""

from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone


@dataclass(frozen=True)
class ChatHistoryEntry:
    """One completed user query and chatbot answer."""

    user_query: str
    answer: str
    created_at: datetime
    menu_items: tuple[str, ...] = ()
    formulated_query: str | None = None


@dataclass
class ChatHistory:
    """Recent completed chats used for follow-up context."""

    entries: deque[ChatHistoryEntry] = field(
        default_factory=lambda: deque(maxlen=6)
    )

    def add(
        self,
        user_query: str,
        answer: str,
        menu_items: tuple[str, ...] = (),
        formulated_query: str | None = None,
    ) -> None:
        self.entries.append(
            ChatHistoryEntry(
                user_query=user_query,
                answer=answer,
                created_at=datetime.now(timezone.utc),
                menu_items=menu_items,
                formulated_query=formulated_query,
            )
        )
