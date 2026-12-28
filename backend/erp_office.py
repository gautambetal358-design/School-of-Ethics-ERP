"""Office work: certificate applications (apply, principal approval, issue), ID card issue record, receivable fees, data clean-up.
Mounted at /api/erp."""
import uuid
from typing import Literal, Optional

import requests
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

import erp
from erp import IN_ENV, current_member, fee_context, fee_summary, now_iso, perms_of, require, today
from erp_app import notify, parent_users, users_with
from storage import APP_NAME, get_object, put_object

router = APIRouter(prefix="/api/erp", dependencies=[Depends(erp.use_year)])
DOC_TYPES = {"application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}
KINDS = {
    "student": {"leaving": "School Leaving Certificate", "bonafide": "Bonafide Certificate", "noc": "No Objection Certificate", "character": "Character Certificate",
                "dob": "Date of Birth Certificate", "migration": "Migration Certificate", "travel": "Travelling Pass"},
    "staff": {"experience": "Experience Certificate", "relieving": "Relieving Certificate", "travel": "Travelling Pass"},
}


def who(member: dict) -> str:
    return member.get("name") or member.get("email", "")


# ---------- Certificates ----------
async def cert_member(member: dict = Depends(current_member)) -> dict:
    if not perms_of(member) & {"certificate:apply", "certificate:decide", "certificate:issue"}:
        raise HTTPException(status_code=403, detail="Not allowed")
    return member


def _public(row: dict) -> dict:
    return {**{k: v for k, v in row.items() if k not in ("application_path", "fir_path", "env")}, "has_fir": bool(row.get("fir_path"))}


async def _person(person_type: str, person_id: str) -> dict:
    if person_type == "student":
        return await erp.get_student(person_id)
    person = await erp.db.staff_members.find_one({"id": person_id, "is_deleted": {"$ne": True}}, {"_id": 0, "photo_path": 0, "salary": 0, "notes": 0, "aadhaar_no": 0, "pan_no": 0})
    if not person:
        raise HTTPException(status_code=404, detail="Staff member not found")
    return person


async def _save(file: UploadFile, folder: str) -> str:
    data = await file.read()
    if file.content_type not in DOC_TYPES or not data or len(data) > 5 * 1024 * 1024:
        raise HTTPException(status_code=415, detail="Upload a PDF, JPG, PNG or WEBP file up to 5 MB")
    try:
        saved = await run_in_threadpool(put_object, f"{APP_NAME}/certificates/{folder}/{uuid.uuid4()}.{DOC_TYPES[file.content_type]}", data, file.content_type)
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="File storage is unavailable. Try again shortly.")
    return saved["path"]


async def _get(cert_id: str) -> dict:
    row = await erp.db.cert_applications.find_one({"id": cert_id, **IN_ENV}, {"_id": 0})
    if not row:
        raise HTTPException(status_code=404, detail="Certificate application not found")
    return row


@router.get("/certificates")
async def list_certificates(person_type: Literal["student", "staff"] = "student", person_id: str = "", member: dict = Depends(cert_member)):
    query = {"person_type": person_type, **IN_ENV, **({"person_id": person_id} if person_id else {})}
    rows = [_public(r) for r in await erp.db.cert_applications.find(query, {"_id": 0}).sort("created_at", -1).to_list(5000)]
    all_rows = await erp.db.cert_applications.find(IN_ENV, {"_id": 0}).sort("created_at", -1).to_list(5000)
    issued = [r for r in all_rows if r.get("status") == "Issued"]
    summary = {
        "total_issued": len(issued),
        "issued_this_year": sum(1 for r in issued if (r.get("issued_at") or "")[:4] == today()[:4]),
        "pending": sum(1 for r in all_rows if r.get("status") == "Pending"),
        "restricted": sum(1 for r in all_rows if r.get("kind") == "leaving" and r.get("status") != "Rejected"),
        "by_kind": {title: sum(1 for r in issued if r.get("title") == title) for kinds in KINDS.values() for title in kinds.values()},
    }
    queue = [_public(r) for r in all_rows if r.get("status") == "Pending"][:5]
    return {"applications": rows, "kinds": KINDS[person_type], "can_apply": "certificate:apply" in perms_of(member), "can_decide": "certificate:decide" in perms_of(member),
            "counts": {s: sum(1 for r in rows if r["status"] == s) for s in ("Pending", "Approved", "Issued", "Rejected")},
            "can_issue": "certificate:issue" in perms_of(member), "summary": summary, "pending_queue": queue}


