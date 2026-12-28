"""Teacher app + parent app + principal panel: leave and other requests, notices, teacher-parent messages,
in-app notifications, class WhatsApp groups, student face attendance. Mounted at /api/erp/app."""
import asyncio
import re
import uuid
from datetime import date, datetime
from typing import Literal, Optional

import requests
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

import erp
import face
import whatsapp
from erp import IN_ENV, current_member, now_iso, perms_of, require, today, verified_emails
from erp_staffatt import _embedding, read_face, staff_record
from storage import APP_NAME, MIME_TYPES, get_object, put_object

router = APIRouter(prefix="/api/erp/app")
LEAVE_TYPES = ["Casual Leave", "Medical Leave", "Emergency Leave", "Privilege Leave", "Permission Request"]
OTHER_TYPES = ["Early Departure", "Late Arrival", "Duty Change", "Workshop / Training", "Personal Request", "Official Request"]
ALLOWANCE = {"Casual Leave": 12, "Medical Leave": 6, "Privilege Leave": 10, "Emergency Leave": 3}  # days per academic year, editable
DAY = r"^\d{4}-\d{2}-\d{2}$"
_tasks: set = set()


def background(coro) -> None:
    task = asyncio.create_task(coro)
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


# ---------- Who is who ----------
async def children_of(member: dict) -> list[dict]:
    """Students whose record carries the signed-in person's verified email (the parent / student portal rule)."""
    emails = await verified_emails(member)
    if not emails:
        return []
    pattern = "^(" + "|".join(re.escape(e) for e in emails) + ")$"
    return await erp.db.students.find({"email": {"$regex": pattern, "$options": "i"}, "status": {"$ne": "Inactive"}}, {"_id": 0}).to_list(20)


async def parent_users(students: list[dict]) -> dict:
    """student id -> user ids of the parents / students who can sign in for that student."""
    emails = {s["email"].strip().lower(): [] for s in students if s.get("email")}
    for s in students:
        if s.get("email"):
            emails[s["email"].strip().lower()].append(s["id"])
    out: dict = {s["id"]: [] for s in students}
    if emails:
        async for u in erp.db.users.find({"verified_emails": {"$in": list(emails)}, **IN_ENV}, {"_id": 0, "user_id": 1, "verified_emails": 1}):
            for e in u["verified_emails"]:
                for sid in emails.get(e, []):
                    out[sid].append(u["user_id"])
    return out


async def users_with(*roles: str) -> list[str]:
    return [u["user_id"] async for u in erp.db.users.find({"role": {"$in": list(roles)}, **IN_ENV}, {"_id": 0, "user_id": 1})]


async def year_roster(class_name: str = "", section: str = "") -> list[dict]:
    return await erp.roster(class_name, section, status="Active", year=await erp.settings_year())


def parent_phone(student: dict) -> str:
    return student.get("father_mobile") or student.get("mobile") or student.get("mother_mobile") or ""


def date_time(iso: str) -> datetime:
    return datetime.fromisoformat(iso)


def is_staff(member: dict) -> bool:
    return member["role"] not in ("pending", "driver")


# ---------- Notifications ----------
async def notify(user_ids, kind: str, title: str, text: str, link: str = "") -> None:
    rows = [{"id": str(uuid.uuid4()), "user_id": uid, "kind": kind, "group": "messages" if kind in ("message", "notice") else "alerts",
             "title": title[:120], "text": text[:300], "link": link, "read": False, "created_at": now_iso()} for uid in dict.fromkeys(user_ids)]
    if rows:
        await erp.db.notifications.insert_many(rows)


@router.get("/notifications")
async def my_notifications(tab: Literal["all", "messages", "alerts"] = "all", member: dict = Depends(current_member)):
    query = {"user_id": member["user_id"], **({} if tab == "all" else {"group": tab})}
    items = await erp.db.notifications.find(query, {"_id": 0}).sort("created_at", -1).to_list(100)
    return {"items": items, "unread": await erp.db.notifications.count_documents({"user_id": member["user_id"], "read": False})}


@router.post("/notifications/read")
async def mark_read(notification_id: str = "", member: dict = Depends(current_member)):
    query = {"user_id": member["user_id"], "read": False, **({"id": notification_id} if notification_id else {})}
    done = await erp.db.notifications.update_many(query, {"$set": {"read": True, "read_at": now_iso()}})
    return {"marked": done.modified_count}


async def attendance_hook(changed: list, day: str) -> None:
    students = await erp.db.students.find({"id": {"$in": [sid for sid, _ in changed]}}, {"_id": 0, "id": 1, "name": 1, "email": 1}).to_list(len(changed))
    parents, names = await parent_users(students), {s["id"]: s["name"] for s in students}
    for sid, status in changed:
        await notify(parents.get(sid, []), "attendance", "Attendance Update", f"{names.get(sid, 'Your child')} is {'Present' if status == 'P' else 'Absent'} today.", "/erp?tab=attendance")


erp.hooks["attendance"] = attendance_hook


async def result_published(exam: dict) -> None:
    students = await erp.roster(exam["class_name"], status="Active", year=exam["academic_year"])
    parents = await parent_users(students)
    for s in students:
        await notify(parents.get(s["id"], []), "result", "Exam Result", f"{exam['name']} result declared for {s['name']}.", "/erp?tab=results")


# ---------- Leave and other requests ----------
async def allowance() -> dict:
    doc = await erp.db.meta.find_one({"name": "erp_settings"}, {"_id": 0, "leave_allowance": 1}) or {}
    return {**ALLOWANCE, **(doc.get("leave_allowance") or {})}


async def balance_of(user_id: str, year: str) -> list[dict]:
    used: dict = {}
    async for r in erp.db.staff_requests.find({"user_id": user_id, "academic_year": year, "status": "Approved", "category": "leave"}, {"_id": 0, "type": 1, "days": 1}):
        used[r["type"]] = used.get(r["type"], 0) + r["days"]
    return [{"type": t, "allowed": n, "used": used.get(t, 0), "left": max(0, n - used.get(t, 0))} for t, n in (await allowance()).items()]


