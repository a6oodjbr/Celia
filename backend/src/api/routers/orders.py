"""Order endpoints for an active chatbot session."""

import logging
import asyncio
from collections import defaultdict
from datetime import datetime, timedelta
from src.api import admin_auth
from fastapi.concurrency import run_in_threadpool
from src.api.routers.customers import customer_id_for_phone, session_customer_id
from src.api.routers.tables import check_session, require_table, resolve_table, registry, table_access
from fastapi import Depends, APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel, Field

from src.api.dependencies import sessions
from src.services.supabase.orders import (
    delete_order,
    list_all_orders,
    list_orders,
    admin_update_order_items,
    update_order,
    update_order_status,
    save_order,
    get_admin_analytics,
)

router = APIRouter(prefix="/orders", tags=["orders"])
logger = logging.getLogger(__name__)


class OrderRealtime:
    def __init__(self) -> None:
        self.customers: dict[str, set[WebSocket]] = defaultdict(set)
        self.admins: set[WebSocket] = set()
        self.tables: dict[WebSocket, int] = {}
        self.sessions: dict[WebSocket, str] = {}

    async def customer_connect(self, user_id: str, websocket: WebSocket) -> None:
        self.customers[user_id].add(websocket)

    async def admin_connect(self, websocket: WebSocket) -> None:
        self.admins.add(websocket)

    def disconnect(self, websocket: WebSocket, user_id: str | None = None) -> None:
        if user_id is not None:
            self.customers[user_id].discard(websocket)
            if not self.customers[user_id]:
                del self.customers[user_id]
        self.admins.discard(websocket)
        self.tables.pop(websocket, None)
        self.sessions.pop(websocket, None)

    async def publish(self, order: dict[str, object], event_type: str = "order.updated") -> None:
        payload = {"type": event_type, "order": order}
        user_id = str(order["user_id"])
        targets = list(self.admins) + [
            socket for socket in self.customers.get(user_id, ())
            if (not order.get("table_number") or self.tables.get(socket) == order["table_number"])
            and (user_id.startswith("guest-") or session_customer_id(self.sessions.get(socket, "")) == user_id)
        ]
        for websocket in targets:
            try:
                await websocket.send_json(payload)
            except Exception:
                self.disconnect(websocket, str(order["user_id"]))

    async def publish_customer_event(self, user_id: str, payload: dict[str, object]) -> None:
        for websocket in list(self.customers.get(user_id, set())):
            try:
                await websocket.send_json(payload)
            except Exception:
                self.disconnect(websocket, user_id)


realtime = OrderRealtime()


def publish_order(order: dict[str, object], event_type: str = "order.updated") -> None:
    try:
        asyncio.get_running_loop().create_task(realtime.publish(order, event_type))
    except RuntimeError:
        logger.debug("No event loop available for order notification")


async def publish_customer_event(user_id: str, payload: dict[str, object]) -> None:
    await realtime.publish_customer_event(user_id, payload)


class OrderResponse(BaseModel):
    user_id: str
    session_id: str
    status: str
    items: list[dict[str, object]]
    order_id: str | None = None


class OrderItemUpdate(BaseModel):
    name: str = Field(min_length=1)
    quantity: int = Field(gt=0, le=100)
    customizations: list[str] = []


class OrderStatusUpdate(BaseModel):
    estimated_minutes: int | None = Field(default=None, ge=1, le=240)
    status: str


class PersistedOrderResponse(BaseModel):
    id: str
    user_id: str
    status: str
    submitted_at: str
    estimated_minutes: int | None = None
    table_number: int | None = None
    order_items: list[dict[str, object]] = []


class AdminOrderCreate(BaseModel):
    table_number: int = Field(ge=1)
    customer_code: str = Field(default="", max_length=8)
    customer_phone: str = Field(default="", max_length=30)
    items: list[OrderItemUpdate] = Field(min_length=1)


router.post("/login")(admin_auth.login)


