"""Chat route regression tests, with no external API or database calls."""
import json
import unittest
from unittest.mock import MagicMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from src.api.routers import chat
from src.services.chat import Chatbot


class ChatEndpointTest(unittest.TestCase):
    def test_chat_plans_with_and_without_preferences(self):
        app = FastAPI()
        app.include_router(chat.router, prefix="/api")
        app.dependency_overrides[chat.require_table] = lambda: 7
        client = TestClient(app)
        provider = MagicMock()
        bot = Chatbot(client=provider, user_id="guest-test", conversation_saver=MagicMock(return_value="test"))
        update = {"kind": "favorite_food", "action": "add", "value": "pizza"}
        for message, plan in [
            ("Hello", {"intent": "chitchat"}),
            ("I like pizza", {"intent": "chitchat", "preference_updates": [update]}),
        ]:
            with self.subTest(message=message), patch.object(chat.sessions, "get", return_value=bot):
                responses = [MagicMock(), MagicMock()]
                responses[0].choices[0].message.content = json.dumps(plan)
                responses[1].choices[0].message.content = "Hello from Lily"
                provider.chat.completions.create.side_effect = responses
                response = client.post("/api/chat", json={
                    "user_id": "guest-test", "session_id": "table-7", "message": message,
                })
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["answer"], "Hello from Lily")
        self.assertIn("pizza", bot.user_profile["favorite_foods"])
