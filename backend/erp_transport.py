"""School van tracking: vans with a driver, stops and riders; a driver's trip (boarding, start, live GPS, reached stop / school, end);
live view for staff and for the parents of the riders; in-app + WhatsApp alerts to parents at boarding, departure and arrival.
transport:manage = administrators, transport:read = staff and teachers (every van), transport:drive = the driver of the van."""
import math
import uuid
from datetime import datetime, timedelta
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

import erp
import whatsapp
from erp import IN_ENV, current_member, now_iso, require, today
from erp_app import background, children_of, notify, parent_phone, parent_users, users_with
from erp_staffatt import campus, distance_m

router = APIRouter(prefix="/api/erp/transport")
NO_ID = {"_id": 0}
STALE_SECONDS = 120      # the van's dot is shown as "not updating" when the last position is older than this
TRACK_POINTS = 1500      # most points kept of the path of one trip
DEFAULT_SPEED = 6.9      # metres per second (25 km/h) used for the arrival estimate while the van stands still
ROAD_FACTOR = 1.3        # roads are longer than the straight line
KIND = {"pickup": "morning pick-up", "drop": "afternoon drop"}
CARD = ("id", "name", "roll_no", "class_name", "section", "admission_no", "photo_file_id")
QR_PREFIX = "SOE-STUDENT:"


def clock(iso: str) -> str:
    return datetime.fromisoformat(iso).astimezone(erp.IST).strftime("%I:%M %p")


# ---------- Vans (administrator) ----------
class StopIn(BaseModel):
    id: str = Field(default="", max_length=40)
    name: str = Field(min_length=2, max_length=80)


class RiderIn(BaseModel):
    student_id: str
    stop_id: str = ""


