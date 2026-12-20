"""Downloadable reports (Excel and PDF) for the ERP modules. Mounted at /api/erp/reports/..."""
import io
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from fpdf import FPDF
from fpdf.fonts import FontFace
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from starlette.concurrency import run_in_threadpool

import erp
from erp import CLASSES, IST, fee_context, fee_summary, require, today
from erp_registers import SPEC, _fields

router = APIRouter(prefix="/api/erp", dependencies=[Depends(erp.use_year)])
FONTS = Path(__file__).parent / "fonts"
_DATE_PATTERN = r"^(\d{4}-\d{2}-\d{2})?$"
ORDER = {c: i for i, c in enumerate(CLASSES)}


def _class_query(f: dict) -> dict:
    return {k: f[k] for k in ("class_name", "section") if f[k]}


def _in_range(value: str, f: dict) -> bool:
    day = (value or "")[:10]
    return (not f["date_from"] or day >= f["date_from"]) and (not f["date_to"] or day <= f["date_to"])


async def _students(f: dict, extra: dict | None = None) -> list[dict]:
    return await erp.roster(f["class_name"], f["section"], active_only=bool(extra))


def _cls(s: dict) -> str:
    return f"{s['class_name']} - {s['section']}"


async def students_report(f):
    head = ["Admission No.", "Roll No.", "Student Name", "Class", "Gender", "Date of Birth", "Father", "Mother", "Mobile", "Email", "Address", "Admission Date", "Status"]
    return head, [[s["admission_no"], s.get("roll_no"), s["name"], _cls(s), s.get("gender"), s.get("dob"), s.get("father_name"), s.get("mother_name"), s.get("mobile"),
                   s.get("email"), s.get("address"), s.get("admission_date"), s["status"]] for s in await _students(f)]


async def register_report(f):
    head = ["Reg. No.", "Student's Full Name", "Father", "Mother", "Date of Birth", "Birth Place", "Religion", "Caste", "Category", "Aadhaar No.", "Admission Date", "Class", "Previous School", "Status"]
    return head, [[s["admission_no"], s["name"], s.get("father_name"), s.get("mother_name"), s.get("dob"), s.get("birth_place"), s.get("religion"), s.get("caste"), s.get("caste_category"),
                   s.get("aadhaar_no"), s.get("admission_date"), _cls(s), s.get("previous_school"), s["status"]] for s in await _students(f)]


async def enquiries_report(f):
    rows = await erp.db.enquiries.find({"is_deleted": {"$ne": True}}, {"_id": 0}).sort("created_at", -1).to_list(5000)
    return ["Received", "Parent / Guardian", "Phone", "Class Asked", "Message", "Stage", "Note"], [
        [r["created_at"][:10], r["name"], r.get("phone"), r.get("programme"), r.get("message"), r.get("stage") or "New", r.get("note")] for r in rows if _in_range(r["created_at"], f)]


async def payments_report(f):
    people = {s["id"]: s for s in await _students(f)}
    rows = await erp.db.payments.find({"academic_year": await erp.active_year()}, {"_id": 0}).sort("date", -1).to_list(20000)
    out = [[p["receipt_no"], p["date"], people[p["student_id"]]["admission_no"], people[p["student_id"]]["name"], _cls(people[p["student_id"]]), p["mode"], p.get("reference"), p["amount"], p.get("collected_by")]
           for p in rows if p["student_id"] in people and _in_range(p["date"], f)]
    return ["Receipt No.", "Date", "Admission No.", "Student", "Class", "Mode", "Reference", "Amount", "Collected By"], out


async def _fee_rows(f):
    structures, paid, conc = await fee_context()
    for s in await _students(f, {"status": {"$ne": "Inactive"}}):
        yield s, fee_summary(structures.get(s["class_name"], []), paid.get(s["id"], 0), conc.get(s["id"], 0))


async def fees_report(f):
    head = ["Admission No.", "Student", "Class", "Mobile", "Total Fees", "Paid", "Concession", "Outstanding", "Overdue", "Next Due Date"]
    return head, [[s["admission_no"], s["name"], _cls(s), s.get("mobile"), x["total"], x["paid"], x["concession"], x["outstanding"], x["overdue"], x["next_due"]] async for s, x in _fee_rows(f)]


async def defaulters_report(f):
    head = ["Admission No.", "Student", "Class", "Mobile", "Overdue Amount", "Overdue Since", "Total Outstanding"]
    return head, [[s["admission_no"], s["name"], _cls(s), s.get("mobile"), x["overdue"], x["overdue_since"], x["outstanding"]] async for s, x in _fee_rows(f) if x["overdue"] > 0]


