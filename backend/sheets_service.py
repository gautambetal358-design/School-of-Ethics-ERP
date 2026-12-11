import os
import time
from datetime import datetime
from urllib.parse import quote
from zoneinfo import ZoneInfo

import httpx

CONNECTORS_BASE = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip() or "https://integrations.emergentagent.com"
SHEET_RANGE = quote("'Enquiries'!A:E", safe="")
HEADER = ["Date & Time", "Parent / Guardian Name", "Phone Number", "Child's Class", "Message"]
_tokens: dict[str, tuple[str, float]] = {}


class ConnectorError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _expiry(expires_at: str | None) -> float:
    try:
        return datetime.fromisoformat(expires_at.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        return time.time() + 300


async def provider_token(connection_id: str, fresh: bool = False) -> str:
    token, expires = _tokens.get(connection_id, ("", 0.0))
    if token and not fresh and time.time() < expires - 60:
        return token
    async with httpx.AsyncClient(timeout=15) as client:
        r = await client.post(
            CONNECTORS_BASE.rstrip("/") + "/connectors/v2/access-token",
            headers={"Authorization": f"Bearer {os.environ['EMERGENT_LLM_KEY']}"},
            json={"connection_id": connection_id},
        )
    body = r.json()
    if r.status_code != 200:
        raise ConnectorError(body.get("code", "provider_error"), body.get("message", r.text))
    _tokens[connection_id] = (body["access_token"], _expiry(body.get("expires_at")))
    return body["access_token"]


async def call_provider(connection_id: str, method: str, url: str, **kwargs) -> httpx.Response:
    """Calls the provider API; on 401 gets a fresh token once and retries."""
    for fresh in (False, True):
        token = await provider_token(connection_id, fresh=fresh)
        async with httpx.AsyncClient(timeout=30) as client:
            r = await client.request(method, url, headers={"Authorization": f"Bearer {token}"}, **kwargs)
        if r.status_code != 401:
            return r
    return r


async def append_enquiry_row(enquiry: dict) -> None:
    """Adds one enquiry as a new row. RAW input so phone numbers and text are never treated as formulas."""
    received = datetime.fromisoformat(enquiry["created_at"]).astimezone(ZoneInfo("Asia/Kolkata")).strftime("%d-%m-%Y %I:%M %p")
    row = [received, enquiry["name"], enquiry["phone"], enquiry["programme"], enquiry["message"]]
    connection_id = os.environ["GOOGLESHEETS_CONNECTION_ID"]
    base = f"https://sheets.googleapis.com/v4/spreadsheets/{os.environ['ENQUIRIES_SHEET_ID']}/values/"
    first = await call_provider(connection_id, "GET", base + quote("'Enquiries'!A1:A1", safe=""))
    if first.status_code >= 400:
        raise RuntimeError(f"{first.status_code} {first.text[:300]}")
    rows = [row] if first.json().get("values") else [HEADER, row]  # empty sheet: write the headings with the first enquiry
    r = await call_provider(
        connection_id, "POST", base + SHEET_RANGE + ":append",
        params={"valueInputOption": "RAW", "insertDataOption": "INSERT_ROWS"},
        json={"values": rows},
    )
    if r.status_code >= 400:
        raise RuntimeError(f"{r.status_code} {r.text[:300]}")
