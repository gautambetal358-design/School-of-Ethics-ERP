"""Teacher app field work: admission enquiries collected on visits, mobilization visit reports and surveys.
Mounted at /api/erp/app. Teachers and office staff do the work (field:work); the principal and administrator see everyone's (field:report)."""
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import erp
from erp import IN_ENV, current_member, now_iso, perms_of, require, today
from erp_app import notify, users_with
from erp_staffatt import staff_record

router = APIRouter(prefix="/api/erp/app")
DAY = r"^(\d{4}-\d{2}-\d{2})?$"
ACTIVITIES = ["Visit Households", "Share Brochure", "Collect Feedback", "Register Interested Parents"]
RATING = ["Very poor", "Poor", "Average", "Good", "Very good"]
SURVEYS = {
    "parent_satisfaction": ("Parent Satisfaction Survey", "Help us improve our services", [
        "Overall, how satisfied are you with the school?", "Quality of teaching", "Communication from teachers and office", "Discipline and safety of children", "Value for the fees paid"]),
    "school_facilities": ("School Facilities Survey", "Classrooms, playground, transport and more", [
        "Classrooms and furniture", "Drinking water and toilets", "Playground and sports", "Digital classroom / computers", "School bus and transport"]),
    "parent_feedback": ("Parent Feedback Survey", "What parents think about their child's progress", [
        "My child is happy to come to school", "My child's studies are improving", "Homework is suitable for my child", "Teachers listen to my concerns", "I would recommend this school to others"]),
    "education_awareness": ("Education Awareness Survey", "For families met during village visits", [
        "Importance given to regular schooling at home", "Awareness of English-medium / CBSE-pattern education", "Awareness of government scholarships and schemes", "Interest in admitting children to School of Ethics", "Willingness to attend a school visit or meeting"]),
}


async def who(member: dict) -> str:
    return (await staff_record(member)).get("name") or member.get("name") or member.get("email", "")


def sees_all(member: dict) -> bool:
    return "field:report" in perms_of(member)


async def field_member(member: dict = Depends(current_member)) -> dict:
    if not perms_of(member) & {"field:work", "field:report"}:
        raise HTTPException(status_code=403, detail="Not allowed")
    return member


def mine_or_all(member: dict) -> dict:
    return {**IN_ENV, **({} if sees_all(member) else {"user_id": member["user_id"]})}


# ---------- Generate Admission Enquiry ----------
class FieldEnquiry(BaseModel):
    student_name: str = Field(min_length=2, max_length=120)
    parent_name: str = Field(min_length=2, max_length=100)
    mobile: str = Field(pattern=r"^[+\d][\d\s-]{8,16}$")
    programme: str = Field(min_length=2, max_length=100)  # interested class
    village: str = Field(default="", max_length=120)
    previous_school: str = Field(default="", max_length=160)
    remarks: str = Field(default="", max_length=800)
    follow_up_date: str = Field(default="", pattern=DAY)


@router.post("/enquiries")
async def generate_enquiry(body: FieldEnquiry, member: dict = Depends(require("field:work"))):
    """Saved straight into the same list as website enquiries: ERP > Admissions > Online Admission Enquiries."""
    if body.programme not in erp.OPEN_CLASSES:
        raise HTTPException(status_code=422, detail="Choose the interested class")
    name = await who(member)
    doc = {"id": str(uuid.uuid4()), "enquiry_no": f"ENQ-{await erp.next_number('enquiry'):04d}", "name": body.parent_name.strip(), "student_name": body.student_name.strip(),
           "phone": body.mobile.strip(), "email": "", "programme": body.programme, "source": "Teacher App", "reference_name": name, "message": body.remarks.strip(),
           "village": body.village.strip(), "previous_school": body.previous_school.strip(), "follow_up_date": body.follow_up_date, "stage": "New", "note": "", "priority": "Normal",
           "history": [], "added_by": member["user_id"], "collected_by": member["user_id"], "env": erp.ENV, "created_at": now_iso()}
    await erp.db.enquiries.insert_one(doc.copy())
    text = f"{name} collected an enquiry: {doc['student_name']} ({doc['programme']}), {doc['village'] or 'area not given'}."
    await notify(await users_with("admin", "staff"), "request", "New Admission Enquiry", text, f"/erp/admissions/{doc['id']}")
    await notify(await users_with("principal"), "request", "New Admission Enquiry", text, "/erp/field?tab=report")  # the principal sees counts, not contact details
    return {"id": doc["id"], "enquiry_no": doc["enquiry_no"]}


