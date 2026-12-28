"""School ERP: roles, students, fees, attendance, marks, files. Mounted at /api/erp."""
from contextvars import ContextVar
import logging
import os
import random
import uuid
from datetime import date, datetime, timedelta, timezone
import re
from typing import Literal, Optional
from zoneinfo import ZoneInfo

import requests
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from pydantic import BaseModel, Field
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool

from clerk_auth import require_user
from storage import APP_NAME, MIME_TYPES, get_object, put_object

logger = logging.getLogger(__name__)
_YEAR: ContextVar = ContextVar("erp_year", default=None)


async def settings_year() -> str:
    doc = await db.meta.find_one({"name": "erp_settings"}, {"_id": 0, "academic_year": 1}) or {}
    return doc.get("academic_year") or "2026-2027"


async def use_year(year: str = Query(default="", max_length=12)) -> None:
    """Every ERP request may carry ?year=2025-2026; without it the academic year from Settings is used."""
    _YEAR.set(year.strip() or await settings_year())


async def active_year() -> str:
    return _YEAR.get() or await settings_year()


def following_year(year: str) -> str:
    start, end = year.split("-")
    return f"{int(start) + 1}-{int(end) + 1}"


router = APIRouter(prefix="/api/erp", dependencies=[Depends(use_year)])
db = None  # set by server.py
hooks: dict = {}  # erp_app registers "attendance" here so parents are told when attendance is marked

IST = ZoneInfo("Asia/Kolkata")
STREAMS = ["Arts", "Commerce", "Science"]
OLD_CLASSES = ["Class 11", "Class 12"]  # before streams: kept only for students still saved in them
CLASS_GROUPS = [("Pre-Primary", ["Nursery", "Jr. KG", "Sr. KG"]), ("Primary", [f"Class {n}" for n in range(1, 5)]), ("Higher Primary", [f"Class {n}" for n in range(5, 8)]),
                ("Secondary", [f"Class {n}" for n in range(8, 11)]), ("Higher Secondary", [f"Class {n} {s}" for n in (11, 12) for s in STREAMS])]
OPEN_CLASSES = [c for _, group in CLASS_GROUPS for c in group]  # classes that can be chosen
CLASSES = OPEN_CLASSES[:13] + ["Class 11"] + OPEN_CLASSES[13:16] + ["Class 12"] + OPEN_CLASSES[16:]  # every valid class, in school order


async def class_groups() -> list[dict]:
    """Classes by school section. Plain Class 11 / 12 appear only while students are still saved in them."""
    used = [c for c in OLD_CLASSES if await db.students.count_documents({"class_name": c}) or await db.enrollments.count_documents({"class_name": c})]
    return [{"name": name, "classes": [c for c in CLASSES if c in group or (name == "Higher Secondary" and c in used)]} for name, group in CLASS_GROUPS]


def next_class(class_name: str, stream: str = "") -> str:
    """Class after passing: "" = passed out of school. Class 10 needs the stream chosen by the office."""
    if class_name.startswith("Class 12"):
        return ""
    if class_name.startswith("Class 11"):
        return class_name.replace("Class 11", "Class 12")
    if class_name == "Class 10":
        if stream not in STREAMS:
            raise HTTPException(status_code=422, detail="Choose Arts, Commerce or Science for the students passing Class 10")
        return f"Class 11 {stream}"
    return CLASSES[CLASSES.index(class_name) + 1]
SECTIONS = ["A", "B", "C"]
STATUSES = ["Active", "On Hold", "Inactive"]
PAYMENT_MODES = ["Cash", "UPI", "Cheque", "Card", "Net Banking", "Bank Transfer"]
DOC_KINDS = ["photo", "birth_certificate", "transfer_certificate", "identity", "other"]
MAX_BYTES = 8 * 1024 * 1024


def today() -> str:
    return datetime.now(IST).date().isoformat()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---------- Roles (highest first; keep `admin`) ----------
ROLES = ["admin", "principal", "staff", "teacher", "driver", "pending"]
DEFAULT_ROLE = "pending"  # a new sign-up sees nothing until an admin makes them staff
RETIRED_ROLES: dict[str, str] = {}
RANK = {r: len(ROLES) - i for i, r in enumerate(ROLES)}
STAFF_PERMS = {
    "dashboard:read", "student:read", "student:write", "fee:read", "payment:create",
    "attendance:read", "attendance:write", "marks:read", "marks:write", "file:read", "file:write",
    "certificate:apply", "certificate:issue", "staffmember:read", "admission:read", "admission:write", "reminder:read", "register:read", "register:write", "report:read", "exam:manage", "learning:manage",
}
# Phone-app permissions: request:create (ask for leave), request:decide (approve or reject), notice:send, message:send (write to parents).
TALK = {"notice:send", "message:send"}
PERMS = {
    "principal": {"dashboard:read", "student:read", "staffmember:read", "attendance:read", "marks:read", "fee:read", "file:read", "report:read", "reminder:read",
                  "staffattendance:read", "request:decide", "notice:school", "field:report", "certificate:decide", "certificate:issue", "payroll:read", "transport:read", "learning:manage", "learning:approve"} | TALK,
    "admin": STAFF_PERMS | TALK | {"certificate:decide", "request:decide", "notice:school", "field:report", "student:delete", "feestructure:write", "user:manage", "sample:delete", "file:delete", "staffmember:write", "staffmember:delete", "register:delete", "settings:write", "concession:write", "staffattendance:read", "promotion:manage", "payroll:read", "payroll:write", "transport:read", "transport:manage", "learning:approve"},
    "staff": STAFF_PERMS | TALK | {"selfattendance:mark", "request:create", "field:work", "transport:read"},
    "teacher": {"attendance:read", "attendance:write", "marks:read", "marks:write", "selfattendance:mark", "request:create", "field:work", "fee:collect", "transport:read", "learning:manage"} | TALK,
    "driver": {"transport:drive"},  # the van driver app only
    "pending": set(),
}
# Modules an administrator can switch off for one user. A permission outside every module is never switched off.
MODULES = {
    "Dashboard": {"dashboard:read", "reminder:read"},
    "Admissions": {"admission:read", "admission:write"},
    "Students": {"student:read", "student:write", "student:delete", "file:read", "file:write", "file:delete", "promotion:manage", "sample:delete"},
    "Teachers & Staff": {"staffmember:read", "staffmember:write", "staffmember:delete"},
    "Attendance": {"attendance:read", "attendance:write", "staffattendance:read"},
    "Examinations": {"marks:read", "marks:write", "exam:manage"},
    "Fee Management": {"fee:read", "payment:create", "feestructure:write", "concession:write", "fee:collect"},
    "Certificates": {"certificate:apply", "certificate:issue", "certificate:decide"},
    "Payroll & Expenses": {"payroll:read", "payroll:write"},
    "Reports": {"report:read"},
    "More Modules": {"register:read", "register:write", "register:delete"},
    "Homework & Assignment": {"learning:manage", "learning:approve"},
    "Settings": {"settings:write"},
    "User Control": {"user:manage"},
}
_IN_A_MODULE = set().union(*MODULES.values())


