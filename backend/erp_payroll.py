"""Payroll & Expenses: salary structures, monthly staff salaries worked out from staff attendance, salary approval + payment,
expense claims with approval, and the monthly payroll / annual expense reports.
Administrators enter and approve (payroll:write); the principal can only view (payroll:read). Nobody else sees salaries."""
import calendar
import re
import uuid
from typing import Literal, Optional

import requests
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from pydantic import BaseModel, Field
from pymongo.errors import DuplicateKeyError
from starlette.concurrency import run_in_threadpool

import erp
from erp import IN_ENV, MAX_BYTES, MIME_TYPES, log_activity, now_iso, require, today
from erp_attdash import _is_late
from erp_reports import make_pdf, make_xlsx
from erp_staffatt import campus
from storage import APP_NAME, get_object, put_object

router = APIRouter(prefix="/api/erp/payroll", dependencies=[Depends(erp.use_year)])
MONTH = r"^\d{4}-(0[1-9]|1[0-2])$"
DAY = r"^\d{4}-\d{2}-\d{2}$"
CATEGORIES = ["Academic", "Administration", "Events", "Infrastructure", "Maintenance", "Office", "Transport", "Utilities", "Other"]
PARTS = ("basic", "hra", "allowances", "pf", "tds", "other_deductions")
NO_ID = {"_id": 0}


def month_label(month: str) -> str:
    return f"{calendar.month_name[int(month[5:])]} {month[:4]}"


def months_back(month: str, count: int) -> list[str]:
    y, m = int(month[:4]), int(month[5:])
    out = []
    for _ in range(count):
        out.append(f"{y}-{m:02d}")
        y, m = (y - 1, 12) if m == 1 else (y, m - 1)
    return out[::-1]


async def staff_or_404(staff_id: str) -> dict:
    person = await erp.db.staff_members.find_one({"id": staff_id, "is_deleted": {"$ne": True}}, {"_id": 0, "photo_path": 0})
    if not person:
        raise HTTPException(status_code=404, detail="Staff member not found")
    return person


async def login_of(person: dict) -> Optional[str]:
    """The user id whose check-ins belong to this staff record (linked by staff_id, else by the same email)."""
    user = await erp.db.users.find_one({"staff_id": person["id"], **IN_ENV}, {"_id": 0, "user_id": 1})
    if not user and (person.get("email") or "").strip():
        user = await erp.db.users.find_one({"verified_emails": person["email"].strip().lower(), **IN_ENV}, {"_id": 0, "user_id": 1})
    return user["user_id"] if user else None


async def attendance_of(person: dict, months: list[str]) -> dict:
    """Per month: working days (every day of the month), present, late, approved leave and absent days.
    Days after today and days before the joining date are not counted as absent. Without a login there are no check-ins, so nothing is cut."""
    user_id = await login_of(person)
    late_after = (await campus()).get("late_after") or "09:30"
    rows, leaves = {}, []
    if user_id:
        async for r in erp.db.staff_attendance.find({"user_id": user_id, "date": {"$gte": f"{months[0]}-01", "$lte": f"{months[-1]}-31"}}, NO_ID):
            rows[r["date"]] = r
        leaves = [l async for l in erp.db.staff_requests.find({"user_id": user_id, "category": "leave", "status": "Approved", "type": {"$ne": "Permission Request"}}, {"_id": 0, "from_date": 1, "to_date": 1})]
    out, now, joined = {}, today(), person.get("joining_date") or ""
    for month in months:
        total = calendar.monthrange(int(month[:4]), int(month[5:]))[1]
        t = {"month": month, "working_days": total, "present": 0, "late": 0, "leave": 0, "absent": 0, "tracked": bool(user_id)}
        for n in range(1, total + 1):
            d = f"{month}-{n:02d}"
            if d in rows:
                t["present"] += 1
                t["late"] += 1 if _is_late(rows[d], late_after) else 0
            elif user_id and joined <= d <= now:
                t["leave" if any(l["from_date"] <= d <= l["to_date"] for l in leaves) else "absent"] += 1
        counted = t["present"] + t["leave"] + t["absent"]
        t["percent"] = round(t["present"] * 100 / counted, 1) if counted else None
        out[month] = t
    return out


