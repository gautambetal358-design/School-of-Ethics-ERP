"""Staff self-attendance: check-in / check-out with a live selfie matched to the registered face, plus GPS location.
Mounted at /api/erp/staff-attendance. Staff and teachers mark their own; only administrators see everyone's."""
import math
import threading
import uuid
from datetime import datetime, timezone
from typing import Literal, Optional

import requests
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool

import erp
import face
from erp import IN_ENV, current_member, require, today, verified_emails
from storage import APP_NAME, get_object, put_object

router = APIRouter(prefix="/api/erp")
MAX_PHOTO = 6 * 1024 * 1024
DATE = Query(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
_face_lock = threading.Lock()  # the OpenCV models are not safe to share between threads


def _embedding(data: bytes) -> list[float]:
    with _face_lock:
        return face.embedding(data)


async def read_face(file: UploadFile) -> tuple[bytes, list[float]]:
    data = await file.read()
    if len(data) > MAX_PHOTO:
        raise HTTPException(status_code=413, detail="The photo is too large. Please take it again.")
    try:
        return data, await run_in_threadpool(_embedding, data)
    except face.FaceError as exc:
        raise HTTPException(status_code=422, detail=str(exc))


async def store(path: str, data: bytes) -> str:
    try:
        return (await run_in_threadpool(put_object, path, data, "image/jpeg"))["path"]
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="Photo storage is unavailable. Try again shortly.")


async def photo_response(path: str) -> Response:
    try:
        data, _type = await run_in_threadpool(get_object, path)
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="Photo storage is unavailable. Try again shortly.")
    return Response(content=data, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})


def distance_m(lat1: float, lng1: float, lat2: float, lng2: float) -> int:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return round(6371000 * 2 * math.asin(math.sqrt(a)))


async def campus() -> dict:
    doc = await erp.db.meta.find_one({"name": "erp_settings"}, {"_id": 0, "campus": 1}) or {}
    return {"lat": None, "lng": None, "radius_m": 200, "restrict": False, "late_after": "09:30", **(doc.get("campus") or {})}


async def staff_record(member: dict) -> dict:
    """The Teachers & Staff record whose email matches the signed-in person (for name and employee number)."""
    emails = await verified_emails(member)
    async for p in erp.db.staff_members.find({"is_deleted": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "email": 1, "employee_no": 1, "designation": 1}):
        if p["id"] == member.get("staff_id") or (p.get("email") or "").strip().lower() in emails:
            return p
    return {}


def public(row: dict) -> dict:
    """An attendance row without storage paths."""
    out = {k: v for k, v in row.items() if k not in ("in", "out")}
    for kind in ("in", "out"):
        out[kind] = {k: v for k, v in row[kind].items() if k != "path"} if row.get(kind) else None
    return out


# ---------- Staff and teachers: my own attendance ----------
@router.get("/staff-attendance/me")
async def my_attendance(member: dict = Depends(require("selfattendance:mark"))):
    registered = await erp.db.staff_faces.find_one({"user_id": member["user_id"], "is_deleted": False}, {"_id": 0, "registered_at": 1})
    rows = await erp.db.staff_attendance.find({"user_id": member["user_id"]}, {"_id": 0}).sort("date", -1).to_list(31)
    place = await campus()
    return {"registered": bool(registered), "date": today(), "today": next((public(r) for r in rows if r["date"] == today()), None),
            "recent": [public(r) for r in rows], "campus": {"set": place["lat"] is not None, "restrict": place["restrict"], "radius_m": place["radius_m"]}}


@router.post("/staff-attendance/face")
async def register_face(file: UploadFile = File(...), member: dict = Depends(require("selfattendance:mark"))):
    if await erp.db.staff_faces.find_one({"user_id": member["user_id"], "is_deleted": False}):
        raise HTTPException(status_code=409, detail="Your face is already registered. Ask the administrator to reset it if it needs to change.")
    data, vector = await read_face(file)
    path = await store(f"{APP_NAME}/staff-faces/{member['user_id']}/{uuid.uuid4()}.jpg", data)
    await erp.db.staff_faces.insert_one({"id": str(uuid.uuid4()), "user_id": member["user_id"], "name": member.get("name", ""), "email": member.get("email", ""),
                                         "embedding": vector, "path": path, "is_deleted": False, "registered_at": erp.now_iso()})
    return {"registered": True}