def is_usable(member: dict) -> bool:
    """False when the administrator deactivated the account or its Valid Until date has passed."""
    return member.get("active", True) is not False and not (member.get("valid_until") and member["valid_until"] < today())


def perms_of(member: dict) -> set:
    """What this person may do: their role's permissions, narrowed by the modules and access level set for them."""
    perms = set(PERMS.get(member["role"], set()))
    if isinstance(member.get("modules"), list):
        allowed = set().union(set(), *(MODULES[m] for m in member["modules"] if m in MODULES))
        perms = {p for p in perms if p not in _IN_A_MODULE or p in allowed}
    if member.get("access_level") == "view":
        perms = {p for p in perms if p.endswith(":read") or p in ("selfattendance:mark", "request:create", "field:report", "certificate:decide")}
    return perms


ENV = "live" if os.environ.get("CLERK_PUBLISHABLE_KEY", "").startswith("pk_live_") else "preview"
IN_ENV = {"env": {"$in": [ENV, None]}}


def effective_role(role) -> str:
    role = RETIRED_ROLES.get(role, role)
    return role if role in ROLES else DEFAULT_ROLE


def _clerk_profile(user_id: str) -> dict:  # one Clerk lookup on first sign-in, never per request
    admins = {e.strip().lower() for e in os.environ.get("ADMIN_EMAIL", "").split(",") if e.strip()}
    r = requests.get(f"https://api.clerk.com/v1/users/{user_id}", timeout=10,
                     headers={"Authorization": f"Bearer {os.environ['CLERK_SECRET_KEY']}", "User-Agent": "emergent-app"})
    r.raise_for_status()
    body = r.json()
    emails = body["email_addresses"]
    is_admin = any(e["email_address"].lower() in admins and (e.get("verification") or {}).get("status") == "verified" for e in emails)
    name = " ".join(p for p in [body.get("first_name"), body.get("last_name")] if p)
    verified = [e["email_address"].lower() for e in emails if (e.get("verification") or {}).get("status") == "verified"]
    return {"is_admin": is_admin, "email": emails[0]["email_address"] if emails else "", "name": name, "verified": verified}


async def verified_emails(member: dict) -> list[str]:
    if "verified_emails" not in member:  # accounts created before this field existed
        profile = await run_in_threadpool(_clerk_profile, member["user_id"])
        await db.users.update_one({"user_id": member["user_id"]}, {"$set": {"verified_emails": profile["verified"]}})
        return profile["verified"]
    return member["verified_emails"]


async def class_scope(member: dict):
    """None = every class. A teacher gets only the classes on their staff record (matched by verified email)."""
    if member["role"] != "teacher":
        return None
    emails, scope = await verified_emails(member), set()
    async for p in db.staff_members.find({"is_deleted": {"$ne": True}}, {"_id": 0, "id": 1, "email": 1, "assignments": 1, "class_teacher_of": 1}):
        if p["id"] == member.get("staff_id") or (p.get("email") or "").strip().lower() in emails:
            scope |= {(a["class_name"], a["section"]) for a in p.get("assignments", [])}
            if " - " in p.get("class_teacher_of", ""):
                scope.add(tuple(p["class_teacher_of"].rsplit(" - ", 1)))
    return scope


async def check_scope(member: dict, class_name: str, section: str) -> None:
    scope = await class_scope(member)
    if scope is not None and (class_name, section) not in scope:
        raise HTTPException(status_code=403, detail="This class is not assigned to you")


async def my_classes(member: dict):
    scope = await class_scope(member)
    return None if scope is None else [{"class_name": c, "section": s} for c, s in sorted(scope, key=lambda x: (CLASSES.index(x[0]), x[1]))]


async def concession_of(student_id: str, year: str = "") -> float:
    rows = await db.concessions.aggregate([{"$match": {"student_id": student_id, "is_deleted": False, "academic_year": year or await active_year()}}, {"$group": {"_id": None, "t": {"$sum": "$amount"}}}]).to_list(1)
    return rows[0]["t"] if rows else 0


async def current_member(user: dict = Depends(require_user)) -> dict:
    uid = user["user_id"]
    member = await db.users.find_one({"user_id": uid}, {"_id": 0})
    if member is None or not member.get("role"):  # first sign-in
        profile = await run_in_threadpool(_clerk_profile, uid)
        role = "admin" if profile["is_admin"] else DEFAULT_ROLE
        await db.users.update_one({"user_id": uid, "role": {"$in": [None, ""]}}, {"$set": {"role": role}})
        try:
            member = await db.users.find_one_and_update(
                {"user_id": uid},
                {"$setOnInsert": {"user_id": uid, "role": role, "email": profile["email"], "name": profile["name"], "verified_emails": profile["verified"], "created_at": now_iso()}},
                upsert=True, projection={"_id": 0}, return_document=ReturnDocument.AFTER)
        except DuplicateKeyError:
            member = await db.users.find_one({"user_id": uid}, {"_id": 0})
    if member.get("env") != ENV:
        await db.users.update_one({"user_id": uid}, {"$set": {"env": ENV}})
    role = effective_role(member["role"])
    return {**member, "env": ENV, "role": role if is_usable(member) else DEFAULT_ROLE}


def require(action: str):
    """The one authorization check: role read from the database on every request, deny by default."""
    async def check(member: dict = Depends(current_member)) -> dict:
        if action not in perms_of(member):
            logger.warning("DENY %s %s (%s)", member["user_id"], action, member["role"])
            raise HTTPException(status_code=403, detail="Not allowed")
        return member
    return check


@router.get("/me")
async def me(member: dict = Depends(current_member)):
    return {"user_id": member["user_id"], "role": member["role"], "email": member.get("email", ""),
            "name": member.get("name", ""), "perms": sorted(perms_of(member))}


@router.get("/users")
async def list_users(admin: dict = Depends(require("user:manage"))):
    people = await db.users.find(IN_ENV, {"_id": 0}).to_list(1000)
    return {"roles": [r for r in ROLES if RANK[r] <= RANK[admin["role"]]],
            "users": [{**p, "role": effective_role(p.get("role"))} for p in people]}


class RoleIn(BaseModel):
    role: str


@router.patch("/users/{user_id}/role")
async def set_role(user_id: str, body: RoleIn, admin: dict = Depends(require("user:manage"))):
    if body.role not in ROLES or RANK[body.role] > RANK[admin["role"]]:
        raise HTTPException(status_code=403, detail="Not allowed")
    target = await db.users.find_one({"user_id": user_id, **IN_ENV}, {"_id": 0})
    if target is None:
        raise HTTPException(status_code=404, detail="Not found")
    if (effective_role(target.get("role")) == "admin" and body.role != "admin"
            and await db.users.count_documents({"role": "admin", **IN_ENV}) <= 1):
        raise HTTPException(status_code=409, detail="Keep at least one admin")
    await db.users.update_one({"user_id": user_id}, {"$set": {"role": body.role}})
    return {"user_id": user_id, "role": body.role}