def work_out(parts: dict, working_days: int, absent: float) -> dict:
    gross = parts["basic"] + parts["hra"] + parts["allowances"]
    cut = round(gross * absent / working_days) if working_days else 0
    deductions = parts["pf"] + parts["tds"] + parts["other_deductions"]
    return {"gross": gross, "absence_cut": cut, "total_deductions": deductions + cut, "net": max(0, round(gross - cut - deductions))}


# ---------- Salary structures ----------
class StructureIn(BaseModel):
    department: Literal["Teaching", "Non-Teaching"]
    designation: str = Field(min_length=2, max_length=80)
    basic: float = Field(ge=0, le=10_000_000)
    hra: float = Field(default=0, ge=0, le=10_000_000)
    allowances: float = Field(default=0, ge=0, le=10_000_000)
    pf: float = Field(default=0, ge=0, le=10_000_000)
    tds: float = Field(default=0, ge=0, le=10_000_000)
    other_deductions: float = Field(default=0, ge=0, le=10_000_000)


def _key(designation: str) -> str:
    return re.sub(r"\s+", " ", designation.strip().lower())


@router.get("/structures")
async def structures(_: dict = Depends(require("payroll:read"))):
    return {"structures": await erp.db.salary_structures.find({}, NO_ID | {"key": 0}).sort([("department", -1), ("basic", -1)]).to_list(500)}


@router.post("/structures")
async def save_structure(body: StructureIn, structure_id: str = "", _: dict = Depends(require("payroll:write"))):
    data = {**body.model_dump(), "designation": body.designation.strip(), "key": _key(body.designation)}
    twin = await erp.db.salary_structures.find_one({"key": data["key"], "id": {"$ne": structure_id}})
    if twin:
        raise HTTPException(status_code=409, detail=f"A salary structure for {twin['designation']} already exists. Edit that one.")
    if structure_id:
        done = await erp.db.salary_structures.update_one({"id": structure_id}, {"$set": data})
        if not done.matched_count:
            raise HTTPException(status_code=404, detail="Salary structure not found")
    else:
        structure_id = str(uuid.uuid4())
        await erp.db.salary_structures.insert_one({"id": structure_id, **data, "created_at": now_iso()})
    return {"id": structure_id}


@router.delete("/structures/{structure_id}")
async def delete_structure(structure_id: str, _: dict = Depends(require("payroll:write"))):
    done = await erp.db.salary_structures.delete_one({"id": structure_id})
    if not done.deleted_count:
        raise HTTPException(status_code=404, detail="Salary structure not found")
    return {"deleted": True}


# ---------- Staff salary ----------
@router.get("/staff")
async def payroll_staff(_: dict = Depends(require("payroll:read"))):
    people = await erp.db.staff_members.find({"is_deleted": {"$ne": True}, "status": {"$nin": ["Inactive", "Draft"]}}, {"_id": 0, "id": 1, "name": 1, "employee_no": 1, "designation": 1, "department": 1, "category": 1}).sort("name", 1).to_list(2000)
    return {"staff": people, "categories": CATEGORIES}


@router.get("/prefill")
async def prefill(staff_id: str, month: str = Query(pattern=MONTH), _: dict = Depends(require("payroll:read"))):
    """Everything the Add Salary screen shows for one person and month: attendance, six months of history and the starting amounts."""
    person = await staff_or_404(staff_id)
    history = await attendance_of(person, months_back(month, 6))
    saved = await erp.db.salaries.find_one({"staff_id": staff_id, "month": month}, NO_ID)
    structure = await erp.db.salary_structures.find_one({"key": _key(person.get("designation") or "")}, NO_ID) if person.get("designation") else None
    amounts = {k: (structure or {}).get(k, 0) for k in PARTS} if structure else {**{k: 0 for k in PARTS}, "basic": person.get("salary") or 0}
    return {"staff": {**{k: person.get(k, "") for k in ("id", "name", "employee_no", "designation", "department", "category", "photo_version")}, "has_photo": bool(person.get("photo_version"))},
            "attendance": history[month], "history": list(history.values()), "amounts": amounts, "from_structure": bool(structure), "saved": saved}


class SalaryIn(BaseModel):
    staff_id: str
    month: str = Field(pattern=MONTH)
    basic: float = Field(ge=0, le=10_000_000)
    hra: float = Field(default=0, ge=0, le=10_000_000)
    allowances: float = Field(default=0, ge=0, le=10_000_000)
    pf: float = Field(default=0, ge=0, le=10_000_000)
    tds: float = Field(default=0, ge=0, le=10_000_000)
    other_deductions: float = Field(default=0, ge=0, le=10_000_000)
    absent_days: Optional[float] = Field(default=None, ge=0, le=31)  # blank = the absent days found in Staff Attendance
    remarks: str = Field(default="", max_length=500)


