"""Exam & Result Management: exam setup (subjects, dates, pass marks) and class results worked out from the entered marks."""
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import erp
from erp import CLASSES, now_iso, require, roster, today

router = APIRouter(prefix="/api/erp", dependencies=[Depends(erp.use_year)])
DATE = r"^(\d{4}-\d{2}-\d{2})?$"
TIME = r"^(([01]\d|2[0-3]):[0-5]\d)?$"
TYPES = ["Unit Test", "Periodic", "Mid Term", "Termly", "Half Yearly", "Yearly", "Other"]
SUBJECTS = ["English", "Mathematics", "Science", "Social Studies", "Marathi", "Hindi"]
GRADES = [(90, "A+"), (80, "A"), (70, "B+"), (60, "B"), (50, "C")]


class Subject(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    max_marks: float = Field(gt=0, le=1000)


class ExamIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    class_name: str
    exam_type: str = "Periodic"
    subjects: list[Subject] = Field(min_length=1, max_length=30)
    start_date: str = Field(default="", pattern=DATE)
    end_date: str = Field(default="", pattern=DATE)
    start_time: str = Field(default="", pattern=TIME)
    end_time: str = Field(default="", pattern=TIME)
    total_marks: float = Field(default=100, gt=0, le=1000)
    pass_marks: float = Field(default=35, ge=0, le=1000)
    grade_system: Literal["A+ to F", "Percentage only"] = "A+ to F"
    instructions: str = Field(default="", max_length=1000)
    status: Literal["Draft", "Scheduled", "Ongoing", "Completed"] = "Scheduled"
    result_date: str = Field(default="", pattern=DATE)


def _check(body: ExamIn) -> dict:
    if body.class_name not in CLASSES or body.exam_type not in TYPES:
        raise HTTPException(status_code=422, detail="Unknown class or exam type")
    if body.pass_marks > body.total_marks:
        raise HTTPException(status_code=422, detail="Passing marks cannot be more than total marks")
    if body.start_date and body.end_date and body.end_date < body.start_date:
        raise HTTPException(status_code=422, detail="End date cannot be before the start date")
    names = [s.name.strip().lower() for s in body.subjects]
    if len(set(names)) != len(names):
        raise HTTPException(status_code=422, detail="A subject is listed twice")
    data = body.model_dump()
    data["name"] = data["name"].strip()
    data["subjects"] = [{"name": s["name"].strip(), "max_marks": s["max_marks"]} for s in data["subjects"]]
    return data


def grade(percent: float, pass_percent: float) -> str:
    return next((g for limit, g in GRADES if percent >= limit), "D" if percent >= pass_percent else "F")


@router.get("/exams")
async def list_exams(_: dict = Depends(require("marks:read"))):
    year = await erp.active_year()
    exams = await erp.db.exam_plans.find({"academic_year": year, "is_deleted": False}, {"_id": 0}).sort([("start_date", -1), ("created_at", -1)]).to_list(1000)
    appeared = await erp.db.marks.distinct("student_id", {"academic_year": year})
    return {"exams": exams, "types": TYPES, "subjects": SUBJECTS, "academic_year": year,
            "kpis": {"total": len(exams), "completed": sum(1 for e in exams if e["status"] == "Completed"),
                     "upcoming": sum(1 for e in exams if e["status"] in ("Scheduled", "Ongoing")), "appeared": len(appeared)},
            "activities": await erp.db.activities.find({"kind": "exam"}, {"_id": 0}).sort("created_at", -1).to_list(5)}


async def _same_name(data: dict, year: str, skip: str = "") -> None:
    if await erp.db.exam_plans.find_one({"academic_year": year, "class_name": data["class_name"], "is_deleted": False, "id": {"$ne": skip},
                                         "name": {"$regex": f"^{erp.re.escape(data['name'])}$", "$options": "i"}}):
        raise HTTPException(status_code=409, detail=f"{data['class_name']} already has an exam named {data['name']} in {year}")


@router.post("/exams")
async def create_exam(body: ExamIn, member: dict = Depends(require("exam:manage"))):
    data, year = _check(body), await erp.active_year()
    await _same_name(data, year)
    exam = {"id": str(uuid.uuid4()), **data, "academic_year": year, "published": False, "is_deleted": False, "created_by": member["user_id"], "created_at": now_iso()}
    await erp.db.exam_plans.insert_one(exam.copy())
    await erp.log_activity("exam", f"Exam {'saved as draft' if exam['status'] == 'Draft' else 'created'}: {exam['name']} ({exam['class_name']})")
    return exam


async def _has_marks(exam: dict) -> bool:
    ids = [s["id"] for s in await roster(exam["class_name"], year=exam["academic_year"])]
    return bool(await erp.db.marks.find_one({"academic_year": exam["academic_year"], "exam": exam["name"], "student_id": {"$in": ids}}))


async def _exam(exam_id: str) -> dict:
    exam = await erp.db.exam_plans.find_one({"id": exam_id, "is_deleted": False}, {"_id": 0})
    if not exam:
        raise HTTPException(status_code=404, detail="Exam not found")
    return exam


@router.get("/exams/{exam_id}")
async def read_exam(exam_id: str, _: dict = Depends(require("marks:read"))):
    return await _exam(exam_id)


@router.put("/exams/{exam_id}")
async def update_exam(exam_id: str, body: ExamIn, _: dict = Depends(require("exam:manage"))):
    exam, data = await _exam(exam_id), _check(body)
    await _same_name(data, exam["academic_year"], exam_id)
    if data["name"] != exam["name"] or data["class_name"] != exam["class_name"]:
        if await _has_marks(exam):
            raise HTTPException(status_code=409, detail="Marks are already entered for this exam, so its name and class cannot change")
    await erp.db.exam_plans.update_one({"id": exam_id}, {"$set": {**data, "updated_at": now_iso()}})
    if data["status"] == "Completed" and exam["status"] != "Completed":
        await erp.log_activity("exam", f"Exam completed: {data['name']} ({data['class_name']})")
    return {**exam, **data}


class PublishIn(BaseModel):
    publish: bool


@router.post("/exams/{exam_id}/publish")
async def publish_exam(exam_id: str, body: PublishIn, _: dict = Depends(require("exam:manage"))):
    """Published = parents and students can see this exam's marks in their portal."""
    exam = await _exam(exam_id)
    if body.publish and exam["status"] == "Draft":
        raise HTTPException(status_code=409, detail="A draft exam cannot be published")
    if body.publish and not await _has_marks(exam):
        raise HTTPException(status_code=409, detail="Enter the marks before publishing the result")
    await erp.db.exam_plans.update_one({"id": exam_id}, {"$set": {"published": body.publish, "published_at": now_iso() if body.publish else ""}})
    await erp.log_activity("exam", f"Results {'published' if body.publish else 'hidden from parents'} for {exam['name']} ({exam['class_name']})")
    if body.publish and not exam.get("published"):
        import erp_app  # here, not at the top: erp_app loads the face models
        await erp_app.result_published(exam)
    return {**exam, "published": body.publish}


@router.delete("/exams/{exam_id}")
async def delete_exam(exam_id: str, member: dict = Depends(require("exam:manage"))):
    await _exam(exam_id)
    await erp.db.exam_plans.update_one({"id": exam_id}, {"$set": {"is_deleted": True, "deleted_by": member["user_id"], "deleted_at": now_iso()}})
    return {"deleted": True}


@router.get("/exams/{exam_id}/results")
async def exam_results(exam_id: str, member: dict = Depends(require("marks:read"))):
    """Every student of the exam's class with the marks entered so far. Pass = pass % or more in every subject of the exam."""
    exam = await _exam(exam_id)
    year, scope = exam["academic_year"], await erp.class_scope(member)
    students = [s for s in await roster(exam["class_name"], year=year) if scope is None or (s["class_name"], s["section"]) in scope]
    pass_percent = exam["pass_marks"] * 100 / exam["total_marks"]
    by_student: dict = {}
    async for m in erp.db.marks.find({"academic_year": year, "exam": exam["name"], "student_id": {"$in": [s["id"] for s in students]}}, {"_id": 0}):
        by_student.setdefault(m["student_id"], {})[m["subject"].strip().lower()] = m
    rows, subject_totals = [], {}
    for s in students:
        mine, subjects = by_student.get(s["id"], {}), []
        for sub in exam["subjects"]:
            m = mine.get(sub["name"].lower())
            percent = m["marks"] * 100 / m["max_marks"] if m else None
            subjects.append({"subject": sub["name"], "max_marks": m["max_marks"] if m else sub["max_marks"], "marks": m["marks"] if m else None,
                             "grade": grade(percent, pass_percent) if m else "", "passed": percent >= pass_percent if m else None})
            if m:
                t = subject_totals.setdefault(sub["name"], [0, 0])
                t[0] += m["marks"]; t[1] += m["max_marks"]
        entered = [x for x in subjects if x["marks"] is not None]
        got, out_of = sum(x["marks"] for x in entered), sum(x["max_marks"] for x in entered)
        percent = round(got * 100 / out_of, 1) if out_of else None
        complete = len(entered) == len(subjects)
        rows.append({"id": s["id"], "name": s["name"], "roll_no": s.get("roll_no", ""), "section": s["section"], "admission_no": s["admission_no"], "photo_file_id": s.get("photo_file_id", ""),
                     "subjects": subjects, "total": got, "max": out_of, "percent": percent, "grade": grade(percent, pass_percent) if percent is not None else "",
                     "result": "" if not entered else "Fail" if any(x["passed"] is False for x in entered) else "Pass" if complete else "Incomplete"})
    ranked = sorted((r for r in rows if r["percent"] is not None), key=lambda r: -r["percent"])
    return {"exam": exam, "students": rows, "top": [{"id": r["id"], "name": r["name"], "percent": r["percent"]} for r in ranked[:3]],
            "subject_average": [{"subject": sub["name"], "percent": round(subject_totals[sub["name"]][0] * 100 / subject_totals[sub["name"]][1], 1) if sub["name"] in subject_totals else None} for sub in exam["subjects"]]}


async def migrate_register_exams() -> None:
    """Idempotent: exams once kept in More Modules > Exam Setup move to the exam list."""
    year = await erp.settings_year()
    async for r in erp.db.registers.find({"module": "exams", "is_deleted": False, "moved_to_exams": {"$ne": True}}, {"_id": 0}):
        if r.get("class_name") in CLASSES and not await erp.db.exam_plans.find_one({"source_register_id": r["id"]}):
            total = float(r.get("max_marks") or 100)
            await erp.db.exam_plans.insert_one({"id": str(uuid.uuid4()), "source_register_id": r["id"], "name": r["name"], "class_name": r["class_name"], "exam_type": "Other",
                "subjects": [{"name": n, "max_marks": total} for n in SUBJECTS[:5]], "start_date": r.get("start_date") or "", "end_date": r.get("end_date") or "", "start_time": "", "end_time": "",
                "total_marks": total, "pass_marks": min(float(r.get("pass_marks") or 35), total), "grade_system": "A+ to F", "instructions": "", "status": r.get("status") or "Scheduled", "result_date": "",
                "academic_year": year, "is_deleted": False, "created_by": r.get("created_by", ""), "created_at": r.get("created_at") or now_iso()})
        await erp.db.registers.update_one({"id": r["id"]}, {"$set": {"moved_to_exams": True}})
# Paste this block at the end of backend/erp_exams.py.
# Existing imports in that file already provide uuid, APIRouter, Depends,
# HTTPException, BaseModel, Field, erp, now_iso, require, and today.

class TimetableEntryIn(BaseModel):
    exam_id: str = Field(min_length=1, max_length=80)
    class_name: str = Field(min_length=1, max_length=40)
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    subject: str = Field(min_length=2, max_length=60)
    start_time: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    end_time: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")
    classroom: str = Field(default="", max_length=80)
    assigned_teacher: str = Field(default="", max_length=100)
    status: Literal["Scheduled", "Upcoming", "Completed"] = "Scheduled"


def _timetable_data(body: TimetableEntryIn) -> dict:
    data = body.model_dump()
    data["subject"] = data["subject"].strip()
    data["classroom"] = data["classroom"].strip()
    data["assigned_teacher"] = data["assigned_teacher"].strip()
    if data["end_time"] <= data["start_time"]:
        raise HTTPException(status_code=422, detail="End time must be after start time")
    if data["class_name"] not in CLASSES:
        raise HTTPException(status_code=422, detail="Unknown class")
    return data


@router.get("/exam-timetable")
async def list_exam_timetable(_: dict = Depends(require("marks:read"))):
    year = await erp.active_year()
    rows = await erp.db.exam_timetable.find({"academic_year": year}, {"_id": 0}).sort([("date", 1), ("start_time", 1)]).to_list(2000)
    exams = {x["id"]: x["name"] async for x in erp.db.exam_plans.find({"academic_year": year, "is_deleted": False}, {"_id": 0, "id": 1, "name": 1})}
    for row in rows:
        row["exam_name"] = exams.get(row["exam_id"], "Deleted exam")
    return {"items": rows, "academic_year": year}


@router.post("/exam-timetable")
async def create_exam_timetable(body: TimetableEntryIn, member: dict = Depends(require("exam:manage"))):
    data, year = _timetable_data(body), await erp.active_year()
    exam = await erp.db.exam_plans.find_one({"id": data["exam_id"], "academic_year": year, "is_deleted": False}, {"_id": 0})
    if not exam:
        raise HTTPException(status_code=404, detail="Exam not found for the current academic year")
    if data["class_name"] != exam["class_name"]:
        raise HTTPException(status_code=422, detail="Class must match the selected exam")
    row = {"id": str(uuid.uuid4()), **data, "academic_year": year, "created_by": member["user_id"], "created_at": now_iso()}
    await erp.db.exam_timetable.insert_one(row.copy())
    return {**row, "exam_name": exam["name"]}


@router.put("/exam-timetable/{item_id}")
async def update_exam_timetable(item_id: str, body: TimetableEntryIn, member: dict = Depends(require("exam:manage"))):
    year, data = await erp.active_year(), _timetable_data(body)
    existing = await erp.db.exam_timetable.find_one({"id": item_id, "academic_year": year}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Timetable entry not found")
    exam = await erp.db.exam_plans.find_one({"id": data["exam_id"], "academic_year": year, "is_deleted": False}, {"_id": 0})
    if not exam:
        raise HTTPException(status_code=404, detail="Exam not found for the current academic year")
    if data["class_name"] != exam["class_name"]:
        raise HTTPException(status_code=422, detail="Class must match the selected exam")
    await erp.db.exam_timetable.update_one({"id": item_id, "academic_year": year}, {"$set": {**data, "updated_by": member["user_id"], "updated_at": now_iso()}})
    return {"id": item_id, **data, "academic_year": year, "exam_name": exam["name"]}


@router.delete("/exam-timetable/{item_id}")
async def delete_exam_timetable(item_id: str, _: dict = Depends(require("exam:manage"))):
    year = await erp.active_year()
    result = await erp.db.exam_timetable.delete_one({"id": item_id, "academic_year": year})
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Timetable entry not found")
    return {"deleted": True}