# ---------- Helpers ----------
async def log_activity(kind: str, text: str, student_id: str = "", sample: bool = False) -> None:
    await db.activities.insert_one({"id": str(uuid.uuid4()), "kind": kind, "text": text, "student_id": student_id,
                                    "is_sample": sample, "created_at": now_iso()})


async def next_number(name: str) -> int:
    doc = await db.counters.find_one_and_update({"name": name}, {"$inc": {"value": 1}}, upsert=True,
                                                return_document=ReturnDocument.AFTER)
    return doc["value"]


async def get_student(student_id: str) -> dict:
    student = await db.students.find_one({"id": student_id}, {"_id": 0})
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    return student


def fee_summary(heads: list[dict], paid: float, concession: float = 0) -> dict:
    """Spreads what was paid across the fee heads in due-date order."""
    total = sum(h["amount"] for h in heads)
    left, dues, overdue, overdue_since, next_due = paid + concession, [], 0.0, None, None
    for h in sorted(heads, key=lambda h: h["due_date"]):
        covered = min(left, h["amount"])
        left -= covered
        balance = h["amount"] - covered
        if balance <= 0:
            status = "Paid"
        elif h["due_date"] < today():
            status = "Overdue"
            overdue += balance
            overdue_since = overdue_since or h["due_date"]
        else:
            status = "Upcoming"
            next_due = next_due or h["due_date"]
        dues.append({**h, "balance": balance, "status": status})
    return {"total": total, "paid": paid, "concession": concession, "outstanding": max(total - paid - concession, 0), "overdue": overdue,
            "overdue_since": overdue_since, "next_due": overdue_since or next_due, "dues": dues}


def _shift_date(day: str, years: int) -> str:
    y, m, d = day.split("-")
    return f"{int(y) + years}-{m}-{'28' if (m, d) == ('02', '29') else d}"


async def structures_for(year: str) -> dict:
    """Fee heads per class for one academic year. A new year starts as a copy of the latest earlier year."""
    found = {s["class_name"]: s["heads"] async for s in db.fee_structures.find({"academic_year": year}, {"_id": 0})}
    if found:
        return found
    earlier = [y for y in await db.fee_structures.distinct("academic_year") if y and y < year]
    if not earlier:
        return {}
    source, gap = max(earlier), int(year[:4]) - int(max(earlier)[:4])
    async for s in db.fee_structures.find({"academic_year": source}, {"_id": 0}):
        heads = [{**h, "due_date": _shift_date(h["due_date"], gap)} for h in s["heads"]]
        await db.fee_structures.update_one({"class_name": s["class_name"], "academic_year": year},
                                           {"$setOnInsert": {"class_name": s["class_name"], "academic_year": year, "heads": heads, "updated_at": now_iso()}}, upsert=True)
        found[s["class_name"]] = heads
    return found


async def fee_context(year: str = "") -> tuple[dict, dict, dict]:
    """Fee structures, amount paid per student and concession per student, all for one academic year."""
    year = year or await active_year()
    paid = {p["_id"]: p["total"] async for p in db.payments.aggregate([{"$match": {"academic_year": year}}, {"$group": {"_id": "$student_id", "total": {"$sum": "$amount"}}}])}
    conc = {c["_id"]: c["total"] async for c in db.concessions.aggregate([{"$match": {"is_deleted": False, "academic_year": year}}, {"$group": {"_id": "$student_id", "total": {"$sum": "$amount"}}}])}
    return await structures_for(year), paid, conc


# ---------- Year-wise enrolment ----------
# A student document holds the latest enrolment (academic_year, class, section, roll no.). Each earlier year is one row in `enrollments`.
def _as_enrolled(student: dict, row: dict) -> dict:
    return {**student, "class_name": row["class_name"], "section": row["section"], "roll_no": row["roll_no"], "status": "Active",
            "academic_year": row["academic_year"], "past_year": True}


async def roster(class_name: str = "", section: str = "", status: str = "", active_only: bool = False, q: str = "", year: str = "") -> list[dict]:
    """Students enrolled in an academic year, with the class, section and roll number they had in that year."""
    year = year or await active_year()
    search: dict = {}
    if q.strip():
        rx = {"$regex": re.escape(q.strip()), "$options": "i"}
        search["$or"] = [{"name": rx}, {"roll_no": rx}, {"admission_no": rx}, {"mobile": rx}]
    people = await db.students.find({"academic_year": year, **search}, {"_id": 0}).to_list(20000)
    past = {e["student_id"]: e async for e in db.enrollments.find({"academic_year": year}, {"_id": 0})}
    if past:
        async for s in db.students.find({"id": {"$in": list(past)}, **search}, {"_id": 0}):
            people.append(_as_enrolled(s, past[s["id"]]))
    order = {c: i for i, c in enumerate(CLASSES)}
    keep = [s for s in people if (not class_name or s["class_name"] == class_name) and (not section or s["section"] == section)
            and (not status or s["status"] == status) and (not active_only or s["status"] != "Inactive")]
    return sorted(keep, key=lambda s: (order.get(s["class_name"], 99), s["section"], s.get("roll_no", "")))


async def student_in_year(student: dict, year: str) -> Optional[dict]:
    """The student as enrolled in that year, or None when they were not enrolled."""
    if student.get("academic_year") == year:
        return student
    row = await db.enrollments.find_one({"student_id": student["id"], "academic_year": year}, {"_id": 0})
    return _as_enrolled(student, row) if row else None


async def years_of(student: dict) -> list[dict]:
    rows = [{"academic_year": e["academic_year"], "class_name": e["class_name"], "section": e["section"], "roll_no": e["roll_no"], "result": e.get("result", "")}
            async for e in db.enrollments.find({"student_id": student["id"]}, {"_id": 0})]
    rows.append({"academic_year": student.get("academic_year", ""), "class_name": student["class_name"], "section": student["section"], "roll_no": student.get("roll_no", ""), "current": True})
    return sorted(rows, key=lambda r: r["academic_year"], reverse=True)


def _same_phone(a: str, b: str) -> bool:
    x, y = re.sub(r"\D", "", a or "")[-10:], re.sub(r"\D", "", b or "")[-10:]
    return bool(x) and x == y


async def find_duplicate(name: str, mobile: str) -> Optional[dict]:
    """A student already on record with the same name and phone number."""
    async for s in db.students.find({"name": {"$regex": f"^{re.escape(name.strip())}$", "$options": "i"}}, {"_id": 0, "id": 1, "name": 1, "admission_no": 1, "mobile": 1, "father_mobile": 1, "mother_mobile": 1}):
        if any(_same_phone(mobile, s.get(k, "")) for k in ("mobile", "father_mobile", "mother_mobile")):
            return s
    return None


