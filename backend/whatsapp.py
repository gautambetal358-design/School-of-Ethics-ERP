"""Official WhatsApp Business Platform (Meta Cloud API): template messages to parents + delivery status webhook.
Works only after the school's own Meta keys are saved; until then every send is recorded as "not_connected"."""
import hashlib
import hmac
import json
import logging
import os
import re
import uuid
from datetime import datetime, timezone

import httpx
from fastapi import APIRouter, Query, Request
from fastapi.responses import PlainTextResponse, Response

import erp

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/whatsapp")
GRAPH = "https://graph.facebook.com/v27.0"
ORDER = {"not_connected": 0, "failed": 1, "accepted": 2, "sent": 3, "delivered": 4, "read": 5}


def connected() -> bool:
    return bool(os.environ.get("META_ACCESS_TOKEN") and os.environ.get("META_PHONE_NUMBER_ID"))


def india_number(value: str) -> str:
    digits = re.sub(r"\D", "", value or "").lstrip("0")
    if len(digits) == 10:
        digits = "91" + digits
    return digits if len(digits) == 12 and digits.startswith("91") else ""


def _clean(text: str) -> str:  # template variables may not hold new lines, tabs or runs of spaces
    return re.sub(r"\s+", " ", text).strip()[:900] or "-"


async def template() -> dict:
    doc = await erp.db.meta.find_one({"name": "erp_settings"}, {"_id": 0, "whatsapp": 1}) or {}
    return {"template": "school_update", "language": "en", "scan_alerts": True, "checkin_template": "student_check_in", "checkout_template": "student_check_out", **(doc.get("whatsapp") or {})}


async def send(phone: str, title: str, text: str, kind: str, ref_id: str, student_id: str = "", template_key: str = "template", params: list | None = None) -> str:
    """One template message. Default template: {{1}} = heading, {{2}} = text. Another template (template_key in the settings) takes its own list of params.
    Returns the status stored in whatsapp_log."""
    to = india_number(phone)
    row = {"id": str(uuid.uuid4()), "kind": kind, "ref_id": ref_id, "student_id": student_id, "to_last4": to[-4:], "wamid": "", "error": "",
           "status": "not_connected", "at": datetime.now(timezone.utc).isoformat(), "env": erp.ENV}
    if not to:
        row.update(status="failed", error="No valid Indian mobile number on the student record")
    elif connected():
        cfg = await template()
        payload = {"messaging_product": "whatsapp", "recipient_type": "individual", "to": "+" + to, "type": "template",
                   "template": {"name": cfg[template_key], "language": {"code": cfg["language"]},
                                "components": [{"type": "body", "parameters": [{"type": "text", "text": _clean(v)} for v in (params or [title, text])]}]}}
        try:
            async with httpx.AsyncClient(timeout=20) as client:
                r = await client.post(f"{GRAPH}/{os.environ['META_PHONE_NUMBER_ID']}/messages", json=payload,
                                      headers={"Authorization": f"Bearer {os.environ['META_ACCESS_TOKEN']}"})
            if r.is_error:
                detail = (r.json().get("error") or {}) if r.headers.get("content-type", "").startswith("application/json") else {}
                row.update(status="failed", error=("The WhatsApp key is wrong or has no permission" if r.status_code in (401, 403) else detail.get("message") or f"WhatsApp refused the message ({r.status_code})")[:300])
            else:
                row.update(status="accepted", wamid=r.json()["messages"][0]["id"])
        except (httpx.HTTPError, KeyError, ValueError):
            row.update(status="failed", error="WhatsApp could not be reached")
    await erp.db.whatsapp_log.insert_one(row)
    return row["status"]


async def summary(ref_id: str) -> dict:
    out: dict = {}
    async for r in erp.db.whatsapp_log.aggregate([{"$match": {"ref_id": ref_id}}, {"$group": {"_id": "$status", "n": {"$sum": 1}}}]):
        out[r["_id"]] = r["n"]
    return out


@router.get("/webhook")
async def verify(mode: str = Query(default="", alias="hub.mode"), token: str = Query(default="", alias="hub.verify_token"), challenge: str = Query(default="", alias="hub.challenge")):
    expected = os.environ.get("META_WEBHOOK_VERIFY_TOKEN", "")
    if mode == "subscribe" and expected and hmac.compare_digest(token, expected):
        return PlainTextResponse(challenge)
    return PlainTextResponse("Forbidden", status_code=403)


@router.post("/webhook")
async def statuses(request: Request):
    raw, secret = await request.body(), os.environ.get("META_APP_SECRET", "")
    expected = "sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    if not secret or not hmac.compare_digest(request.headers.get("X-Hub-Signature-256", ""), expected):
        return Response("Invalid signature", status_code=401)
    try:
        payload = json.loads(raw)
    except ValueError:
        return Response("Invalid JSON", status_code=400)
    for entry in payload.get("entry", []):
        for change in entry.get("changes", []):
            for s in (change.get("value") or {}).get("statuses", []):
                state = s.get("status")
                if state not in ORDER or not s.get("id"):
                    continue
                # statuses can arrive out of order: never move backwards
                allowed = ["not_connected", "accepted", "sent"] if state == "failed" else [k for k, v in ORDER.items() if v < ORDER[state]]
                error = ((s.get("errors") or [{}])[0].get("title") or "")[:300]
                await erp.db.whatsapp_log.update_one({"wamid": s["id"], "status": {"$in": allowed}},
                                                    {"$set": {"status": state, "error": error, "updated_at": datetime.now(timezone.utc).isoformat()}})
    return Response(status_code=200)
