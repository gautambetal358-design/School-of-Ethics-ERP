"""Simple record registers (one generic CRUD) for the wider ERP modules. Mounted at /api/erp/registers."""
import uuid

from fastapi import APIRouter, Depends, HTTPException

import erp
from erp import CLASSES, OPEN_CLASSES, PAYMENT_MODES, PERMS, SECTIONS, fee_context, fee_summary, now_iso, require

router = APIRouter(prefix="/api/erp", dependencies=[Depends(erp.use_year)])
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
CLS, SEC = "select:" + "|".join(OPEN_CLASSES), "select:" + "|".join(SECTIONS)

# key: (group, title, description, ["name*|Label|type"]) — types: text, number, money, date, time, textarea, select:a|b
ADMIN_ONLY = {"institution", "academic_years"}
SPEC = {
    "applications": ("Admission", "Applications & Verification", "Admission applications with document check and approval", ["applicant_name*|Student Name|text", f"class_name*|Class Applied|{CLS}", "parent_name|Parent / Guardian|text", "mobile*|Mobile|text", "application_date*|Application Date|date", "documents*|Documents|select:Pending|Verified|Incomplete", "status*|Status|select:Submitted|Under Review|Approved|Rejected", "remarks|Remarks|textarea"]),
    "transfers": ("Student", "Transfers", "Students transferred out, with leaving certificate number", ["student_name*|Student|text", "admission_no|Admission No.|text", "from_class|Class|text", "to_school|Transferred To|text", "date*|Date|date", "tc_no|Leaving Certificate No.|text", "reason|Reason|textarea"]),
    "curriculum": ("Academics", "Curriculum", "Topics planned per class, subject and term", [f"class_name*|Class|{CLS}", "subject*|Subject|text", "term|Term|text", "topics*|Topics|textarea"]),
    "staff_attendance": ("Attendance", "Staff Attendance", "Daily attendance of teachers and staff", ["date*|Date|date", "staff_name*|Staff Member|text", "status*|Status|select:Present|Absent|Half Day|On Leave", "in_time|In|time", "out_time|Out|time"]),
    "purchase_orders": ("Inventory", "Purchase Orders", "Purchase requests with approval status", ["date*|Date|date", "supplier*|Supplier|text", "item*|Item|text", "quantity|Quantity|number", "amount*|Amount|money", "requested_by|Requested By|text", "status*|Status|select:Pending|Approved|Rejected|Received"]),
    "institution": ("Settings", "Institution Details", "School name, address and registration details (administrator only)", ["name*|School Name|text", "address|Address|text", "phone|Phone|text", "email|Email|text", "principal|Principal|text", "udise|UDISE No.|text", "affiliation|Board / Affiliation|text"]),
    "academic_years": ("Settings", "Academic Years", "Academic years and which one is current (administrator only)", ["name*|Academic Year|text", "start_date|Starts|date", "end_date|Ends|date", "status*|Status|select:Current|Upcoming|Closed"]),
    "departments": ("Academics", "Departments", "Academic departments and their heads", ["name*|Department Name|text", "head|Head of Department|text", "notes|Notes|textarea"]),
    "subjects": ("Academics", "Subjects", "Subjects taught, with code and classes", ["name*|Subject Name|text", "code|Subject Code|text", "department|Department|text", "classes|Classes Taught|text"]),
    "courses": ("Academics", "Courses", "Courses or streams offered", ["name*|Course Name|text", "code|Code|text", "duration|Duration|text", "description|Description|textarea"]),
    "class_sections": ("Academics", "Classes & Sections", "Class teacher, room and capacity per section", [f"class_name*|Class|{CLS}", f"section*|Section|{SEC}", "class_teacher|Class Teacher|text", "room|Room|text", "capacity|Capacity|number"]),
    "leave_requests": ("Attendance", "Leave Requests", "Student and staff leave with approval status", ["person_name*|Name|text", "person_type*|Type|select:Student|Staff", "from_date*|From|date", "to_date*|To|date", "reason|Reason|textarea", "status*|Status|select:Pending|Approved|Rejected"]),
    "exams": ("Examination", "Exam Setup", "Exam schedule, maximum and pass marks", ["name*|Exam Name|text", f"class_name*|Class|{CLS}", "start_date|Start Date|date", "end_date|End Date|date", "max_marks|Maximum Marks|number", "pass_marks|Pass Marks|number", "status*|Status|select:Scheduled|Ongoing|Completed"]),
    "expenses": ("Finance", "Expenses", "School expenses with category and payment mode", ["date*|Date|date", "category*|Category|select:Salary|Maintenance|Utilities|Stationery|Transport|Events|Other", "description*|Description|text", "amount*|Amount|money", "paid_to|Paid To|text", "mode|Payment Mode|select:" + "|".join(PAYMENT_MODES), "reference|Bill / Reference No.|text"]),
    "payroll": ("HR", "Payroll", "Monthly salary records per employee", ["employee_name*|Employee|text", "month*|Month (YYYY-MM)|text", "basic*|Basic Pay|money", "allowances|Allowances|money", "deductions|Deductions|money", "net_pay*|Net Pay|money", "paid_on|Paid On|date", "status*|Status|select:Pending|Paid"]),
    "recruitment": ("HR", "Recruitment", "Open positions and candidates", ["position*|Position|text", "candidate_name*|Candidate|text", "mobile|Mobile|text", "qualification|Qualification|text", "interview_date|Interview Date|date", "status*|Status|select:Applied|Shortlisted|Interviewed|Selected|Rejected"]),
    "timetable": ("Timetable", "Timetable", "Class, teacher and room schedule by period", [f"class_name*|Class|{CLS}", f"section*|Section|{SEC}", "day*|Day|select:" + "|".join(DAYS), "period*|Period No.|number", "start_time|Starts|time", "end_time|Ends|time", "subject*|Subject|text", "teacher|Teacher|text", "room|Room|text"]),
    "books": ("Library", "Books", "Library catalogue", ["title*|Title|text", "author|Author|text", "isbn|ISBN|text", "category|Category|text", "copies|Copies|number", "shelf|Shelf|text"]),
    "book_issues": ("Library", "Issue & Return", "Books issued, returned and fines", ["book_title*|Book|text", "issued_to*|Issued To|text", "issue_date*|Issue Date|date", "due_date|Due Date|date", "return_date|Returned On|date", "fine|Fine|money", "status*|Status|select:Issued|Returned"]),
    "vehicles": ("Transport", "Vehicles & Drivers", "School vehicles with driver details", ["vehicle_no*|Vehicle No.|text", "type|Type|text", "capacity|Seats|number", "driver_name|Driver|text", "driver_mobile|Driver Mobile|text", "route|Route|text"]),
    "routes": ("Transport", "Routes", "Routes, stops and fares", ["name*|Route Name|text", "stops|Stops|textarea", "fare|Monthly Fare|money", "vehicle_no|Vehicle No.|text"]),
    "hostel_rooms": ("Hostel", "Rooms", "Hostel rooms and occupancy", ["room_no*|Room No.|text", "block|Block|text", "type|Type|text", "capacity|Beds|number", "occupied|Occupied|number", "monthly_fee|Monthly Fee|money"]),
    "hostel_allocations": ("Hostel", "Room Allocation", "Which student stays in which room", ["student_name*|Student|text", "room_no*|Room No.|text", "from_date|From|date", "to_date|To|date", "status*|Status|select:Active|Vacated"]),
    "hostel_visitors": ("Hostel", "Visitors", "Hostel visitor log", ["visitor_name*|Visitor|text", "student_name*|Student|text", "relation|Relation|text", "date*|Date|date", "in_time|In|time", "out_time|Out|time"]),
    "mess_menu": ("Hostel", "Mess Menu", "Weekly mess menu", ["day*|Day|select:" + "|".join(DAYS + ["Sunday"]), "breakfast|Breakfast|text", "lunch|Lunch|text", "dinner|Dinner|text"]),
    "lessons": ("LMS", "Lessons", "Lesson notes and links per class", ["title*|Lesson Title|text", f"class_name*|Class|{CLS}", "subject*|Subject|text", "date|Date|date", "link|Link to Material|text", "description|Notes|textarea"]),
    "assignments": ("LMS", "Assignments & Quizzes", "Homework, assignments and quizzes", ["title*|Title|text", "kind*|Type|select:Assignment|Quiz|Homework", f"class_name*|Class|{CLS}", "subject*|Subject|text", "due_date|Due Date|date", "max_marks|Maximum Marks|number", "description|Instructions|textarea"]),
    "notices": ("Communication", "Notices & Announcements", "Notice board for students, parents and staff", ["title*|Title|text", "audience*|For|select:Everyone|Students|Parents|Staff", "date*|Date|date", "message*|Message|textarea"]),
    "assets": ("Inventory", "Assets & Stock", "School assets and stock on hand", ["name*|Item|text", "category|Category|text", "quantity*|Quantity|number", "location|Location|text", "purchase_date|Purchased On|date", "value|Value|money", "condition|Condition|select:Good|Needs Repair|Damaged"]),
    "suppliers": ("Inventory", "Suppliers", "Supplier contacts", ["name*|Supplier|text", "contact_person|Contact Person|text", "mobile|Mobile|text", "email|Email|text", "address|Address|text", "items|Items Supplied|text"]),
    "purchases": ("Inventory", "Purchases", "Purchase records with bill numbers", ["date*|Date|date", "supplier*|Supplier|text", "item*|Item|text", "quantity|Quantity|number", "amount*|Amount|money", "bill_no|Bill No.|text"]),
}