@router.get("/enquiries")
async def my_enquiries(member: dict = Depends(field_member)):
    """A teacher's own collected enquiries with their current status (no other enquiries, no office notes)."""
    query = {"source": "Teacher App", "is_deleted": {"$ne": True}, **({} if sees_all(member) else {"collected_by": member["user_id"]})}
    rows = await erp.db.enquiries.find(query, {"_id": 0, "id": 1, "enquiry_no": 1, "student_name": 1, "name": 1, "programme": 1, "village": 1, "follow_up_date": 1, "stage": 1, "created_at": 1, "reference_name": 1}).sort("created_at", -1).to_list(500)
    return {"enquiries": [{**r, "stage": r.get("stage") or "New"} for r in rows], "classes": erp.OPEN_CLASSES, "class_groups": [{"name": n, "classes": g} for n, g in erp.CLASS_GROUPS]}


# ---------- Mobilization visit reports ----------
class VisitIn(BaseModel):
    activity: Literal["Visit Households", "Share Brochure", "Collect Feedback", "Register Interested Parents"]
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    area: str = Field(min_length=2, max_length=120)
    households: int = Field(default=0, ge=0, le=2000)
    parents_met: int = Field(default=0, ge=0, le=5000)
    brochures: int = Field(default=0, ge=0, le=5000)
    feedback: str = Field(default="", max_length=1000)


@router.post("/visits")
async def add_visit(body: VisitIn, member: dict = Depends(require("field:work"))):
    if body.date > today():
        raise HTTPException(status_code=422, detail="A visit report cannot be for a future date")
    row = {"id": str(uuid.uuid4()), "user_id": member["user_id"], "name": await who(member), **body.model_dump(), "area": body.area.strip(), "feedback": body.feedback.strip(), "env": erp.ENV, "created_at": now_iso()}
    await erp.db.field_visits.insert_one(row.copy())
    return row


@router.get("/visits")
async def list_visits(member: dict = Depends(field_member)):
    rows = await erp.db.field_visits.find(mine_or_all(member), {"_id": 0}).sort([("date", -1), ("created_at", -1)]).to_list(1000)
    return {"visits": rows, "activities": ACTIVITIES, "all": sees_all(member)}


@router.get("/mobilization-report")
async def mobilization_report(_: dict = Depends(require("field:report"))):
    """Teacher-wise totals for the principal: visits, households, parents met, brochures, enquiries collected and converted, survey responses."""
    people: dict = {}

    def person(user_id: str, name: str) -> dict:
        return people.setdefault(user_id, {"user_id": user_id, "name": name, "visits": 0, "households": 0, "parents_met": 0, "brochures": 0, "enquiries": 0, "converted": 0, "surveys": 0})

    async for v in erp.db.field_visits.find(IN_ENV, {"_id": 0}):
        p = person(v["user_id"], v["name"])
        p["visits"] += 1
        for k in ("households", "parents_met", "brochures"):
            p[k] += v[k]
    async for e in erp.db.enquiries.find({"source": "Teacher App", "is_deleted": {"$ne": True}}, {"_id": 0, "collected_by": 1, "reference_name": 1, "stage": 1}):
        p = person(e.get("collected_by", ""), e.get("reference_name", ""))
        p["enquiries"] += 1
        p["converted"] += e.get("stage") == "Converted"
    async for r in erp.db.survey_responses.find(IN_ENV, {"_id": 0, "user_id": 1, "by_name": 1}):
        person(r["user_id"], r["by_name"])["surveys"] += 1
    rows = sorted(people.values(), key=lambda p: (-p["enquiries"], -p["visits"], p["name"]))
    return {"teachers": rows, "totals": {k: sum(p[k] for p in rows) for k in ("visits", "households", "parents_met", "brochures", "enquiries", "converted", "surveys")}}


