"""User Control: an administrator creates accounts (with a password), sets role, module access, access level and validity."""
import os
import re
from datetime import datetime, timezone
from typing import Literal, Optional

import requests
import uuid

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, EmailStr, Field
from starlette.concurrency import run_in_threadpool

import erp
from storage import APP_NAME, get_object, put_object
from erp import ENV, IN_ENV, MODULES, ROLES, effective_role, is_usable, now_iso, perms_of, require

router = APIRouter(prefix="/api/erp", dependencies=[Depends(erp.use_year)])
DATE = r"^(\d{4}-\d{2}-\d{2})?$"
PROFILE = ("name", "phone", "dob", "address", "gender", "department", "designation", "employee_no", "modules", "access_level", "valid_until", "active")


class Profile(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    phone: str = Field(default="", max_length=30)
    dob: str = Field(default="", pattern=DATE)
    address: str = Field(default="", max_length=300)
    gender: Literal["", "Male", "Female", "Other"] = ""
    department: str = Field(default="", max_length=80)
    designation: str = Field(default="", max_length=80)
    employee_no: str = Field(default="", max_length=40)
    role: Literal["admin", "principal", "staff", "teacher", "driver", "pending"]
    modules: Optional[list[str]] = None  # None = every module of the role
    access_level: Literal["full", "view"] = "full"
    valid_until: str = Field(default="", pattern=DATE)
    active: bool = True


class NewUser(Profile):
    email: Optional[EmailStr] = None  # optional: people log in with their mobile number
    password: str = Field(min_length=8, max_length=72)


class UserUpdate(Profile):
    password: str = Field(default="", max_length=72)  # blank = keep the current password


def _clerk(method: str, path: str, body: Optional[dict] = None) -> dict:
    r = requests.request(method, f"https://api.clerk.com/v1{path}", json=body, timeout=15,
                         headers={"Authorization": f"Bearer {os.environ['CLERK_SECRET_KEY']}", "User-Agent": "emergent-app"})
    if r.status_code >= 400:
        errors = (r.json().get("errors") or [{}]) if r.headers.get("content-type", "").startswith("application/json") else [{}]
        code, text = errors[0].get("code", ""), errors[0].get("long_message") or errors[0].get("message") or "The sign-in service refused this request"
        raise HTTPException(status_code=409 if code == "form_identifier_exists" else 422, detail="A login with this email already exists" if code == "form_identifier_exists" else text)
    return r.json()


def mobile_of(value: str) -> str:
    """The last 10 digits of a phone number ('' when it is not a full mobile number)."""
    d = re.sub(r"\D", "", value or "")
    return d[-10:] if len(d) >= 10 else ""


async def check_mobile(phone: str, skip_user_id: str = "", required: bool = True) -> None:
    mobile = mobile_of(phone)
    if not mobile:
        if required or phone.strip():
            raise HTTPException(status_code=422, detail="Enter a 10-digit mobile number: it is used to log in")
        return
    async for u in erp.db.users.find({**IN_ENV, "user_id": {"$ne": skip_user_id}}, {"_id": 0, "phone": 1, "name": 1}):
        if mobile_of(u.get("phone", "")) == mobile:
            raise HTTPException(status_code=409, detail=f"This mobile number is already the login of {u.get('name') or 'another user'}")


def login_email(email: Optional[str], phone: str) -> str:
    return (email or f"m{mobile_of(phone)}@login.schoolofethics.in").lower()


async def user_of_staff(person: dict) -> Optional[dict]:
    """The login that belongs to a Teachers & Staff record: linked by staff_id, else by the same email."""
    found = await erp.db.users.find_one({"staff_id": person["id"], **IN_ENV}, {"_id": 0})
    if not found and (person.get("email") or "").strip():
        found = await erp.db.users.find_one({"verified_emails": person["email"].strip().lower(), **IN_ENV}, {"_id": 0})
    return found


async def remove_staff_login(person: dict, actor: dict) -> bool:
    """Deleting a staff record deletes its login too. An administrator's login and your own are never removed this way."""
    user = await user_of_staff(person)
    if not user or effective_role(user.get("role")) == "admin" or user["user_id"] == actor["user_id"]:
        return False
    if user.get("staff_id") != person["id"]:  # matched only by email: keep the login while another staff record still uses that email
        if user.get("staff_id") or await erp.db.staff_members.count_documents({"is_deleted": {"$ne": True}, "id": {"$ne": person["id"]}, "email": {"$regex": f"^{re.escape(person['email'].strip())}$", "$options": "i"}}):
            return False
    try:
        await run_in_threadpool(_clerk, "DELETE", f"/users/{user['user_id']}")
    except HTTPException:
        pass  # already gone from the sign-in service
    await erp.db.users.delete_one({"user_id": user["user_id"]})
    await erp.log_activity("user", f"Login removed with staff record: {person['name']}")
    return True


def _fields(body: Profile) -> dict:
    data = {k: getattr(body, k) for k in PROFILE}
    if data["modules"] is not None:
        unknown = [m for m in data["modules"] if m not in MODULES]
        if unknown:
            raise HTTPException(status_code=422, detail=f"Unknown module: {unknown[0]}")
        data["modules"] = sorted(set(data["modules"]), key=list(MODULES).index)
    return {**data, "name": data["name"].strip()}


# The school's main administrator login: nobody can edit, deactivate or delete it from User Control.
PROTECTED_EMAILS = {"info@schoolofethics.in"}


def is_protected(user: dict) -> bool:
    return bool(PROTECTED_EMAILS & {e.lower() for e in [user.get("email", ""), *user.get("verified_emails", [])] if e})


def keep_protected(user: dict) -> None:
    if is_protected(user):
        raise HTTPException(status_code=403, detail="This is the school's main administrator login. It is protected and cannot be edited or deleted.")


def _full_admin(user: dict) -> bool:
    return effective_role(user.get("role")) == "admin" and is_usable(user) and user.get("modules") is None and user.get("access_level", "full") == "full"


def public(user: dict) -> dict:
    out = {k: v for k, v in user.items() if k not in ("verified_emails", "env", "photo_path")}
    return {"protected": is_protected(user), "has_photo": bool(user.get("photo_path")), "phone": "", "dob": "", "address": "", "gender": "", "department": "", "designation": "", "employee_no": "", "modules": None, "access_level": "full", "valid_until": "",
            **out, "active": is_usable(user), "role": effective_role(user.get("role")), "module_access": sorted(m for m, p in MODULES.items() if p & perms_of({**user, "role": effective_role(user.get("role"))}))}


@router.get("/user-control")
async def user_control(_: dict = Depends(require("user:manage"))):
    people = [public(p) for p in await erp.db.users.find(IN_ENV, {"_id": 0}).sort("name", 1).to_list(2000)]
    linked, emails = {p.get("staff_id") for p in people}, {p.get("email", "").lower() for p in people}
    async for s in erp.db.staff_members.find({"is_deleted": {"$ne": True}}, {"_id": 0, "photo_path": 0, "salary": 0}).sort("name", 1):
        if s["id"] not in linked and (s.get("email") or "").strip().lower() not in emails - {""}:  # staff without a login yet
            people.append({"user_id": f"staff:{s['id']}", "staff_id": s["id"], "no_login": True, "name": s["name"], "email": s.get("email", ""), "phone": s.get("mobile", ""), "has_photo": False,
                           "role": "teacher" if s.get("category") == "Teaching" else "staff", "department": s.get("department", ""), "designation": s.get("designation", ""), "employee_no": s.get("employee_no", ""),
                           "active": False, "modules": None, "access_level": "full", "valid_until": "", "dob": "", "address": "", "gender": "", "module_access": [], "created_at": s.get("created_at", "")})
    counts = {r: sum(1 for p in people if p["role"] == r) for r in ROLES}
    return {"users": people, "modules": {m: sorted({r for r in ROLES if MODULES[m] & erp.PERMS[r]}) for m in MODULES}, "roles": ROLES,
            "counts": {"total": len(people), **counts, "inactive": sum(1 for p in people if not p["active"])}}


@router.post("/user-control")
async def create_user(body: NewUser, admin: dict = Depends(require("user:manage"))):
    if body.role == "admin" and not _full_admin(admin):
        raise HTTPException(status_code=403, detail="Only an administrator with full access can create another administrator")
    await check_mobile(body.phone)
    data, email = _fields(body), login_email(body.email, body.phone)
    first, _, last = data["name"].partition(" ")
    created = await run_in_threadpool(_clerk, "POST", "/users", {"email_address": [email], "password": body.password, "first_name": first, "last_name": last})
    user = {"user_id": created["id"], "email": email, "verified_emails": [email], "env": ENV, **data, "role": body.role, "created_by": admin["user_id"], "created_at": now_iso()}
    await erp.db.users.update_one({"user_id": created["id"]}, {"$set": user}, upsert=True)
    await erp.log_activity("user", f"User created: {data['name']} ({body.role})")
    return public(user)


@router.delete("/user-control/{user_id}")
async def delete_user(user_id: str, admin: dict = Depends(require("user:manage"))):
    """Deletes a login for good, together with the Teachers & Staff record it belongs to. A row that is only a staff record (no login yet) removes that record."""
    if user_id.startswith("staff:"):
        target, staff_ids = None, [user_id[6:]]
    else:
        target = await erp.db.users.find_one({"user_id": user_id, **IN_ENV}, {"_id": 0})
        if target is None:
            raise HTTPException(status_code=404, detail="User not found")
        keep_protected(target)
        if user_id == admin["user_id"]:
            raise HTTPException(status_code=409, detail="You cannot delete your own login")
        if effective_role(target.get("role")) == "admin":
            if not _full_admin(admin):
                raise HTTPException(status_code=403, detail="Only an administrator with full access can delete an administrator")
            if _full_admin(target) and sum(1 for u in await erp.db.users.find({"role": "admin", **IN_ENV}, {"_id": 0}).to_list(500) if _full_admin(u)) <= 1:
                raise HTTPException(status_code=409, detail="This is the only administrator with full access. Create another one first.")
        staff_ids = [target["staff_id"]] if target.get("staff_id") else []
        if not staff_ids and effective_role(target.get("role")) in ("staff", "teacher"):  # older logins are tied to the staff record by email only
            emails = [e for e in target.get("verified_emails", []) if not e.endswith("@login.schoolofethics.in")]
            if emails:
                staff_ids = [s["id"] async for s in erp.db.staff_members.find({"is_deleted": {"$ne": True}, "email": {"$regex": "^(" + "|".join(re.escape(e) for e in emails) + ")$", "$options": "i"}}, {"_id": 0, "id": 1})]
        try:
            await run_in_threadpool(_clerk, "DELETE", f"/users/{user_id}")
        except HTTPException:
            try:  # already gone from the sign-in service is fine; anything else must not leave a working login behind
                await run_in_threadpool(_clerk, "GET", f"/users/{user_id}")
            except HTTPException:
                pass
            else:
                raise HTTPException(status_code=502, detail="The sign-in service could not delete this login. Try again shortly.")
        await erp.db.deleted_users.insert_one({**target, "deleted_at": now_iso(), "deleted_by": admin["user_id"]})
        await erp.db.users.delete_one({"user_id": user_id})
    removed = await erp.db.staff_members.update_many({"id": {"$in": staff_ids}, "is_deleted": {"$ne": True}}, {"$set": {"is_deleted": True, "deleted_at": now_iso()}})
    if target is None and not removed.modified_count:
        raise HTTPException(status_code=404, detail="Staff record not found")
    await erp.log_activity("user", f"User deleted: {(target or {}).get('name') or (target or {}).get('email') or 'staff record'}{' (with staff record)' if removed.modified_count else ''}")
    return {"deleted": True, "staff_removed": removed.modified_count}


@router.put("/user-control/{user_id}")
async def update_user(user_id: str, body: UserUpdate, admin: dict = Depends(require("user:manage"))):
    target = await erp.db.users.find_one({"user_id": user_id, **IN_ENV}, {"_id": 0})
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    keep_protected(target)
    if not _full_admin(admin) and (user_id == admin["user_id"] or body.role == "admin" or effective_role(target.get("role")) == "admin"):
        raise HTTPException(status_code=403, detail="Only an administrator with full access can change an administrator or their own access")
    await check_mobile(body.phone, user_id, required=False)
    data = {**_fields(body), "role": body.role}
    after = {**target, **data}
    if _full_admin(target) and not _full_admin(after):  # never lose the last administrator with full access
        others = [u async for u in erp.db.users.find({"role": "admin", "user_id": {"$ne": user_id}, **IN_ENV}, {"_id": 0})]
        if user_id == admin["user_id"] or not any(_full_admin(u) for u in others):
            raise HTTPException(status_code=409, detail="You cannot reduce your own access, and one administrator with full access must remain")
    if body.password:
        if len(body.password) < 8:
            raise HTTPException(status_code=422, detail="Password needs at least 8 characters")
        await run_in_threadpool(_clerk, "PATCH", f"/users/{user_id}", {"password": body.password, "sign_out_of_other_sessions": True})
    await erp.db.users.update_one({"user_id": user_id}, {"$set": data})
    return public(after)


PHOTO_TYPES = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}