def shown(row: dict) -> dict:
    out = {k: v for k, v in row.items() if k != "attachment"}
    out["attachment"] = {"name": row["attachment"]["name"]} if row.get("attachment") else None
    return out


def can_decide(member: dict) -> bool:
    return "request:decide" in perms_of(member)


async def request_for(request_id: str, member: dict) -> dict:
    row = await erp.db.staff_requests.find_one({"id": request_id, **IN_ENV}, {"_id": 0})
    if not row or (row["user_id"] != member["user_id"] and not can_decide(member)):  # same answer for "missing" and "not yours"
        raise HTTPException(status_code=404, detail="Request not found")
    return row


@router.get("/requests")
async def list_requests(scope: Literal["mine", "all"] = "mine", member: dict = Depends(current_member)):
    perms = perms_of(member)
    if scope == "all" and "request:decide" not in perms or scope == "mine" and "request:create" not in perms:
        raise HTTPException(status_code=403, detail="Not allowed")
    year = await erp.settings_year()
    query = {**IN_ENV, **({"user_id": member["user_id"]} if scope == "mine" else {"status": {"$ne": "Cancelled"}})}
    rows = [shown(r) for r in await erp.db.staff_requests.find(query, {"_id": 0}).sort("created_at", -1).to_list(1000)]
    stats = {s.lower(): sum(1 for r in rows if r["status"] == s) for s in ("Pending", "Approved", "Rejected")}
    return {"requests": rows, "stats": {"total": sum(stats.values()), **stats}, "leave_types": LEAVE_TYPES, "other_types": OTHER_TYPES,
            "balance": await balance_of(member["user_id"], year) if scope == "mine" else [], "allowance": await allowance()}


@router.post("/requests")
async def create_request(type: str = Form(...), from_date: str = Form(..., pattern=DAY), to_date: str = Form(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$"),
                         reason: str = Form(..., min_length=3, max_length=120), details: str = Form(default="", max_length=800),
                         file: Optional[UploadFile] = File(default=None), member: dict = Depends(require("request:create"))):
    if type not in LEAVE_TYPES + OTHER_TYPES:
        raise HTTPException(status_code=422, detail="Unknown request type")
    to_date = to_date or from_date
    try:
        days = (date.fromisoformat(to_date) - date.fromisoformat(from_date)).days + 1
    except ValueError:
        raise HTTPException(status_code=422, detail="Enter valid dates")
    if days < 1 or days > 90:
        raise HTTPException(status_code=422, detail="The last day cannot be before the first day (90 days at most)")
    request_id, attachment = str(uuid.uuid4()), None
    if file is not None and file.filename:
        ext, data = file.filename.rsplit(".", 1)[-1].lower(), await file.read()
        if ext not in MIME_TYPES or len(data) > 5 * 1024 * 1024:
            raise HTTPException(status_code=415, detail="Attach a PDF, JPG, PNG or WEBP file up to 5 MB")
        try:
            saved = await run_in_threadpool(put_object, f"{APP_NAME}/requests/{request_id}/{uuid.uuid4()}.{ext}", data, MIME_TYPES[ext])
        except (requests.RequestException, RuntimeError):
            raise HTTPException(status_code=502, detail="File storage is unavailable. Try again shortly.")
        attachment = {"path": saved["path"], "name": re.sub(r"[^\w.\- ]", "_", file.filename)[-80:], "type": MIME_TYPES[ext]}
    person = await staff_record(member)
    name = person.get("name") or member.get("name") or member.get("email", "")
    row = {"id": request_id, "request_no": f"REQ-{await erp.next_number('staff_request'):04d}", "user_id": member["user_id"], "name": name, "email": member.get("email", ""), "role": member["role"],
           "staff_id": person.get("id", ""), "employee_no": person.get("employee_no") or member.get("employee_no", ""), "designation": person.get("designation") or member.get("designation", ""),
           "category": "leave" if type in LEAVE_TYPES else "other", "type": type, "from_date": from_date, "to_date": to_date, "days": days, "reason": reason.strip(), "details": details.strip(),
           "attachment": attachment, "status": "Pending", "comments": [], "history": [{"action": "Submitted", "by": name, "at": now_iso(), "comment": ""}],
           "academic_year": await erp.settings_year(), "env": erp.ENV, "created_at": now_iso()}
    await erp.db.staff_requests.insert_one(row.copy())
    await notify(await users_with("admin", "principal"), "request", f"New {type}", f"{name}: {from_date}{'' if days == 1 else ' to ' + to_date} – {reason.strip()}", f"/erp/requests?open={request_id}")
    return shown(row)


@router.get("/requests/{request_id}")
async def get_request(request_id: str, member: dict = Depends(current_member)):
    row = await request_for(request_id, member)
    person = await erp.db.staff_members.find_one({"id": row["staff_id"], "is_deleted": {"$ne": True}}, {"_id": 0, "photo_path": 1}) if row["staff_id"] else None
    return {**shown(row), "balance": await balance_of(row["user_id"], row["academic_year"]), "has_photo": bool(person and person.get("photo_path")), "can_decide": can_decide(member) and row["status"] == "Pending"}


@router.get("/requests/{request_id}/attachment")
async def request_attachment(request_id: str, member: dict = Depends(current_member)):
    row = await request_for(request_id, member)
    if not row.get("attachment"):
        raise HTTPException(status_code=404, detail="No attachment")
    try:
        data, _ = await run_in_threadpool(get_object, row["attachment"]["path"])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="File storage is unavailable. Try again shortly.")
    return Response(content=data, media_type=row["attachment"]["type"], headers={"Content-Disposition": f'inline; filename="{row["attachment"]["name"]}"'})


class DecisionIn(BaseModel):
    action: Literal["approve", "reject"]
    comment: str = Field(default="", max_length=400)


