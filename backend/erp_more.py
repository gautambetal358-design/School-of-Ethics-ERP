"""ERP add-ons: teachers & staff, admissions pipeline, fee reminder emails (+ the daily cron)."""
import asyncio
import hmac
import logging
import os
import re
import uuid
from datetime import datetime, timedelta
from html import escape
from typing import Literal

import requests
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile
from starlette.concurrency import run_in_threadpool
from storage import APP_NAME, get_object, put_object
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError

import erp
import erp_users
from email_service import send_email
from erp import CLASSES, IST, SECTIONS, fee_context, fee_summary, log_activity, next_number, now_iso, require

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/erp", dependencies=[Depends(erp.use_year)])
cron_router = APIRouter(prefix="/api/cron")
STAGES = ["New", "Contacted", "Under Review", "Converted", "Rejected"]
PRIORITIES = ["High", "Normal", "Low"]
SOURCES = ["Website", "App", "Survey", "School Level"]
REMINDER_DAYS = 3


# ---------- Teachers & staff ----------
class Assignment(BaseModel):
    class_name: str
    section: str
    subject: str = Field(min_length=2, max_length=60)


class StaffIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    employee_no: str = Field(default="", max_length=30)
    category: Literal["Teaching", "Non-Teaching"] = "Teaching"
    designation: str = Field(default="", max_length=80)
    mobile: str = Field(min_length=5, max_length=30)
    email: str = Field(default="", max_length=160)
    qualification: str = Field(default="", max_length=160)
    joining_date: str = Field(default="", max_length=10)
    subjects: list[str] = Field(default=[], max_length=20)
    assignments: list[Assignment] = Field(default=[], max_length=40)
    class_teacher_of: str = Field(default="", max_length=30)
    status: Literal["Active", "On Leave", "Inactive", "Draft"] = "Active"
    address: str = Field(default="", max_length=400)
    department: str = Field(default="", max_length=80)
    gender: Literal["", "Male", "Female", "Other"] = ""
    dob: str = Field(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    blood_group: str = Field(default="", max_length=5)
    marital_status: str = Field(default="", max_length=20)
    experience_years: float = Field(default=0, ge=0, le=60)
    specialization: str = Field(default="", max_length=120)
    salary: float = Field(default=0, ge=0, le=10000000)
    joining_type: str = Field(default="Regular", max_length=30)
    notes: str = Field(default="", max_length=600)
    aadhaar_no: str = Field(default="", max_length=20)
    pan_no: str = Field(default="", max_length=15)


PRIVATE = ("salary", "aadhaar_no", "pan_no")  # shown to administrators only


def _staff_data(body: StaffIn) -> dict:
    if any(a.class_name not in CLASSES or a.section not in SECTIONS for a in body.assignments):
        raise HTTPException(status_code=422, detail="Unknown class or section in class assignments")
    data = body.model_dump()
    data["subjects"] = [s.strip() for s in data["subjects"] if s.strip()]
    data["aadhaar_no"], data["pan_no"] = re.sub(r"[\s-]", "", data["aadhaar_no"]), re.sub(r"\s", "", data["pan_no"]).upper()
    if data["aadhaar_no"] and not re.fullmatch(r"\d{12}", data["aadhaar_no"]):
        raise HTTPException(status_code=422, detail="The Aadhaar number must have 12 digits")
    if data["pan_no"] and not re.fullmatch(r"[A-Z]{5}\d{4}[A-Z]", data["pan_no"]):
        raise HTTPException(status_code=422, detail="The PAN number looks wrong. It is 10 characters, like ABCDE1234F")
    return data


@router.get("/staff")
async def list_staff(_: dict = Depends(require("staffmember:read"))):
    people = await erp.db.staff_members.find({"is_deleted": {"$ne": True}}, {"_id": 0}).sort("name", 1).to_list(2000)
    see_salary = "staffmember:write" in erp.perms_of(_)  # salary is for administrators only
    people = [{"department": "", "gender": "", "dob": "", "blood_group": "", "marital_status": "", "experience_years": 0, "specialization": "", "joining_type": "Regular", "notes": "", **({"aadhaar_no": "", "pan_no": ""} if see_salary else {}),
               **{k: v for k, v in p.items() if k != "photo_path" and (k not in PRIVATE or see_salary)}, "has_photo": bool(p.get("photo_path"))} for p in people]
    return {"staff": people, "stats": {
        "active": sum(1 for p in people if p["status"] == "Active"), "departments": len({p["department"].strip().lower() for p in people if p["department"].strip()}),
        "total": len(people), "teaching": sum(1 for p in people if p["category"] == "Teaching"),
        "non_teaching": sum(1 for p in people if p["category"] != "Teaching"),
        "on_leave": sum(1 for p in people if p["status"] == "On Leave")}}


@router.post("/staff")
async def create_staff(body: StaffIn, _: dict = Depends(require("staffmember:write"))):
    data = _staff_data(body)
    data["employee_no"] = data["employee_no"] or f"EMP-{await next_number('employee'):04d}"
    person = {"id": str(uuid.uuid4()), **data, "is_deleted": False, "created_at": now_iso()}
    await erp.db.staff_members.insert_one(person.copy())
    await log_activity("student", f"Staff member added: {person['name']} ({person['designation'] or person['category']})")
    return person


@router.put("/staff/{staff_id}")
async def update_staff(staff_id: str, body: StaffIn, _: dict = Depends(require("staffmember:write"))):
    data = _staff_data(body)
    current = await erp.db.staff_members.find_one({"id": staff_id, "is_deleted": {"$ne": True}}, {"_id": 0})
    if not current:
        raise HTTPException(status_code=404, detail="Staff member not found")
    data["employee_no"] = data["employee_no"] or current["employee_no"]
    await erp.db.staff_members.update_one({"id": staff_id}, {"$set": data})
    await erp.db.users.update_one({"staff_id": staff_id}, {"$set": {"name": data["name"], "department": data["department"], "designation": data["designation"], "employee_no": data["employee_no"]}})
    return {**current, **data}


@router.post("/staff/{staff_id}/photo")
async def staff_photo_upload(staff_id: str, file: UploadFile = File(...), _: dict = Depends(require("staffmember:write"))):
    if not await erp.db.staff_members.find_one({"id": staff_id, "is_deleted": {"$ne": True}}):
        raise HTTPException(status_code=404, detail="Staff member not found")
    data = await file.read()
    kinds = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
    if file.content_type not in kinds or len(data) > 2 * 1024 * 1024:
        raise HTTPException(status_code=415, detail="Use a JPG, PNG or WEBP photo up to 2 MB")
    try:
        saved = await run_in_threadpool(put_object, f"{APP_NAME}/staff-photos/{staff_id}/{uuid.uuid4()}.{kinds[file.content_type]}", data, file.content_type)
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="Photo storage is unavailable. Try again shortly.")
    await erp.db.staff_members.update_one({"id": staff_id}, {"$set": {"photo_path": saved["path"], "photo_version": now_iso()}})
    return {"has_photo": True}