@router.post("/user-control/{user_id}/photo")
async def upload_photo(user_id: str, file: UploadFile = File(...), _: dict = Depends(require("user:manage"))):
    target = await erp.db.users.find_one({"user_id": user_id, **IN_ENV}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    keep_protected(target)
    data = await file.read()
    if file.content_type not in PHOTO_TYPES or len(data) > 2 * 1024 * 1024:
        raise HTTPException(status_code=415, detail="Use a JPG, PNG or WEBP photo up to 2 MB")
    try:
        saved = await run_in_threadpool(put_object, f"{APP_NAME}/user-photos/{user_id}/{uuid.uuid4()}.{PHOTO_TYPES[file.content_type]}", data, file.content_type)
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="Photo storage is unavailable. Try again shortly.")
    await erp.db.users.update_one({"user_id": user_id}, {"$set": {"photo_path": saved["path"], "photo_version": now_iso()}})
    return {"has_photo": True}


@router.get("/user-control/{user_id}/photo")
async def read_photo(user_id: str, member: dict = Depends(erp.current_member)):
    if member["user_id"] != user_id and "user:manage" not in perms_of(member):
        raise HTTPException(status_code=403, detail="Not allowed")
    user = await erp.db.users.find_one({"user_id": user_id, **IN_ENV}, {"_id": 0, "photo_path": 1})
    if not user or not user.get("photo_path"):
        raise HTTPException(status_code=404, detail="No photo")
    try:
        data, content_type = await run_in_threadpool(get_object, user["photo_path"])
    except (requests.RequestException, RuntimeError):
        raise HTTPException(status_code=502, detail="Photo storage is unavailable. Try again shortly.")
    return Response(content=data, media_type=content_type, headers={"Cache-Control": "private, max-age=600"})