# ---------- Meta + dashboard ----------
@router.get("/meta")
async def meta(member: dict = Depends(current_member)):
    if not perms_of(member):
        raise HTTPException(status_code=403, detail="Not allowed")
    groups = await class_groups()
    return {"classes": [c for g in groups for c in g["classes"]], "class_groups": groups, "streams": STREAMS, "sections": SECTIONS, "statuses": STATUSES, "payment_modes": PAYMENT_MODES,
            "doc_kinds": DOC_KINDS, "my_classes": await my_classes(member), "has_sample": await db.students.count_documents({"is_sample": True}) > 0,
            **await year_options()}


async def year_options() -> dict:
    current = await settings_year()
    start = int(current[:4])
    years = {f"{start + n}-{start + n + 1}" for n in (-3, -2, -1, 0, 1)} | set(await db.students.distinct("academic_year")) | set(await db.enrollments.distinct("academic_year"))
    return {"academic_year": await active_year(), "current_year": current, "years": sorted((y for y in years if y), reverse=True)}


@router.get("/dashboard")
async def dashboard(_: dict = Depends(require("dashboard:read"))):
    students = await roster(active_only=True)
    structures, paid, conc = await fee_context()
    collected = sum(paid.values())
    outstanding = sum(fee_summary(structures.get(s["class_name"], []), paid.get(s["id"], 0), conc.get(s["id"], 0))["outstanding"] for s in students)
    marked = {r["_id"]: r["n"] async for r in db.attendance.aggregate([{"$match": {"date": today()}}, {"$group": {"_id": "$status", "n": {"$sum": 1}}}])}
    present, absent = marked.get("P", 0), marked.get("A", 0)
    month_ago = (datetime.now(IST).date() - timedelta(days=30)).isoformat()
    by_class = {c: 0 for c in CLASSES}
    for s in students:
        by_class[s["class_name"]] = by_class.get(s["class_name"], 0) + 1
    trend_rows = await db.attendance.aggregate([
        {"$match": {"academic_year": await active_year()}}, {"$group": {"_id": "$date", "present": {"$sum": {"$cond": [{"$eq": ["$status", "P"]}, 1, 0]}}, "total": {"$sum": 1}}},
        {"$sort": {"_id": -1}}, {"$limit": 7}]).to_list(7)
    trend = [{"date": r["_id"], "percent": round(r["present"] * 100 / r["total"], 1)} for r in reversed(trend_rows)]
    return {
        "total_students": len(students),
        "staff_users": await db.users.count_documents({"role": {"$in": ["admin", "staff"]}, **IN_ENV}),
        "present_today": present, "absent_today": absent,
        "attendance_percent": round(present * 100 / (present + absent), 1) if present + absent else None,
        "fee_collected": collected, "fee_outstanding": outstanding,
        "new_admissions": sum(1 for s in students if s.get("admission_date", "") >= month_ago),
        "enrollment": [{"class_name": c, "count": n} for c, n in by_class.items() if n],
        "attendance_trend": trend,
        "activities": await db.activities.find({}, {"_id": 0}).sort("created_at", -1).to_list(8),
        "enquiries": await db.enquiries.find({"is_deleted": {"$ne": True}}, {"_id": 0, "name": 1, "phone": 1, "programme": 1, "created_at": 1}).sort("created_at", -1).to_list(5),
    }


# ---------- Students ----------
class StudentIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    admission_no: str = Field(default="", max_length=40)
    dob: str = Field(default="", max_length=10)
    gender: Literal["Male", "Female", "Other"] = "Male"
    blood_group: str = Field(default="", max_length=5)
    nationality: str = Field(default="Indian", max_length=40)
    class_name: str
    section: str = "A"
    roll_no: str = Field(default="", max_length=20)
    admission_date: str = Field(default="", max_length=10)
    previous_school: str = Field(default="", max_length=160)
    medium: str = Field(default="English", max_length=30)
    father_name: str = Field(default="", max_length=120)
    mother_name: str = Field(default="", max_length=120)
    mobile: str = Field(min_length=5, max_length=30)
    email: str = Field(default="", max_length=160)
    address: str = Field(default="", max_length=400)
    emergency_contact: str = Field(default="", max_length=30)
    medical_condition: str = Field(default="", max_length=200)
    remarks: str = Field(default="", max_length=500)
    status: str = "Active"
    aadhaar_no: str = Field(default="", max_length=20)
    apaar_id: str = Field(default="", max_length=30)
    pen_no: str = Field(default="", max_length=30)
    religion: str = Field(default="", max_length=40)
    caste: str = Field(default="", max_length=60)
    caste_category: str = Field(default="", max_length=30)
    previous_class: str = Field(default="", max_length=30)
    leaving_certificate_no: str = Field(default="", max_length=40)
    last_exam_passed: str = Field(default="", max_length=80)
    father_occupation: str = Field(default="", max_length=80)
    father_income: str = Field(default="", max_length=30)
    father_mobile: str = Field(default="", max_length=30)
    mother_occupation: str = Field(default="", max_length=80)
    mother_income: str = Field(default="", max_length=30)
    mother_mobile: str = Field(default="", max_length=30)
    bank_account_holder: str = Field(default="", max_length=120)
    bank_account_no: str = Field(default="", max_length=30)
    bank_name: str = Field(default="", max_length=120)
    bank_ifsc: str = Field(default="", max_length=15)
    birth_place: str = Field(default="", max_length=80)
    mother_tongue: str = Field(default="", max_length=40)
    admission_quota: str = Field(default="Regular", max_length=40)
    enquiry_id: str = Field(default="", max_length=60)
    academic_year: str = Field(default="", pattern=r"^(\d{4}-\d{4})?$")


def _check_student(body: StudentIn) -> dict:
    if body.class_name not in CLASSES or body.section not in SECTIONS or body.status not in STATUSES:
        raise HTTPException(status_code=422, detail="Unknown class, section or status")
    return body.model_dump()


@router.get("/students")
async def list_students(q: str = "", class_name: str = "", section: str = "", status: str = "",
                        _: dict = Depends(require("student:read"))):
    students = await roster(class_name, section, status, q=q)
    month_ago = (datetime.now(IST).date() - timedelta(days=30)).isoformat()
    everyone = await roster()
    dist: dict = {}
    for s in everyone:
        dist[s["class_name"]] = dist.get(s["class_name"], 0) + 1
    return {"students": students,
            "stats": {"total": len(everyone), "active": sum(1 for s in everyone if s["status"] == "Active"),
                      "on_hold": sum(1 for s in everyone if s["status"] == "On Hold"),
                      "new_admissions": sum(1 for s in everyone if s.get("admission_date", "") >= month_ago)},
            "distribution": [{"class_name": c, "count": dist[c]} for c in CLASSES if c in dist]}


async def next_roll(class_name: str, section: str, year: str) -> str:
    """Roll numbers run in one series for the whole school in an academic year: the next number after the highest in use."""
    used = [int(s["roll_no"]) for s in await roster(year=year) if str(s.get("roll_no", "")).isdigit()]
    return str(max(used, default=0) + 1)