@router.post("/salaries")
async def save_salary(body: SalaryIn, member: dict = Depends(require("payroll:write"))):
    """Adds the month's salary of one person, or corrects it while it is not yet paid."""
    if body.month > today()[:7]:
        raise HTTPException(status_code=422, detail="Salary cannot be added for a future month")
    person = await staff_or_404(body.staff_id)
    att = (await attendance_of(person, [body.month]))[body.month]
    absent = min(att["absent"] if body.absent_days is None else body.absent_days, att["working_days"])
    parts = {k: getattr(body, k) for k in PARTS}
    data = {**parts, **work_out(parts, att["working_days"], absent), "attendance": att, "absent_days": absent, "absent_edited": absent != att["absent"], "remarks": body.remarks.strip(),
            "name": person["name"], "employee_no": person.get("employee_no", ""), "designation": person.get("designation", ""), "department": person.get("department", ""), "category": person.get("category", ""),
            "status": "Pending", "payment": None, "decision_remarks": "", "updated_at": now_iso(), "updated_by": member["user_id"]}
    current = await erp.db.salaries.find_one({"staff_id": body.staff_id, "month": body.month}, NO_ID)
    if current and current["status"] == "Paid":
        raise HTTPException(status_code=409, detail=f"The {month_label(body.month)} salary of {person['name']} is already paid and cannot be changed")
    if current:
        await erp.db.salaries.update_one({"id": current["id"]}, {"$set": data})
        return {"id": current["id"], "net": data["net"], "updated": True}
    salary = {"id": str(uuid.uuid4()), "staff_id": body.staff_id, "month": body.month, **data, "created_at": now_iso(), "created_by": member["user_id"]}
    try:
        await erp.db.salaries.insert_one(salary.copy())
    except DuplicateKeyError:
        raise HTTPException(status_code=409, detail="This salary was just added by someone else. Open it from the list.")
    await log_activity("payroll", f"Salary added: {person['name']} for {month_label(body.month)}")
    return {"id": salary["id"], "net": salary["net"], "updated": False}


def _public(s: dict) -> dict:
    payment = s.get("payment")
    return {**s, "payment": {k: v for k, v in payment.items() if k != "path"} | {"has_proof": bool(payment.get("path"))} if payment else None}


@router.get("/salaries")
async def list_salaries(month: str = Query(default="", pattern=r"^(\d{4}-(0[1-9]|1[0-2]))?$"), status: Literal["", "Pending", "Paid", "Rejected"] = "", _: dict = Depends(require("payroll:read"))):
    search = {**({"month": month} if month else {}), **({"status": status} if status else {})}
    rows = await erp.db.salaries.find(search, NO_ID).sort([("month", -1), ("name", 1)]).to_list(5000)
    return {"salaries": [_public(s) for s in rows]}


async def salary_or_404(salary_id: str) -> dict:
    salary = await erp.db.salaries.find_one({"id": salary_id}, NO_ID)
    if not salary:
        raise HTTPException(status_code=404, detail="Salary record not found")
    return salary


@router.get("/salaries/{salary_id}")
async def get_salary(salary_id: str, _: dict = Depends(require("payroll:read"))):
    salary = await salary_or_404(salary_id)
    person = await erp.db.staff_members.find_one({"id": salary["staff_id"]}, {"_id": 0, "photo_version": 1})
    return {**_public(salary), "has_photo": bool((person or {}).get("photo_version")), "photo_version": (person or {}).get("photo_version", "")}


async def _store(file: UploadFile, folder: str) -> dict:
    data = await file.read()
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    if ext not in MIME_TYPES:
        raise HTTPException(status_code=415, detail="Use a PDF or a JPG, PNG or WEBP image")
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="File is too large (8 MB maximum)")
    try:
        saved = await run_in_threadpool(put_object, f"{APP_NAME}/{folder}/{uuid.uuid4()}.{ext}", data, MIME_TYPES[ext])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="File storage is unavailable. Try again shortly.")
    return {"path": saved["path"], "type": MIME_TYPES[ext], "name": re.sub(r"[^\w.\- ]", "_", file.filename)[-80:]}