@router.post("/certificates")
async def apply_certificate(person_type: Literal["student", "staff"] = Form(...), person_id: str = Form(...), kind: str = Form(...), purpose: str = Form(default="", max_length=300),
                            application: UploadFile = File(...), fir: Optional[UploadFile] = File(default=None), member: dict = Depends(require("certificate:apply"))):
    """The office uploads the written application (and the FIR copy for a duplicate leaving certificate); the principal then approves it."""
    if kind not in KINDS[person_type]:
        raise HTTPException(status_code=422, detail="Unknown certificate")
    person = await _person(person_type, person_id)
    if person_type == "student" and kind == "leaving" and len(purpose.strip()) < 3:
        raise HTTPException(status_code=422, detail="Enter the reason for leaving")
    same = {"person_type": person_type, "person_id": person_id, "kind": kind, **IN_ENV}
    if await erp.db.cert_applications.find_one({**same, "status": {"$in": ["Pending", "Approved"]}}):
        raise HTTPException(status_code=409, detail="A request for this certificate is already awaiting approval or issue")
    copy_no = 1
    if kind == "leaving":
        earlier = await erp.db.cert_applications.count_documents({**same, "status": "Issued"}) or await erp.db.issued_certificates.count_documents({"student_id": person_id, "kind": {"$regex": "^School Leaving Certificate"}})
        copy_no = earlier + 1
        if copy_no > 1 and fir is None:
            raise HTTPException(status_code=422, detail="A leaving certificate was already issued to this student. A duplicate copy needs the FIR copy along with the application.")
    row = {"id": str(uuid.uuid4()), "app_no": f"CA-{await erp.next_number('cert_application'):04d}", "person_type": person_type, "person_id": person_id, "person_name": person["name"],
           "person_ref": person.get("admission_no") if person_type == "student" else person.get("employee_no", ""),
           "person_detail": f"{person['class_name']} - {person['section']}" if person_type == "student" else person.get("designation", ""),
           "kind": kind, "title": KINDS[person_type][kind], "copy_no": copy_no, "purpose": purpose.strip(), "application_path": await _save(application, person_id),
           "fir_path": await _save(fir, person_id) if fir is not None else "", "status": "Pending", "number": "", "issued_at": "", "issued_by": "", "decided_by": "", "decided_at": "", "comment": "",
           "applied_by": who(member), "applied_by_id": member["user_id"], "audit_trail": [{"action": "submitted", "by": who(member), "at": now_iso()}],
           "env": erp.ENV, "created_at": now_iso()}
    await erp.db.cert_applications.insert_one(row.copy())
    await notify([u for u in await users_with("admin", "principal") if u != member["user_id"]], "request", "Certificate Application",
                 f"{row['title']}{' (duplicate copy)' if copy_no > 1 else ''} for {row['person_name']} is waiting for approval.", "/erp/certificates")
    return _public(row)


@router.get("/certificates/{cert_id}")
async def read_certificate(cert_id: str, _: dict = Depends(cert_member)):
    row = await _get(cert_id)
    return {**_public(row), "person": await _person("staff", row["person_id"]) if row["person_type"] == "staff" else None}


@router.get("/certificates/{cert_id}/file/{which}")
async def certificate_file(cert_id: str, which: Literal["application", "fir"], _: dict = Depends(cert_member)):
    path = (await _get(cert_id)).get(f"{which}_path")
    if not path:
        raise HTTPException(status_code=404, detail="No file")
    try:
        data, content_type = await run_in_threadpool(get_object, path)
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="File storage is unavailable. Try again shortly.")
    return Response(content=data, media_type=content_type, headers={"Cache-Control": "private, max-age=300"})


