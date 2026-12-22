"""Serve the built customer and admin app on the restaurant LAN."""
from ipaddress import ip_address, ip_network
from pathlib import Path

from starlette.responses import FileResponse, PlainTextResponse
from starlette.staticfiles import StaticFiles

from src.api.main import app

site = Path(__file__).resolve().parents[1] / "frontend/dist/restaurant"
network = ip_network("192.168.1.0/24")


@app.get("/admin", include_in_schema=False)
@app.get("/admin/", include_in_schema=False)
def admin():
    return FileResponse(site / "index.html")


app.mount("/", StaticFiles(directory=site, html=True))


async def restaurant(scope, receive, send):
    if scope["type"] in ("http", "websocket"):
        client = scope.get("client")
        if not client or ip_address(client[0]) not in network:
            if scope["type"] == "websocket":
                await send({"type": "websocket.close", "code": 1008})
            else:
                await PlainTextResponse("Restaurant Wi-Fi only", 403)(scope, receive, send)
            return
    await app(scope, receive, send)