async def fill_roll_numbers() -> None:
    """Students saved without a roll number get the next free one in the school series (by name)."""
    year = await settings_year()
    blanks = await db.students.find({"academic_year": year, "roll_no": {"$in": ["", None]}}, {"_id": 0, "id": 1, "class_name": 1, "section": 1}).sort("name", 1).to_list(20000)
    for s in blanks:
        await db.students.update_one({"id": s["id"]}, {"$set": {"roll_no": await next_roll(s["class_name"], s["section"], year)}})


async def admit_student(data: dict, member: dict) -> dict:
    """Creates a student in the chosen academic year. A past year for a student already on record adds that year to their history."""
    enquiry_id, year = data.pop("enquiry_id"), data.pop("academic_year") or await active_year()
    if enquiry_id:
        twin = await find_duplicate(data["name"], data["mobile"])
        if twin:
            raise HTTPException(status_code=409, detail=f"{twin['name']} with this phone number is already a student (admission no. {twin['admission_no']}).")
    if data["admission_no"] and year != await settings_year():
        existing = await db.students.find_one({"admission_no": data["admission_no"]}, {"_id": 0})
        if existing:
            if existing.get("academic_year", "") <= year or await db.enrollments.find_one({"student_id": existing["id"], "academic_year": year}):
                raise HTTPException(status_code=409, detail=f"{existing['name']} ({existing['admission_no']}) already has a record for {year} or a later year")
            await db.enrollments.insert_one({"id": str(uuid.uuid4()), "student_id": existing["id"], "academic_year": year, "class_name": data["class_name"],
                                             "section": data["section"], "roll_no": data["roll_no"], "result": "", "created_at": now_iso()})
            await log_activity("student", f"Previous year {year} added for {existing['name']} ({data['class_name']} - {data['section']})", existing["id"])
            return {**existing, "added_year": year}
    if not data["roll_no"]:
        data["roll_no"] = await next_roll(data["class_name"], data["section"], year)
    if not data["admission_no"]:
        data["admission_no"] = f"SOE{datetime.now(IST).year}/{await next_number('admission'):04d}"
    student = {"id": str(uuid.uuid4()), **data, "academic_year": year, "admission_date": data["admission_date"] or today(),
               "photo_file_id": "", "is_sample": False, "created_by": member["user_id"], "created_at": now_iso()}
    try:
        await db.students.insert_one(student.copy())
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="That admission number is already used")
    await log_activity("student", f"New student admitted: {student['name']} ({student['class_name']} - {student['section']}, {year})", student["id"])
    if enquiry_id:  # came from the admissions enquiries
        await db.enquiries.update_one({"id": enquiry_id}, {"$set": {"stage": "Converted", "student_id": student["id"]},
                                                              "$push": {"history": {"stage": "Converted", "at": now_iso(), "by": member.get("name") or member.get("email", "")}}})
    return student


@router.post("/students")
async def create_student(body: StudentIn, member: dict = Depends(require("student:write"))):
    if body.class_name in OLD_CLASSES:
        raise HTTPException(status_code=422, detail=f"Choose Arts, Commerce or Science for {body.class_name}")
    return await admit_student(_check_student(body), member)


@router.get("/students/{student_id}")
async def read_student(student_id: str, _: dict = Depends(require("student:read"))):
    return await get_student(student_id)


@router.put("/students/{student_id}")
async def update_student(student_id: str, body: StudentIn, _: dict = Depends(require("student:write"))):
    current = await get_student(student_id)
    data = _check_student(body)
    data.pop("enquiry_id"); data.pop("academic_year")
    data["admission_no"] = data["admission_no"] or current["admission_no"]
    try:
        await db.students.update_one({"id": student_id}, {"$set": data})
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="That admission number is already used")
    await log_activity("student", f"Profile updated: {data['name']}", student_id)
    return {**current, **data}


@router.delete("/students/{student_id}")
async def delete_student(student_id: str, _: dict = Depends(require("student:delete"))):
    student = await get_student(student_id)
    if await db.payments.count_documents({"student_id": student_id}):
        raise HTTPException(status_code=409, detail="This student has fee payments on record. Set the status to Inactive instead of deleting.")
    # Explicit admin action on one record; a copy is kept so it can be restored.
    await db.deleted_students.insert_one({**student, "deleted_at": now_iso(), "deleted_by": _["user_id"]})
    await db.students.delete_one({"id": student_id})
    await db.files.update_many({"student_id": student_id}, {"$set": {"is_deleted": True}})
    await log_activity("student", f"Student record deleted: {student['name']}")
    return {"deleted": True}


@router.get("/students/{student_id}/profile")
async def student_profile(student_id: str, _: dict = Depends(require("student:read"))):
    return await profile_data(await get_student(student_id))


async def profile_data(student: dict, year: str = "") -> dict:
    """Fees, attendance and marks of one student for one academic year (the asked year, or their latest when not enrolled in it)."""
    student_id, year = student["id"], year or await active_year()
    enrolled = await student_in_year(student, year)
    if not enrolled:
        year, enrolled = student.get("academic_year") or await settings_year(), student
    live, student = student, enrolled
    payments = await db.payments.find({"student_id": student_id, "academic_year": year}, {"_id": 0}).sort("date", -1).to_list(500)
    fees = fee_summary((await structures_for(year)).get(student["class_name"], []), sum(p["amount"] for p in payments), await concession_of(student_id, year))
    rows = await db.attendance.find({"student_id": student_id, "academic_year": year}, {"_id": 0, "date": 1, "status": 1}).to_list(2000)
    months: dict = {}
    for r in rows:
        m = months.setdefault(r["date"][:7], {"month": r["date"][:7], "present": 0, "absent": 0})
        m["present" if r["status"] == "P" else "absent"] += 1
    present = sum(1 for r in rows if r["status"] == "P")
    result = await db.results.find_one({"student_id": student_id, "academic_year": year}, {"_id": 0, "result": 1, "published": 1, "promoted": 1}) or {}
    return {
        "student": student, "fees": fees, "payments": payments, "academic_year": year, "years": await years_of(live),
        "result": {"result": result.get("result", ""), "published": bool(result.get("published")), "promoted": bool(result.get("promoted"))},
        "certificates": await db.issued_certificates.find({"student_id": student_id}, {"_id": 0}).sort("created_at", -1).to_list(100),
        "attendance": {"present": present, "absent": len(rows) - present,
                       "percent": round(present * 100 / len(rows), 1) if rows else None,
                       "monthly": [months[k] for k in sorted(months)][-6:]},
        "marks": await db.marks.find({"student_id": student_id, "academic_year": year}, {"_id": 0}).sort([("exam", 1), ("subject", 1)]).to_list(500),
        "files": await db.files.find({"student_id": student_id, "is_deleted": False}, {"_id": 0, "storage_path": 0}).sort("created_at", -1).to_list(100),
        "activities": await db.activities.find({"student_id": student_id}, {"_id": 0}).sort("created_at", -1).to_list(8),
    }