@router.post("/requests/{request_id}/decision")
async def decide(request_id: str, body: DecisionIn, member: dict = Depends(require("request:decide"))):
    status, who = ("Approved" if body.action == "approve" else "Rejected"), member.get("name") or member.get("email", "")
    if body.action == "reject" and len(body.comment.strip()) < 3:
        raise HTTPException(status_code=422, detail="Write a short reason for rejecting")
    row = await erp.db.staff_requests.find_one_and_update(  # only a Pending request can be decided, and only once
        {"id": request_id, "status": "Pending", **IN_ENV},
        {"$set": {"status": status, "decided_by": who, "decided_at": now_iso(), "decision_comment": body.comment.strip()},
         "$push": {"history": {"action": status, "by": who, "at": now_iso(), "comment": body.comment.strip()}}}, projection={"_id": 0})
    if not row:
        raise HTTPException(status_code=409, detail="This request was already decided or does not exist")
    await notify([row["user_id"]], "request", f"{row['type']} {status}", f"Your request for {row['from_date']} was {status.lower()} by {who}." + (f" Note: {body.comment.strip()}" if body.comment.strip() else ""), "/erp/requests")
    return {"id": request_id, "status": status}


class CommentIn(BaseModel):
    text: str = Field(min_length=1, max_length=400)


@router.post("/requests/{request_id}/comments")
async def add_comment(request_id: str, body: CommentIn, member: dict = Depends(current_member)):
    row, who = await request_for(request_id, member), member.get("name") or member.get("email", "")
    await erp.db.staff_requests.update_one({"id": request_id}, {"$push": {"history": {"action": "Comment", "by": who, "at": now_iso(), "comment": body.text.strip()}}})
    others = [row["user_id"]] if member["user_id"] != row["user_id"] else await users_with("admin", "principal")
    await notify(others, "request", f"Comment on {row['type']}", f"{who}: {body.text.strip()}", f"/erp/requests?open={request_id}")
    return {"ok": True}


@router.delete("/requests/{request_id}")
async def cancel_request(request_id: str, member: dict = Depends(require("request:create"))):
    done = await erp.db.staff_requests.update_one({"id": request_id, "user_id": member["user_id"], "status": "Pending"},
                                                  {"$set": {"status": "Cancelled"}, "$push": {"history": {"action": "Cancelled", "by": member.get("name") or member.get("email", ""), "at": now_iso(), "comment": ""}}})
    if not done.modified_count:
        raise HTTPException(status_code=409, detail="Only your own pending request can be cancelled")
    return {"id": request_id, "status": "Cancelled"}


class AllowanceIn(BaseModel):
    allowance: dict[Literal["Casual Leave", "Medical Leave", "Privilege Leave", "Emergency Leave"], int]


@router.put("/leave-allowance")
async def set_allowance(body: AllowanceIn, _: dict = Depends(require("settings:write"))):
    if any(n < 0 or n > 365 for n in body.allowance.values()):
        raise HTTPException(status_code=422, detail="Days must be between 0 and 365")
    await erp.db.meta.update_one({"name": "erp_settings"}, {"$set": {"leave_allowance": {**await allowance(), **body.allowance}}}, upsert=True)
    return await allowance()


# ---------- Notices ----------
class NoticeIn(BaseModel):
    title: str = Field(min_length=3, max_length=120)
    message: str = Field(min_length=3, max_length=1500)
    audience: Literal["school", "staff", "class"]
    class_name: str = ""
    section: str = ""
    whatsapp: bool = False


async def my_classes_of(member: dict) -> set:
    """(class, section) pairs this person belongs to: a teacher's assigned classes, a parent's children's classes."""
    if is_staff(member):
        return await erp.class_scope(member) or set()
    return {(s["class_name"], s["section"]) for s in await children_of(member)}


@router.get("/notices")
async def list_notices(member: dict = Depends(current_member)):
    staff, mine = is_staff(member), await my_classes_of(member)
    if not staff and not mine:
        return {"notices": []}
    sees_all = staff and bool(perms_of(member) & {"notice:school", "student:read"})
    out = []
    for n in await erp.db.app_notices.find({"is_deleted": False, **IN_ENV}, {"_id": 0}).sort("created_at", -1).to_list(300):
        own = n["by_user_id"] == member["user_id"]
        visible = own or sees_all or (n["audience"] == "school") or (n["audience"] == "staff" and staff) or (n["audience"] == "class" and (n["class_name"], n["section"]) in mine)
        if not visible:
            continue
        row = {k: n[k] for k in ("id", "title", "message", "audience", "class_name", "section", "by_name", "by_role", "created_at")}
        row.update(read=own or member["user_id"] in n["read_by"], mine=own)
        if own or sees_all:  # delivery history for the sender and the office
            row.update(recipients=n["recipients"], read_count=len(n["read_by"]), whatsapp=await whatsapp.summary(n["id"]) if n["whatsapp"] else None)
        out.append(row)
    return {"notices": out}


async def _whatsapp_notice(notice: dict, students: list[dict]) -> None:
    for s in students:
        await whatsapp.send(parent_phone(s), notice["title"], notice["message"], "notice", notice["id"], s["id"])


@router.post("/notices")
async def send_notice(body: NoticeIn, member: dict = Depends(require("notice:send"))):
    if body.audience == "class":
        if body.class_name not in erp.CLASSES or body.section not in erp.SECTIONS:
            raise HTTPException(status_code=422, detail="Choose the class and section")
        await erp.check_scope(member, body.class_name, body.section)
    elif "notice:school" not in perms_of(member):
        raise HTTPException(status_code=403, detail="Only the principal or administrator can send a notice to the whole school")
    students = [] if body.audience == "staff" else await year_roster(*(body.class_name, body.section) if body.audience == "class" else ())
    parents = await parent_users(students)
    targets = {uid for ids in parents.values() for uid in ids}
    if body.audience != "class":
        targets |= set(await users_with("admin", "principal", "staff", "teacher"))
    targets.discard(member["user_id"])
    who = member.get("name") or member.get("email", "")
    notice = {"id": str(uuid.uuid4()), "title": body.title.strip(), "message": body.message.strip(), "audience": body.audience,
              "class_name": body.class_name if body.audience == "class" else "", "section": body.section if body.audience == "class" else "",
              "by_user_id": member["user_id"], "by_name": who, "by_role": member["role"], "recipients": len(targets), "students": len(students), "read_by": [],
              "whatsapp": body.whatsapp and bool(students), "is_deleted": False, "env": erp.ENV, "created_at": now_iso()}
    await erp.db.app_notices.insert_one(notice.copy())
    label = {"school": "School Notice", "staff": "Staff Notice", "class": f"Class Notice · {body.class_name}-{body.section}"}[body.audience]
    await notify(targets, "notice", label, f"{notice['title']}: {notice['message']}", "/erp/communication?tab=notices")
    if notice["whatsapp"]:
        background(_whatsapp_notice(notice, students))
    return {"id": notice["id"], "recipients": len(targets), "whatsapp": "queued" if notice["whatsapp"] and whatsapp.connected() else "not_connected" if notice["whatsapp"] else "off"}