# ---------- Surveys ----------
class SurveyAnswer(BaseModel):
    respondent: str = Field(min_length=2, max_length=100)
    mobile: str = Field(default="", max_length=20)
    village: str = Field(default="", max_length=120)
    ratings: list[int] = Field(min_length=5, max_length=5)
    comment: str = Field(default="", max_length=800)


@router.get("/surveys")
async def surveys(member: dict = Depends(field_member)):
    counts: dict = {}
    async for r in erp.db.survey_responses.aggregate([{"$match": mine_or_all(member)}, {"$group": {"_id": "$survey", "n": {"$sum": 1}}}]):
        counts[r["_id"]] = r["n"]
    return {"surveys": [{"key": k, "title": t, "about": about, "questions": qs, "responses": counts.get(k, 0)} for k, (t, about, qs) in SURVEYS.items()], "scale": RATING, "all": sees_all(member)}


@router.post("/surveys/{key}/responses")
async def answer_survey(key: str, body: SurveyAnswer, member: dict = Depends(require("field:work"))):
    if key not in SURVEYS:
        raise HTTPException(status_code=404, detail="Survey not found")
    if any(r < 1 or r > 5 for r in body.ratings):
        raise HTTPException(status_code=422, detail="Answer every question")
    row = {"id": str(uuid.uuid4()), "survey": key, "user_id": member["user_id"], "by_name": await who(member), **body.model_dump(), "respondent": body.respondent.strip(), "date": today(), "env": erp.ENV, "created_at": now_iso()}
    await erp.db.survey_responses.insert_one(row.copy())
    return {"id": row["id"]}


@router.get("/surveys/{key}/report")
async def survey_report(key: str, member: dict = Depends(field_member)):
    if key not in SURVEYS:
        raise HTTPException(status_code=404, detail="Survey not found")
    title, _, questions = SURVEYS[key]
    rows = await erp.db.survey_responses.find({"survey": key, **mine_or_all(member)}, {"_id": 0, "user_id": 0, "env": 0}).sort("created_at", -1).to_list(5000)
    averages = [round(sum(r["ratings"][i] for r in rows) / len(rows), 1) if rows else None for i in range(len(questions))]
    return {"key": key, "title": title, "count": len(rows), "questions": [{"text": q, "average": a} for q, a in zip(questions, averages)],
            "overall": round(sum(a for a in averages) / len(averages), 1) if rows else None, "responses": rows[:100], "all": sees_all(member)}


# ---------- My Profile ----------
@router.get("/profile")
async def my_profile(member: dict = Depends(current_member)):
    if member["role"] in ("pending", "driver"):
        raise HTTPException(status_code=403, detail="Not allowed")
    person = await staff_record(member)
    full = await erp.db.staff_members.find_one({"id": person["id"]}, {"_id": 0, "photo_path": 0, "salary": 0, "notes": 0, "aadhaar_no": 0, "pan_no": 0}) if person else {}
    photo = await erp.db.staff_members.find_one({"id": person["id"]}, {"_id": 0, "photo_path": 1}) if person else {}
    keys = ("employee_no", "designation", "department", "mobile", "qualification", "joining_date", "class_teacher_of", "subjects", "assignments", "gender", "dob", "blood_group", "address")
    return {"name": full.get("name") or member.get("name") or member.get("email", ""), "email": member.get("email", ""), "role": member["role"], "has_photo": bool(photo.get("photo_path")),
            "linked": bool(person), **{k: full.get(k, [] if k in ("subjects", "assignments") else "") for k in keys}}