class VanIn(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    vehicle_no: str = Field(default="", max_length=20)
    driver_user_id: str = ""
    driver_mobile: str = Field(default="", max_length=20)
    stops: list[StopIn] = Field(default=[], max_length=60)
    riders: list[RiderIn] = Field(default=[], max_length=120)


async def van_or_404(van_id: str) -> dict:
    van = await erp.db.vans.find_one({"id": van_id, "is_deleted": False}, NO_ID)
    if not van:
        raise HTTPException(status_code=404, detail="Van not found")
    return van


async def _students(ids: list[str]) -> dict:
    return {s["id"]: s async for s in erp.db.students.find({"id": {"$in": ids}, "is_deleted": {"$ne": True}}, NO_ID)}


async def _van_data(body: VanIn, van_id: str) -> dict:
    old = await erp.db.vans.find_one({"id": van_id}, NO_ID) if van_id else None
    saved = {s["id"]: s for s in (old or {}).get("stops", [])}
    stops = [{"lat": None, "lng": None, **saved.get(s.id, {}), "id": s.id if s.id in saved else str(uuid.uuid4()), "name": s.name.strip()} for s in body.stops]
    renamed = {s.id: stop["id"] for s, stop in zip(body.stops, stops)}  # the screen may send its own temporary ids for new stops
    ids = [r.student_id for r in body.riders]
    if len(set(ids)) != len(ids):
        raise HTTPException(status_code=422, detail="A student is on this van twice")
    students = await _students(ids)
    if len(students) != len(ids):
        raise HTTPException(status_code=422, detail="A student on this van no longer exists. Reload and try again.")
    other = await erp.db.vans.find_one({"id": {"$ne": van_id}, "is_deleted": False, "riders.student_id": {"$in": ids}}, NO_ID)
    if other:
        name = next(students[r["student_id"]]["name"] for r in other["riders"] if r["student_id"] in students)
        raise HTTPException(status_code=409, detail=f"{name} is already on {other['name']}. Remove the student there first.")
    driver = None
    if body.driver_user_id:
        driver = await erp.db.users.find_one({"user_id": body.driver_user_id, "role": "driver", **IN_ENV}, NO_ID)
        if not driver:
            raise HTTPException(status_code=422, detail="Choose a user whose role is Driver")
        taken = await erp.db.vans.find_one({"id": {"$ne": van_id}, "is_deleted": False, "driver_user_id": body.driver_user_id}, NO_ID)
        if taken:
            raise HTTPException(status_code=409, detail=f"{driver.get('name') or 'This driver'} already drives {taken['name']}")
    return {"name": body.name.strip(), "vehicle_no": body.vehicle_no.strip().upper(), "driver_user_id": body.driver_user_id, "driver_name": (driver or {}).get("name", ""),
            "driver_mobile": body.driver_mobile.strip() or (driver or {}).get("phone", ""), "stops": stops,
            "riders": [{"student_id": r.student_id, "stop_id": renamed.get(r.stop_id, "")} for r in body.riders], "updated_at": now_iso()}


@router.get("/vans")
async def list_vans(_: dict = Depends(require("transport:read"))):
    vans = await erp.db.vans.find({"is_deleted": False}, NO_ID).sort("name", 1).to_list(200)
    students = await _students([r["student_id"] for v in vans for r in v["riders"]])
    for v in vans:
        v["riders"] = [{**r, **{k: students[r["student_id"]].get(k, "") for k in CARD}} for r in v["riders"] if r["student_id"] in students]
    return {"vans": vans}


@router.get("/drivers")
async def drivers(_: dict = Depends(require("transport:manage"))):
    rows = await erp.db.users.find({"role": "driver", **IN_ENV}, {"_id": 0, "user_id": 1, "name": 1, "phone": 1, "active": 1}).sort("name", 1).to_list(200)
    return {"drivers": [r for r in rows if r.get("active", True) is not False]}


@router.post("/vans")
async def create_van(body: VanIn, _: dict = Depends(require("transport:manage"))):
    van = {"id": str(uuid.uuid4()), **await _van_data(body, ""), "is_deleted": False, "created_at": now_iso()}
    await erp.db.vans.insert_one(van.copy())
    await erp.log_activity("transport", f"Van added: {van['name']}")
    return {"id": van["id"]}


@router.put("/vans/{van_id}")
async def update_van(van_id: str, body: VanIn, _: dict = Depends(require("transport:manage"))):
    await van_or_404(van_id)
    await erp.db.vans.update_one({"id": van_id}, {"$set": await _van_data(body, van_id)})
    return {"id": van_id}


@router.delete("/vans/{van_id}")
async def delete_van(van_id: str, member: dict = Depends(require("transport:manage"))):
    await van_or_404(van_id)
    if await erp.db.van_trips.find_one({"van_id": van_id, "active": True}):
        raise HTTPException(status_code=409, detail="This van is on a trip. End the trip first.")
    await erp.db.vans.update_one({"id": van_id}, {"$set": {"is_deleted": True, "deleted_at": now_iso(), "deleted_by": member["user_id"]}})
    return {"deleted": True}


# ---------- Alerts to parents ----------
async def tell(students: list[dict], title: str, text_for, ref: str, also: Optional[list[str]] = None) -> None:
    """In-app notification to the parents who have a login + a WhatsApp message to the parent's mobile on the student record."""
    parents = await parent_users(students)
    for s in students:
        text = text_for(s)
        await notify(parents.get(s["id"], []), "van", title, text, "/erp?tab=van")
        await whatsapp.send(parent_phone(s), title, text, "van", ref, s["id"])
    if also and students:
        await notify(also, "van", title, text_for(None), "/erp/van-tracking")


# ---------- Trips (driver) ----------
class Spot(BaseModel):
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)
    speed: Optional[float] = Field(default=None, ge=0, le=70)  # metres per second from the phone


def _spot(body: Spot) -> Optional[dict]:
    return {"lat": round(body.lat, 6), "lng": round(body.lng, 6), "at": now_iso(), "speed": body.speed} if body.lat is not None and body.lng is not None else None