class Decision(BaseModel):
    action: Literal["approve", "reject"]
    comment: str = Field(default="", max_length=300)
    library_dues_cleared: bool = False


@router.post("/certificates/{cert_id}/decision")
async def decide_certificate(cert_id: str, body: Decision, member: dict = Depends(require("certificate:decide"))):
    if body.action == "reject" and len(body.comment.strip()) < 3:
        raise HTTPException(status_code=422, detail="Write the reason for rejecting")
    row = await _get(cert_id)
    if body.action == "approve" and row.get("kind") == "leaving":
        student = await erp.get_student(row["person_id"])
        structures, paid, concessions = await fee_context(student.get("academic_year", ""))
        dues = fee_summary(structures.get(student.get("class_name", ""), []), paid.get(student["id"], 0), concessions.get(student["id"], 0))
        if dues["outstanding"] > 0:
            raise HTTPException(status_code=409, detail=f"Cannot approve the Leaving Certificate while fees of ₹{round(dues['outstanding']):,} remain outstanding")
        if not body.library_dues_cleared:
            raise HTTPException(status_code=422, detail="Confirm that library and other school dues have been checked and cleared")
    status = "Approved" if body.action == "approve" else "Rejected"
    decision_at = now_iso()
    audit_entry = {"action": body.action, "by": who(member), "at": decision_at, "comment": body.comment.strip()}
    if row.get("kind") == "leaving" and body.action == "approve":
        audit_entry["library_dues_cleared"] = True
    done = await erp.db.cert_applications.find_one_and_update({"id": cert_id, "status": "Pending", **IN_ENV},
                                                              {"$set": {"status": status, "decided_by": who(member), "decided_at": decision_at, "comment": body.comment.strip()},
                                                               "$push": {"audit_trail": audit_entry}}, projection={"_id": 0})
    if not done:
        raise HTTPException(status_code=409, detail="This application was already decided")
    await notify([done["applied_by_id"]], "request", f"Certificate {status}", f"{done['title']} for {done['person_name']} was {status.lower()} by {who(member)}.", "/erp/certificates")
    # The person the certificate is for (the parent's or the staff member's own login) is told as well.
    if done["person_type"] == "student":
        own = (await parent_users([s async for s in erp.db.students.find({"id": done["person_id"]}, {"_id": 0})])).get(done["person_id"], [])
    else:
        own = [u["user_id"] async for u in erp.db.users.find({"staff_id": done["person_id"], **IN_ENV}, {"_id": 0, "user_id": 1})]
    reason = f" Reason: {body.comment.strip()}" if status == "Rejected" else " The school office will issue it shortly."
    await notify([u for u in own if u != done["applied_by_id"]], "request", f"Certificate {status}",
                 f"Your application for {done['title']}{'' if done['person_type'] == 'staff' else ' of ' + done['person_name']} was {status.lower()}.{reason}", "")
    return {"status": status}


class IssueIn(BaseModel):
    number: str = Field(default="", max_length=40)


