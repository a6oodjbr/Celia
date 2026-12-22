"""Exercise order persistence and WebSocket delivery without a live Supabase project."""
import asyncio
from datetime import datetime, timedelta, timezone
import os
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from postgrest.exceptions import APIError
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from src.api.routers import orders, tables, chat, customers
from src.services.supabase import orders as persistence


class OrderTimerTests(unittest.IsolatedAsyncioTestCase):
    @patch.object(persistence, "create_supabase_client")
    def test_timer_and_manual_override(self, factory):
        table = factory.return_value.table.return_value
        before = datetime.now(timezone.utc)
        persistence.update_order_status("o1", "confirmed", 12)
        values = table.update.call_args.args[0]
        deadline = datetime.fromisoformat(values["auto_ready_at"])
        self.assertGreaterEqual(deadline, before + timedelta(minutes=12))
        self.assertLessEqual(deadline, datetime.now(timezone.utc) + timedelta(minutes=12))
        for status in ("preparing", "ready", "completed", "cancelled"):
            persistence.update_order_status("o1", status)
            self.assertEqual(table.update.call_args.args[0], {
                "status": status, "estimated_minutes": None, "auto_ready_at": None,
            })
        for status, minutes in [("cancelled", 10), ("ready", 2), ("confirmed", 0), ("preparing", 241)]:
            with self.assertRaises(ValueError):
                persistence.update_order_status("o1", status, minutes)

    async def test_timer_publishes_changed_orders(self):
        ready = {"id": "o1", "user_id": "u1", "status": "ready", "order_items": []}
        with patch.object(orders, "advance_timed_orders", return_value=[ready]), patch.object(
            orders.realtime, "publish", new_callable=AsyncMock
        ) as publish, patch.object(orders.asyncio, "sleep", side_effect=asyncio.CancelledError):
            with self.assertRaises(asyncio.CancelledError):
                await orders.run_order_timers()
            publish.assert_awaited_once_with(ready)