@router.post("/notices/{notice_id}/read")
async def read_notice(notice_id: str, member: dict = Depends(current_member)):
    await erp.db.app_notices.update_one({"id": notice_id, "is_deleted": False}, {"$addToSet": {"read_by": member["user_id"]}})
    return {"ok": True}


@router.delete("/notices/{notice_id}")
async def delete_notice(notice_id: str, member: dict = Depends(require("notice:send"))):
    query = {"id": notice_id, "is_deleted": False, **({} if "notice:school" in perms_of(member) else {"by_user_id": member["user_id"]})}
    done = await erp.db.app_notices.update_one(query, {"$set": {"is_deleted": True}})
    if not done.modified_count:
        raise HTTPException(status_code=404, detail="Notice not found")
    return {"ok": True}


# ---------- Teacher <-> parent messages ----------
class FirstMessage(BaseModel):
    student_id: str
    text: str = Field(min_length=1, max_length=1000)
    whatsapp: bool = False


class Reply(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    whatsapp: bool = False


async def class_teacher_user(student: dict) -> Optional[dict]:
    person = await erp.db.staff_members.find_one({"class_teacher_of": f"{student['class_name']} - {student['section']}", "is_deleted": {"$ne": True}, "email": {"$nin": ["", None]}}, {"_id": 0, "name": 1, "email": 1})
    if not person:
        return None
    user = await erp.db.users.find_one({"verified_emails": person["email"].strip().lower(), "role": {"$in": ["teacher", "staff", "principal", "admin"]}, **IN_ENV}, {"_id": 0, "user_id": 1})
    return {"name": person["name"], "user_id": user["user_id"]} if user else None


async def side_of(thread: dict, member: dict) -> str:
    if thread["staff_user_id"] == member["user_id"]:
        return "staff"
    if not is_staff(member) and thread["student_id"] in {s["id"] for s in await children_of(member)}:
        return "parent"
    raise HTTPException(status_code=404, detail="Conversation not found")


async def _post(thread: dict, side: str, member: dict, text: str, on_whatsapp: bool) -> dict:
    who = thread["staff_name"] if side == "staff" else f"{thread['student_name']}'s Parent"
    message = {"id": str(uuid.uuid4()), "thread_id": thread["id"], "from": side, "sender_user_id": member["user_id"], "sender_name": who, "text": text.strip(), "at": now_iso(), "read_at": "", "whatsapp": ""}
    student = await erp.db.students.find_one({"id": thread["student_id"]}, {"_id": 0}) or {}
    if side == "staff":
        targets = (await parent_users([student])).get(thread["student_id"], []) if student else []
        if on_whatsapp:
            message["whatsapp"] = await whatsapp.send(parent_phone(student), f"Message from {who}", text, "message", message["id"], thread["student_id"])
    else:
        targets = [thread["staff_user_id"]]
    await erp.db.app_messages.insert_one(message.copy())
    await erp.db.app_threads.update_one({"id": thread["id"]}, {"$set": {"last_text": text.strip()[:120], "last_at": message["at"], "last_from": side}, "$inc": {f"unread_{'parent' if side == 'staff' else 'staff'}": 1}})
    await notify(targets, "message", who if side == "staff" else f"Parent Message · {thread['student_name']}", text.strip(), f"/erp/communication?thread={thread['id']}")
    return message


@router.get("/threads")
async def list_threads(member: dict = Depends(current_member)):
    if is_staff(member):
        query, side = {"staff_user_id": member["user_id"]}, "staff"
    else:
        query, side = {"student_id": {"$in": [s["id"] for s in await children_of(member)]}}, "parent"
    rows = await erp.db.app_threads.find({**query, **IN_ENV}, {"_id": 0}).sort("last_at", -1).to_list(300)
    return {"side": side, "threads": [{**r, "unread": r.get(f"unread_{side}", 0)} for r in rows]}


@router.post("/threads")
async def start_thread(body: FirstMessage, member: dict = Depends(current_member)):
    student = await erp.db.students.find_one({"id": body.student_id, "status": {"$ne": "Inactive"}}, {"_id": 0})
    if is_staff(member):
        if "message:send" not in perms_of(member) or not student:
            raise HTTPException(status_code=403 if student else 404, detail="Not allowed" if student else "Student not found")
        await erp.check_scope(member, student["class_name"], student["section"])
        staff_id, staff_name, side = member["user_id"], member.get("name") or member.get("email", ""), "staff"
    else:
        if not student or student["id"] not in {s["id"] for s in await children_of(member)}:
            raise HTTPException(status_code=404, detail="Student not found")
        teacher = await class_teacher_user(student)
        if not teacher:
            raise HTTPException(status_code=409, detail="This class has no class teacher login yet. Please contact the school office.")
        staff_id, staff_name, side = teacher["user_id"], teacher["name"], "parent"
    thread = await erp.db.app_threads.find_one({"student_id": student["id"], "staff_user_id": staff_id, **IN_ENV}, {"_id": 0})
    if not thread:
        thread = {"id": str(uuid.uuid4()), "student_id": student["id"], "student_name": student["name"], "class_name": student["class_name"], "section": student["section"],
                  "staff_user_id": staff_id, "staff_name": staff_name, "last_text": "", "last_at": now_iso(), "last_from": side, "unread_staff": 0, "unread_parent": 0, "env": erp.ENV, "created_at": now_iso()}
        await erp.db.app_threads.insert_one(thread.copy())
    message = await _post(thread, side, member, body.text, body.whatsapp and side == "staff")
    return {"thread_id": thread["id"], "message": message}


@router.get("/threads/{thread_id}")
async def open_thread(thread_id: str, member: dict = Depends(current_member)):
    thread = await erp.db.app_threads.find_one({"id": thread_id, **IN_ENV}, {"_id": 0})
    if not thread:
        raise HTTPException(status_code=404, detail="Conversation not found")
    side = await side_of(thread, member)
    other = "parent" if side == "staff" else "staff"
    await erp.db.app_messages.update_many({"thread_id": thread_id, "from": other, "read_at": ""}, {"$set": {"read_at": now_iso()}})  # read receipts
    await erp.db.app_threads.update_one({"id": thread_id}, {"$set": {f"unread_{side}": 0}})
    messages = await erp.db.app_messages.find({"thread_id": thread_id}, {"_id": 0, "sender_user_id": 0}).sort("at", 1).to_list(500)
    return {"thread": thread, "side": side, "messages": messages}


@router.post("/threads/{thread_id}/messages")
async def reply(thread_id: str, body: Reply, member: dict = Depends(current_member)):
    thread = await erp.db.app_threads.find_one({"id": thread_id, **IN_ENV}, {"_id": 0})
    if not thread:
        raise HTTPException(status_code=404, detail="Conversation not found")
    side = await side_of(thread, member)
    if side == "staff" and "message:send" not in perms_of(member):
        raise HTTPException(status_code=403, detail="Not allowed")
    return await _post(thread, side, member, body.text, body.whatsapp and side == "staff")


@router.get("/contacts")
async def contacts(class_name: str, section: str, member: dict = Depends(require("message:send"))):
    """Students of one class with the parent's number for a one-tap WhatsApp chat."""
    await erp.check_scope(member, class_name, section)
    students = await year_roster(class_name, section)
    parents = await parent_users(students)
    return {"students": [{"id": s["id"], "name": s["name"], "roll_no": s.get("roll_no", ""), "parent_name": s.get("father_name") or s.get("mother_name") or "",
                          "phone": whatsapp.india_number(parent_phone(s)), "has_login": bool(parents.get(s["id"]))} for s in students]}


# ---------- Class WhatsApp groups ----------
class GroupIn(BaseModel):
    class_name: str
    section: str
    url: str = Field(default="", max_length=200, pattern=r"^(https://chat\.whatsapp\.com/[A-Za-z0-9]+(\?[\w=&%-]*)?)?$")


@router.get("/groups")
async def groups(member: dict = Depends(current_member)):
    rows = {(g["class_name"], g["section"]): g["url"] async for g in erp.db.class_groups.find({"url": {"$ne": ""}}, {"_id": 0})}
    if is_staff(member):
        scope = await erp.class_scope(member)
        pairs = sorted(scope, key=lambda p: (erp.CLASSES.index(p[0]), p[1])) if scope is not None else sorted(rows, key=lambda p: (erp.CLASSES.index(p[0]), p[1]))
    else:
        pairs = sorted(await my_classes_of(member))
    return {"groups": [{"class_name": c, "section": s, "url": rows.get((c, s), "")} for c, s in pairs],
            "whatsapp_connected": whatsapp.connected(), "whatsapp": await whatsapp.template() if "settings:write" in perms_of(member) else None}


@router.put("/groups")
async def set_group(body: GroupIn, member: dict = Depends(require("notice:send"))):
    if body.class_name not in erp.CLASSES or body.section not in erp.SECTIONS:
        raise HTTPException(status_code=422, detail="Choose the class and section")
    await erp.check_scope(member, body.class_name, body.section)
    await erp.db.class_groups.update_one({"class_name": body.class_name, "section": body.section}, {"$set": {"url": body.url, "updated_by": member["user_id"], "updated_at": now_iso()}}, upsert=True)
    return {"class_name": body.class_name, "section": body.section, "url": body.url}


class TemplateIn(BaseModel):
    template: str = Field(pattern=r"^[a-z0-9_]{1,80}$")
    language: str = Field(pattern=r"^[a-z]{2}(_[A-Z]{2})?$")
    scan_alerts: bool = True
    checkin_template: str = Field(default="student_check_in", pattern=r"^[a-z0-9_]{1,80}$")
    checkout_template: str = Field(default="student_check_out", pattern=r"^[a-z0-9_]{1,80}$")


@router.put("/whatsapp-template")
async def set_template(body: TemplateIn, _: dict = Depends(require("settings:write"))):
    await erp.db.meta.update_one({"name": "erp_settings"}, {"$set": {"whatsapp": body.model_dump()}}, upsert=True)
    return await whatsapp.template()


# ---------- Student face attendance ----------
# A teacher first registers each student's face (once). A scan is then matched with the registered faces of the class:
# the first scan of the day is the check-in (and marks the student present), a later scan is the check-out.
CHECKOUT_GAP_MIN = 30  # a second scan sooner than this is taken as the same check-in, not as a check-out
CARD = ("id", "name", "roll_no", "class_name", "section", "admission_no", "father_name", "mobile", "photo_file_id")


def _may_scan(member: dict) -> None:
    if not perms_of(member) & {"attendance:write", "student:read"}:
        raise HTTPException(status_code=403, detail="Not allowed")


async def _scan_student(member: dict, student_id: str) -> dict:
    student = await erp.db.students.find_one({"id": student_id, "is_deleted": {"$ne": True}}, {"_id": 0})
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    await erp.check_scope(member, student["class_name"], student["section"])
    return student


@router.get("/student-faces")
async def student_faces(class_name: str = "", section: str = "", member: dict = Depends(current_member)):
    """The students of a class with the date their face was registered. Without a class: only the registered students (office users)."""
    _may_scan(member)
    if class_name:
        await erp.check_scope(member, class_name, section)
    elif await erp.class_scope(member) is not None:
        raise HTTPException(status_code=422, detail="Choose a class")
    students = await year_roster(class_name, section)
    faces = {f["student_id"]: f async for f in erp.db.student_face_reg.find({"student_id": {"$in": [s["id"] for s in students]}, "is_deleted": False}, {"_id": 0, "embedding": 0, "path": 0})}
    rows = [{**{k: s.get(k, "") for k in CARD}, "face_registered_at": faces[s["id"]]["registered_at"] if s["id"] in faces else None, "face_registered_by": faces.get(s["id"], {}).get("by_name", "")}
            for s in students if class_name or s["id"] in faces]
    return {"students": rows, "registered": sum(1 for r in rows if r["face_registered_at"]), "total": len(students)}


@router.get("/student-faces/{student_id}")
async def student_face(student_id: str, member: dict = Depends(current_member)):
    _may_scan(member)
    await _scan_student(member, student_id)
    row = await erp.db.student_face_reg.find_one({"student_id": student_id, "is_deleted": False}, {"_id": 0, "registered_at": 1, "by_name": 1})
    return {"registered_at": row["registered_at"] if row else None, "by_name": (row or {}).get("by_name", "")}


@router.post("/student-faces/{student_id}")
async def register_student_face(student_id: str, file: UploadFile = File(...), member: dict = Depends(require("attendance:write"))):
    student = await _scan_student(member, student_id)
    if await erp.db.student_face_reg.find_one({"student_id": student_id, "is_deleted": False}):
        raise HTTPException(status_code=409, detail=f"The face of {student['name']} is already registered. Ask the office to reset it if it needs to change.")
    data, vector = await read_face(file)
    try:
        saved = await run_in_threadpool(put_object, f"{APP_NAME}/student-faces/{student_id}/{uuid.uuid4()}.jpg", data, "image/jpeg")
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="Photo storage is unavailable. Try again shortly.")
    await erp.db.student_face_reg.insert_one({"id": str(uuid.uuid4()), "student_id": student_id, "embedding": vector, "path": saved["path"], "is_deleted": False,
                                              "registered_at": now_iso(), "registered_by": member["user_id"], "by_name": member.get("name") or member.get("email", "")})
    return {"registered": True, "student": {k: student.get(k, "") for k in CARD}}


