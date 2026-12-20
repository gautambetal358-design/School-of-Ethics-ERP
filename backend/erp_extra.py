"""ERP extras: settings + letterhead, parent/student portal, import, bulk update, issued certificates, payment lists, concessions."""
import re
import uuid
from datetime import datetime

import requests
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field, ValidationError
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool

import erp
from erp import (CLASSES, IST, PAYMENT_MODES, SECTIONS, STATUSES, StudentIn, _check_student, current_member, fee_context, fee_summary,
                 get_student, log_activity, next_number, now_iso, profile_data, require, today, verified_emails)
from storage import APP_NAME, MIME_TYPES, put_object
MAX_BYTES = erp.MAX_BYTES

router = APIRouter(prefix="/api/erp", dependencies=[Depends(erp.use_year)])
LETTERHEAD_KINDS = ["leaving", "bonafide", "noc", "other"]
DEFAULT_SETTINGS = {"upi_id": "", "upi_name": "School of Ethics", "academic_year": "2026-2027", "letterhead_file_id": ""}


# ---------- Settings + letterhead ----------
async def get_settings() -> dict:
    doc = await erp.db.meta.find_one({"name": "erp_settings"}, {"_id": 0, "name": 0}) or {}
    out = {**DEFAULT_SETTINGS, **doc}
    # One letterhead per certificate type; "other" covers every certificate without its own.
    saved = {"other": doc.get("letterhead_file_id", ""), **(doc.get("letterheads") or {})}
    out["letterheads"] = {kind: saved.get(kind, "") for kind in LETTERHEAD_KINDS}
    out["letterhead_file_id"] = out["letterheads"]["other"]
    return out


class SettingsIn(BaseModel):
    upi_id: str = Field(default="", max_length=80, pattern=r"^([\w.\-]+@[\w.\-]+)?$")
    upi_name: str = Field(default="School of Ethics", max_length=80)
    academic_year: str = Field(pattern=r"^\d{4}-\d{4}$")


@router.get("/settings")
async def read_settings(_: dict = Depends(require("student:read"))):
    return await get_settings()


@router.put("/settings")
async def save_settings(body: SettingsIn, _: dict = Depends(require("settings:write"))):
    await erp.db.meta.update_one({"name": "erp_settings"}, {"$set": body.model_dump()}, upsert=True)
    return await get_settings()


@router.post("/settings/letterhead")
async def upload_letterhead(kind: str = "other", file: UploadFile = File(...), member: dict = Depends(require("settings:write"))):
    if kind not in LETTERHEAD_KINDS:
        raise HTTPException(status_code=422, detail="Unknown certificate type")
    data = await file.read()
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    if ext not in ("jpg", "jpeg", "png", "webp"):
        raise HTTPException(status_code=415, detail="Use a JPG, PNG or WEBP image of the letterhead")
    if len(data) > 8 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File is too large (8 MB maximum)")
    try:
        result = await run_in_threadpool(put_object, f"{APP_NAME}/letterheads/{uuid.uuid4()}.{ext}", data, MIME_TYPES[ext])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="File storage is unavailable. Try again shortly.")
    record = {"id": str(uuid.uuid4()), "student_id": "", "kind": "letterhead", "storage_path": result["path"], "original_filename": file.filename,
              "content_type": MIME_TYPES[ext], "size": result["size"], "is_deleted": False, "uploaded_by": member["user_id"], "created_at": now_iso()}
    await erp.db.files.insert_one(record.copy())
    await erp.db.meta.update_one({"name": "erp_settings"}, {"$set": {f"letterheads.{kind}": record["id"]}}, upsert=True)
    return await get_settings()


@router.delete("/settings/letterhead")
async def remove_letterhead(kind: str = "other", _: dict = Depends(require("settings:write"))):
    if kind not in LETTERHEAD_KINDS:
        raise HTTPException(status_code=422, detail="Unknown certificate type")
    await erp.db.meta.update_one({"name": "erp_settings"}, {"$set": {f"letterheads.{kind}": ""}}, upsert=True)
    return await get_settings()