# Taken off the More Modules page at the school's request (their own screens or not used). The records are kept.
HIDDEN_GROUPS = {"Academics", "Attendance", "Inventory", "Examination", "Finance", "HR", "Library", "Hostel", "LMS", "Communication"}
HIDDEN_KEYS = {"applications"}


def _fields(key: str) -> list[dict]:
    out = []
    for spec in SPEC[key][3]:
        name, label, kind = spec.split("|", 2)
        field = {"name": name.rstrip("*"), "label": label, "required": name.endswith("*"), "type": kind.split(":")[0]}
        if field["type"] == "select":
            field["options"] = kind.split(":", 1)[1].split("|")
        out.append(field)
    return out


def _clean(key: str, body: dict) -> dict:
    if key not in SPEC:
        raise HTTPException(status_code=404, detail="Unknown module")
    data = {}
    for f in _fields(key):
        value = body.get(f["name"], "")
        value = "" if value is None else value
        if f["type"] in ("number", "money"):
            try:
                value = float(value) if value != "" else ""
            except (TypeError, ValueError):
                raise HTTPException(status_code=422, detail=f"{f['label']} must be a number")
            if value != "" and value < 0:
                raise HTTPException(status_code=422, detail=f"{f['label']} cannot be negative")
        else:
            value = str(value).strip()[:2000]
            if f["type"] == "select" and value and value not in f["options"]:
                raise HTTPException(status_code=422, detail=f"Unknown value for {f['label']}")
        if f["required"] and value == "":
            raise HTTPException(status_code=422, detail=f"{f['label']} is required")
        data[f["name"]] = value
    if key == "payroll":  # net pay is always worked out, never typed
        data["net_pay"] = (data["basic"] or 0) + (data["allowances"] or 0) - (data["deductions"] or 0)
    return data