@router.get("/student-faces/{student_id}/photo")
async def student_face_photo(student_id: str, member: dict = Depends(current_member)):
    _may_scan(member)
    await _scan_student(member, student_id)
    row = await erp.db.student_face_reg.find_one({"student_id": student_id, "is_deleted": False}, {"_id": 0, "path": 1})
    if not row:
        raise HTTPException(status_code=404, detail="No registered face")
    try:
        data, _type = await run_in_threadpool(get_object, row["path"])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="Photo storage is unavailable. Try again shortly.")
    return Response(content=data, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=600"})


@router.delete("/student-faces/{student_id}")
async def reset_student_face(student_id: str, member: dict = Depends(require("student:write"))):
    done = await erp.db.student_face_reg.update_many({"student_id": student_id, "is_deleted": False}, {"$set": {"is_deleted": True, "reset_by": member["user_id"], "reset_at": now_iso()}})
    if not done.modified_count:
        raise HTTPException(status_code=404, detail="No registered face for this student")
    return {"reset": True}


@router.post("/face-attendance")
async def face_attendance(class_name: str = Form(...), section: str = Form(...), file: UploadFile = File(...), member: dict = Depends(require("attendance:write"))):
    await erp.check_scope(member, class_name, section)
    students = {s["id"]: s for s in await year_roster(class_name, section)}
    faces = [f async for f in erp.db.student_face_reg.find({"student_id": {"$in": list(students)}, "is_deleted": False}, {"_id": 0, "student_id": 1, "embedding": 1})]
    if not faces:
        raise HTTPException(status_code=409, detail="No student of this class has a registered face yet. Register the students' faces first.")
    _data, vector = await read_face(file)
    best, score = max(((f, face.similarity(vector, f["embedding"])) for f in faces), key=lambda x: x[1])
    if score < face.MATCH_THRESHOLD:
        raise HTTPException(status_code=404, detail="This face does not match any registered student of this class. Try again in good light, or register the student's face first.")
    student, day, now = students[best["student_id"]], today(), now_iso()
    before = await erp.db.attendance.find_one({"date": day, "student_id": student["id"]}, {"_id": 0}) or {}
    stamp = {"time": now, "by": member["user_id"], "by_name": member.get("name") or member.get("email", "")}
    base = {"status": "P", "class_name": class_name, "section": section, "academic_year": await erp.settings_year(), "marked_by_face": True, "marked_at": now}
    if not before.get("check_in"):
        kind = "in"
        await erp.db.attendance.update_one({"date": day, "student_id": student["id"]}, {"$set": {**base, "check_in": stamp}}, upsert=True)
        if before.get("status") != "P":
            await attendance_hook([(student["id"], "P")], day)
        background(scan_alert(student, "in", now, day))
    elif before.get("check_out"):
        kind = "complete"
    elif (date_time(now) - date_time(before["check_in"]["time"])).total_seconds() < CHECKOUT_GAP_MIN * 60:
        kind = "already_in"
    else:
        kind = "out"
        await erp.db.attendance.update_one({"date": day, "student_id": student["id"], "check_out": {"$exists": False}}, {"$set": {"check_out": stamp}})
        background(scan_alert(student, "out", now, day))
    after = await erp.db.attendance.find_one({"date": day, "student_id": student["id"]}, {"_id": 0, "check_in": 1, "check_out": 1})
    present = await erp.db.attendance.count_documents({"date": day, "status": "P", "student_id": {"$in": list(students)}})
    return {"student": {k: student.get(k, "") for k in CARD}, "kind": kind, "check_in": (after.get("check_in") or {}).get("time"), "check_out": (after.get("check_out") or {}).get("time"),
            "checkout_gap_min": CHECKOUT_GAP_MIN, "whatsapp": "off" if kind not in ("in", "out") or not (await whatsapp.template())["scan_alerts"] else "queued" if whatsapp.connected() else "not_connected", "present": present, "total": len(students), "registered": len(faces)}


async def scan_alert(student: dict, kind: str, at: str, day: str) -> None:
    """WhatsApp to the parent when a face scan checks the student in or out. Template variables: {{1}} name, {{2}} date, {{3}} time, {{4}} class."""
    if not (await whatsapp.template())["scan_alerts"]:
        return
    local = date_time(at).astimezone(erp.IST)
    params = [student["name"], f"{local.day} {local.strftime('%B %Y')}", local.strftime("%I:%M %p"), f"{student['class_name']} - {student['section']}"]
    await whatsapp.send(parent_phone(student), "", "", "scan", f"{student['id']}:{day}:{kind}", student["id"], template_key="checkin_template" if kind == "in" else "checkout_template", params=params)


# ---------- Fee collection by a teacher (phone app) ----------
COLLECT_MODES = ["Cash", "UPI", "Cheque"]


@router.get("/fee-students")
async def fee_students(q: str = Query(default="", max_length=60), class_name: str = "", member: dict = Depends(require("fee:collect"))):
    """Students of the whole school with their dues, for collecting a payment. Needs a search or a class so the list stays short."""
    mine = await erp.db.payments.find({"collected_by_id": member["user_id"], "date": today()}, {"_id": 0}).sort("created_at", -1).to_list(200)
    names = {s["id"]: s["name"] async for s in erp.db.students.find({"id": {"$in": [p["student_id"] for p in mine]}}, {"_id": 0, "id": 1, "name": 1})}
    today_rows = [{**{k: p[k] for k in ("id", "receipt_no", "amount", "mode")}, "student_name": names.get(p["student_id"], "")} for p in mine]
    out = {"modes": COLLECT_MODES, "today": today_rows, "today_total": sum(p["amount"] for p in mine), "students": []}
    q = q.strip().lower()
    if len(q) < 2 and not class_name:
        return out
    structures, paid, conc = await erp.fee_context()
    for s in await year_roster(class_name):
        if q and q not in s["name"].lower() and q not in str(s.get("admission_no", "")).lower() and q != str(s.get("roll_no", "")).lower() and q not in str(s.get("mobile", "")):
            continue
        f = erp.fee_summary(structures.get(s["class_name"], []), paid.get(s["id"], 0), conc.get(s["id"], 0))
        out["students"].append({**{k: s.get(k, "") for k in CARD}, "total": f["total"], "paid": f["paid"], "outstanding": f["outstanding"], "overdue": f["overdue"]})
    out["students"] = out["students"][:100]
    return out


class CollectIn(BaseModel):
    student_id: str
    amount: float = Field(gt=0, le=10_000_000)
    mode: Literal["Cash", "UPI", "Cheque"]
    reference: str = Field(default="", max_length=80)
    note: str = Field(default="", max_length=200)


@router.post("/fee-collect")
async def fee_collect(body: CollectIn, member: dict = Depends(require("fee:collect"))):
    """Saves the payment at once (same receipt series as the office) and returns the receipt."""
    if body.mode != "Cash" and len(body.reference.strip()) < 3:
        raise HTTPException(status_code=422, detail=f"Type the {'cheque number' if body.mode == 'Cheque' else 'UPI reference number'}")
    payment = await erp.record_payment(erp.PaymentIn(student_id=body.student_id, amount=body.amount, mode=body.mode, reference=body.reference.strip(), note=body.note.strip()), member)
    return await erp.read_receipt(payment["id"], member)


@router.get("/fee-receipt/{payment_id}")
async def fee_receipt(payment_id: str, member: dict = Depends(require("fee:collect"))):
    if not await erp.db.payments.find_one({"id": payment_id, "collected_by_id": member["user_id"]}):
        raise HTTPException(status_code=404, detail="Receipt not found")
    return await erp.read_receipt(payment_id, member)


# ---------- Home screens ----------
@router.get("/home")
async def staff_home(member: dict = Depends(current_member)):
    if not is_staff(member):
        raise HTTPException(status_code=403, detail="Not allowed")
    person, scope, day = await staff_record(member), await erp.class_scope(member), today()
    pairs = sorted(scope) if scope is not None else []
    students = [s for c, sec in pairs for s in await year_roster(c, sec)]
    marks = {r["student_id"]: r["status"] async for r in erp.db.attendance.find({"date": day, "student_id": {"$in": [s["id"] for s in students]}}, {"_id": 0, "student_id": 1, "status": 1})}
    present = sum(1 for v in marks.values() if v == "P")
    mine = await erp.db.staff_attendance.find_one({"user_id": member["user_id"], "date": day}, {"_id": 0, "in.time": 1, "out.time": 1})
    full = await erp.db.staff_members.find_one({"id": person["id"]}, {"_id": 0, "photo_path": 1}) if person else None
    return {"name": person.get("name") or member.get("name") or member.get("email", ""), "designation": person.get("designation") or member["role"].title(), "staff_id": person.get("id", ""), "employee_no": person.get("employee_no", ""),
            "has_photo": bool(full and full.get("photo_path")), "date": day, "classes": len(pairs), "students": len(students), "marked": len(marks), "present": present,
            "percent": round(present * 100 / len(marks)) if marks else None, "self": {"in": (mine or {}).get("in", {}).get("time", ""), "out": ((mine or {}).get("out") or {}).get("time", "")} if mine else None,
            "pending_requests": await erp.db.staff_requests.count_documents({"user_id": member["user_id"], "status": "Pending"}),
            "to_decide": await erp.db.staff_requests.count_documents({"status": "Pending", **IN_ENV}) if can_decide(member) else 0,
            "unread": await erp.db.notifications.count_documents({"user_id": member["user_id"], "read": False})}


@router.get("/my-photo")
async def my_photo(member: dict = Depends(current_member)):
    """The signed-in teacher's own photo from their Teachers & Staff record."""
    person = await staff_record(member)
    full = await erp.db.staff_members.find_one({"id": person.get("id", "")}, {"_id": 0, "photo_path": 1}) if person else None
    if not full or not full.get("photo_path"):
        raise HTTPException(status_code=404, detail="No photo")
    try:
        data, content_type = await run_in_threadpool(get_object, full["photo_path"])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="Photo storage is unavailable. Try again shortly.")
    return Response(content=data, media_type=content_type, headers={"Cache-Control": "private, max-age=600"})