# ---------- Parent / student portal: only students whose record carries the signed-in person's verified email ----------
@router.get("/portal")
async def portal(member: dict = Depends(current_member)):
    emails = await verified_emails(member)
    if not emails:
        return {"children": []}
    pattern = "^(" + "|".join(re.escape(e) for e in emails) + ")$"
    students = await erp.db.students.find({"email": {"$regex": pattern, "$options": "i"}, "status": {"$ne": "Inactive"}}, {"_id": 0}).to_list(20)
    children = []
    for s in students:
        p = await profile_data(s)
        today_row = await erp.db.attendance.find_one({"student_id": s["id"], "date": today()}, {"_id": 0, "status": 1})
        # Parents and students see an exam's marks only after the school publishes that exam's result.
        shown = {e["name"].lower() async for e in erp.db.exam_plans.find({"academic_year": p["academic_year"], "class_name": p["student"]["class_name"], "published": True, "is_deleted": False}, {"_id": 0, "name": 1})}
        p["marks"] = [m for m in p["marks"] if m["exam"].lower() in shown]
        exams: dict = {}
        for m in p["marks"]:  # latest result = the exam whose marks were entered most recently
            e = exams.setdefault(m["exam"], {"exam": m["exam"], "got": 0, "max": 0, "subjects": 0, "updated_at": ""})
            e["got"] += m["marks"]; e["max"] += m["max_marks"]; e["subjects"] += 1
            e["updated_at"] = max(e["updated_at"], m.get("updated_at") or "")
        latest = max(exams.values(), key=lambda e: e["updated_at"]) if exams else None
        if latest:
            latest["percent"] = round(latest["got"] * 100 / latest["max"], 1) if latest["max"] else None
        children.append({"today": {"date": today(), "status": today_row["status"] if today_row else None}, "latest_result": latest, "student": {k: s.get(k, "") for k in ("id", "name", "admission_no", "roll_no", "class_name", "section", "status", "mobile", "father_name", "mother_name")},
                         "fees": p["fees"], "payments": p["payments"], "attendance": p["attendance"], "marks": p["marks"]})
    return {"children": children}


# ---------- Import, bulk update, activities ----------
class ImportIn(BaseModel):
    rows: list[dict] = Field(max_length=1000)


@router.post("/students/import")
async def import_students(body: ImportIn, member: dict = Depends(require("student:write"))):
    created, errors = 0, []
    for line, row in enumerate(body.rows, start=2):
        try:
            data = _check_student(StudentIn(**{k: str(v).strip() for k, v in row.items() if k in StudentIn.model_fields and str(v).strip()}))
        except ValidationError as exc:
            errors.append(f"Row {line}: " + "; ".join(f"{e['loc'][-1]} - {e['msg']}" for e in exc.errors()))
            continue
        except HTTPException as exc:
            errors.append(f"Row {line}: {exc.detail}")
            continue
        try:
            await erp.admit_student(data, member)
            created += 1
        except HTTPException as exc:
            errors.append(f"Row {line}: {exc.detail}")
    if created:
        await log_activity("student", f"{created} students imported from a file")
    return {"created": created, "errors": errors}


class BulkIn(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=2000)
    class_name: str = ""
    section: str = ""
    status: str = ""


@router.post("/students/bulk-update")
async def bulk_update(body: BulkIn, _: dict = Depends(require("student:write"))):
    changes = {k: v for k, v in body.model_dump(exclude={"ids"}).items() if v}
    if not changes:
        raise HTTPException(status_code=422, detail="Choose at least one thing to change")
    if changes.get("class_name", CLASSES[0]) not in CLASSES or changes.get("section", SECTIONS[0]) not in SECTIONS or changes.get("status", STATUSES[0]) not in STATUSES:
        raise HTTPException(status_code=422, detail="Unknown class, section or status")
    done = await erp.db.students.update_many({"id": {"$in": body.ids}}, {"$set": changes})
    await log_activity("student", f"Bulk update: {done.modified_count} students changed to " + ", ".join(changes.values()))
    return {"updated": done.modified_count}


@router.get("/activities")
async def activities(limit: int = 8, _: dict = Depends(require("student:read"))):
    return await erp.db.activities.find({}, {"_id": 0}).sort("created_at", -1).to_list(min(max(limit, 1), 100))


# ---------- Certificates issued ----------
class CertificateIn(BaseModel):
    kind: str = Field(min_length=3, max_length=60)
    number: str = Field(default="", max_length=40)


@router.post("/students/{student_id}/certificates")
async def record_certificate(student_id: str, body: CertificateIn, member: dict = Depends(require("student:write"))):
    student = await get_student(student_id)
    record = {"id": str(uuid.uuid4()), "student_id": student_id, "kind": body.kind, "number": body.number or f"CERT-{await next_number('certificate'):04d}",
              "issued_on": today(), "issued_by": member.get("name") or member.get("email", ""), "created_at": now_iso()}
    await erp.db.issued_certificates.insert_one(record.copy())
    await log_activity("student", f"{body.kind} issued to {student['name']} ({record['number']})", student_id)
    return record