@router.websocket("/ws/admin")
async def admin_order_events(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        token = await asyncio.wait_for(websocket.receive_text(), timeout=10)
    except (asyncio.TimeoutError, WebSocketDisconnect):
        return
    if not admin_auth.valid(token):
        await websocket.close(code=4401)
        return
    await realtime.admin_connect(websocket)
    try:
        while True:
            if not admin_auth.valid(token):
                await websocket.close(code=4401)
                break
            try:
                await asyncio.wait_for(websocket.receive_text(), timeout=60)
            except asyncio.TimeoutError:
                continue
    except WebSocketDisconnect:
        pass
    finally:
        realtime.disconnect(websocket)


@router.websocket("/ws/{user_id}")
async def customer_order_events(websocket: WebSocket, user_id: str) -> None:
    await websocket.accept()
    try:
        token = await asyncio.wait_for(websocket.receive_text(), timeout=10)
        table = await run_in_threadpool(resolve_table, token)
        if not user_id.startswith("guest-"):
            session_token = await asyncio.wait_for(websocket.receive_text(), timeout=10)
            if session_customer_id(session_token) != user_id:
                await websocket.close(code=4401)
                return
            realtime.sessions[websocket] = session_token
    except WebSocketDisconnect:
        return
    except HTTPException as exc:
        await websocket.close(code=1013 if exc.status_code == 503 else 4403)
        return
    except asyncio.TimeoutError:
        await websocket.close(code=4403)
        return
    await realtime.customer_connect(user_id, websocket)
    realtime.tables[websocket] = table
    try:
        await websocket.send_json({"type": "table.connected", "table_number": table})
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        realtime.disconnect(websocket, user_id)


def _persisted_response(order: dict[str, object]) -> PersistedOrderResponse:
    data = dict(order)
    data["id"] = str(data["id"])
    data["submitted_at"] = str(data["submitted_at"])
    return PersistedOrderResponse(**data)


def _response(user_id: str, session_id: str) -> OrderResponse:
    chatbot = sessions.get(user_id, session_id)
    return OrderResponse(
        user_id=user_id,
        session_id=session_id,
        status=chatbot.order["status"],
        items=[dict(item) for item in chatbot.order["items"]],
        order_id=chatbot.order_id,
    )


@router.get("", response_model=list[PersistedOrderResponse], dependencies=[Depends(admin_auth.require_admin)])
def all_orders(start: datetime | None = None, end: datetime | None = None) -> list[PersistedOrderResponse]:
    if start is not None or end is not None:
        if (not start or not end or not start.tzinfo or not end.tzinfo
                or not timedelta(0) < end - start <= timedelta(hours=26)):
            raise HTTPException(400, "Provide an ordered pair of timezone-aware day boundaries.")
    try:
        return [_persisted_response(order) for order in list_all_orders(start, end)]
    except Exception as exc:
        logger.exception("Unable to list all orders")
        raise HTTPException(status_code=503, detail="The order service is temporarily unavailable.") from exc


@router.get("/analytics", dependencies=[Depends(admin_auth.require_admin)])
def admin_analytics(period: str = Query(default="7d")) -> dict[str, object]:
    try:
        return get_admin_analytics(period)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Unable to calculate admin analytics")
        raise HTTPException(status_code=503, detail="The analytics service is temporarily unavailable.") from exc


@router.post("/admin", response_model=PersistedOrderResponse, dependencies=[Depends(admin_auth.require_admin)])
async def create_admin_order(payload: AdminOrderCreate) -> PersistedOrderResponse:
    try:
        with table_access(admin=True):
            exists = registry().select("table_number").eq("table_number", payload.table_number).limit(1).execute().data
        if not exists:
            raise ValueError("Unknown table.")
        user_id = f"customer-table-{payload.table_number}"
        phone = payload.customer_phone.strip()
        if phone and payload.customer_code:
            raise ValueError("Choose a phone number or customer code.")
        if phone:
            customer = await run_in_threadpool(customer_id_for_phone, phone)
            if not customer or not any(
                realtime.tables.get(socket) == payload.table_number
                and session_customer_id(realtime.sessions.get(socket, "")) == customer
                for socket in realtime.customers.get(customer, ())
            ):
                raise ValueError("Check the phone number and ask the customer to sign in at this table.")
            user_id = customer
        elif payload.customer_code:
            matches = [
                customer for customer, sockets in realtime.customers.items()
                if customer[-8:].lower() == payload.customer_code.lower()
                and payload.table_number
                and any(realtime.tables.get(socket) == payload.table_number for socket in sockets)
            ]
            if len(matches) != 1:
                raise ValueError("Check the customer code and table.")
            user_id = matches[0]
        session = f"table-{payload.table_number}"
        order_id = save_order(user_id, [item.model_dump() for item in payload.items], session)
        order = update_order_status(order_id, "confirmed")
        publish_order(order, "order.new")
        return _persisted_response(order)
    except HTTPException:
        raise
    except (ValueError, LookupError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Unable to create admin order")
        raise HTTPException(status_code=503, detail="The order service is temporarily unavailable.") from exc


@router.get("/{user_id}", response_model=OrderResponse)
def get_order(
    user_id: str,
    session_id: str = Query(default="default", min_length=1),
    table: int = Depends(require_table),
) -> OrderResponse:
    check_session(table, session_id)
    if not user_id.strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="user_id is required.")
    return _response(user_id, session_id)


@router.patch("/{order_id}/status", response_model=PersistedOrderResponse, dependencies=[Depends(admin_auth.require_admin)])
async def change_order_status(order_id: str, payload: OrderStatusUpdate) -> PersistedOrderResponse:
    try:
        order = update_order_status(order_id, payload.status, payload.estimated_minutes)
        publish_order(order)
        return _persisted_response(order)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Unable to update order %s", order_id)
        raise HTTPException(status_code=503, detail="The order service is temporarily unavailable.") from exc


@router.patch("/{order_id}/items", response_model=PersistedOrderResponse, dependencies=[Depends(admin_auth.require_admin)])
async def admin_edit_order(order_id: str, payload: list[OrderItemUpdate]) -> PersistedOrderResponse:
    try:
        order = admin_update_order_items(order_id, [item.model_dump() for item in payload])
        publish_order(order)
        return _persisted_response(order)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Unable to edit order %s", order_id)
        raise HTTPException(status_code=503, detail="The order service is temporarily unavailable.") from exc


@router.post("/{user_id}/submit", response_model=OrderResponse)
async def submit_order(
    user_id: str,
    items: list[OrderItemUpdate] | None = None,
    session_id: str = Query(default="default", min_length=1),
    table: int = Depends(require_table),
) -> OrderResponse:
    check_session(table, session_id)
    chatbot = sessions.get(user_id, session_id)
    if items is not None:
        chatbot.order["items"] = [item.model_dump() for item in items]
    if not chatbot.order["items"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="An order must contain at least one item.",
        )
    if items is None and chatbot.order["status"] == "sent":
        return _response(user_id, session_id)

    try:
        chatbot.order_id = chatbot.order_saver(user_id, list(chatbot.order["items"]))
        chatbot.order["status"] = "sent"
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The order service is temporarily unavailable.",
        ) from exc
    response = _response(user_id, session_id)
    for order in list_orders(user_id):
        if str(order["id"]) == response.order_id:
            publish_order(order, "order.new")
            break
    return response


@router.get("/{user_id}/history", response_model=list[PersistedOrderResponse], dependencies=[Depends(require_table)])
def order_history(user_id: str) -> list[PersistedOrderResponse]:
    try:
        return [_persisted_response(order) for order in list_orders(user_id)]
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Unable to list orders for user %s", user_id)
        raise HTTPException(status_code=503, detail="The order service is temporarily unavailable.") from exc


@router.patch("/{user_id}/{order_id}", response_model=PersistedOrderResponse)
async def edit_order(user_id: str, order_id: str, payload: list[OrderItemUpdate], table: int = Depends(require_table)) -> PersistedOrderResponse:
    try:
        order = update_order(order_id, user_id, [item.model_dump() for item in payload], table)
        publish_order(order)
        return _persisted_response(order)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail="The order service is temporarily unavailable.") from exc


@router.delete("/{user_id}/{order_id}", status_code=204)
async def cancel_order(user_id: str, order_id: str, table: int = Depends(require_table)) -> None:
    try:
        delete_order(order_id, user_id, table)
        for order in list_orders(user_id):
            if str(order["id"]) == order_id:
                publish_order(order)
                break
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail="The order service is temporarily unavailable.") from exc