async def my_van(member: dict) -> dict:
    van = await erp.db.vans.find_one({"driver_user_id": member["user_id"], "is_deleted": False}, NO_ID)
    if not van:
        raise HTTPException(status_code=404, detail="No van is assigned to you yet. Ask the school office to assign your van.")
    return van


async def my_trip(member: dict, trip_id: str, *statuses: str) -> dict:
    trip = await erp.db.van_trips.find_one({"id": trip_id, "driver_user_id": member["user_id"]}, NO_ID)
    if not trip:
        raise HTTPException(status_code=404, detail="Trip not found")
    if trip["status"] not in (statuses or ("boarding", "running")):
        raise HTTPException(status_code=409, detail="This trip has ended" if trip["status"] == "ended" else "Start the trip first" if trip["status"] == "boarding" else "The trip has already started")
    return trip


async def _close_old(van_id: str) -> None:
    """A trip left open on an earlier day is closed so the driver can start today's trip."""
    await erp.db.van_trips.update_many({"van_id": van_id, "active": True, "date": {"$lt": today()}}, {"$set": {"status": "ended", "active": False, "ended_at": now_iso(), "auto_ended": True}})


def _eta(last: Optional[dict], lat, lng) -> Optional[int]:
    if not last or lat is None or lng is None:
        return None
    speed = last.get("speed") if (last.get("speed") or 0) > 2 else DEFAULT_SPEED
    return max(1, math.ceil(distance_m(last["lat"], last["lng"], lat, lng) * ROAD_FACTOR / speed / 60))


def _stale(last: Optional[dict]) -> bool:
    return not last or datetime.fromisoformat(now_iso()) - datetime.fromisoformat(last["at"]) > timedelta(seconds=STALE_SECONDS)


async def _view(trip: dict, full: bool = True) -> dict:
    """The trip as staff and the driver see it: every rider with boarded / dropped times, the path and the arrival estimate."""
    students = await _students([r["student_id"] for r in trip["riders"]])
    stops = {s["id"]: s for s in trip["stops"]}
    school = await campus()
    riders = [{**{k: students[r["student_id"]].get(k, "") for k in CARD}, "stop_id": r["stop_id"], "stop": stops.get(r["stop_id"], {}).get("name", ""),
               "boarded_at": trip["boarded"].get(r["student_id"], {}).get("at"), "dropped_at": trip["dropped"].get(r["student_id"], {}).get("at")} for r in trip["riders"] if r["student_id"] in students]
    live = trip["status"] == "running"
    out = {k: trip.get(k) for k in ("id", "van_id", "van_name", "vehicle_no", "driver_name", "driver_mobile", "kind", "date", "status", "created_at", "started_at", "reached_school_at", "ended_at", "last", "delays", "stops_reached")}
    out.update(riders=riders, stops=trip["stops"], boarded=sum(1 for r in riders if r["boarded_at"]), total=len(riders), stale=live and _stale(trip.get("last")), school={"lat": school["lat"], "lng": school["lng"]},
               eta_min=_eta(trip.get("last"), school["lat"], school["lng"]) if live and trip["kind"] == "pickup" and not trip.get("reached_school_at") else None, eta_to="school")
    if full:
        out["track"] = trip.get("track", [])
    return out


@router.get("/driver")
async def driver_home(member: dict = Depends(require("transport:drive"))):
    van = await my_van(member)
    await _close_old(van["id"])
    trip = await erp.db.van_trips.find_one({"van_id": van["id"], "active": True}, NO_ID)
    students = await _students([r["student_id"] for r in van["riders"]])
    done = await erp.db.van_trips.find({"van_id": van["id"], "date": today(), "status": "ended"}, {"_id": 0, "id": 1, "kind": 1, "started_at": 1, "ended_at": 1, "boarded": 1}).sort("ended_at", -1).to_list(10)
    return {"van": {**{k: van[k] for k in ("id", "name", "vehicle_no", "stops")}, "riders": len([r for r in van["riders"] if r["student_id"] in students])},
            "trip": await _view(trip, full=False) if trip else None, "today": [{**{k: t.get(k) for k in ("id", "kind", "started_at", "ended_at")}, "boarded": len(t["boarded"])} for t in done], "qr_prefix": QR_PREFIX}