# ---------- Payments lists, paid students, concessions ----------
@router.get("/payments")
async def list_payments(date_from: str = "", date_to: str = "", mode: str = "", _: dict = Depends(require("fee:read"))):
    query: dict = {"academic_year": await erp.active_year()}
    if date_from or date_to:
        query["date"] = {**({"$gte": date_from} if date_from else {}), **({"$lte": date_to} if date_to else {})}
    if mode in PAYMENT_MODES:
        query["mode"] = mode
    payments = await erp.db.payments.find(query, {"_id": 0}).sort("date", -1).to_list(5000)
    people = {s["id"]: s for s in await erp.roster()}
    known = {s["id"] async for s in erp.db.students.find({"id": {"$in": [p["student_id"] for p in payments]}}, {"_id": 0, "id": 1})}
    rows = [{**p, "student_name": people.get(p["student_id"], {}).get("name", "(deleted)"), "admission_no": people.get(p["student_id"], {}).get("admission_no", ""),
             "class_label": "{class_name} - {section}".format(**people[p["student_id"]]) if p["student_id"] in people else "",
             "orphan": p["student_id"] not in people and p["student_id"] not in known} for p in payments]
    return {"payments": rows, "total": sum(p["amount"] for p in payments)}


@router.get("/fees/paid-students")
async def paid_students(_: dict = Depends(require("fee:read"))):
    structures, paid, conc = await fee_context()
    rows = []
    for s in await erp.roster(active_only=True):
        s = {k: s.get(k, "") for k in ("id", "name", "class_name", "section", "admission_no", "mobile")}
        f = fee_summary(structures.get(s["class_name"], []), paid.get(s["id"], 0), conc.get(s["id"], 0))
        if f["total"] and not f["outstanding"]:
            rows.append({**s, "total": f["total"], "paid": f["paid"], "concession": f["concession"]})
    return rows


class ConcessionIn(BaseModel):
    admission_no: str = Field(min_length=1, max_length=40)
    amount: float = Field(gt=0)
    reason: str = Field(min_length=2, max_length=200)


@router.get("/concessions")
async def list_concessions(_: dict = Depends(require("fee:read"))):
    return await erp.db.concessions.find({"is_deleted": False, "academic_year": await erp.active_year()}, {"_id": 0}).sort("created_at", -1).to_list(2000)


@router.post("/concessions")
async def add_concession(body: ConcessionIn, member: dict = Depends(require("concession:write"))):
    student = await erp.db.students.find_one({"admission_no": body.admission_no.strip()}, {"_id": 0})
    if not student:
        raise HTTPException(status_code=404, detail="No student has that admission number")
    year = await erp.active_year()
    student = await erp.student_in_year(student, year)
    if not student:
        raise HTTPException(status_code=409, detail=f"This student was not enrolled in {year}")
    outstanding = (await profile_data(student, year))["fees"]["outstanding"]
    if body.amount > outstanding:
        raise HTTPException(status_code=409, detail=f"Concession is more than the outstanding balance of ₹{outstanding:,.0f}")
    record = {"id": str(uuid.uuid4()), "student_id": student["id"], "student_name": student["name"], "admission_no": student["admission_no"],
              "class_label": f"{student['class_name']} - {student['section']}", "amount": body.amount, "reason": body.reason,
              "approved_by": member.get("name") or member.get("email", ""), "date": today(), "academic_year": year, "is_deleted": False, "created_at": now_iso()}
    await erp.db.concessions.insert_one(record.copy())
    await log_activity("fee", f"Fee concession of ₹{body.amount:,.0f} given to {student['name']}", student["id"])
    return record


@router.delete("/concessions/{concession_id}")
async def remove_concession(concession_id: str, _: dict = Depends(require("concession:write"))):
    done = await erp.db.concessions.update_one({"id": concession_id, "is_deleted": False}, {"$set": {"is_deleted": True, "deleted_at": now_iso()}})
    if not done.matched_count:
        raise HTTPException(status_code=404, detail="Concession not found")
    return {"deleted": True}


# ---------- General register: Excel upload and scanned copies ----------
_EXCEL_HEADS = {"gr_no": "admission_no", "general_register_no": "admission_no", "student_name": "name", "full_name": "name", "class": "class_name", "division": "section",
                "mobile_no": "mobile", "phone": "mobile", "date_of_birth": "dob", "uid_no": "aadhaar_no", "aadhaar": "aadhaar_no", "aadhar_no": "aadhaar_no", "pen": "pen_no",
                "cast": "caste", "sub_caste": "caste_category", "mother_tounge": "mother_tongue", "previous_school_name": "previous_school"}