async def _send(stored: Optional[dict]) -> Response:
    if not stored or not stored.get("path"):
        raise HTTPException(status_code=404, detail="No file attached")
    try:
        data, _type = await run_in_threadpool(get_object, stored["path"])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="File storage is unavailable. Try again shortly.")
    return Response(content=data, media_type=stored["type"], headers={"Content-Disposition": "inline"})


@router.post("/salaries/{salary_id}/pay")
async def approve_and_pay(salary_id: str, mode: Literal["Cash", "NEFT", "Cheque", "UPI"] = Form(...), reference: str = Form(..., min_length=2, max_length=60), paid_on: str = Form(..., pattern=DAY),
                          remarks: str = Form(default="", max_length=500), file: Optional[UploadFile] = File(default=None), member: dict = Depends(require("payroll:write"))):
    """Approves a pending salary and records how it was paid (cash voucher, or NEFT / cheque / UPI reference) in one step."""
    salary = await salary_or_404(salary_id)
    if paid_on > today():
        raise HTTPException(status_code=422, detail="The payment date cannot be in the future")
    proof = await _store(file, f"payroll/{salary_id}") if file and file.filename else {}
    payment = {"mode": mode, "reference": reference.strip(), "paid_on": paid_on, **proof}
    done = await erp.db.salaries.update_one({"id": salary_id, "status": "Pending"}, {"$set": {"status": "Paid", "payment": payment, "decision_remarks": remarks.strip(), "decided_by": member["user_id"],
                                                                                              "decided_by_name": member.get("name") or member.get("email", ""), "decided_at": now_iso()}})
    if not done.modified_count:
        raise HTTPException(status_code=409, detail=f"This salary is already {salary['status'].lower()}")
    await log_activity("payroll", f"Salary paid: {salary['name']} for {month_label(salary['month'])} ({mode})")
    return {"status": "Paid"}


class Decision(BaseModel):
    action: Literal["approve", "reject"]
    remarks: str = Field(default="", max_length=500)


@router.post("/salaries/{salary_id}/reject")
async def reject_salary(salary_id: str, body: Decision, member: dict = Depends(require("payroll:write"))):
    if not body.remarks.strip():
        raise HTTPException(status_code=422, detail="Write the reason for rejecting this salary")
    done = await erp.db.salaries.update_one({"id": salary_id, "status": "Pending"}, {"$set": {"status": "Rejected", "decision_remarks": body.remarks.strip(), "decided_by": member["user_id"], "decided_at": now_iso()}})
    if not done.modified_count:
        raise HTTPException(status_code=409, detail="Only a pending salary can be rejected")
    return {"status": "Rejected"}


@router.get("/salaries/{salary_id}/proof")
async def payment_proof(salary_id: str, _: dict = Depends(require("payroll:read"))):
    return await _send((await salary_or_404(salary_id)).get("payment"))


@router.delete("/salaries/{salary_id}")
async def delete_salary(salary_id: str, member: dict = Depends(require("payroll:write"))):
    salary = await salary_or_404(salary_id)
    if salary["status"] == "Paid":
        raise HTTPException(status_code=409, detail="A paid salary cannot be deleted")
    await erp.db.deleted_salaries.insert_one({**salary, "deleted_at": now_iso(), "deleted_by": member["user_id"]})
    await erp.db.salaries.delete_one({"id": salary_id})
    return {"deleted": True}


# ---------- Expenses ----------
@router.post("/expenses")
async def add_expense(date: str = Form(..., pattern=DAY), category: str = Form(...), description: str = Form(..., min_length=3, max_length=200), amount: float = Form(..., gt=0, le=100_000_000),
                      remarks: str = Form(default="", max_length=500), file: Optional[UploadFile] = File(default=None), member: dict = Depends(require("payroll:write"))):
    if category not in CATEGORIES:
        raise HTTPException(status_code=422, detail="Choose an expense category")
    if date > today():
        raise HTTPException(status_code=422, detail="The expense date cannot be in the future")
    expense_id = str(uuid.uuid4())
    bill = await _store(file, f"expenses/{expense_id}") if file and file.filename else None
    expense = {"id": expense_id, "expense_no": f"EXP-{await erp.next_number('expense'):04d}", "date": date, "category": category, "description": description.strip(), "amount": round(amount, 2), "remarks": remarks.strip(),
               "bill": bill, "status": "Pending", "decision_remarks": "", "submitted_by": member["user_id"], "submitted_by_name": member.get("name") or member.get("email", ""), "created_at": now_iso()}
    await erp.db.expenses.insert_one(expense.copy())
    await log_activity("payroll", f"Expense added: {expense['description']} ({expense['expense_no']})")
    return {"id": expense_id, "expense_no": expense["expense_no"]}