class StaffLogin(BaseModel):
    password: str = Field(min_length=8, max_length=72)


@router.post("/user-control/staff/{staff_id}/login")
async def create_staff_login(staff_id: str, body: StaffLogin, admin: dict = Depends(require("user:manage"))):
    """Gives a Teachers & Staff record its login: mobile number + the password the administrator types."""
    person = await erp.db.staff_members.find_one({"id": staff_id, "is_deleted": {"$ne": True}}, {"_id": 0})
    if not person:
        raise HTTPException(status_code=404, detail="Staff member not found")
    if await user_of_staff(person):
        raise HTTPException(status_code=409, detail="This staff member already has a login")
    await check_mobile(person.get("mobile", ""))
    email = login_email((person.get("email") or "").strip() or None, person["mobile"])
    first, _, last = person["name"].strip().partition(" ")
    created = await run_in_threadpool(_clerk, "POST", "/users", {"email_address": [email], "password": body.password, "first_name": first, "last_name": last})
    user = {"user_id": created["id"], "staff_id": staff_id, "email": email, "verified_emails": [email], "env": ENV, "name": person["name"], "phone": person["mobile"], "dob": person.get("dob", ""),
            "address": person.get("address", ""), "gender": person.get("gender", "") if person.get("gender") in ("Male", "Female", "Other") else "", "department": person.get("department", ""),
            "designation": person.get("designation", ""), "employee_no": person.get("employee_no", ""), "modules": None, "access_level": "full", "valid_until": "", "active": True,
            "role": "teacher" if person.get("category") == "Teaching" else "staff", "created_by": admin["user_id"], "created_at": now_iso()}
    await erp.db.users.update_one({"user_id": created["id"]}, {"$set": user}, upsert=True)
    await erp.log_activity("user", f"Login created for staff member: {person['name']}")
    return public(user)