def _allowed(key: str, member: dict) -> None:
    if key in ADMIN_ONLY and "user:manage" not in PERMS[member["role"]]:
        raise HTTPException(status_code=403, detail="Only an administrator can change this")


async def _timetable_clash(data: dict, record_id: str = "") -> None:
    async for r in erp.db.registers.find({"module": "timetable", "is_deleted": False, "day": data["day"], "period": data["period"], "id": {"$ne": record_id}}, {"_id": 0}):
        if r["class_name"] == data["class_name"] and r["section"] == data["section"]:
            raise HTTPException(status_code=409, detail=f"{r['class_name']} - {r['section']} already has {r['subject']} in this period")
        if data["teacher"] and r.get("teacher", "").lower() == data["teacher"].lower():
            raise HTTPException(status_code=409, detail=f"{r['teacher']} is already teaching {r['class_name']} - {r['section']} in this period")
        if data["room"] and r.get("room", "").lower() == data["room"].lower():
            raise HTTPException(status_code=409, detail=f"Room {r['room']} is already used by {r['class_name']} - {r['section']} in this period")


@router.get("/registers")
async def list_registers(_: dict = Depends(require("register:read"))):
    counts = {r["_id"]: r["n"] async for r in erp.db.registers.aggregate([{"$match": {"is_deleted": False}}, {"$group": {"_id": "$module", "n": {"$sum": 1}}}])}
    return [{"key": k, "group": g, "title": t, "description": d, "count": counts.get(k, 0)} for k, (g, t, d, _f) in SPEC.items() if g not in HIDDEN_GROUPS and k not in HIDDEN_KEYS]