@router.get("/staff/{staff_id}/photo")
async def staff_photo(staff_id: str, _: dict = Depends(require("staffmember:read"))):
    person = await erp.db.staff_members.find_one({"id": staff_id, "is_deleted": {"$ne": True}}, {"_id": 0, "photo_path": 1})
    if not person or not person.get("photo_path"):
        raise HTTPException(status_code=404, detail="No photo")
    try:
        data, content_type = await run_in_threadpool(get_object, person["photo_path"])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="Photo storage is unavailable. Try again shortly.")
    return Response(content=data, media_type=content_type, headers={"Cache-Control": "private, max-age=600"})


# ---------- Staff documents (Aadhaar, qualification, experience, joining letter): administrators only ----------
STAFF_DOCS = {"aadhaar": "Aadhaar Card", "qualification": "Qualification Documents", "experience": "Experience Certificate", "joining_letter": "Signed Joining Letter", "other": "Other Documents"}


@router.get("/staff/{staff_id}/documents")
async def staff_documents(staff_id: str, _: dict = Depends(require("staffmember:write"))):
    files = await erp.db.staff_files.find({"staff_id": staff_id, "is_deleted": False}, {"_id": 0, "storage_path": 0}).sort("created_at", -1).to_list(200)
    return {"files": files, "kinds": STAFF_DOCS}