class TripIn(BaseModel):
    kind: Literal["pickup", "drop"]


@router.post("/trips")
async def open_trip(body: TripIn, member: dict = Depends(require("transport:drive"))):
    """Opens the trip for boarding. GPS tracking begins only at Start Trip."""
    van = await my_van(member)
    await _close_old(van["id"])
    if not van["riders"]:
        raise HTTPException(status_code=409, detail="No students are on this van yet. Ask the school office to add them.")
    trip = {"id": str(uuid.uuid4()), "van_id": van["id"], "van_name": van["name"], "vehicle_no": van["vehicle_no"], "driver_user_id": member["user_id"], "driver_name": member.get("name") or van["driver_name"],
            "driver_mobile": van["driver_mobile"], "kind": body.kind, "date": today(), "status": "boarding", "active": True, "riders": van["riders"], "stops": van["stops"], "boarded": {}, "dropped": {},
            "stops_reached": {}, "delays": [], "track": [], "last": None, "started_at": None, "reached_school_at": None, "ended_at": None, "created_at": now_iso(), "env": erp.ENV}
    try:
        await erp.db.van_trips.insert_one(trip.copy())
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="A trip is already open for this van")
    return await _view(trip, full=False)


class BoardIn(Spot):
    student_id: str = ""
    code: str = Field(default="", max_length=120)  # the text of the QR on the student's ID card


@router.post("/trips/{trip_id}/board")
async def board(trip_id: str, body: BoardIn, member: dict = Depends(require("transport:drive"))):
    trip = await my_trip(member, trip_id)
    student_id = body.student_id
    if body.code:
        admission_no = body.code.strip().removeprefix(QR_PREFIX).strip()
        found = await erp.db.students.find_one({"admission_no": admission_no, "is_deleted": {"$ne": True}}, {"_id": 0, "id": 1}) if admission_no else None
        if not found:
            raise HTTPException(status_code=404, detail="This QR code is not a School of Ethics student ID card")
        student_id = found["id"]
    if student_id not in {r["student_id"] for r in trip["riders"]}:
        raise HTTPException(status_code=409 if body.code else 404, detail="This student is not on your van's list")
    student = (await _students([student_id])).get(student_id)
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    if trip["dropped"].get(student_id):
        raise HTTPException(status_code=409, detail=f"{student['name']} has already been dropped on this trip")
    stamp = {"at": now_iso(), **{k: v for k, v in (_spot(body) or {}).items() if k in ("lat", "lng")}}
    done = await erp.db.van_trips.update_one({"id": trip_id, "active": True, f"boarded.{student_id}": {"$exists": False}}, {"$set": {f"boarded.{student_id}": stamp}})
    if done.modified_count:
        where = " at school to return home" if trip["kind"] == "drop" else ""
        background(tell([student], "Student Boarded the Van", lambda s: f"{s['name']} has boarded the school van {trip['van_name']}{where} at {clock(stamp['at'])}.", f"{trip_id}:board"))
    return {"student": {k: student.get(k, "") for k in CARD}, "already": not done.modified_count, "trip": await _view(await erp.db.van_trips.find_one({"id": trip_id}, NO_ID), full=False)}


class OneStudent(BaseModel):
    student_id: str