# ---------- Files (photo + documents) ----------
@router.post("/students/{student_id}/files")
async def upload_file(student_id: str, kind: str = Form(...), file: UploadFile = File(...),
                      member: dict = Depends(require("file:write"))):
    student = await get_student(student_id)
    if kind not in DOC_KINDS:
        raise HTTPException(status_code=422, detail="Unknown document type")
    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="File is too large (8 MB maximum)")
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    if ext not in MIME_TYPES or (kind == "photo" and ext == "pdf"):
        raise HTTPException(status_code=415, detail="Use a JPG, PNG or WEBP image" + ("" if kind == "photo" else " or a PDF"))
    path = f"{APP_NAME}/students/{student_id}/{uuid.uuid4()}.{ext}"
    try:
        result = await run_in_threadpool(put_object, path, data, MIME_TYPES[ext])
    except requests.HTTPError as exc:
        code = exc.response.status_code
        detail = {402: "File storage is out of credits. Add balance and try again.", 439: "File storage is full."}.get(code, "File storage is unavailable. Try again shortly.")
        raise HTTPException(status_code=502, detail=detail)
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="File storage is unavailable. Try again shortly.")
    record = {"id": str(uuid.uuid4()), "student_id": student_id, "kind": kind, "storage_path": result["path"],
              "original_filename": file.filename, "content_type": MIME_TYPES[ext], "size": result["size"],
              "is_deleted": False, "uploaded_by": member["user_id"], "created_at": now_iso()}
    await db.files.insert_one(record.copy())
    if kind == "photo":
        await db.students.update_one({"id": student["id"]}, {"$set": {"photo_file_id": record["id"]}})
    record.pop("storage_path")
    return record


@router.get("/files/{file_id}")
async def download_file(file_id: str, _: dict = Depends(require("file:read"))):
    record = await db.files.find_one({"id": file_id, "is_deleted": False})
    if not record:
        raise HTTPException(status_code=404, detail="File not found")
    try:
        data, _type = await run_in_threadpool(get_object, record["storage_path"])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="File storage is unavailable. Try again shortly.")
    return Response(content=data, media_type=record["content_type"],
                    headers={"Content-Disposition": f'inline; filename="{file_id}"'})


@router.delete("/files/{file_id}")
async def delete_file(file_id: str, _: dict = Depends(require("file:delete"))):
    record = await db.files.find_one_and_update({"id": file_id, "is_deleted": False}, {"$set": {"is_deleted": True}})
    if not record:
        raise HTTPException(status_code=404, detail="File not found")
    await db.students.update_one({"id": record["student_id"], "photo_file_id": file_id}, {"$set": {"photo_file_id": ""}})
    return {"deleted": True}


