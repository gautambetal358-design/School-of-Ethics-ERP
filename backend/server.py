import asyncio
from contextlib import suppress
from hashlib import sha256
from fastapi import FastAPI, APIRouter, Query, Request
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import ASCENDING, DESCENDING, IndexModel
from pymongo.errors import DuplicateKeyError
from starlette.responses import JSONResponse, Response
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Literal
import uuid
from datetime import datetime, timedelta, timezone
from email_service import send_email, enquiry_email
from sheets_service import append_enquiry_row
from clerk_auth import clerk_router
import erp
import erp_more
import erp_registers
import erp_extra
import erp_reports
import erp_staffatt
import erp_years
import erp_attdash
import erp_users
import erp_exams
import erp_learning
import erp_app
import erp_field
import erp_office
import erp_payroll
import erp_transport
import whatsapp


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# One entry per collection: every field a route filters, sorts or dedupes on. Add the index in the same edit as the query.
INDEXES: dict[str, list[IndexModel]] = {
    "learning_textbooks": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("env", ASCENDING), ("academic_year", ASCENDING)], name="env_year")],
    "lesson_plans": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("env", ASCENDING), ("academic_year", ASCENDING), ("textbook_id", ASCENDING)], name="env_year_book")],
    "learning_papers": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("env", ASCENDING), ("academic_year", ASCENDING), ("status", ASCENDING), ("version", DESCENDING)], name="env_year_status_version")],
    "homework_assignments": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("env", ASCENDING), ("academic_year", ASCENDING), ("status", ASCENDING), ("class_name", ASCENDING), ("section", ASCENDING)], name="env_year_status_class")],
    "homework_submissions": [IndexModel([("assignment_id", ASCENDING), ("student_id", ASCENDING)], name="assignment_student", unique=True), IndexModel([("env", ASCENDING), ("academic_year", ASCENDING)], name="env_year")],
    "notifications": [IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="user_created")],
    "staff_requests": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="user_created")],
    "login_attempts": [IndexModel([("at", ASCENDING)], name="expire", expireAfterSeconds=1800), IndexModel([("key", ASCENDING)], name="key")],
    "cert_applications": [IndexModel([("person_type", ASCENDING), ("created_at", DESCENDING)], name="type_created")],
    "id_card_issues": [IndexModel([("person_type", ASCENDING), ("issued_at", DESCENDING)], name="type_issued")],
    "field_visits": [IndexModel([("user_id", ASCENDING), ("date", DESCENDING)], name="user_date")],
    "survey_responses": [IndexModel([("survey", ASCENDING), ("created_at", DESCENDING)], name="survey_created")],
    "app_notices": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "app_threads": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("student_id", ASCENDING), ("staff_user_id", ASCENDING)], name="student_staff", unique=True)],
    "app_messages": [IndexModel([("thread_id", ASCENDING), ("at", ASCENDING)], name="thread_at")],
    "class_groups": [IndexModel([("class_name", ASCENDING), ("section", ASCENDING)], name="class_section", unique=True)],
    "student_faces": [IndexModel([("student_id", ASCENDING)], name="student", unique=True)],
    "whatsapp_log": [IndexModel([("ref_id", ASCENDING)], name="ref"), IndexModel([("wamid", ASCENDING)], name="wamid")],
    "enquiries": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("created_at", DESCENDING)], name="created_desc")],
    "users": [IndexModel([("user_id", ASCENDING)], name="user_id", unique=True)],
    "students": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("admission_no", ASCENDING)], name="admission_no", unique=True),
        IndexModel([("class_name", ASCENDING), ("section", ASCENDING), ("roll_no", ASCENDING)], name="class_section_roll"),
    ],
    "payments": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("student_id", ASCENDING), ("date", DESCENDING)], name="student_date"),
        IndexModel([("created_at", DESCENDING)], name="created_desc"),
    ],
    "attendance": [
        IndexModel([("date", ASCENDING), ("student_id", ASCENDING)], name="date_student", unique=True),
        IndexModel([("student_id", ASCENDING)], name="student"),
    ],
    "files": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("student_id", ASCENDING)], name="student")],
    "activities": [IndexModel([("created_at", DESCENDING)], name="created_desc"), IndexModel([("student_id", ASCENDING)], name="student")],
    "staff_members": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "fee_reminders": [IndexModel([("created_at", DESCENDING)], name="created_desc")],
    "registers": [IndexModel([("module", ASCENDING), ("created_at", DESCENDING)], name="module_created"), IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "concessions": [IndexModel([("student_id", ASCENDING)], name="student")],
    "issued_certificates": [IndexModel([("student_id", ASCENDING)], name="student")],
    "counters": [IndexModel([("name", ASCENDING)], name="name", unique=True)],
    "van_trips": [IndexModel([("van_id", ASCENDING)], name="one_open_trip", unique=True, partialFilterExpression={"active": True}), IndexModel([("date", DESCENDING)], name="date_desc")],
    "salaries": [IndexModel([("staff_id", ASCENDING), ("month", ASCENDING)], name="staff_month", unique=True), IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "expenses": [IndexModel([("id", ASCENDING)], name="id", unique=True), IndexModel([("date", DESCENDING)], name="date_desc")],
    "staff_attendance": [IndexModel([("user_id", ASCENDING), ("date", ASCENDING)], name="user_day", unique=True)],
    "status_checks": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("timestamp", DESCENDING)], name="timestamp_desc"),
    ],
    "offline_operations": [
        IndexModel([("operation_id", ASCENDING)], name="operation_id", unique=True),
        IndexModel([("created_at", ASCENDING)], name="expire_after_30_days", expireAfterSeconds=30 * 24 * 60 * 60),
    ],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:  # one at a time so a bad spec skips only itself
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index; the log line names what to fix
                logging.getLogger(__name__).error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)

