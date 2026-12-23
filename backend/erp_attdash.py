"""Attendance dashboards: class-wise student attendance for a day, and staff attendance (daily list, month calendar, trend)."""
import calendar
from datetime import date, datetime

from fastapi import APIRouter, Depends, Query

import erp
from erp import CLASSES, IN_ENV, IST, require, roster, today
from erp_staffatt import campus, public

router = APIRouter(prefix="/api/erp", dependencies=[Depends(erp.use_year)])
DAY = Query(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
MONTH = Query(default="", pattern=r"^(\d{4}-\d{2})?$")


def pct(part: int, whole: int):
    return round(part * 100 / whole, 1) if whole else None


@router.get("/attendance/overview")
async def student_overview(day: str = DAY, _: dict = Depends(require("student:read"))):
    """Per class: students on roll, present, absent and not yet marked on one day."""
    day = day or today()
    students = await roster(status="Active")
    marks = {r["student_id"]: r["status"] async for r in erp.db.attendance.find({"date": day, "student_id": {"$in": [s["id"] for s in students]}}, {"_id": 0, "student_id": 1, "status": 1})}
    rows: dict = {}
    for s in students:
        r = rows.setdefault(s["class_name"], {"class_name": s["class_name"], "total": 0, "present": 0, "absent": 0})
        r["total"] += 1
        if s["id"] in marks:
            r["present" if marks[s["id"]] == "P" else "absent"] += 1
    classes = [{**rows[c], "not_marked": rows[c]["total"] - rows[c]["present"] - rows[c]["absent"], "percent": pct(rows[c]["present"], rows[c]["present"] + rows[c]["absent"])} for c in CLASSES if c in rows]
    present, absent = sum(c["present"] for c in classes), sum(c["absent"] for c in classes)
    return {"date": day, "total": len(students), "present": present, "absent": absent, "not_marked": len(students) - present - absent, "percent": pct(present, present + absent), "classes": classes,
            "activities": await erp.db.activities.find({"kind": "attendance"}, {"_id": 0}).sort("created_at", -1).to_list(6)}


@router.get("/attendance/records")
async def student_records(date_from: str = Query(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$"), date_to: str = Query(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$"), class_name: str = "", section: str = "", status: str = Query(default="", pattern="^(P|A)?$"), _: dict = Depends(require("student:read"))):
    """Every student attendance entry between two dates, newest day first."""
    date_from = date_from or today()
    date_to = max(date_to or date_from, date_from)
    students = {s["id"]: s for s in await roster(class_name, section)}
    search = {"date": {"$gte": date_from, "$lte": date_to}, "student_id": {"$in": list(students)}, **({"status": status} if status else {})}
    rows = await erp.db.attendance.find(search, {"_id": 0}).sort([("date", -1)]).to_list(5000)
    order = {c: i for i, c in enumerate(CLASSES)}
    scanned = [r["student_id"] for r in rows if r.get("check_in")]
    sent = {w["ref_id"]: w["status"] async for w in erp.db.whatsapp_log.find({"kind": "scan", "student_id": {"$in": scanned}, "at": {"$gte": date_from}}, {"_id": 0, "ref_id": 1, "status": 1}).sort("at", 1)} if scanned else {}
    out = [{"date": r["date"], "status": r["status"], "check_in": r.get("check_in"), "check_out": r.get("check_out"),
            "whatsapp_in": sent.get(f"{r['student_id']}:{r['date']}:in", ""), "whatsapp_out": sent.get(f"{r['student_id']}:{r['date']}:out", ""),
            **{k: students[r["student_id"]].get(k, "") for k in ("id", "name", "roll_no", "class_name", "section", "admission_no", "photo_file_id")}} for r in rows]
    out.sort(key=lambda r: (-int(r["date"].replace("-", "")), order.get(r["class_name"], 99), r["section"], int(r["roll_no"]) if str(r["roll_no"]).isdigit() else 9999, r["name"]))
    return {"records": out, "present": sum(1 for r in out if r["status"] == "P"), "absent": sum(1 for r in out if r["status"] != "P"), "truncated": len(rows) == 5000, "campus": await campus()}


def _is_late(row: dict, late_after: str) -> bool:
    return datetime.fromisoformat(row["in"]["time"]).astimezone(IST).strftime("%H:%M") > late_after


@router.get("/staff-attendance/overview")
async def staff_overview(day: str = DAY, month: str = MONTH, _: dict = Depends(require("staffattendance:read"))):
    """Everyone who marks their own attendance: status on one day, a month calendar and a six-month trend."""
    day = day or today()
    month = month or day[:7]
    place = await campus()
    late_after = place.get("late_after") or "09:30"
    people = await erp.db.users.find({"role": {"$in": ["staff", "teacher"]}, **IN_ENV}, {"_id": 0, "user_id": 1, "name": 1, "email": 1, "role": 1}).sort("name", 1).to_list(1000)
    titles = {p["email"].strip().lower(): p async for p in erp.db.staff_members.find({"is_deleted": {"$ne": True}, "email": {"$nin": ["", None]}}, {"_id": 0, "email": 1, "name": 1, "designation": 1})}
    for p in people:
        record = titles.get((p.get("email") or "").lower(), {})
        p["name"], p["designation"] = record.get("name") or p.get("name") or p.get("email", ""), record.get("designation") or ("Teacher" if p["role"] == "teacher" else "Office staff")
    leaves = [l async for l in erp.db.registers.find({"module": "leave_requests", "is_deleted": False, "status": "Approved", "person_type": "Staff"}, {"_id": 0, "person_name": 1, "from_date": 1, "to_date": 1})]

    approved = [l async for l in erp.db.staff_requests.find({"category": "leave", "status": "Approved", "type": {"$ne": "Permission Request"}}, {"_id": 0, "user_id": 1, "from_date": 1, "to_date": 1})]

    def on_leave(person: dict, d: str) -> bool:  # leave approved in the requests panel, or typed in the old Leave Requests register
        if any(l["user_id"] == person["user_id"] and l["from_date"] <= d <= l["to_date"] for l in approved):
            return True
        return any((l.get("person_name") or "").strip().lower() == person["name"].strip().lower() and l["from_date"] <= d <= l["to_date"] for l in leaves)

    start = f"{int(month[:4]) - (1 if int(month[5:]) <= 5 else 0)}-{(int(month[5:]) - 6) % 12 + 1:02d}-01"  # five months before `month`
    rows = await erp.db.staff_attendance.find({"date": {"$gte": min(start, f"{month}-01"), "$lte": max(f"{month}-31", day)}}, {"_id": 0}).to_list(50000)
    by_day: dict = {}
    for r in rows:
        by_day.setdefault(r["date"], {})[r["user_id"]] = r

    def status(person: dict, d: str) -> str:
        row = by_day.get(d, {}).get(person["user_id"])
        if row:
            return "Late" if _is_late(row, late_after) else "Present"
        return "On Leave" if on_leave(person, d) else "Absent"

    def tally(d: str) -> dict:
        t = {"Present": 0, "Late": 0, "Absent": 0, "On Leave": 0}
        for p in people:
            t[status(p, d)] += 1
        return t

    daily = [{"user_id": p["user_id"], "name": p["name"], "designation": p["designation"], "status": status(p, day),
              "record": public(by_day[day][p["user_id"]]) if p["user_id"] in by_day.get(day, {}) else None} for p in people]
    year, mon = int(month[:4]), int(month[5:])
    days = []
    for n in range(1, calendar.monthrange(year, mon)[1] + 1):
        d = f"{month}-{n:02d}"
        worked = d <= today() and bool(by_day.get(d))  # a day counts only when somebody marked attendance
        days.append({"date": d, "weekday": date(year, mon, n).weekday(), **(tally(d) if worked else {}), "marked": worked})
    trend: dict = {}
    for d in sorted(by_day):
        t = tally(d)
        m = trend.setdefault(d[:7], [0, 0])
        m[0] += t["Present"] + t["Late"]; m[1] += len(people) - t["On Leave"]
    counts = tally(day) if people else {"Present": 0, "Late": 0, "Absent": 0, "On Leave": 0}
    return {"date": day, "month": month, "total": len(people), "counts": counts, "late_after": late_after, "daily": daily, "days": days,
            "percent": pct(counts["Present"] + counts["Late"], len(people) - counts["On Leave"]),
            "trend": [{"month": k, "percent": pct(*v)} for k, v in sorted(trend.items())][-6:],
            "recent": [public(r) for r in sorted(rows, key=lambda r: (r.get("out") or r["in"])["time"], reverse=True)[:6]]}