async def concessions_report(f):
    rows = await erp.db.concessions.find({"is_deleted": False, "academic_year": await erp.active_year()}, {"_id": 0}).sort("created_at", -1).to_list(5000)
    return ["Date", "Admission No.", "Student", "Class", "Reason", "Amount", "Approved By"], [
        [r["date"], r.get("admission_no"), r.get("student_name"), r.get("class_label"), r.get("reason"), r["amount"], r.get("approved_by")] for r in rows if _in_range(r["date"], f)]


async def attendance_report(f):
    students = await _students(f, {"status": {"$ne": "Inactive"}})
    day = {**({"$gte": f["date_from"]} if f["date_from"] else {}), **({"$lte": f["date_to"]} if f["date_to"] else {})}
    tally: dict = {}
    async for r in erp.db.attendance.find({"academic_year": await erp.active_year(), "student_id": {"$in": [s["id"] for s in students]}, **({"date": day} if day else {})}, {"_id": 0, "student_id": 1, "status": 1}):
        tally.setdefault(r["student_id"], {"P": 0, "A": 0})[r["status"]] += 1
    out = []
    for s in students:
        t = tally.get(s["id"], {"P": 0, "A": 0})
        days = t["P"] + t["A"]
        out.append([s["admission_no"], s.get("roll_no"), s["name"], _cls(s), t["P"], t["A"], days, f"{round(t['P'] * 100 / days, 1)}%" if days else "Not marked"])
    return ["Admission No.", "Roll No.", "Student", "Class", "Present", "Absent", "Days Marked", "Attendance"], out


async def marks_report(f):
    people = {s["id"]: s for s in await _students(f)}
    rows = await erp.db.marks.find({"academic_year": await erp.active_year(), "student_id": {"$in": list(people)}}, {"_id": 0}).sort([("exam", 1), ("subject", 1)]).to_list(50000)
    rows.sort(key=lambda m: (ORDER.get(people[m["student_id"]]["class_name"], 99), people[m["student_id"]]["section"], m["exam"], people[m["student_id"]]["name"], m["subject"]))
    return ["Class", "Exam", "Admission No.", "Student", "Subject", "Marks", "Maximum", "Percent"], [
        [_cls(people[m["student_id"]]), m["exam"], people[m["student_id"]]["admission_no"], people[m["student_id"]]["name"], m["subject"], m["marks"], m["max_marks"],
         f"{round(m['marks'] * 100 / m['max_marks'], 1)}%" if m["max_marks"] else ""] for m in rows]


async def staff_report(f):
    rows = await erp.db.staff_members.find({"is_deleted": {"$ne": True}}, {"_id": 0}).sort("name", 1).to_list(2000)
    return ["Employee No.", "Name", "Category", "Designation", "Mobile", "Email", "Qualification", "Joining Date", "Subjects", "Class Teacher Of", "Status"], [
        [r.get("employee_no"), r["name"], r["category"], r.get("designation"), r.get("mobile"), r.get("email"), r.get("qualification"), r.get("joining_date"), ", ".join(r.get("subjects") or []), r.get("class_teacher_of"), r["status"]] for r in rows]


async def certificates_report(f):
    people = {s["id"]: s for s in await _students(f)}
    rows = await erp.db.issued_certificates.find({}, {"_id": 0}).sort("created_at", -1).to_list(10000)
    return ["Issued On", "Certificate No.", "Certificate", "Admission No.", "Student", "Class", "Issued By"], [
        [r["issued_on"], r["number"], r["kind"], people[r["student_id"]]["admission_no"], people[r["student_id"]]["name"], _cls(people[r["student_id"]]), r.get("issued_by")]
        for r in rows if r["student_id"] in people and _in_range(r["issued_on"], f)]


def _ist(stamp) -> str:
    return datetime.fromisoformat(stamp["time"]).astimezone(IST).strftime("%I:%M:%S %p") if stamp else ""


def _where(stamp) -> str:
    if not stamp:
        return ""
    away = "" if stamp.get("distance_m") is None else f" ({stamp['distance_m']} m from school)"
    return f"{stamp['lat']:.6f}, {stamp['lng']:.6f}{away}"