# ---------- Log in with mobile number + password ----------
class LoginIn(BaseModel):
    mobile: str = Field(min_length=5, max_length=160)
    password: str = Field(min_length=1, max_length=72)


def _password_ok(user_id: str, password: str) -> bool:
    r = requests.post(f"https://api.clerk.com/v1/users/{user_id}/verify_password", json={"password": password}, timeout=15,
                      headers={"Authorization": f"Bearer {os.environ['CLERK_SECRET_KEY']}", "User-Agent": "emergent-app"})
    return r.status_code == 200 and r.json().get("verified") is True


def _clerk_id_by_email(email: str) -> str:
    r = requests.get("https://api.clerk.com/v1/users", params={"email_address": email}, timeout=15,
                     headers={"Authorization": f"Bearer {os.environ['CLERK_SECRET_KEY']}", "User-Agent": "emergent-app"})
    rows = r.json() if r.status_code == 200 else []
    return rows[0]["id"] if rows else ""


async def _candidates(identifier: str) -> list[tuple[str, bool]]:
    """(user id, came by email) for a typed mobile number; an email works only for an account with no mobile number saved."""
    if "@" in identifier:
        uid = await run_in_threadpool(_clerk_id_by_email, identifier.strip().lower())
        return [(uid, True)] if uid else []
    mobile = mobile_of(identifier)
    if not mobile:
        return []
    found = [u["user_id"] async for u in erp.db.users.find(IN_ENV, {"_id": 0, "user_id": 1, "phone": 1}) if mobile_of(u.get("phone", "")) == mobile]
    if not found:  # a parent: the mobile number on their child's record, the email on that record is their account
        emails = [s["email"].strip().lower() async for s in erp.db.students.find({"email": {"$nin": ["", None]}}, {"_id": 0, "email": 1, "mobile": 1}) if mobile_of(s.get("mobile", "")) == mobile]
        if emails:
            found = [u["user_id"] async for u in erp.db.users.find({"verified_emails": {"$in": emails}, **IN_ENV}, {"_id": 0, "user_id": 1})]
    return [(uid, False) for uid in found[:3]]