@router.post("/staff-attendance/mark")
async def mark(kind: Literal["in", "out"] = Form(...), lat: float = Form(..., ge=-90, le=90), lng: float = Form(..., ge=-180, le=180),
               accuracy: float = Form(default=0, ge=0, le=100000), file: UploadFile = File(...), member: dict = Depends(require("selfattendance:mark"))):
    uid, day = member["user_id"], today()
    registered = await erp.db.staff_faces.find_one({"user_id": uid, "is_deleted": False})
    if not registered:
        raise HTTPException(status_code=409, detail="Register your face first.")
    row = await erp.db.staff_attendance.find_one({"user_id": uid, "date": day}, {"_id": 0})
    if kind == "in" and row:
        raise HTTPException(status_code=409, detail="You have already checked in today.")
    if kind == "out" and not row:
        raise HTTPException(status_code=409, detail="Check in first.")
    if kind == "out" and row.get("out"):
        raise HTTPException(status_code=409, detail="You have already checked out today.")

    place = await campus()
    away = distance_m(lat, lng, place["lat"], place["lng"]) if place["lat"] is not None else None
    inside = None if away is None else away <= place["radius_m"]
    if place["restrict"] and place["lat"] is not None:
        if accuracy > 500:
            raise HTTPException(status_code=422, detail="Your phone's location is not accurate enough. Turn on GPS, step outside and try again.")
        if not inside:
            raise HTTPException(status_code=403, detail=f"You are {away} m from the school. Attendance can only be marked within {place['radius_m']} m of the campus.")

    data, vector = await read_face(file)
    score = round(face.similarity(vector, registered["embedding"]), 3)
    if score < face.MATCH_THRESHOLD:
        raise HTTPException(status_code=403, detail="Face does not match the registered face. Remove any mask or dark glasses, face the camera in good light and try again.")
    path = await store(f"{APP_NAME}/staff-attendance/{uid}/{day}-{kind}-{uuid.uuid4()}.jpg", data)
    stamp = {"time": datetime.now(timezone.utc).isoformat(), "lat": lat, "lng": lng, "accuracy_m": round(accuracy), "distance_m": away, "inside_campus": inside, "face_score": score, "path": path}
    if kind == "in":
        person = await staff_record(member)
        new = {"id": str(uuid.uuid4()), "user_id": uid, "date": day, "name": person.get("name") or member.get("name") or member.get("email", ""), "email": member.get("email", ""),
               "role": member["role"], "staff_id": person.get("id", ""), "employee_no": person.get("employee_no", ""), "designation": person.get("designation", ""), "in": stamp, "out": None}
        try:
            await erp.db.staff_attendance.insert_one(new.copy())
        except DuplicateKeyError:
            raise HTTPException(status_code=409, detail="You have already checked in today.")
        return public(new)
    done = await erp.db.staff_attendance.update_one({"user_id": uid, "date": day, "out": None}, {"$set": {"out": stamp}})
    if not done.modified_count:
        raise HTTPException(status_code=409, detail="You have already checked out today.")
    return public({**row, "out": stamp})


# ---------- Photos: the person themself or an administrator ----------
def _may_see(member: dict, user_id: str) -> None:
    if member["role"] != "admin" and member["user_id"] != user_id:
        raise HTTPException(status_code=403, detail="Not allowed")


@router.get("/staff-attendance/{record_id}/photo/{kind}")
async def attendance_photo(record_id: str, kind: Literal["in", "out"], member: dict = Depends(current_member)):
    row = await erp.db.staff_attendance.find_one({"id": record_id}, {"_id": 0})
    if not row or not row.get(kind):
        raise HTTPException(status_code=404, detail="Photo not found")
    _may_see(member, row["user_id"])
    return await photo_response(row[kind]["path"])


@router.get("/staff-attendance/faces/{user_id}/photo")
async def face_photo(user_id: str, member: dict = Depends(current_member)):
    _may_see(member, user_id)
    row = await erp.db.staff_faces.find_one({"user_id": user_id, "is_deleted": False}, {"_id": 0, "path": 1})
    if not row:
        raise HTTPException(status_code=404, detail="Photo not found")
    return await photo_response(row["path"])


# ---------- Administrator: everyone's attendance, registered faces, campus location ----------
@router.get("/staff-attendance")
async def all_attendance(date_from: str = DATE, date_to: str = DATE, _: dict = Depends(require("staffattendance:read"))):
    date_from, date_to = date_from or today(), date_to or date_from or today()
    rows = await erp.db.staff_attendance.find({"date": {"$gte": date_from, "$lte": date_to}}, {"_id": 0}).sort([("date", -1), ("in.time", 1)]).to_list(5000)
    people = await erp.db.users.find({"role": {"$in": ["staff", "teacher"]}, **IN_ENV}, {"_id": 0, "user_id": 1, "name": 1, "email": 1, "role": 1}).sort("name", 1).to_list(1000)
    faces = {f["user_id"]: f["registered_at"] async for f in erp.db.staff_faces.find({"is_deleted": False}, {"_id": 0, "user_id": 1, "registered_at": 1})}
    marked = {r["user_id"] for r in rows}
    return {"date_from": date_from, "date_to": date_to, "rows": [public(r) for r in rows], "campus": await campus(),
            "people": [{**p, "face_registered_at": faces.get(p["user_id"])} for p in people],
            "not_marked": [p for p in people if p["user_id"] not in marked] if date_from == date_to else []}


@router.delete("/staff-attendance/faces/{user_id}")
async def reset_face(user_id: str, admin: dict = Depends(require("staffattendance:read"))):
    done = await erp.db.staff_faces.update_many({"user_id": user_id, "is_deleted": False}, {"$set": {"is_deleted": True, "reset_by": admin["user_id"], "reset_at": erp.now_iso()}})
    if not done.modified_count:
        raise HTTPException(status_code=404, detail="No registered face for this person")
    return {"reset": True}


class CampusIn(BaseModel):
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)
    radius_m: int = Field(default=200, ge=30, le=5000)
    restrict: bool = False
    late_after: str = Field(default="09:30", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


@router.put("/staff-attendance/campus")
async def save_campus(body: CampusIn, _: dict = Depends(require("settings:write"))):
    if (body.lat is None) != (body.lng is None):
        raise HTTPException(status_code=422, detail="Give both latitude and longitude")
    if body.restrict and body.lat is None:
        raise HTTPException(status_code=422, detail="Set the school location before limiting attendance to the campus")
    await erp.db.meta.update_one({"name": "erp_settings"}, {"$set": {"campus": body.model_dump()}}, upsert=True)
    return await campus()