async def staff_attendance_report(f):
    day = {"$gte": f["date_from"] or "0000", "$lte": f["date_to"] or "9999"}
    rows = await erp.db.staff_attendance.find({"date": day}, {"_id": 0}).sort([("date", -1), ("name", 1)]).to_list(20000)
    return ["Date", "Name", "Employee No.", "Role", "Check-In Time", "Check-In Location", "Check-Out Time", "Check-Out Location"], [
        [r["date"], r["name"], r.get("employee_no"), r.get("role"), _ist(r.get("in")), _where(r.get("in")), _ist(r.get("out")), _where(r.get("out"))] for r in rows]


ADMIN_ONLY = {"staff_attendance"}  # colleagues' locations are for administrators only
# key: (group, title, builder, which filters apply)
BUILT_IN = {
    "students": ("Students", "Student List", students_report, "class"),
    "general_register": ("Students", "General Register", register_report, "class"),
    "certificates": ("Students", "Certificates Issued", certificates_report, "class,dates"),
    "enquiries": ("Admissions", "Admission Enquiries", enquiries_report, "dates"),
    "payments": ("Fees & Finance", "Fee Payments Received", payments_report, "class,dates"),
    "fees": ("Fees & Finance", "Student Fee Balances", fees_report, "class"),
    "defaulters": ("Fees & Finance", "Fee Defaulters (Overdue)", defaulters_report, "class"),
    "concessions": ("Fees & Finance", "Fee Concessions", concessions_report, "dates"),
    "attendance": ("Attendance", "Student Attendance Summary", attendance_report, "class,dates"),
    "marks": ("Examinations", "Exam Marks", marks_report, "class"),
    "staff": ("Teachers & Staff", "Teachers & Staff List", staff_report, ""),
    "staff_attendance": ("Teachers & Staff", "Staff Attendance (time and location)", staff_attendance_report, "dates"),
}
_DATE_FIELDS = ("date", "application_date", "issue_date", "from_date", "paid_on", "purchase_date")


def _register_filters(key: str) -> str:
    names = [fld["name"] for fld in _fields(key)]
    return ",".join(x for x in ("class" if "class_name" in names else "", "dates" if any(d in names for d in _DATE_FIELDS) else "") if x)


async def register_rows(key: str, f: dict):
    fields = _fields(key)
    names = [fld["name"] for fld in fields]
    date_field = next((d for d in _DATE_FIELDS if d in names), None)
    query = {"module": key, "is_deleted": False, **({"class_name": f["class_name"]} if f["class_name"] and "class_name" in names else {}),
             **({"section": f["section"]} if f["section"] and "section" in names else {})}
    rows = await erp.db.registers.find(query, {"_id": 0}).sort("created_at", -1).to_list(10000)
    return [fld["label"] for fld in fields], [[r.get(n) for n in names] for r in rows if not date_field or _in_range(r.get(date_field) or "", f) or not r.get(date_field)]


@router.get("/reports/catalog")
async def catalog(member: dict = Depends(require("report:read"))):
    out = [{"key": k, "group": g, "title": t, "filters": flt} for k, (g, t, _b, flt) in BUILT_IN.items() if k not in ADMIN_ONLY or member["role"] == "admin"]
    return out + [{"key": f"register:{k}", "group": g if g not in ("Student", "Admission", "Finance", "Examination") else {"Student": "Students", "Admission": "Admissions", "Finance": "Fees & Finance", "Examination": "Examinations"}[g],
                   "title": t, "filters": _register_filters(k)} for k, (g, t, _d, _f) in SPEC.items()]


def _text(value) -> str:
    if value is None or value == "":
        return ""
    if isinstance(value, float) and value.is_integer():
        return f"{int(value):,}"
    return str(value)


def make_xlsx(title: str, subtitle: str, head: list[str], rows: list[list]) -> bytes:
    book = Workbook()
    sheet = book.active
    sheet.title = title[:31].replace("/", "-")
    sheet.append(["School of Ethics"]); sheet.append([title]); sheet.append([subtitle]); sheet.append([])
    sheet["A1"].font = Font(bold=True, size=14)
    sheet["A2"].font = Font(bold=True, size=12)
    sheet.append(head)
    for cell in sheet[5]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1583D8")
        cell.alignment = Alignment(vertical="center", wrap_text=True)
    for row in rows:
        # A leading =, +, - or @ would be run as a formula by Excel; keep typed text as text.
        sheet.append([f"'{v}" if isinstance(v, str) and v[:1] in "=+-@" else v for v in row])
    for i, name in enumerate(head, start=1):
        widest = max([len(name)] + [len(_text(r[i - 1])) for r in rows[:500]])
        sheet.column_dimensions[get_column_letter(i)].width = min(max(widest + 2, 10), 45)
    sheet.freeze_panes = "A6"
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