def _cell(value) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value).strip()


@router.post("/general-register/excel")
async def import_register_excel(file: UploadFile = File(...), member: dict = Depends(require("student:write"))):
    """Excel (.xlsx) with one heading row; each following row becomes a student of the selected academic year."""
    from openpyxl import load_workbook
    import io
    data = await file.read()
    if len(data) > MAX_BYTES or not (file.filename or "").lower().endswith(".xlsx"):
        raise HTTPException(status_code=415, detail="Upload an Excel .xlsx file up to 8 MB")
    try:
        table = [list(r) for r in load_workbook(io.BytesIO(data), read_only=True, data_only=True).active.iter_rows(values_only=True)]
    except Exception:
        raise HTTPException(status_code=422, detail="This Excel file could not be read")
    table = [r for r in table if any(_cell(c) for c in r)]
    if len(table) < 2:
        raise HTTPException(status_code=422, detail="The sheet needs a heading row and at least one student row")
    if len(table) > 1001:
        raise HTTPException(status_code=422, detail="Upload at most 1000 students at a time")
    keys = [re.sub(r"[^a-z0-9]+", "_", _cell(h).lower()).strip("_") for h in table[0]]
    keys = [_EXCEL_HEADS.get(k, k) for k in keys]
    return await import_students(ImportIn(rows=[{k: _cell(v) for k, v in zip(keys, row) if k} for row in table[1:]]), member)


@router.get("/general-register/scans")
async def list_scans(_: dict = Depends(require("student:read"))):
    return await erp.db.files.find({"kind": "gr_scan", "is_deleted": False}, {"_id": 0, "storage_path": 0}).sort("title", 1).to_list(500)


@router.post("/general-register/scans")
async def upload_scan(title: str, replace_id: str = "", file: UploadFile = File(...), member: dict = Depends(require("student:write"))):
    """Stores a scanned page of the paper register. With replace_id the earlier scan is retired and this one takes its place."""
    data = await file.read()
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    if ext not in MIME_TYPES:
        raise HTTPException(status_code=415, detail="Use a PDF, JPG, PNG or WEBP file")
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="File is too large (8 MB maximum)")
    if not 1 <= len(title.strip()) <= 80:
        raise HTTPException(status_code=422, detail="Give the scan a short title, such as GR No. 1 to 200")
    try:
        result = await run_in_threadpool(put_object, f"{APP_NAME}/general-register/{uuid.uuid4()}.{ext}", data, MIME_TYPES[ext])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="File storage is unavailable. Try again shortly.")
    record = {"id": str(uuid.uuid4()), "student_id": "", "kind": "gr_scan", "title": title.strip(), "storage_path": result["path"], "original_filename": file.filename,
              "content_type": MIME_TYPES[ext], "size": result["size"], "is_deleted": False, "uploaded_by": member["user_id"], "created_at": now_iso()}
    await erp.db.files.insert_one(record.copy())
    if replace_id:
        await erp.db.files.update_one({"id": replace_id, "kind": "gr_scan"}, {"$set": {"is_deleted": True, "replaced_by": record["id"]}})
    record.pop("storage_path")
    return record


class RegisterEntry(BaseModel):
    """General Register details of one student."""
    nationality: str = Field(default="", max_length=60)
    mother_tongue: str = Field(default="", max_length=60)
    religion: str = Field(default="", max_length=60)
    caste: str = Field(default="", max_length=80)
    caste_category: str = Field(default="", max_length=80)
    birth_place: str = Field(default="", max_length=120)
    pen_no: str = Field(default="", max_length=30)
    aadhaar_no: str = Field(default="", max_length=20)
    previous_school: str = Field(default="", max_length=200)
    previous_class: str = Field(default="", max_length=40)
    admission_date: str = Field(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    gr_progress: str = Field(default="", max_length=80)
    gr_conduct: str = Field(default="", max_length=80)
    leaving_reason: str = Field(default="", max_length=200)
    left_class: str = Field(default="", max_length=40)
    leaving_date: str = Field(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")


@router.put("/general-register/{student_id}")
async def save_register_entry(student_id: str, body: RegisterEntry, _: dict = Depends(require("student:write"))):
    student = await get_student(student_id)
    data = {k: v.strip() for k, v in body.model_dump().items()}
    data["admission_date"] = data["admission_date"] or student.get("admission_date", "")
    await erp.db.students.update_one({"id": student_id}, {"$set": data})
    await log_activity("student", f"General Register entry updated for {student['name']}", student_id)
    return {**student, **data}