@router.post("/certificates/{cert_id}/issue")
async def issue_certificate(cert_id: str, body: IssueIn, member: dict = Depends(require("certificate:issue"))):
    """Only an approved application can be issued. The issue is recorded once, with date and time; printing again later changes nothing."""
    row = await _get(cert_id)
    if row["status"] == "Issued":
        return _public(row)
    if row["status"] != "Approved":
        raise HTTPException(status_code=409, detail="This certificate can be issued only after the principal approves the application")
    number = body.number.strip() or (f"LC-{await erp.next_number('leaving_certificate'):04d}" if row["kind"] == "leaving" else f"CERT-{await erp.next_number('certificate'):04d}")
    if await erp.db.cert_applications.find_one({"number": number, "id": {"$ne": cert_id}, **IN_ENV}, {"_id": 1}) or await erp.db.issued_certificates.find_one({"number": number, **IN_ENV}, {"_id": 1}):
        raise HTTPException(status_code=409, detail="That certificate number has already been used")
    issued_at = now_iso()
    changes = {"status": "Issued", "number": number, "issued_at": issued_at, "issued_by": who(member)}
    audit_entry = {"action": "issued", "by": who(member), "at": issued_at, "number": number}
    if not (await erp.db.cert_applications.update_one({"id": cert_id, "status": "Approved"}, {"$set": changes, "$push": {"audit_trail": audit_entry}})).modified_count:
        return _public(await _get(cert_id))
    label = row["title"] + (f" (Duplicate copy {row['copy_no']})" if row["copy_no"] > 1 else "")
    if row["person_type"] == "student":
        await erp.db.issued_certificates.insert_one({"id": str(uuid.uuid4()), "application_id": cert_id, "student_id": row["person_id"], "kind": label, "number": number, "issued_on": today(), "issued_by": who(member), "created_at": now_iso()})
        if row["kind"] == "leaving":  # shown in the Transfers module
            await erp.db.registers.insert_one({"id": str(uuid.uuid4()), "module": "transfers", "student_name": row["person_name"], "admission_no": row["person_ref"], "from_class": row["person_detail"], "to_school": "",
                                               "date": today(), "tc_no": number, "reason": " · ".join(p for p in [row["purpose"], f"Duplicate copy {row['copy_no']} (FIR on record)" if row["copy_no"] > 1 else ""] if p),
                                               "is_deleted": False, "created_by": member["user_id"], "created_at": now_iso()})
    await erp.log_activity("student", f"{label} issued to {row['person_name']} ({number})", row["person_id"] if row["person_type"] == "student" else "")
    return _public({**row, **changes})


# ---------- ID cards ----------
class CardIssue(BaseModel):
    person_type: Literal["student", "staff"]
    ids: list[str] = Field(min_length=1, max_length=500)


@router.get("/id-cards")
async def id_card_people(person_type: Literal["student", "staff"] = "student", class_name: str = "", section: str = "", _: dict = Depends(require("student:read"))):
    if person_type == "student":
        people = [{k: s.get(k, "") for k in ("id", "name", "admission_no", "class_name", "section", "roll_no", "photo_file_id", "dob", "blood_group", "father_name", "mother_name", "mobile", "address")}
                  for s in await erp.roster(class_name, section, status="Active")]
    else:
        people = [{**{k: p.get(k, "") for k in ("id", "name", "employee_no", "designation", "department", "mobile", "blood_group", "dob", "address", "joining_date")}, "has_photo": bool(p.get("photo_path")), "photo_version": p.get("photo_version", "")}
                  async for p in erp.db.staff_members.find({"is_deleted": {"$ne": True}}, {"_id": 0}).sort("name", 1)]
    issues = await erp.db.id_card_issues.find({"person_type": person_type, **IN_ENV}, {"_id": 0, "env": 0}).sort("issued_at", -1).to_list(5000)
    last, count = {}, {}
    for i in issues:
        last.setdefault(i["person_id"], i)
        count[i["person_id"]] = count.get(i["person_id"], 0) + 1
    return {"people": [{**p, "card_no": last.get(p["id"], {}).get("card_no", ""), "issued_at": last.get(p["id"], {}).get("issued_at", ""), "times_issued": count.get(p["id"], 0)} for p in people], "issues": issues[:300]}


@router.post("/id-cards/issue")
async def issue_id_cards(body: CardIssue, member: dict = Depends(require("student:write"))):
    """Records each generated card with its own number, date and time."""
    if body.person_type == "student":
        found = {s["id"]: s async for s in erp.db.students.find({"id": {"$in": body.ids}}, {"_id": 0, "id": 1, "name": 1, "admission_no": 1})}
    else:
        found = {s["id"]: s async for s in erp.db.staff_members.find({"id": {"$in": body.ids}, "is_deleted": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1, "employee_no": 1})}
    if len(found) != len(set(body.ids)):
        raise HTTPException(status_code=404, detail="Some of the chosen people were not found")
    rows, at = [], now_iso()
    for pid in dict.fromkeys(body.ids):
        p = found[pid]
        rows.append({"id": str(uuid.uuid4()), "person_type": body.person_type, "person_id": pid, "name": p["name"], "ref": p.get("admission_no") or p.get("employee_no", ""),
                     "card_no": f"{'SID' if body.person_type == 'student' else 'TID'}-{await erp.next_number('id_card_' + body.person_type):05d}", "issued_at": at, "issued_by": who(member), "env": erp.ENV})
    await erp.db.id_card_issues.insert_many([r.copy() for r in rows])
    return {"issued": [{k: v for k, v in r.items() if k != "env"} for r in rows]}