@router.get("/expenses")
async def list_expenses(status: Literal["", "Pending", "Approved", "Rejected"] = "", _: dict = Depends(require("payroll:read"))):
    rows = await erp.db.expenses.find({}, NO_ID).sort([("date", -1), ("created_at", -1)]).to_list(5000)
    counts = {s: sum(1 for r in rows if r["status"] == s) for s in ("Pending", "Approved", "Rejected")}
    return {"expenses": [{**{k: v for k, v in r.items() if k != "bill"}, "has_bill": bool(r.get("bill"))} for r in rows if not status or r["status"] == status], "counts": counts, "categories": CATEGORIES}


@router.post("/expenses/{expense_id}/decision")
async def decide_expense(expense_id: str, body: Decision, member: dict = Depends(require("payroll:write"))):
    if body.action == "reject" and not body.remarks.strip():
        raise HTTPException(status_code=422, detail="Write the reason for rejecting this expense")
    status = "Approved" if body.action == "approve" else "Rejected"
    done = await erp.db.expenses.update_one({"id": expense_id, "status": "Pending"}, {"$set": {"status": status, "decision_remarks": body.remarks.strip(), "decided_by": member["user_id"],
                                                                                              "decided_by_name": member.get("name") or member.get("email", ""), "decided_at": now_iso()}})
    if not done.modified_count:
        raise HTTPException(status_code=409 if await erp.db.expenses.find_one({"id": expense_id}) else 404, detail="This expense is not waiting for approval")
    return {"status": status}


@router.get("/expenses/{expense_id}/bill")
async def expense_bill(expense_id: str, _: dict = Depends(require("payroll:read"))):
    expense = await erp.db.expenses.find_one({"id": expense_id}, NO_ID)
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")
    return await _send(expense.get("bill"))


@router.delete("/expenses/{expense_id}")
async def delete_expense(expense_id: str, member: dict = Depends(require("payroll:write"))):
    expense = await erp.db.expenses.find_one({"id": expense_id}, NO_ID)
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")
    if expense["status"] == "Approved":
        raise HTTPException(status_code=409, detail="An approved expense cannot be deleted")
    await erp.db.deleted_expenses.insert_one({**expense, "deleted_at": now_iso(), "deleted_by": member["user_id"]})
    await erp.db.expenses.delete_one({"id": expense_id})
    return {"deleted": True}


# ---------- Dashboard and reports ----------
async def _trend(month: str) -> list[dict]:
    months = months_back(month, 6)
    rows = await erp.db.salaries.find({"month": {"$in": months}, "status": {"$ne": "Rejected"}}, {"_id": 0, "month": 1, "net": 1, "total_deductions": 1}).to_list(20000)
    return [{"month": m, "label": calendar.month_abbr[int(m[5:])], "salary": sum(r["net"] for r in rows if r["month"] == m), "deductions": sum(r["total_deductions"] for r in rows if r["month"] == m)} for m in months]


@router.get("/overview")
async def overview(month: str = Query(default="", pattern=r"^(\d{4}-(0[1-9]|1[0-2]))?$"), _: dict = Depends(require("payroll:read"))):
    month = month or today()[:7]
    salaries = await erp.db.salaries.find({"month": month}, NO_ID).sort("updated_at", -1).to_list(5000)
    expenses = await erp.db.expenses.find({"date": {"$gte": f"{month}-01", "$lte": f"{month}-31"}}, {"_id": 0, "amount": 1, "status": 1}).to_list(5000)
    return {"month": month, "total_staff": await erp.db.staff_members.count_documents({"is_deleted": {"$ne": True}, "status": {"$nin": ["Inactive", "Draft"]}}),
            "month_payroll": sum(s["net"] for s in salaries if s["status"] != "Rejected"), "expenses": sum(e["amount"] for e in expenses if e["status"] == "Approved"),
            "pending_salaries": await erp.db.salaries.count_documents({"status": "Pending"}), "pending_expenses": await erp.db.expenses.count_documents({"status": "Pending"}),
            "trend": await _trend(month), "recent": [_public(s) for s in salaries[:6]]}


