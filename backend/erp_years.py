"""Year-wise enrolment: all-years student search, year results and promotion to the next academic year."""
import re
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import erp
from erp import next_class, following_year, log_activity, now_iso, require, roster, years_of

router = APIRouter(prefix="/api/erp", dependencies=[Depends(erp.use_year)])


@router.get("/students-history")
async def all_years_search(q: str, _: dict = Depends(require("student:read"))):
    """Search by name or admission number and list every academic year the student was enrolled."""
    if len(q.strip()) < 2:
        raise HTTPException(status_code=422, detail="Type at least 2 letters")
    rx = {"$regex": re.escape(q.strip()), "$options": "i"}
    students = await erp.db.students.find({"$or": [{"name": rx}, {"admission_no": rx}]}, {"_id": 0, "id": 1, "name": 1, "admission_no": 1, "mobile": 1, "status": 1,
                                                                                         "academic_year": 1, "class_name": 1, "section": 1, "roll_no": 1}).sort("name", 1).to_list(100)
    return [{"id": s["id"], "name": s["name"], "admission_no": s["admission_no"], "mobile": s.get("mobile", ""), "status": s["status"], "years": await years_of(s)} for s in students]


# ---------- Results and promotion (administrator) ----------
async def _percent(student_ids: list[str], year: str) -> dict:
    totals: dict = {}
    async for m in erp.db.marks.find({"academic_year": year, "student_id": {"$in": student_ids}}, {"_id": 0, "student_id": 1, "marks": 1, "max_marks": 1}):
        t = totals.setdefault(m["student_id"], [0, 0])
        t[0] += m["marks"]; t[1] += m["max_marks"]
    return {k: round(v[0] * 100 / v[1], 1) for k, v in totals.items() if v[1]}


@router.get("/promotion")
async def promotion_list(class_name: str = "", section: str = "", _: dict = Depends(require("promotion:manage"))):
    year = await erp.active_year()
    students = [s for s in await roster(class_name, section, active_only=True) if not s.get("past_year")]  # still studying in this year
    ids = [s["id"] for s in students]
    results = {r["student_id"]: r async for r in erp.db.results.find({"academic_year": year, "student_id": {"$in": ids}}, {"_id": 0})}
    percent = await _percent(ids, year)
    rows = [{"id": s["id"], "name": s["name"], "admission_no": s["admission_no"], "class_name": s["class_name"], "section": s["section"], "roll_no": s.get("roll_no", ""),
             "percent": percent.get(s["id"]), "result": results.get(s["id"], {}).get("result", ""), "published": bool(results.get(s["id"], {}).get("published"))} for s in students]
    return {"academic_year": year, "next_year": following_year(year), "students": rows}


class ResultEntry(BaseModel):
    student_id: str
    result: Literal["Pass", "Fail"]


class ResultsIn(BaseModel):
    entries: list[ResultEntry] = Field(min_length=1, max_length=2000)
    publish: bool = False


@router.put("/results")
async def save_results(body: ResultsIn, admin: dict = Depends(require("promotion:manage"))):
    year = await erp.active_year()
    allowed = {s["id"] for s in await roster() if not s.get("past_year")}
    saved = 0
    for e in body.entries:
        if e.student_id in allowed:
            await erp.db.results.update_one({"student_id": e.student_id, "academic_year": year},
                                            {"$set": {"result": e.result, "published": body.publish, "decided_by": admin["user_id"], "updated_at": now_iso()},
                                             "$setOnInsert": {"id": str(uuid.uuid4())}}, upsert=True)
            saved += 1
    if saved and body.publish:
        await log_activity("exam", f"Final result published for {saved} students ({year})")
    return {"saved": saved, "published": body.publish}


class PromoteIn(BaseModel):
    student_ids: list[str] = Field(min_length=1, max_length=2000)
    stream: str = Field(default="", max_length=20)


@router.post("/promotion")
async def promote(body: PromoteIn, admin: dict = Depends(require("promotion:manage"))):
    """Closes this year's enrolment and opens next year's: passed students move up a class, failed students repeat."""
    year = await erp.active_year()
    target = following_year(year)
    done = {"promoted": 0, "repeated": 0, "passed_out": 0, "skipped": []}
    for sid in body.student_ids:
        s = await erp.db.students.find_one({"id": sid, "academic_year": year}, {"_id": 0})
        r = await erp.db.results.find_one({"student_id": sid, "academic_year": year, "published": True}, {"_id": 0})
        if not s or not r:
            done["skipped"].append(sid)  # already moved on, or the result is not published
            continue
        new_class = next_class(s["class_name"], body.stream) if r["result"] == "Pass" else s["class_name"]
        last_class = s["class_name"].startswith("Class 12")
        if r["result"] == "Pass" and last_class:  # finished school: stays in this year as a passed-out student
            await erp.db.students.update_one({"id": sid}, {"$set": {"status": "Inactive", "remarks": f"Passed out in {year}"}})
            done["passed_out"] += 1
        else:
            await erp.db.enrollments.update_one({"student_id": sid, "academic_year": year}, {"$setOnInsert": {
                "id": str(uuid.uuid4()), "student_id": sid, "academic_year": year, "class_name": s["class_name"], "section": s["section"], "roll_no": s.get("roll_no", ""),
                "result": r["result"], "closed_by": admin["user_id"], "created_at": now_iso()}}, upsert=True)
            moved = await erp.db.students.update_one({"id": sid, "academic_year": year}, {"$set": {"academic_year": target, "class_name": new_class}})
            if not moved.modified_count:
                done["skipped"].append(sid)
                continue
            done["promoted" if r["result"] == "Pass" else "repeated"] += 1
        await erp.db.results.update_one({"student_id": sid, "academic_year": year}, {"$set": {"promoted": True}})
        await log_activity("student", f"{s['name']}: {'promoted to ' + new_class if r['result'] == 'Pass' and not last_class else 'passed out' if last_class and r['result'] == 'Pass' else 'repeats ' + s['class_name']} for {target}", sid)
    return {**done, "next_year": target}