# ---------- All receivable fees ----------
@router.get("/fees/receivable")
async def receivable(class_name: str = "", _: dict = Depends(require("fee:read"))):
    structures, paid, conc = await fee_context()
    rows = []
    for s in await erp.roster(class_name, active_only=True):
        f = fee_summary(structures.get(s["class_name"], []), paid.get(s["id"], 0), conc.get(s["id"], 0))
        rows.append({**{k: s.get(k, "") for k in ("id", "name", "admission_no", "class_name", "section", "roll_no", "mobile")}, "total": f["total"], "concession": f["concession"], "paid": f["paid"], "receivable": f["outstanding"]})
    return {"students": rows, "totals": {k: sum(r[k] for r in rows) for k in ("total", "concession", "paid", "receivable")}}


@router.delete("/payments/{payment_id}/of-deleted-student")
async def remove_orphan_payment(payment_id: str, member: dict = Depends(require("settings:write"))):
    """Takes one fee entry of a deleted student off the lists. It is kept in the backup, like the clean-up does."""
    payment = await erp.db.payments.find_one({"id": payment_id}, {"_id": 0})
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    if await erp.db.students.find_one({"id": payment["student_id"]}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=409, detail="This payment belongs to a student who is still on record, so it cannot be removed")
    await erp.db.deleted_payments.insert_one({**payment, "deleted_by": member["user_id"], "deleted_at": now_iso()})
    await erp.db.payments.delete_one({"id": payment_id})
    await erp.log_activity("fee", f"Fee entry {payment.get('receipt_no', '')} of a deleted student removed by {who(member)}")
    return {"removed": True}


# ---------- One-time clean-up ----------
@router.get("/cleanup")
async def cleanup_preview(_: dict = Depends(require("settings:write"))):
    ids = [s["id"] async for s in erp.db.students.find({}, {"_id": 0, "id": 1})]
    return {"enquiries": await erp.db.enquiries.count_documents({"is_deleted": {"$ne": True}}), "payments": await erp.db.payments.count_documents({"student_id": {"$nin": ids}})}


@router.post("/cleanup")
async def cleanup(member: dict = Depends(require("settings:write"))):
    """Administrator's explicit action: every admission enquiry is taken off all screens (marked deleted), and fee entries left behind by
    deleted students are moved to a backup collection, the same way deleted students are kept."""
    ids = [s["id"] async for s in erp.db.students.find({}, {"_id": 0, "id": 1})]
    stamp = {"is_deleted": True, "deleted_by": member["user_id"], "deleted_at": now_iso()}
    enquiries = (await erp.db.enquiries.update_many({"is_deleted": {"$ne": True}}, {"$set": stamp})).modified_count
    orphans = await erp.db.payments.find({"student_id": {"$nin": ids}}, {"_id": 0}).to_list(20000)
    if orphans:
        await erp.db.deleted_payments.insert_many([{**p, "deleted_by": member["user_id"], "deleted_at": now_iso()} for p in orphans])
        await erp.db.payments.delete_many({"id": {"$in": [p["id"] for p in orphans]}})  # only the rows just copied to deleted_payments
    payments = len(orphans)
    await erp.db.concessions.update_many({"student_id": {"$nin": ids}, "is_deleted": False}, {"$set": {"is_deleted": True, "deleted_at": now_iso()}})
    await erp.log_activity("user", f"Clean-up by {who(member)}: {enquiries} enquiries and {payments} fee entries of deleted students removed")
    return {"enquiries": enquiries, "payments": payments}