@router.post("/trips/{trip_id}/unboard")
async def unboard(trip_id: str, body: OneStudent, member: dict = Depends(require("transport:drive"))):
    """Undo a wrong tap, only before the trip starts (the parent has been told the child boarded, so they are told again)."""
    trip = await my_trip(member, trip_id, "boarding")
    done = await erp.db.van_trips.update_one({"id": trip_id, f"boarded.{body.student_id}": {"$exists": True}}, {"$unset": {f"boarded.{body.student_id}": ""}})
    student = (await _students([body.student_id])).get(body.student_id)
    if done.modified_count and student:
        background(tell([student], "Van Boarding Corrected", lambda s: f"{s['name']} was marked as boarded on {trip['van_name']} by mistake. The driver has corrected it.", f"{trip_id}:unboard"))
    return await _view(await erp.db.van_trips.find_one({"id": trip_id}, NO_ID), full=False)


async def _riders(trip: dict, only_boarded: bool) -> list[dict]:
    students = await _students([r["student_id"] for r in trip["riders"]])
    return [s for sid, s in students.items() if not only_boarded or (sid in trip["boarded"] and sid not in trip["dropped"])]


@router.post("/trips/{trip_id}/start")
async def start_trip(trip_id: str, body: Spot, member: dict = Depends(require("transport:drive"))):
    trip = await my_trip(member, trip_id, "boarding")
    spot = _spot(body)
    if not spot:
        raise HTTPException(status_code=422, detail="Turn on location on this phone and allow it for this app, then tap Start Trip again")
    if trip["kind"] == "drop" and not trip["boarded"]:
        raise HTTPException(status_code=409, detail="Mark the students who boarded before starting the afternoon trip")
    await erp.db.van_trips.update_one({"id": trip_id, "status": "boarding"}, {"$set": {"status": "running", "started_at": spot["at"], "start_loc": spot, "last": spot, "track": [[spot["lat"], spot["lng"]]]}})
    line = f"School van {trip['van_name']} has started its morning route at {clock(spot['at'])}." if trip["kind"] == "pickup" else f"School van {trip['van_name']} has left the school at {clock(spot['at'])}."
    background(tell(await _riders(trip, trip["kind"] == "drop"), "School Van Started", lambda s: line, f"{trip_id}:start"))
    return await _view(await erp.db.van_trips.find_one({"id": trip_id}, NO_ID), full=False)


@router.post("/trips/{trip_id}/location")
async def location(trip_id: str, body: Spot, member: dict = Depends(require("transport:drive"))):
    trip = await my_trip(member, trip_id, "running")
    spot = _spot(body)
    if not spot:
        raise HTTPException(status_code=422, detail="No location")
    change: dict = {"$set": {"last": spot}}
    track = trip.get("track") or []
    if not track or distance_m(track[-1][0], track[-1][1], spot["lat"], spot["lng"]) >= 15:
        change["$push"] = {"track": {"$each": [[spot["lat"], spot["lng"]]], "$slice": -TRACK_POINTS}}
    await erp.db.van_trips.update_one({"id": trip_id, "status": "running"}, change)
    return {"ok": True}


class StopReached(Spot):
    stop_id: str


@router.post("/trips/{trip_id}/reached-stop")
async def reached_stop(trip_id: str, body: StopReached, member: dict = Depends(require("transport:drive"))):
    """Saves the arrival at a stop (and the stop's position for later arrival estimates). On the afternoon trip the boarded students of the stop are dropped here."""
    trip = await my_trip(member, trip_id, "running")
    stop = next((s for s in trip["stops"] if s["id"] == body.stop_id), None)
    if not stop:
        raise HTTPException(status_code=404, detail="Stop not found")
    spot, at = _spot(body), now_iso()
    change = {f"stops_reached.{stop['id']}": at, **({"last": spot} if spot else {})}
    here = [r["student_id"] for r in trip["riders"] if r["stop_id"] == stop["id"]]
    students = await _students(here)
    if trip["kind"] == "drop":
        leaving = [s for sid, s in students.items() if sid in trip["boarded"] and sid not in trip["dropped"]]
        change.update({f"dropped.{s['id']}": {"at": at, "stop_id": stop["id"]} for s in leaving})
        background(tell(leaving, "Student Reached Home Stop", lambda s: f"{s['name']} has reached {stop['name']} by school van {trip['van_name']} at {clock(at)}.", f"{trip_id}:stop:{stop['id']}"))
    elif stop["id"] not in trip["stops_reached"]:
        waiting = [s for sid, s in students.items() if sid not in trip["boarded"]]
        background(tell(waiting, "School Van at Your Stop", lambda s: f"School van {trip['van_name']} has reached {stop['name']} at {clock(at)}.", f"{trip_id}:stop:{stop['id']}"))
    await erp.db.van_trips.update_one({"id": trip_id, "status": "running"}, {"$set": change})
    if spot:
        await erp.db.vans.update_one({"id": trip["van_id"], "stops.id": stop["id"]}, {"$set": {"stops.$.lat": spot["lat"], "stops.$.lng": spot["lng"]}})
    return await _view(await erp.db.van_trips.find_one({"id": trip_id}, NO_ID), full=False)