class LiveOrdersTest(unittest.TestCase):
    token = "12345678-1234-4123-8123-123456789abc"
    def setUp(self):
        app = FastAPI()
        app.include_router(orders.router)
        app.include_router(tables.router)
        app.include_router(chat.router)
        registry = MagicMock()
        registry.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = [{"table_number": 7}]
        for module in (orders, tables):
            mock = patch.object(module, "registry", registry)
            mock.start()
            self.addCleanup(mock.stop)
        self.client = TestClient(app)
        env = patch.dict(os.environ, ADMIN_PIN="172943")
        env.start()
        self.addCleanup(env.stop)

    def test_missing_table_reports_migration_and_recovers(self):
        token = self.client.post("/orders/login", json={"pin": "172943"}).json()["token"]
        headers = {"Authorization": "Bearer " + token}
        query = tables.registry.return_value.select.return_value.order.return_value.execute
        query.side_effect = APIError({"code": "PGRST205", "message": "Missing dining_tables"})
        response = self.client.get("/tables", headers=headers)
        self.assertEqual(response.status_code, 503)
        self.assertIn("database/main.sql", response.json()["detail"])
        query.side_effect = None
        query.return_value.data = []
        self.assertEqual(self.client.get("/tables", headers=headers).json(), [])

    @patch.object(persistence, "create_supabase_client")
    def test_order_day_uses_exclusive_end_and_timezone(self, factory):
        token = self.client.post("/orders/login", json={"pin": "172943"}).json()["token"]
        headers = {"Authorization": "Bearer " + token}
        start = "2026-12-20T00:00:00+02:00"
        end = "2026-12-21T00:00:00+02:00"
        query = factory.return_value.table.return_value.select.return_value
        bounds = query.gte.return_value.lt.return_value
        bounds.order.return_value.order.return_value.range.return_value.execute.return_value.data = []
        response = self.client.get("/orders", headers=headers, params={"start": start, "end": end})
        self.assertEqual(response.status_code, 200)
        query.gte.assert_called_once_with("submitted_at", start)
        query.gte.return_value.lt.assert_called_once_with("submitted_at", end)
        invalid = self.client.get("/orders", headers=headers, params={"start": end, "end": start})
        self.assertEqual(invalid.status_code, 400)

    def test_table_access(self):
        self.assertEqual(self.client.get("/tables").status_code, 401)
        self.assertEqual(self.client.post("/tables").status_code, 401)
        self.assertEqual(self.client.post("/tables/open?table=7").status_code, 403)
        self.assertEqual(self.client.post("/tables/open", headers={"X-Table-Token": "7"}).status_code, 403)
        headers = {"X-Table-Token": self.token}
        self.assertEqual(self.client.post("/tables/open", headers=headers).json(), {"table_number": 7})
        self.assertEqual(self.client.post("/orders/u1/submit?session_id=table-7").status_code, 403)
        self.assertEqual(self.client.post("/orders/u1/submit?session_id=table-8", headers=headers).status_code, 403)
        self.assertEqual(self.client.post("/chat", headers=headers, json={
            "session_id": "table-8", "user_id": "u1", "message": "order"
        }).status_code, 403)
        with self.client.websocket_connect("/orders/ws/u1?table=7") as denied:
            denied.send_text("7")
            with self.assertRaises(WebSocketDisconnect):
                denied.receive_json()
        tables.registry.return_value.select.return_value.eq.return_value.limit.return_value.execute.return_value.data = []
        self.assertEqual(self.client.post("/tables/open", headers=headers).status_code, 403)

    def test_pin_and_notifications(self):
        self.assertEqual(self.client.get("/orders").status_code, 401)
        self.assertEqual(self.client.post("/orders/login", json={"pin": "0000"}).status_code, 401)
        with self.client.websocket_connect("/orders/ws/admin") as denied:
            denied.send_text("invalid")
            with self.assertRaises(WebSocketDisconnect):
                denied.receive_json()
        token = self.client.post("/orders/login", json={"pin": "172943"}).json()["token"]
        order = dict(id="o1", user_id="u1", status="confirmed", submitted_at="2026-01-01",
                     estimated_minutes=25, table_number=7, order_items=[])
        with self.client as client, client.websocket_connect("/orders/ws/admin") as admin:
            admin.send_text(token)
            session = customers._response(dict(id="u1", name="Test", phone="1234567"))
            with client.websocket_connect("/orders/ws/u1") as customer:
                customer.send_text(self.token)
                customer.send_text(session.token)
                self.assertEqual(customer.receive_json()["table_number"], 7)
                with patch.object(orders, "update_order_status", return_value=order) as update:
                    response = client.patch("/orders/o1/status", headers={"Authorization": "Bearer " + token},
                                            json={"status": "confirmed", "estimated_minutes": 25})
                    self.assertEqual(response.status_code, 200)
                    update.assert_called_once_with("o1", "confirmed", 25)
                    for socket in (customer, admin):
                        self.assertEqual(socket.receive_json(), {"type": "order.updated", "order": order})

    def test_staff_order_uses_account_without_connection(self):
        token = self.client.post("/orders/login", json={"pin": "172943"}).json()["token"]
        headers = {"Authorization": "Bearer " + token}
        payload = dict(table_number=7, items=[dict(name="Pizza", quantity=1)])
        order = dict(id="o2", user_id="u2", status="confirmed", submitted_at="2026-01-01")
        with patch.object(orders, "customer_id_for_phone", return_value="u2"), patch.object(
            orders, "save_order", return_value="o2"
        ) as save, patch.object(orders, "update_order_status", return_value=order):
            self.assertEqual(self.client.post("/orders/admin", headers=headers, json=payload).status_code, 422)
            save.assert_not_called()
            payload.update(customer_phone="0551234567", user_id="ignored")
            self.assertEqual(self.client.post("/orders/admin", headers=headers, json=payload).status_code, 200)
            self.assertEqual(save.call_args.args[0::2], ("u2", "table-7"))

    @patch.object(customers, "create_supabase_client")
    def test_phone_order_ready_notification(self, factory):
        token = self.client.post("/orders/login", json={"pin": "172943"}).json()["token"]
        headers = {"Authorization": "Bearer " + token}
        # The signed-in phone scanned table 7 before staff assigned table 8.
        payload = dict(table_number=8, customer_phone="+972 555-123456",
                       items=[dict(name="Pizza", quantity=1)])
        query = factory.return_value.table.return_value.select.return_value
        result = query.eq.return_value.limit.return_value.execute.return_value
        account = customers._response(dict(id="u2", name="Test", phone="+972555123456"))
        order = dict(id="o3", user_id="u2", table_number=8, submitted_at="2026-01-01")
        with self.client as client, client.websocket_connect("/orders/ws/u2") as customer:
            customer.send_text(self.token)
            customer.send_text(account.token)
            self.assertEqual(customer.receive_json()["table_number"], 7)
            with patch.object(orders, "save_order", return_value="o3") as save, patch.object(
                orders, "update_order_status", side_effect=lambda _, status, *args: dict(order, status=status)
            ):
                result.data = []
                self.assertEqual(client.post("/orders/admin", headers=headers, json=payload).status_code, 400)
                result.data = [{"id": "u2"}]
                save.assert_not_called()
                self.assertEqual(client.post("/orders/admin", headers=headers, json=payload).status_code, 200)
                query.eq.assert_called_with("phone", "+972555123456")
                self.assertEqual(save.call_args.args[0], "u2")
                self.assertEqual(customer.receive_json()["order"]["status"], "confirmed")
                for state in ("preparing", "ready"):
                    response = client.patch("/orders/o3/status", headers=headers, json={"status": state})
                    self.assertEqual(response.status_code, 200)
                    self.assertEqual(customer.receive_json()["order"], dict(order, status=state))

    @patch.object(persistence, "create_supabase_client")
    def test_table_and_status_guards(self, factory):
        client = factory.return_value
        client.rpc.return_value.execute.return_value.data = [{"id": "o1"}]
        items = [dict(name="Pizza", quantity=1, customizations=[])]
        self.assertEqual(persistence.save_order("u1", items, "table-7"), "o1")
        client.rpc.assert_called_once_with("create_table_order", {
            "p_user_id": "u1", "p_table": 7, "p_items": items,
        })
        with self.assertRaises(ValueError):
            persistence.update_order_status("o1", "sent")
        query = client.table.return_value.update.return_value.eq.return_value
        query.in_.return_value.execute.return_value.data = []
        with self.assertRaises(LookupError):
            persistence.update_order_status("o1", "preparing")
        query.in_.assert_called_once_with("status", ["confirmed", "preparing"])

    def test_chat_saver_includes_table(self):
        from src.api import dependencies
        with patch.object(dependencies, "Chatbot") as chatbot, patch.object(dependencies, "save_order") as save:
            dependencies.ChatbotSessions().get("u1", "table-7")
            chatbot.call_args.kwargs["order_saver"]("u1", [])
            save.assert_called_once_with("u1", [], session_id="table-7")

    def test_second_cart_does_not_reuse_previous_order(self):
        bot = MagicMock(order={"status": "sent", "items": []}, order_id="old")
        bot.order_saver.return_value = "new"
        with patch.object(orders.sessions, "get", return_value=bot), patch.object(orders, "list_orders", return_value=[]):
            response = self.client.post("/orders/u1/submit?session_id=table-7", headers={"X-Table-Token": self.token},
                                        json=[{"name": "Pizza", "quantity": 1}])
        self.assertEqual(response.json()["order_id"], "new")
        self.assertEqual(response.json()["status"], "sent")