class _Pdf(FPDF):
    def footer(self):
        self.set_y(-10)
        self.set_font("noto", size=8)
        self.set_text_color(110, 110, 110)
        self.cell(0, 6, f"School of Ethics ERP  ·  Page {self.page_no()} of {{nb}}", align="C")


def make_pdf(title: str, subtitle: str, head: list[str], rows: list[list]) -> bytes:
    pdf = _Pdf(orientation="L" if len(head) > 6 else "P", format="A4")
    for style, weight in (("", "Regular"), ("B", "Bold")):
        pdf.add_font("noto", style, str(FONTS / f"NotoSans-{weight}.ttf"))
        pdf.add_font("deva", style, str(FONTS / f"NotoSansDevanagari-{weight}.ttf"))
    pdf.set_fallback_fonts(["deva"])  # Marathi names and addresses
    pdf.set_text_shaping(True)
    pdf.set_margins(10, 10, 10)
    pdf.set_auto_page_break(True, margin=14)
    pdf.add_page()
    pdf.set_font("noto", "B", 16)
    pdf.set_text_color(15, 76, 129)
    pdf.cell(0, 8, "School of Ethics", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("noto", "", 8)
    pdf.set_text_color(90, 90, 90)
    pdf.cell(0, 5, "S.R.105/2, Kapasi Road, Kangaon, Th. Hinganghat, Dist. Wardha - 442304", new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)
    pdf.set_font("noto", "B", 12)
    pdf.set_text_color(20, 20, 20)
    pdf.cell(0, 7, title, new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("noto", "", 8)
    pdf.set_text_color(90, 90, 90)
    pdf.cell(0, 5, subtitle, new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)
    pdf.set_text_color(20, 20, 20)
    size = 8 if len(head) <= 9 else 7 if len(head) <= 12 else 6
    pdf.set_font("noto", "", size)
    if not rows:
        pdf.cell(0, 8, "No records for this selection.")
        return bytes(pdf.output())
    weights = [min(max(max([len(name)] + [len(_text(r[i])) for r in rows[:300]]), 5), 34) for i, name in enumerate(head)]
    with pdf.table(col_widths=tuple(weights), line_height=size * 0.55, padding=1, text_align="LEFT", borders_layout="ALL",
                   headings_style=FontFace(emphasis="BOLD", color=255, fill_color=(21, 131, 216)), cell_fill_color=(243, 248, 253), cell_fill_mode="ROWS") as table:
        table.row(head)
        for row in rows:
            table.row([_text(v) for v in row])
    return bytes(pdf.output())


@router.get("/reports/export")
async def export_report(key: str, fmt: str = Query(pattern="^(xlsx|pdf)$"), class_name: str = "", section: str = "",
                        date_from: str = Query(default="", pattern=_DATE_PATTERN),
                        date_to: str = Query(default="", pattern=_DATE_PATTERN),
                        member: dict = Depends(require("report:read"))):
    if key in ADMIN_ONLY and member["role"] != "admin":
        raise HTTPException(status_code=403, detail="Only an administrator can download this report")
    f = {"class_name": class_name if class_name in CLASSES else "", "section": section, "date_from": date_from, "date_to": date_to}
    if key in BUILT_IN:
        _group, title, builder, _flt = BUILT_IN[key]
        head, rows = await builder(f)
    elif key.startswith("register:") and key[9:] in SPEC:
        title = SPEC[key[9:]][1]
        head, rows = await register_rows(key[9:], f)
    else:
        raise HTTPException(status_code=404, detail="Unknown report")
    parts = [f"Academic year {await erp.active_year()}", f"Generated on {today()}", f"{len(rows)} records"]
    if f["class_name"]:
        parts.append(f"Class: {f['class_name']}{' - ' + section if section else ''}")
    if date_from or date_to:
        parts.append(f"Dates: {date_from or 'start'} to {date_to or 'today'}")
    subtitle = "  ·  ".join(parts)
    data = await run_in_threadpool(make_xlsx if fmt == "xlsx" else make_pdf, title, subtitle, head, rows)
    name = f"{title.lower().replace(' ', '-').replace('&', 'and').replace('(', '').replace(')', '')}-{today()}.{fmt}"
    media = "application/pdf" if fmt == "pdf" else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    return Response(content=data, media_type=media, headers={"Content-Disposition": f'attachment; filename="{name}"'})