@router.post("/trips/{trip_id}/reached-school")
async def reached_school(trip_id: str, body: Spot, member: dict = Depends(require("transport:drive"))):
    trip = await my_trip(member, trip_id, "running")
    if trip["kind"] != "pickup":
        raise HTTPException(status_code=409, detail="Reached School is for the morning trip. Use Reached Stop on the afternoon trip.")
    spot, at = _spot(body), now_iso()
    done = await erp.db.van_trips.update_one({"id": trip_id, "status": "running", "reached_school_at": None}, {"$set": {"reached_school_at": at, "school_loc": spot, **({"last": spot} if spot else {})}})
    if done.modified_count:
        staff = await users_with("teacher", "principal", "admin", "staff")
        background(tell(await _riders(trip, True), "Student Reached School", lambda s: f"{s['name']} has reached school by van {trip['van_name']} at {clock(at)}." if s else f"Van {trip['van_name']} has reached school at {clock(at)} with {len(trip['boarded'])} students.",
                        f"{trip_id}:school", also=staff))
    return await _view(await erp.db.van_trips.find_one({"id": trip_id}, NO_ID), full=False)


class DelayIn(BaseModel):
    minutes: int = Field(ge=5, le=180)
    reason: str = Field(min_length=3, max_length=160)


@router.post("/trips/{trip_id}/delay")
async def report_delay(trip_id: str, body: DelayIn, member: dict = Depends(require("transport:drive"))):
    trip = await my_trip(member, trip_id)
    await erp.db.van_trips.update_one({"id": trip_id}, {"$push": {"delays": {"at": now_iso(), "minutes": body.minutes, "reason": body.reason.strip()}}})
    line = f"School van {trip['van_name']} is running about {body.minutes} minutes late: {body.reason.strip()}."
    background(tell(await _riders(trip, trip["kind"] == "drop" and trip["status"] == "running"), "School Van Delayed", lambda s: line, f"{trip_id}:delay:{len(trip['delays'])}", also=await users_with("teacher", "principal", "admin", "staff")))
    return await _view(await erp.db.van_trips.find_one({"id": trip_id}, NO_ID), full=False)


@router.post("/trips/{trip_id}/end")
async def end_trip(trip_id: str, body: Spot, member: dict = Depends(require("transport:drive"))):
    trip = await my_trip(member, trip_id)
    left = [sid for sid in trip["boarded"] if sid not in trip["dropped"]]
    if trip["status"] == "running" and trip["kind"] == "pickup" and trip["boarded"] and not trip.get("reached_school_at"):
        raise HTTPException(status_code=409, detail="Tap Reached School before ending the morning trip")
    if trip["status"] == "running" and trip["kind"] == "drop" and left:
        raise HTTPException(status_code=409, detail=f"{len(left)} student(s) are still on the van. Tap Reached Stop for their stop first.")
    spot = _spot(body)
    await erp.db.van_trips.update_one({"id": trip_id}, {"$set": {"status": "ended", "active": False, "ended_at": now_iso(), "end_loc": spot, **({"last": spot} if spot else {})}})
    return {"ended": True}