# ---------- Fees ----------
class FeeHead(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    amount: float = Field(gt=0, le=10_000_000)
    due_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    description: str = Field(default="", max_length=120)


class FeeStructureIn(BaseModel):
    academic_year: str = Field(default="", max_length=12)
    heads: list[FeeHead] = Field(max_length=20)


@router.get("/fee-structures")
async def list_fee_structures(_: dict = Depends(require("fee:read"))):
    year = await active_year()
    found = await structures_for(year)
    return [{"class_name": c, "academic_year": year, "heads": found.get(c, [])} for g in await class_groups() for c in g["classes"]]


@router.put("/fee-structures/{class_name}")
async def save_fee_structure(class_name: str, body: FeeStructureIn, _: dict = Depends(require("feestructure:write"))):
    if class_name not in CLASSES:
        raise HTTPException(status_code=404, detail="Unknown class")
    year = await active_year()
    await structures_for(year)  # first edit in a new year: the other classes still start from last year's fees
    doc = {"class_name": class_name, **body.model_dump(), "academic_year": year, "updated_at": now_iso()}
    await db.fee_structures.update_one({"class_name": class_name, "academic_year": year}, {"$set": doc}, upsert=True)
    await log_activity("fee", f"Fee structure updated for {class_name} ({year})")
    return doc


class PaymentIn(BaseModel):
    student_id: str
    amount: float = Field(gt=0)
    mode: str
    reference: str = Field(default="", max_length=80)
    date: str = Field(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    note: str = Field(default="", max_length=200)


@router.post("/payments")
async def record_payment(body: PaymentIn, member: dict = Depends(require("payment:create"))):
    student = await get_student(body.student_id)
    if body.mode not in PAYMENT_MODES:
        raise HTTPException(status_code=422, detail="Unknown payment mode")
    year = await active_year()
    student = await student_in_year(student, year)
    if not student:
        raise HTTPException(status_code=409, detail=f"This student was not enrolled in {year}")
    already = await db.payments.aggregate([{"$match": {"student_id": student["id"], "academic_year": year}}, {"$group": {"_id": None, "t": {"$sum": "$amount"}}}]).to_list(1)
    outstanding = fee_summary((await structures_for(year)).get(student["class_name"], []), already[0]["t"] if already else 0, await concession_of(student["id"], year))["outstanding"]
    if body.amount > outstanding:
        raise HTTPException(status_code=409, detail=f"Amount is more than the outstanding balance of ₹{outstanding:,.0f}")
    payment = {"id": str(uuid.uuid4()), "receipt_no": f"RCP-{await next_number('receipt'):04d}", "student_id": student["id"],
               "amount": body.amount, "mode": body.mode, "reference": body.reference, "date": body.date or today(),
               "note": body.note, "collected_by": member.get("name") or member.get("email", ""), "collected_by_id": member["user_id"], "is_sample": False, "academic_year": year, "created_at": now_iso()}
    await db.payments.insert_one(payment.copy())
    await log_activity("fee", f"Fee payment received: ₹{body.amount:,.0f} from {student['name']} ({payment['receipt_no']})", student["id"])
    return payment


@router.get("/payments/{payment_id}")
async def read_receipt(payment_id: str, _: dict = Depends(require("fee:read"))):
    payment = await db.payments.find_one({"id": payment_id}, {"_id": 0})
    if not payment:
        raise HTTPException(status_code=404, detail="Receipt not found")
    year = payment.get("academic_year") or await active_year()  # a receipt always shows the year it was paid for
    live = await db.students.find_one({"id": payment["student_id"]}, {"_id": 0}) or {}
    student = (await student_in_year(live, year) if live else None) or live
    paid = sum([p["amount"] async for p in db.payments.find({"student_id": payment["student_id"], "academic_year": year}, {"amount": 1})])
    heads = (await structures_for(year)).get(student.get("class_name"), [])
    return {"payment": payment, "student": student, "academic_year": year, "fees": fee_summary(heads, paid, await concession_of(payment["student_id"], year))}


@router.get("/fees/overview")
async def fees_overview(class_name: str = "", _: dict = Depends(require("fee:read"))):
    students = await roster(class_name, active_only=True)
    structures, paid, conc = await fee_context()
    rows, outstanding, total_fees = [], 0.0, 0.0
    for s in students:
        f = fee_summary(structures.get(s["class_name"], []), paid.get(s["id"], 0), conc.get(s["id"], 0))
        outstanding += f["outstanding"]
        total_fees += f["total"]
        if f["overdue"] > 0:
            days = (date.fromisoformat(today()) - date.fromisoformat(f["overdue_since"])).days
            rows.append({"id": s["id"], "name": s["name"], "class_name": s["class_name"], "section": s["section"],
                         "mobile": s["mobile"], "overdue": f["overdue"], "outstanding": f["outstanding"], "days": days})
    rows.sort(key=lambda r: -r["overdue"])
    month = today()[:7]
    this_month = await db.payments.aggregate([{"$match": {"date": {"$regex": f"^{month}"}, "academic_year": await active_year()}}, {"$group": {"_id": None, "t": {"$sum": "$amount"}}}]).to_list(1)
    return {"defaulters": rows, "total_students": len(students), "total_outstanding": outstanding, "total_fees": total_fees,
            "overdue_30": sum(1 for r in rows if r["days"] > 30), "collected_this_month": this_month[0]["t"] if this_month else 0,
            "recent_payments": await _recent_payments()}


async def _recent_payments() -> list[dict]:
    payments = await db.payments.find({"academic_year": await active_year()}, {"_id": 0}).sort("created_at", -1).to_list(10)
    names = {s["id"]: s["name"] async for s in db.students.find({"id": {"$in": [p["student_id"] for p in payments]}}, {"_id": 0, "id": 1, "name": 1})}
    return [{**p, "student_name": names.get(p["student_id"], "")} for p in payments]


# ---------- Attendance ----------
class AttendanceEntry(BaseModel):
    student_id: str
    status: Literal["P", "A"]


class AttendanceIn(BaseModel):
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    class_name: str
    section: str
    records: list[AttendanceEntry]


@router.get("/attendance")
async def read_attendance(class_name: str, section: str, date: str = Query(pattern=r"^\d{4}-\d{2}-\d{2}$"),
                          member: dict = Depends(require("attendance:read"))):
    await check_scope(member, class_name, section)
    students = [{"id": s["id"], "name": s["name"], "roll_no": s.get("roll_no", "")} for s in await roster(class_name, section, status="Active")]
    marked = {r["student_id"]: r["status"] async for r in db.attendance.find({"date": date, "student_id": {"$in": [s["id"] for s in students]}}, {"_id": 0})}
    return {"saved": bool(marked), "students": [{**s, "status": marked.get(s["id"], "")} for s in students]}


@router.put("/attendance")
async def save_attendance(body: AttendanceIn, member: dict = Depends(require("attendance:write"))):
    await check_scope(member, body.class_name, body.section)
    if body.date > today():
        raise HTTPException(status_code=422, detail="Attendance cannot be marked for a future date")
    year = await active_year()
    allowed = {s["id"] for s in await roster(body.class_name, body.section, status="Active")}
    saved, changed = 0, []
    before = {r["student_id"]: r["status"] async for r in db.attendance.find({"date": body.date, "student_id": {"$in": list(allowed)}}, {"_id": 0, "student_id": 1, "status": 1})}
    for r in body.records:
        if r.student_id in allowed:
            if before.get(r.student_id) != r.status:
                changed.append((r.student_id, r.status))
            await db.attendance.update_one({"date": body.date, "student_id": r.student_id},
                                           {"$set": {"status": r.status, "class_name": body.class_name, "section": body.section, "academic_year": year}}, upsert=True)
            saved += 1
    await log_activity("attendance", f"Attendance updated for {body.class_name} - {body.section} ({body.date})")
    if changed and body.date == today() and "attendance" in hooks:
        await hooks["attendance"](changed, body.date)
    return {"saved": saved}


# ---------- Exam marks ----------
class MarkEntry(BaseModel):
    student_id: str
    marks: float = Field(ge=0)


class MarksIn(BaseModel):
    class_name: str
    section: str
    exam: str = Field(min_length=2, max_length=60)
    subject: str = Field(min_length=2, max_length=60)
    max_marks: float = Field(gt=0, le=1000)
    entries: list[MarkEntry]


@router.get("/marks/options")
async def marks_options(_: dict = Depends(require("marks:read"))):
    year = {"academic_year": await active_year()}
    plans = await db.exam_plans.find({**year, "is_deleted": False, "status": {"$ne": "Draft"}}, {"_id": 0, "name": 1, "subjects": 1}).to_list(500)
    return {"exams": sorted(set(await db.marks.distinct("exam", year)) | {p["name"] for p in plans}),
            "subjects": sorted(set(await db.marks.distinct("subject", year)) | {x["name"] for p in plans for x in p["subjects"]})}


@router.get("/marks")
async def read_marks(class_name: str, section: str, exam: str, subject: str, member: dict = Depends(require("marks:read"))):
    await check_scope(member, class_name, section)
    students = [{"id": s["id"], "name": s["name"], "roll_no": s.get("roll_no", "")} for s in await roster(class_name, section, status="Active")]
    found = {m["student_id"]: m async for m in db.marks.find({"academic_year": await active_year(), "exam": exam, "subject": subject, "student_id": {"$in": [s["id"] for s in students]}}, {"_id": 0})}
    first = next(iter(found.values()), None)
    return {"max_marks": first["max_marks"] if first else None,
            "students": [{**s, "marks": found[s["id"]]["marks"] if s["id"] in found else None} for s in students]}


@router.put("/marks")
async def save_marks(body: MarksIn, member: dict = Depends(require("marks:write"))):
    await check_scope(member, body.class_name, body.section)
    if any(e.marks > body.max_marks for e in body.entries):
        raise HTTPException(status_code=422, detail="Marks cannot be more than the maximum marks")
    year = await active_year()
    allowed = {s["id"] for s in await roster(body.class_name, body.section)}
    saved = 0
    for e in body.entries:
        if e.student_id in allowed:
            await db.marks.update_one({"student_id": e.student_id, "academic_year": year, "exam": body.exam.strip(), "subject": body.subject.strip()},
                                      {"$set": {"marks": e.marks, "max_marks": body.max_marks, "updated_at": now_iso()},
                                       "$setOnInsert": {"id": str(uuid.uuid4())}}, upsert=True)
            saved += 1
    await log_activity("exam", f"Marks entered: {body.exam} - {body.subject} for {body.class_name} - {body.section}")
    return {"saved": saved}


# ---------- Sample data ----------
SAMPLE = {"is_sample": True}
_FIRST = ["Aaradhya", "Rohan", "Diya", "Vivaan", "Ananya", "Arjun", "Saanvi", "Kabir", "Ishita", "Aditya", "Meera", "Yash",
          "Riya", "Om", "Sneha", "Pranav", "Tanvi", "Sahil", "Gauri", "Atharva", "Pooja", "Tejas", "Shruti", "Vedant"]
_LAST = ["Sharma", "Mehta", "Patil", "Kapoor", "Deshmukh", "Wankhede", "Thakre", "Khan", "Bhoyar", "Raut", "Kale", "Ingole"]


@router.delete("/sample-data")
async def remove_sample_data(_: dict = Depends(require("sample:delete"))):
    ids = [s["id"] async for s in db.students.find(SAMPLE, {"id": 1})]
    for coll in (db.attendance, db.marks):
        await coll.delete_many({"student_id": {"$in": ids}})
    for coll in (db.students, db.payments, db.activities):
        await coll.delete_many(SAMPLE)
    return {"removed_students": len(ids)}


async def seed_sample_data() -> None:
    """Runs once per database: labelled sample students, fees, attendance and marks."""
    if await db.meta.find_one({"name": "erp_sample_seeded"}):
        return
    await db.meta.insert_one({"name": "erp_sample_seeded", "at": now_iso()})
    rnd, day = random.Random(7), datetime.now(IST).date()
    for i, class_name in enumerate(CLASSES):
        tuition = 9000 + i * 1500
        await db.fee_structures.update_one({"class_name": class_name, "academic_year": "2026-2027"}, {"$setOnInsert": {
            "class_name": class_name, "academic_year": "2026-2027", "updated_at": now_iso(), "heads": [
                {"name": "Tuition Fee - Term 1", "amount": tuition, "due_date": "2026-07-15", "description": "Academic fee"},
                {"name": "Development Fee", "amount": 4000, "due_date": "2026-08-15", "description": "Infrastructure"},
                {"name": "Tuition Fee - Term 2", "amount": tuition, "due_date": "2026-11-15", "description": "Academic fee"},
                {"name": "Activity & Sports Fee", "amount": 2500, "due_date": "2027-01-31", "description": "Sports and activities"}]}}, upsert=True)
    working_days = [d for d in (day - timedelta(days=n) for n in range(0, 10)) if d.weekday() != 6][:7]
    students = []
    for n in range(36):
        class_name = CLASSES[n % len(CLASSES)]
        last = rnd.choice(_LAST)
        sid = str(uuid.uuid4())
        students.append({
            "id": sid, "name": f"{_FIRST[n % len(_FIRST)]} {last}", "admission_no": f"SAMPLE/{n + 1:03d}",
            "dob": f"{2021 - CLASSES.index(class_name)}-{rnd.randint(1, 12):02d}-{rnd.randint(1, 28):02d}",
            "gender": "Female" if n % 2 == 0 else "Male", "blood_group": rnd.choice(["A+", "B+", "O+", "AB+"]), "nationality": "Indian",
            "class_name": class_name, "section": "A" if n < 24 else "B", "roll_no": str(1001 + n),
            "admission_date": (day - timedelta(days=rnd.choice([5, 12, 20, 200, 260, 300]))).isoformat(),
            "previous_school": "", "medium": "English", "father_name": f"Mr. {last}", "mother_name": f"Mrs. {last}",
            "mobile": f"+91 90000 {10000 + n}", "email": "", "address": "Sample address, Hinganghat, Dist. Wardha",
            "emergency_contact": "", "medical_condition": "", "remarks": "Sample record", "status": "On Hold" if n % 9 == 8 else "Active",
            "photo_file_id": "", **SAMPLE, "created_by": "sample", "created_at": now_iso()})
    await db.students.insert_many([s.copy() for s in students])
    payments, attendance, marks = [], [], []
    for n, s in enumerate(students):
        tuition = 9000 + CLASSES.index(s["class_name"]) * 1500
        for amount, when, mode in [(tuition, "2026-07-10", "UPI"), (4000, "2026-08-12", "Cash"), (tuition, "2026-11-12", "Bank Transfer")][: n % 4]:
            payments.append({"id": str(uuid.uuid4()), "receipt_no": f"RCP-{await next_number('receipt'):04d}", "student_id": s["id"],
                             "amount": amount, "mode": mode, "reference": "", "date": when, "note": "Sample payment",
                             "collected_by": "Sample", **SAMPLE, "created_at": f"{when}T06:00:00+00:00"})
        if s["status"] == "Active":
            for d in working_days:
                attendance.append({"date": d.isoformat(), "student_id": s["id"], "status": "A" if rnd.random() < 0.08 else "P",
                                   "class_name": s["class_name"], "section": s["section"]})
            for exam in ["Unit Test 1", "Half Yearly"]:
                for subject in ["English", "Mathematics", "Science"]:
                    top = 25 if exam == "Unit Test 1" else 100
                    marks.append({"id": str(uuid.uuid4()), "student_id": s["id"], "exam": exam, "subject": subject,
                                  "marks": round(top * rnd.uniform(0.55, 0.98)), "max_marks": top, "updated_at": now_iso()})
    for coll, docs in ((db.payments, payments), (db.attendance, attendance), (db.marks, marks)):
        if docs:
            await coll.insert_many(docs)
    await log_activity("student", "Sample students, fees, attendance and marks were added", sample=True)


async def migrate_years() -> None:
    """Idempotent: gives every older record an academic year and prepares the year-wise indexes."""
    year = await settings_year()
    for coll, old_index in ((db.marks, "student_exam_subject"), (db.fee_structures, "class_name")):
        try:
            await coll.drop_index(old_index)  # these were unique without the year
        except Exception:
            pass
    await db.fee_structures.update_many({"academic_year": {"$not": {"$regex": r"^\d{4}-\d{4}$"}}}, {"$set": {"academic_year": year}})
    for coll in (db.students, db.payments, db.attendance, db.marks, db.concessions):
        await coll.update_many({"academic_year": {"$exists": False}}, {"$set": {"academic_year": year}})
    await db.fee_structures.create_index([("class_name", 1), ("academic_year", 1)], name="class_year", unique=True)
    await db.marks.create_index([("student_id", 1), ("academic_year", 1), ("exam", 1), ("subject", 1)], name="student_year_exam_subject", unique=True)
    await db.enrollments.create_index([("student_id", 1), ("academic_year", 1)], name="student_year", unique=True)
    await db.enrollments.create_index([("academic_year", 1)], name="year")
    await db.results.create_index([("student_id", 1), ("academic_year", 1)], name="student_year", unique=True)
    await db.students.create_index([("academic_year", 1)], name="year")
    for old, new in (("Visited", "Contacted"), ("Admitted", "Converted"), ("Closed", "Rejected")):
        await db.enquiries.update_many({"stage": old}, {"$set": {"stage": new}})
    async for e in db.enquiries.find({"enquiry_no": {"$exists": False}}, {"id": 1}).sort("created_at", 1):
        await db.enquiries.update_one({"id": e["id"], "enquiry_no": {"$exists": False}}, {"$set": {"enquiry_no": f"ENQ-{await next_number('enquiry'):04d}"}})