async def _monthly(month: str, department: str) -> dict:
    rows = [s for s in await erp.db.salaries.find({"month": month, "status": {"$ne": "Rejected"}}, NO_ID).sort("name", 1).to_list(5000) if not department or s.get("category") == department]
    return {"month": month, "rows": [_public(s) for s in rows], "staff": len(rows), "payroll": sum(s["net"] for s in rows), "paid": sum(1 for s in rows if s["status"] == "Paid"),
            "pending": sum(1 for s in rows if s["status"] == "Pending"), "trend": await _trend(month)}


def _download(fmt: str, title: str, subtitle: str, head: list[str], rows: list[list], name: str) -> Response:
    data = (make_xlsx if fmt == "xlsx" else make_pdf)(title, subtitle, head, rows)
    media = "application/pdf" if fmt == "pdf" else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    return Response(content=data, media_type=media, headers={"Content-Disposition": f'attachment; filename="{name}.{fmt}"'})


@router.get("/reports/monthly")
async def monthly_report(month: str = Query(pattern=MONTH), department: Literal["", "Teaching", "Non-Teaching"] = "", fmt: Literal["", "pdf", "xlsx"] = "", _: dict = Depends(require("payroll:read"))):
    report = await _monthly(month, department)
    if not fmt:
        return report
    head = ["Employee ID", "Staff Name", "Designation", "Type", "Present", "Absent", "Basic", "HRA", "Allowances", "Gross", "Absence Cut", "PF", "TDS", "Other Ded.", "Net Salary", "Status", "Paid On", "Mode", "Reference"]
    rows = [[s["employee_no"], s["name"], s["designation"], s["category"], s["attendance"]["present"], s["absent_days"], s["basic"], s["hra"], s["allowances"], s["gross"], s["absence_cut"], s["pf"], s["tds"], s["other_deductions"],
             s["net"], s["status"], (s["payment"] or {}).get("paid_on", ""), (s["payment"] or {}).get("mode", ""), (s["payment"] or {}).get("reference", "")] for s in report["rows"]]
    subtitle = f"{month_label(month)}  ·  {department or 'All staff'}  ·  {report['staff']} staff  ·  Total net salary Rs. {report['payroll']:,.0f}  ·  Generated on {today()}"
    return await run_in_threadpool(_download, fmt, "Monthly Payroll Report", subtitle, head, rows, f"payroll-{month}")


@router.get("/reports/annual")
async def annual_report(year: str = Query(pattern=r"^\d{4}$"), fmt: Literal["", "pdf", "xlsx"] = "", _: dict = Depends(require("payroll:read"))):
    """Approved expenses of a calendar year by category and by month, with the salaries paid shown separately."""
    expenses = await erp.db.expenses.find({"status": "Approved", "date": {"$gte": f"{year}-01-01", "$lte": f"{year}-12-31"}}, NO_ID | {"bill": 0}).sort("date", 1).to_list(20000)
    total = sum(e["amount"] for e in expenses)
    by_category = [{"category": c, "amount": a, "percent": round(a * 100 / total, 1) if total else 0} for c in CATEGORIES if (a := sum(e["amount"] for e in expenses if e["category"] == c))]
    by_month = [{"month": f"{year}-{m:02d}", "label": calendar.month_abbr[m], "amount": sum(e["amount"] for e in expenses if e["date"][5:7] == f"{m:02d}")} for m in range(1, 13)]
    salaries = sum([s["net"] async for s in erp.db.salaries.find({"status": "Paid", "month": {"$gte": f"{year}-01", "$lte": f"{year}-12"}}, {"_id": 0, "net": 1})])
    if not fmt:
        return {"year": year, "total": total, "by_category": by_category, "by_month": by_month, "count": len(expenses), "salaries_paid": salaries}
    head = ["Expense No.", "Date", "Category", "Description", "Amount", "Submitted By", "Approved By", "Remarks"]
    rows = [[e["expense_no"], e["date"], e["category"], e["description"], e["amount"], e.get("submitted_by_name", ""), e.get("decided_by_name", ""), e.get("remarks", "")] for e in expenses]
    subtitle = f"Year {year}  ·  {len(expenses)} approved expenses  ·  Total Rs. {total:,.0f}  ·  Salaries paid Rs. {salaries:,.0f}  ·  Generated on {today()}"
    return await run_in_threadpool(_download, fmt, "Annual Expense Report", subtitle, head, rows, f"expenses-{year}")
