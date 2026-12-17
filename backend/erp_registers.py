"""Simple record registers (one generic CRUD) for the wider ERP modules. Mounted at /api/erp/registers."""
import uuid

from fastapi import APIRouter, Depends, HTTPException

import erp
from erp import CLASSES, PAYMENT_MODES, SECTIONS, now_iso, require

router = APIRouter(prefix="/api/erp")
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
CLS, SEC = "select:" + "|".join(CLASSES), "select:" + "|".join(SECTIONS)

# key: (group, title, description, ["name*|Label|type"]) — types: text, number, money, date, time, textarea, select:a|b
SPEC = {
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
    return data


@router.get("/registers")
async def list_registers(_: dict = Depends(require("register:read"))):
    counts = {r["_id"]: r["n"] async for r in erp.db.registers.aggregate([{"$match": {"is_deleted": False}}, {"$group": {"_id": "$module", "n": {"$sum": 1}}}])}
    return [{"key": k, "group": g, "title": t, "description": d, "count": counts.get(k, 0)} for k, (g, t, d, _f) in SPEC.items()]


@router.get("/registers/{key}")
async def read_register(key: str, _: dict = Depends(require("register:read"))):
    if key not in SPEC:
        raise HTTPException(status_code=404, detail="Unknown module")
    rows = await erp.db.registers.find({"module": key, "is_deleted": False}, {"_id": 0, "module": 0, "is_deleted": 0}).sort("created_at", -1).to_list(5000)
    group, title, description, _f = SPEC[key]
    return {"key": key, "group": group, "title": title, "description": description, "fields": _fields(key), "rows": rows}


@router.post("/registers/{key}")
async def add_record(key: str, body: dict, member: dict = Depends(require("register:write"))):
    row = {"id": str(uuid.uuid4()), "module": key, **_clean(key, body), "is_deleted": False, "created_by": member["user_id"], "created_at": now_iso()}
    await erp.db.registers.insert_one(row.copy())
    return row


@router.put("/registers/{key}/{record_id}")
async def update_record(key: str, record_id: str, body: dict, _: dict = Depends(require("register:write"))):
    done = await erp.db.registers.update_one({"id": record_id, "module": key, "is_deleted": False}, {"$set": _clean(key, body)})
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
    """Monthly present/absent count per student (month = YYYY-MM)."""
    students = await erp.db.students.find({"class_name": class_name, "section": section, "status": {"$ne": "Inactive"}}, {"_id": 0, "id": 1, "name": 1, "roll_no": 1}).sort("roll_no", 1).to_list(500)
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