@router.post("/login")
async def login(body: LoginIn, request: Request):
    """Checks mobile number + password and returns a one-minute sign-in ticket for the browser."""
    ip = (request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (request.client.host if request.client else ""))
    key = mobile_of(body.mobile) or body.mobile.strip().lower()
    since = datetime.now(timezone.utc).timestamp() - 900
    if await erp.db.login_attempts.count_documents({"key": key, "ts": {"$gte": since}}) >= 5 or await erp.db.login_attempts.count_documents({"ip": ip, "ts": {"$gte": since}}) >= 30:
        raise HTTPException(status_code=429, detail="Too many wrong attempts. Please wait 15 minutes and try again.")
    for uid, by_email in await _candidates(body.mobile):
        if await run_in_threadpool(_password_ok, uid, body.password):
            if by_email:
                saved = await erp.db.users.find_one({"user_id": uid}, {"_id": 0, "phone": 1}) or {}
                if mobile_of(saved.get("phone", "")):
                    raise HTTPException(status_code=403, detail="Log in with your mobile number, not your email")
            ticket = await run_in_threadpool(_clerk, "POST", "/sign_in_tokens", {"user_id": uid, "expires_in_seconds": 60})
            await erp.db.login_attempts.delete_many({"key": key})
            return {"ticket": ticket["token"]}
    await erp.db.login_attempts.insert_one({"key": key, "ip": ip, "ts": datetime.now(timezone.utc).timestamp(), "at": datetime.now(timezone.utc)})
    raise HTTPException(status_code=401, detail="Wrong mobile number or password")