@router.get("/parent")
async def parent_extras(member: dict = Depends(current_member)):
    """What the parent app shows on top of /portal: attendance history, class timetable, class teacher and WhatsApp group."""
    out = []
    for s in await children_of(member):
        history = await erp.db.attendance.find({"student_id": s["id"]}, {"_id": 0, "date": 1, "status": 1}).sort("date", -1).to_list(60)
        month = [r for r in history if r["date"][:7] == today()[:7]]
        periods = await erp.db.registers.find({"module": "timetable", "is_deleted": False, "class_name": s["class_name"], "section": s["section"]},
                                              {"_id": 0, "day": 1, "period": 1, "start_time": 1, "end_time": 1, "subject": 1, "teacher": 1}).sort("period", 1).to_list(200)
        group = await erp.db.class_groups.find_one({"class_name": s["class_name"], "section": s["section"]}, {"_id": 0, "url": 1})
        teacher = await class_teacher_user(s)
        out.append({"student_id": s["id"], "photo_file_id": s.get("photo_file_id", ""), "history": history, "timetable": periods, "group_url": (group or {}).get("url", ""),
                    "class_teacher": teacher["name"] if teacher else "", "month": {"present": sum(1 for r in month if r["status"] == "P"), "absent": sum(1 for r in month if r["status"] != "P"),
                                                                                  "percent": round(sum(1 for r in month if r["status"] == "P") * 100 / len(month)) if month else None}})
    settings = await erp.db.meta.find_one({"name": "erp_settings"}, {"_id": 0, "upi_id": 1, "upi_name": 1}) or {}
    return {"children": out, "pay": {"upi_id": settings.get("upi_id", ""), "upi_name": settings.get("upi_name", "")}, "unread": await erp.db.notifications.count_documents({"user_id": member["user_id"], "read": False})}