# Create the main app without a prefix
app = FastAPI()


@app.middleware("http")
async def cache_offline_operation(request: Request, call_next):
    methods = {"POST", "PUT", "PATCH", "DELETE"}
    operation_id = request.headers.get("x-erp-operation-id", "").strip()
    if (request.method not in methods or not request.url.path.startswith("/api/erp/")
            or not operation_id or len(operation_id) > 128
            or (request.method == "POST" and request.url.path.endswith("/learning/textbooks"))):
        return await call_next(request)

    body = await request.body()
    fingerprint = sha256(
        request.method.encode() + b"\\n" + request.url.path.encode() + b"\\n"
        + request.url.query.encode() + b"\\n" + body
    ).hexdigest()
    collection = db.offline_operations

    async def cached_response(record):
        if record.get("fingerprint") != fingerprint:
            return JSONResponse({"detail": "Operation ID was already used for a different request."}, status_code=409)
        if record.get("state") != "complete":
            return JSONResponse({"detail": "This operation is still processing. Retry shortly."}, status_code=425)
        return Response(
            content=record.get("body", b""),
            status_code=record.get("status_code", 200),
            headers=record.get("headers", {}),
        )

    existing = await collection.find_one({"operation_id": operation_id})
    if existing:
        created_at = existing.get("created_at")
        if existing.get("state") == "processing" and isinstance(created_at, datetime):
            if created_at.tzinfo is None:
                created_at = created_at.replace(tzinfo=timezone.utc)
            if datetime.now(timezone.utc) - created_at > timedelta(minutes=10):
                await collection.delete_one({"operation_id": operation_id, "state": "processing"})
                existing = await collection.find_one({"operation_id": operation_id})
        if existing:
            return await cached_response(existing)

    record = {
        "operation_id": operation_id,
        "fingerprint": fingerprint,
        "state": "processing",
        "created_at": datetime.now(timezone.utc),
    }
    try:
        await collection.insert_one(record)
    except DuplicateKeyError:
        existing = await collection.find_one({"operation_id": operation_id})
        return await cached_response(existing or record)

    sent = False
    async def replay_body():
        nonlocal sent
        if sent:
            return {"type": "http.disconnect"}
        sent = True
        return {"type": "http.request", "body": body, "more_body": False}

    try:
        response = await call_next(Request(request.scope, replay_body))
        response_body = b"".join([chunk async for chunk in response.body_iterator])
        headers = {
            key: value for key, value in response.headers.items()
            if key.lower() not in {"content-length", "transfer-encoding", "content-encoding", "connection", "date", "server", "set-cookie"}
        }
        await collection.update_one(
            {"operation_id": operation_id},
            {"$set": {
                "state": "complete",
                "status_code": response.status_code,
                "headers": headers,
                "body": response_body,
                "finished_at": datetime.now(timezone.utc),
            }},
        )
        return Response(content=response_body, status_code=response.status_code, headers=headers)
    except Exception:
        await collection.delete_one({"operation_id": operation_id, "state": "processing"})
        raise

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


# Define Models
class StatusCheck(BaseModel):
    model_config = ConfigDict(extra="ignore")  # Ignore MongoDB's _id field
    
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_name: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class StatusCheckCreate(BaseModel):
    client_name: str

class EnquiryCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: str = Field(default="", max_length=160)
    phone: str = Field(min_length=5, max_length=30)
    programme: str = Field(min_length=2, max_length=100)
    message: str = Field(default="", max_length=1200)
    student_name: str = Field(default="", max_length=120)
    source: Literal["Website", "App"] = "Website"

class EnquiryResponse(BaseModel):
    id: str
    name: str
    email: str
    phone: str
    programme: str
    message: str
    created_at: datetime