# ---------- Live view: staff and teachers ----------
@router.get("/live")
async def live(_: dict = Depends(require("transport:read"))):
    """Every van with its open trip (or today's last finished trip)."""
    vans = await erp.db.vans.find({"is_deleted": False}, NO_ID).sort("name", 1).to_list(200)
    out = []
    for van in vans:
        trip = await erp.db.van_trips.find_one({"van_id": van["id"], "active": True, "date": today()}, NO_ID) or \
            await erp.db.van_trips.find_one({"van_id": van["id"], "date": today()}, NO_ID, sort=[("created_at", -1)])
        out.append({**{k: van[k] for k in ("id", "name", "vehicle_no", "driver_name", "driver_mobile")}, "riders": len(van["riders"]), "trip": await _view(trip) if trip else None})
    return {"vans": out, "date": today()}


@router.get("/trips")
async def trips(date: str = Query(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$"), _: dict = Depends(require("transport:read"))):
    rows = await erp.db.van_trips.find({"date": date or today()}, {"_id": 0, "track": 0}).sort("created_at", -1).to_list(200)
    return {"trips": [{**{k: t.get(k) for k in ("id", "van_name", "vehicle_no", "driver_name", "kind", "status", "started_at", "reached_school_at", "ended_at", "delays")}, "boarded": len(t["boarded"]), "total": len(t["riders"])} for t in rows]}


# ---------- Live view: parents (only their own child) ----------
@router.get("/my")
async def my_children(member: dict = Depends(current_member)):
    out = []
    school = await campus()
    for child in await children_of(member):
        van = await erp.db.vans.find_one({"is_deleted": False, "riders.student_id": child["id"]}, NO_ID)
        if not van:
            continue
        stop_id = next(r["stop_id"] for r in van["riders"] if r["student_id"] == child["id"])
        stop = next((s for s in van["stops"] if s["id"] == stop_id), None)
        trip = await erp.db.van_trips.find_one({"van_id": van["id"], "active": True, "date": today(), "riders.student_id": child["id"]}, NO_ID) or \
            await erp.db.van_trips.find_one({"van_id": van["id"], "date": today(), "riders.student_id": child["id"]}, NO_ID, sort=[("created_at", -1)])
        view = None
        if trip:
            boarded, dropped, live_now = trip["boarded"].get(child["id"]), trip["dropped"].get(child["id"]), trip["status"] == "running"
            state = "dropped" if dropped else "at_school" if boarded and trip.get("reached_school_at") else "boarded" if boarded else "missed" if trip["status"] == "ended" or (trip["kind"] == "drop" and live_now) else "waiting"
            # Where is the van heading for this child: to the child's stop until the child is on board (morning) or while on board (afternoon), else to school.
            to_stop = (trip["kind"] == "pickup" and not boarded) or (trip["kind"] == "drop" and boarded and not dropped)
            target = (stop or {}) if to_stop else school if trip["kind"] == "pickup" else {}
            show = live_now and state in ("waiting", "boarded")
            view = {**{k: trip.get(k) for k in ("id", "kind", "status", "started_at", "reached_school_at", "ended_at", "delays")}, "state": state, "boarded_at": (boarded or {}).get("at"), "dropped_at": (dropped or {}).get("at"),
                    "last": trip.get("last") if show else None, "track": trip.get("track", []) if show else [], "stale": show and _stale(trip.get("last")),
                    "eta_min": _eta(trip.get("last"), target.get("lat"), target.get("lng")) if show else None, "eta_to": (stop or {}).get("name", "your stop") if to_stop else "school"}
        out.append({"student_id": child["id"], "name": child["name"], "van": {k: van[k] for k in ("name", "vehicle_no", "driver_name", "driver_mobile")}, "stop": stop, "school": {"lat": school["lat"], "lng": school["lng"]}, "trip": view})
    return {"children": out}