@router.get("/student-photo/{student_id}")
async def child_photo(student_id: str, member: dict = Depends(current_member)):
    """A parent may see their own child's photo; a teacher the photos of their classes."""
    student = await erp.db.students.find_one({"id": student_id}, {"_id": 0, "id": 1, "class_name": 1, "section": 1, "photo_file_id": 1})
    if not student or not student.get("photo_file_id"):
        raise HTTPException(status_code=404, detail="No photo")
    if is_staff(member):
        if not perms_of(member) & {"attendance:read", "student:read"}:
            raise HTTPException(status_code=404, detail="No photo")
        await erp.check_scope(member, student["class_name"], student["section"])
    elif student_id not in {s["id"] for s in await children_of(member)}:
        raise HTTPException(status_code=404, detail="No photo")
    record = await erp.db.files.find_one({"id": student["photo_file_id"], "is_deleted": False})
    if not record:
        raise HTTPException(status_code=404, detail="No photo")
    try:
        data, content_type = await run_in_threadpool(get_object, record["storage_path"])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="Photo storage is unavailable. Try again shortly.")
    return Response(content=data, media_type=record.get("content_type") or content_type, headers={"Cache-Control": "private, max-age=600"})


# ---------- Student / parent homework ----------
class HomeworkResponseIn(BaseModel):
    assignment_id: str = Field(min_length=1, max_length=80)
    student_id: str = Field(min_length=1, max_length=80)
    response: str = Field(min_length=1, max_length=10000)