# Add your routes to the router instead of directly to app
@api_router.get("/")
async def root():
    return {"message": "School of Ethics API"}

@api_router.post("/enquiries", response_model=EnquiryResponse)
async def create_enquiry(input: EnquiryCreate):
    enquiry = {
        "id": str(uuid.uuid4()),
        "name": input.name.strip(),
        "email": input.email.strip().lower(),
        "phone": input.phone.strip(),
        "programme": input.programme.strip(),
        "message": input.message.strip(),
        "student_name": input.student_name.strip(),
        "source": input.source,
        "enquiry_no": f"ENQ-{await erp.next_number('enquiry'):04d}",
        "stage": "New",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.enquiries.insert_one(enquiry.copy())
    asyncio.create_task(notify_admissions(enquiry))  # saved first; the email never blocks or fails the form
    return EnquiryResponse(**enquiry)


async def notify_admissions(enquiry: dict) -> None:
    try:
        subject, html = enquiry_email(enquiry)
        email_id = await send_email(to=os.environ["ADMISSIONS_EMAIL"], subject=subject, html=html)
        status = {"email_status": "sent", "email_id": email_id}
    except Exception as exc:
        logging.getLogger(__name__).error("Enquiry %s email failed: %s", enquiry["id"], exc)
        status = {"email_status": "failed", "email_error": str(exc)[:300]}
    try:
        await append_enquiry_row(enquiry)
        status["sheet_status"] = "added"
    except Exception as exc:
        logging.getLogger(__name__).error("Enquiry %s sheet row failed: %s", enquiry["id"], exc)
        status.update({"sheet_status": "failed", "sheet_error": str(exc)[:300]})
    await db.enquiries.update_one({"id": enquiry["id"]}, {"$set": status})

@api_router.post("/status", response_model=StatusCheck)
async def create_status_check(input: StatusCheckCreate):
    status_dict = input.model_dump()
    status_obj = StatusCheck(**status_dict)
    
    # Convert to dict and serialize datetime to ISO string for MongoDB
    doc = status_obj.model_dump()
    doc['timestamp'] = doc['timestamp'].isoformat()
    
    _ = await db.status_checks.insert_one(doc)
    return status_obj

@api_router.get("/status", response_model=List[StatusCheck])
async def get_status_checks(limit: int = Query(20, ge=1, le=100)):
    # Exclude MongoDB's _id field from the query results
    status_checks = await db.status_checks.find({}, {"_id": 0}).sort("timestamp", -1).limit(limit).to_list(limit)
    
    # Convert ISO string timestamps back to datetime objects
    for check in status_checks:
        if isinstance(check['timestamp'], str):
            check['timestamp'] = datetime.fromisoformat(check['timestamp'])
    
    return status_checks

# Include the router in the main app
app.include_router(api_router)
app.include_router(clerk_router)  # /api/clerk/config and /api/__clerk/*
erp.db = db
erp_learning.db = db
app.include_router(erp.router)
app.include_router(erp_learning.router)
app.include_router(erp_more.router)
app.include_router(erp_registers.router)
app.include_router(erp_extra.router)
app.include_router(erp_reports.router)
app.include_router(erp_staffatt.router)
app.include_router(erp_years.router)
app.include_router(erp_attdash.router)
app.include_router(erp_users.router)
app.include_router(erp_exams.router)
app.include_router(erp_app.router)
app.include_router(erp_field.router)
app.include_router(erp_office.router)
app.include_router(erp_payroll.router)
app.include_router(erp_transport.router)
app.include_router(whatsapp.router)
app.include_router(erp_more.cron_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("startup")
async def start_index_build():
    try:
        await db.offline_operations.create_indexes(INDEXES["offline_operations"])
    except Exception as exc:
        logging.getLogger(__name__).error("offline operation idempotency index: %s", exc)
    app.state.index_task = asyncio.create_task(ensure_indexes())  # background: the remaining index builds must not block boot
    app.state.seed_task = asyncio.create_task(seed_erp())


async def seed_erp():
    try:
        await db.meta.create_index("name", unique=True)  # two workers cannot both seed
        await erp.seed_sample_data()
        await erp.migrate_years()
        await erp.fill_roll_numbers()
        await erp_exams.migrate_register_exams()
    except Exception as exc:
        logging.getLogger(__name__).error("ERP sample seed: %s", exc)


@app.on_event("startup")
async def move_retired_roles():
    for old, new in erp.RETIRED_ROLES.items():
        await db.users.update_many({"role": old}, {"$set": {"role": new}})

@app.on_event("shutdown")
async def shutdown_db_client():
    app.state.index_task.cancel()  # stop a build still running before its client closes
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()