@router.post("/staff/{staff_id}/documents")
async def staff_document_upload(staff_id: str, kind: str = Form(...), file: UploadFile = File(...), member: dict = Depends(require("staffmember:write"))):
    if not await erp.db.staff_members.find_one({"id": staff_id, "is_deleted": {"$ne": True}}):
        raise HTTPException(status_code=404, detail="Staff member not found")
    if kind not in STAFF_DOCS:
        raise HTTPException(status_code=422, detail="Unknown document type")
    data = await file.read()
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    if ext not in erp.MIME_TYPES:
        raise HTTPException(status_code=415, detail="Use a PDF or a JPG, PNG or WEBP image")
    if len(data) > erp.MAX_BYTES:
        raise HTTPException(status_code=413, detail="File is too large (8 MB maximum)")
    try:
        saved = await run_in_threadpool(put_object, f"{APP_NAME}/staff-documents/{staff_id}/{uuid.uuid4()}.{ext}", data, erp.MIME_TYPES[ext])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="File storage is unavailable. Try again shortly.")
    record = {"id": str(uuid.uuid4()), "staff_id": staff_id, "kind": kind, "storage_path": saved["path"], "original_filename": file.filename, "content_type": erp.MIME_TYPES[ext],
              "size": len(data), "is_deleted": False, "uploaded_by": member["user_id"], "created_at": now_iso()}
    await erp.db.staff_files.insert_one(record.copy())
    record.pop("storage_path")
    return record


@router.get("/staff-documents/{file_id}")
async def staff_document(file_id: str, _: dict = Depends(require("staffmember:write"))):
    record = await erp.db.staff_files.find_one({"id": file_id, "is_deleted": False})
    if not record:
        raise HTTPException(status_code=404, detail="File not found")
    try:
        data, _type = await run_in_threadpool(get_object, record["storage_path"])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="File storage is unavailable. Try again shortly.")
    return Response(content=data, media_type=record["content_type"], headers={"Content-Disposition": f'inline; filename="{file_id}"'})


@router.delete("/staff-documents/{file_id}")
async def staff_document_delete(file_id: str, _: dict = Depends(require("staffmember:write"))):
    done = await erp.db.staff_files.update_one({"id": file_id, "is_deleted": False}, {"$set": {"is_deleted": True, "deleted_at": now_iso(), "deleted_by": _["user_id"]}})
    if not done.matched_count:
        raise HTTPException(status_code=404, detail="File not found")
    return {"deleted": True}


@router.delete("/staff/{staff_id}")
async def delete_staff(staff_id: str, _: dict = Depends(require("staffmember:delete"))):
    person = await erp.db.staff_members.find_one({"id": staff_id, "is_deleted": {"$ne": True}}, {"_id": 0})
    if not person:
        raise HTTPException(status_code=404, detail="Staff member not found")
    login_removed = await erp_users.remove_staff_login(person, _)
    await erp.db.staff_members.update_one({"id": staff_id}, {"$set": {"is_deleted": True, "deleted_at": now_iso()}})
    return {"deleted": True, "login_removed": login_removed}


# ---------- Admissions pipeline (website enquiries) ----------
_DEVANAGARI = str.maketrans("०१२३४५६७८९", "0123456789")
_ENQUIRY_FIELDS = {"_id": 0, "id": 1, "enquiry_no": 1, "name": 1, "student_name": 1, "reference_name": 1, "source": 1, "email": 1, "phone": 1, "programme": 1, "message": 1, "created_at": 1, "stage": 1, "note": 1, "student_id": 1, "priority": 1, "history": 1, "village": 1, "previous_school": 1, "follow_up_date": 1}


def suggested_class(programme: str) -> str:
    number = re.search(r"\d+", (programme or "").translate(_DEVANAGARI))
    return f"Class {number.group()}" if number and f"Class {number.group()}" in CLASSES else "Nursery"


def _enquiry(doc: dict) -> dict:
    return {"village": "", "previous_school": "", "follow_up_date": "", "priority": "Normal", "history": [], "message": "", "note": "", "student_id": "", "enquiry_no": "", "student_name": "", "reference_name": "", "source": "Website", "email": "", **doc, "stage": doc.get("stage") or "New", "suggested_class": suggested_class(doc.get("programme", ""))}