@router.get("/registers/{key}")
async def read_register(key: str, _: dict = Depends(require("register:read"))):
    if key not in SPEC:
        raise HTTPException(status_code=404, detail="Unknown module")
    rows = await erp.db.registers.find({"module": key, "is_deleted": False}, {"_id": 0, "module": 0, "is_deleted": 0}).sort("created_at", -1).to_list(5000)
    group, title, description, _f = SPEC[key]
    return {"key": key, "group": group, "title": title, "description": description, "fields": _fields(key), "rows": rows}


@router.post("/registers/{key}")
async def add_record(key: str, body: dict, member: dict = Depends(require("register:write"))):
    data = _clean(key, body)
    _allowed(key, member)
    if key == "timetable":
        await _timetable_clash(data)
    row = {"id": str(uuid.uuid4()), "module": key, **data, "is_deleted": False, "created_by": member["user_id"], "created_at": now_iso()}
    await erp.db.registers.insert_one(row.copy())
    return row


@router.put("/registers/{key}/{record_id}")
async def update_record(key: str, record_id: str, body: dict, member: dict = Depends(require("register:write"))):
    data = _clean(key, body)
    _allowed(key, member)
    if key == "timetable":
        await _timetable_clash(data, record_id)
    done = await erp.db.registers.update_one({"id": record_id, "module": key, "is_deleted": False}, {"$set": data})
    if not done.matched_count:
        raise HTTPException(status_code=404, detail="Record not found")
    return {"id": record_id}


@router.delete("/registers/{key}/{record_id}")
async def delete_record(key: str, record_id: str, _: dict = Depends(require("register:delete"))):
    done = await erp.db.registers.update_one({"id": record_id, "module": key, "is_deleted": False}, {"$set": {"is_deleted": True, "deleted_at": now_iso()}})
    if not done.matched_count:
        raise HTTPException(status_code=404, detail="Record not found")
    return {"deleted": True}


@router.get("/attendance/report")
async def attendance_report(class_name: str, section: str, month: str, _: dict = Depends(require("attendance:read"))):
    await erp.check_scope(_, class_name, section)
    """Monthly present/absent count per student (month = YYYY-MM)."""
    students = await erp.roster(class_name, section, active_only=True)
    tally: dict = {}
    async for r in erp.db.attendance.find({"student_id": {"$in": [s["id"] for s in students]}, "date": {"$gte": f"{month}-01", "$lte": f"{month}-31"}}, {"_id": 0, "student_id": 1, "status": 1}):
        t = tally.setdefault(r["student_id"], {"P": 0, "A": 0})
        t[r["status"]] += 1
    rows = []
    for s in students:
        t = tally.get(s["id"], {"P": 0, "A": 0})
        total = t["P"] + t["A"]
        rows.append({**s, "present": t["P"], "absent": t["A"], "percent": round(t["P"] * 100 / total, 1) if total else None})
    return {"rows": rows}


async def _module_rows(key: str, query: dict | None = None) -> list[dict]:
    return await erp.db.registers.find({"module": key, "is_deleted": False, **(query or {})}, {"_id": 0}).to_list(5000)