@router.get("/homework")
async def parent_homework(member: dict = Depends(current_member)):
    year = await erp.active_year()
    linked = await children_of(member)
    if not linked:
        return {"children": []}
    linked_by_id = {student["id"]: student for student in linked}
    roster = await erp.roster(year=year)
    children = [student for student in roster if student.get("id") in linked_by_id]
    assignments = await erp.db.homework_assignments.find(
        {"env": erp.ENV, "academic_year": year, "status": "Published"}, {"_id": 0}
    ).sort("due_at", 1).to_list(500)
    matching = {}
    assignment_ids = []
    for student in children:
        rows = [a for a in assignments if a.get("class_name") == student.get("class_name")
                and (not a.get("section") or a.get("section") == student.get("section"))]
        matching[student["id"]] = rows
        assignment_ids.extend(a["id"] for a in rows)
    submissions = {}
    if assignment_ids:
        async for row in erp.db.homework_submissions.find(
            {"student_id": {"$in": list(linked_by_id)}, "assignment_id": {"$in": list(set(assignment_ids))},
             "env": erp.ENV, "academic_year": year}, {"_id": 0}
        ):
            submissions[(row["student_id"], row["assignment_id"])] = row
    result = []
    for student in children:
        items = [{**assignment, "submission": submissions.get((student["id"], assignment["id"]))}
                 for assignment in matching[student["id"]]]
        result.append({"student_id": student["id"], "student_name": student["name"], "assignments": items})
    return {"children": result}


@router.post("/homework/submit")
async def submit_homework(body: HomeworkResponseIn, member: dict = Depends(current_member)):
    year = await erp.active_year()
    linked = await children_of(member)
    student = next((row for row in linked if row.get("id") == body.student_id), None)
    if not student:
        raise HTTPException(status_code=403, detail="This student is not linked to the signed-in parent or student account.")
    enrolled = await erp.student_in_year(student, year)
    if not enrolled:
        raise HTTPException(status_code=404, detail="This student is not enrolled for the selected academic year.")
    assignment = await erp.db.homework_assignments.find_one(
        {"id": body.assignment_id, "env": erp.ENV, "academic_year": year, "status": "Published",
         "class_name": enrolled.get("class_name"), "$or": [{"section": ""}, {"section": enrolled.get("section")}]},
        {"_id": 0}
    )
    if not assignment:
        raise HTTPException(status_code=404, detail="This published work is not assigned to this student.")
    now = now_iso()
    previous = await erp.db.homework_submissions.find_one(
        {"assignment_id": body.assignment_id, "student_id": body.student_id, "env": erp.ENV, "academic_year": year},
        {"_id": 0}
    )
    row = {"assignment_id": body.assignment_id, "student_id": body.student_id, "student_name": enrolled.get("name", ""),
           "response": body.response.strip(), "submitted_at": now, "status": "Submitted",
           "env": erp.ENV, "academic_year": year, "created_at": (previous or {}).get("created_at", now)}
    await erp.db.homework_submissions.update_one(
        {"assignment_id": body.assignment_id, "student_id": body.student_id, "env": erp.ENV, "academic_year": year},
        {"$set": row}, upsert=True
    )
    return {"ok": True, "submission": {k: v for k, v in row.items() if k not in ("env", "academic_year")}}