@router.get("/admissions")
async def list_admissions(_: dict = Depends(require("admission:read"))):
    rows = [_enquiry(d) for d in await erp.db.enquiries.find({"is_deleted": {"$ne": True}}, _ENQUIRY_FIELDS).sort("created_at", -1).to_list(2000)]
    return {"stages": STAGES, "sources": SOURCES, "enquiries": rows, "counts": {s: sum(1 for r in rows if r["stage"] == s) for s in STAGES}}


@router.get("/admissions/{enquiry_id}")
async def read_admission(enquiry_id: str, _: dict = Depends(require("admission:read"))):
    doc = await erp.db.enquiries.find_one({"id": enquiry_id, "is_deleted": {"$ne": True}}, _ENQUIRY_FIELDS)
    if not doc:
        raise HTTPException(status_code=404, detail="Enquiry not found")
    twin = await erp.find_duplicate(doc.get("student_name") or "", doc.get("phone", "")) if doc.get("student_name") else None
    return {**_enquiry(doc), "duplicate": twin and {"id": twin["id"], "name": twin["name"], "admission_no": twin["admission_no"]}}


class EnquiryIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)  # parent / guardian
    student_name: str = Field(default="", max_length=120)
    phone: str = Field(min_length=5, max_length=30)
    email: str = Field(default="", max_length=160)
    programme: str = Field(min_length=2, max_length=100)
    source: str = "School Level"
    reference_name: str = Field(default="", max_length=120)
    message: str = Field(default="", max_length=1200)


@router.post("/admissions")
async def add_enquiry(body: EnquiryIn, member: dict = Depends(require("admission:write"))):
    if body.source not in SOURCES:
        raise HTTPException(status_code=422, detail="Unknown enquiry source")
    doc = {"id": str(uuid.uuid4()), "enquiry_no": f"ENQ-{await next_number('enquiry'):04d}", **body.model_dump(), "stage": "New", "note": "",
           "added_by": member["user_id"], "created_at": now_iso()}
    await erp.db.enquiries.insert_one(doc.copy())
    return _enquiry({k: v for k, v in doc.items() if k in _ENQUIRY_FIELDS})


@router.delete("/admissions/{enquiry_id}")
async def delete_enquiry(enquiry_id: str, member: dict = Depends(require("admission:write"))):
    done = await erp.db.enquiries.update_one({"id": enquiry_id, "is_deleted": {"$ne": True}}, {"$set": {"is_deleted": True, "deleted_by": member["user_id"], "deleted_at": now_iso()}})
    if not done.matched_count:
        raise HTTPException(status_code=404, detail="Enquiry not found")
    return {"deleted": True}


class StageIn(BaseModel):
    stage: str
    note: str = Field(default="", max_length=300)
    priority: str = ""


@router.patch("/admissions/{enquiry_id}")
async def update_admission(enquiry_id: str, body: StageIn, _: dict = Depends(require("admission:write"))):
    if body.stage not in STAGES:
        raise HTTPException(status_code=422, detail="Unknown stage")
    if body.stage == "Converted":
        raise HTTPException(status_code=422, detail="An enquiry becomes Converted when its student is saved")
    if body.priority and body.priority not in PRIORITIES:
        raise HTTPException(status_code=422, detail="Unknown priority")
    query = {"id": enquiry_id, "is_deleted": {"$ne": True}, "student_id": {"$in": ["", None]}}
    before = await erp.db.enquiries.find_one(query, {"_id": 0, "stage": 1})
    if not before:
        raise HTTPException(status_code=404, detail="Enquiry not found")
    change: dict = {"$set": {"stage": body.stage, "note": body.note, **({"priority": body.priority} if body.priority else {})}}
    if (before.get("stage") or "New") != body.stage:  # timeline shown on the enquiry details page
        change["$push"] = {"history": {"stage": body.stage, "at": now_iso(), "by": _.get("name") or _.get("email", "")}}
    await erp.db.enquiries.update_one(query, change)
    return {"id": enquiry_id, "stage": body.stage, "note": body.note}