@router.get("/notifications")
async def notifications(_: dict = Depends(require("dashboard:read"))):
    db = erp.db
    structures, paid, conc = await fee_context()
    students = await erp.roster(active_only=True)
    overdue = sum(1 for s in students if fee_summary(structures.get(s["class_name"], []), paid.get(s["id"], 0), conc.get(s["id"], 0))["overdue"] > 0)
    items = [
        (await db.enquiries.count_documents({"stage": {"$in": [None, "New"]}, "is_deleted": {"$ne": True}}) if "admission:read" in erp.perms_of(_) else 0, "new admission enquiries to follow up", "/erp/admissions"),
        (overdue, "students with overdue fees", "/erp/fees"),
        (await db.cert_applications.count_documents({"status": "Pending", **erp.IN_ENV}) if "certificate:decide" in erp.perms_of(_) else 0, "certificate applications waiting for your approval", "/erp/certificates"),
        (await db.cert_applications.count_documents({"status": "Approved", **erp.IN_ENV}) if "certificate:apply" in erp.perms_of(_) else 0, "approved certificates ready to issue and print", "/erp/certificates?status=Approved"),
        (await db.staff_requests.count_documents({"status": "Pending", **erp.IN_ENV}) if "request:decide" in erp.perms_of(_) else 0, "staff leave and other requests to decide", "/erp/requests"),
        (await db.users.count_documents({"role": "pending", "env": {"$in": [erp.ENV, None]}}) if "user:manage" in erp.perms_of(_) else 0, "people waiting for ERP access", "/erp/users"),
    ]
    return [{"count": n, "text": text, "link": link} for n, text, link in items if n]


@router.get("/reports")
async def reports(_: dict = Depends(require("report:read"))):
    db = erp.db
    months: dict = {}
    year = await erp.active_year()
    async for p in db.payments.find({"academic_year": year}, {"_id": 0, "date": 1, "amount": 1}):
        months.setdefault(p["date"][:7], {"collected": 0, "expenses": 0})["collected"] += p["amount"]
    for e in await _module_rows("expenses"):
        months.setdefault(e["date"][:7], {"collected": 0, "expenses": 0})["expenses"] += e["amount"] or 0
    structures, paid, conc = await fee_context()
    students = await erp.roster(active_only=True)
    class_of = {s["id"]: s["class_name"] for s in students}
    outstanding = sum(fee_summary(structures.get(s["class_name"], []), paid.get(s["id"], 0), conc.get(s["id"], 0))["outstanding"] for s in students)
    results: dict = {}
    async for m in db.marks.find({"academic_year": year}, {"_id": 0, "student_id": 1, "exam": 1, "marks": 1, "max_marks": 1}):
        if m["student_id"] in class_of:
            r = results.setdefault((class_of[m["student_id"]], m["exam"]), {"got": 0, "max": 0, "students": set()})
            r["got"] += m["marks"]; r["max"] += m["max_marks"]; r["students"].add(m["student_id"])
    att = {r["_id"]: r async for r in db.attendance.aggregate([{"$match": {"academic_year": year}}, {"$group": {"_id": "$class_name", "p": {"$sum": {"$cond": [{"$eq": ["$status", "P"]}, 1, 0]}}, "n": {"$sum": 1}}}])}
    counts = {r["_id"]: r["n"] async for r in db.registers.aggregate([{"$match": {"is_deleted": False}}, {"$group": {"_id": "$module", "n": {"$sum": 1}}}])}
    return {
        "finance": {"months": [{"month": k, **months[k], "net": months[k]["collected"] - months[k]["expenses"]} for k in sorted(months)], "outstanding": outstanding,
                    "collected": sum(m["collected"] for m in months.values()), "expenses": sum(m["expenses"] for m in months.values())},
        "academic": [{"class_name": c, "exam": e, "students": len(r["students"]), "average": round(r["got"] * 100 / r["max"], 1)} for (c, e), r in sorted(results.items(), key=lambda x: (CLASSES.index(x[0][0]), x[0][1]))],
        "attendance": [{"class_name": c, "percent": round(att[c]["p"] * 100 / att[c]["n"], 1), "days_marked": att[c]["n"]} for c in CLASSES if c in att],
        "operational": [{"label": label, "count": n} for label, n in [
            ("Students", len(students)), ("Teachers & staff", await db.staff_members.count_documents({"is_deleted": {"$ne": True}})), ("Admission enquiries", await db.enquiries.count_documents({"is_deleted": {"$ne": True}})),
            ("Library books", counts.get("books", 0)), ("Books issued", len(await _module_rows("book_issues", {"status": "Issued"}))), ("Vehicles", counts.get("vehicles", 0)),
            ("Hostel rooms", counts.get("hostel_rooms", 0)), ("Assets & stock items", counts.get("assets", 0)), ("Notices", counts.get("notices", 0))]],
    }