# ---------- Fee reminder emails ----------
def _reminder_email(student: dict, due: dict) -> tuple[str, str]:
    when = datetime.fromisoformat(due["due_date"]).strftime("%d %B %Y")
    rows = [("Student", student["name"]), ("Class", f"{student['class_name']} - {student['section']}"),
            ("Fee", due["name"]), ("Amount due", f"Rs. {due['balance']:,.0f}"), ("Due date", when)]
    cells = "".join(f'<tr><td style="padding:7px 16px 7px 0;color:#666">{escape(a)}</td><td style="padding:7px 0;color:#111"><strong>{escape(b)}</strong></td></tr>' for a, b in rows)
    html = ('<table role="presentation" width="100%"><tr><td style="padding:24px;font-family:Arial,sans-serif;font-size:15px;color:#222">'
            '<p style="font-size:18px;margin:0 0 14px"><strong>Fee reminder</strong></p>'
            f'<p style="margin:0 0 14px">Dear Parent, this is a gentle reminder that a school fee for {escape(student["name"])} is due on {when}.</p>'
            f'<table role="presentation">{cells}</table>'
            '<p style="margin:16px 0 0">Kindly pay at the school office on or before the due date. If you have already paid, please ignore this message.</p>'
            '<p style="font-size:12px;color:#888;margin-top:24px">School of Ethics, Kapasi Road, Kangaon, Hinganghat, Dist. Wardha. Phone +91 94047 05804.</p>'
            '</td></tr></table>')
    return f"Fee reminder: {due['name']} due on {when} - School of Ethics", html


async def send_fee_reminders() -> dict:
    """One email per student per fee head, REMINDER_DAYS before its due date. Safe to run more than once a day."""
    db = erp.db
    target = (datetime.now(IST).date() + timedelta(days=REMINDER_DAYS)).isoformat()
    structures, paid, conc = await fee_context()
    students = [s for s in await erp.roster(active_only=True) if s.get("email")]
    sent = failed = 0
    for s in students:
        for due in fee_summary(structures.get(s["class_name"], []), paid.get(s["id"], 0), conc.get(s["id"], 0))["dues"]:
            if due["balance"] <= 0 or due["due_date"] != target:
                continue
            key = f"{s['id']}|{due['name']}|{due['due_date']}"
            try:  # _id claims the reminder, so a second run never sends it twice
                await db.fee_reminders.insert_one({"_id": key, "student_id": s["id"], "student_name": s["name"], "email": s["email"], "head": due["name"],
                                                   "due_date": due["due_date"], "amount": due["balance"], "status": "sending", "created_at": now_iso()})
            except DuplicateKeyError:
                continue
            try:
                subject, html = _reminder_email(s, due)
                await send_email(to=s["email"], subject=subject, html=html)
                await db.fee_reminders.update_one({"_id": key}, {"$set": {"status": "sent"}})
                sent += 1
            except Exception as exc:
                logger.error("Fee reminder %s failed: %s", key, exc)
                await db.fee_reminders.update_one({"_id": key}, {"$set": {"status": "failed", "error": str(exc)[:200]}})
                failed += 1
    return {"sent": sent, "failed": failed, "due_date": target}


@router.get("/fee-reminders")
async def list_fee_reminders(_: dict = Depends(require("reminder:read"))):
    rows = await erp.db.fee_reminders.find({}, {"_id": 0}).sort("created_at", -1).to_list(100)
    with_email = await erp.db.students.count_documents({"status": {"$ne": "Inactive"}, "email": {"$nin": ["", None]}})
    total = await erp.db.students.count_documents({"status": {"$ne": "Inactive"}})
    return {"days_before": REMINDER_DAYS, "reminders": rows, "students_with_email": with_email, "students_total": total}


@cron_router.post("/fee-reminders")
async def fee_reminders_cron(request: Request):
    # Cron endpoints must ack 2xx immediately; enqueue/background the actual work.
    auth = request.headers.get("authorization", "")
    secret = os.environ.get("WEBHOOK_CRON_SECRET", "")
    if not secret or not auth.lower().startswith("bearer ") or not hmac.compare_digest(auth[7:].encode(), secret.encode()):
        raise HTTPException(status_code=401, detail="Unauthorized")
    try:
        envelope = await request.json()
        assert isinstance(envelope, dict)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid body")
    run_id = request.headers.get("x-webhook-id") or envelope.get("run_id") or str(uuid.uuid4())
    try:
        await erp.db.cron_runs.insert_one({"_id": f"fee-reminders|{run_id}", "created_at": now_iso()})
    except DuplicateKeyError:
        return {"accepted": True, "duplicate": True}
    request.app.state.reminder_task = asyncio.create_task(send_fee_reminders())
    return {"accepted": True}
