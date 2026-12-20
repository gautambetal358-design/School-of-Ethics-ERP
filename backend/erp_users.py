"""User Control: an administrator creates accounts (with a password), sets role, module access, access level and validity."""
import os
from typing import Literal, Optional

import requests
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field
from starlette.concurrency import run_in_threadpool

import erp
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
    role: Literal["admin", "staff", "teacher", "pending"]
    modules: Optional[list[str]] = None  # None = every module of the role
    access_level: Literal["full", "view"] = "full"
    valid_until: str = Field(default="", pattern=DATE)
    active: bool = True


class NewUser(Profile):
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)


class UserUpdate(Profile):
    password: str = Field(default="", max_length=72)  # blank = keep the current password


def _clerk(method: str, path: str, body: dict) -> dict:
    r = requests.request(method, f"https://api.clerk.com/v1{path}", json=body, timeout=15,
                         headers={"Authorization": f"Bearer {os.environ['CLERK_SECRET_KEY']}", "User-Agent": "emergent-app"})
    if r.status_code >= 400:
        errors = (r.json().get("errors") or [{}]) if r.headers.get("content-type", "").startswith("application/json") else [{}]
        code, text = errors[0].get("code", ""), errors[0].get("long_message") or errors[0].get("message") or "The sign-in service refused this request"
        raise HTTPException(status_code=409 if code == "form_identifier_exists" else 422, detail="A login with this email already exists" if code == "form_identifier_exists" else text)
    return r.json()


def _fields(body: Profile) -> dict:
    data = {k: getattr(body, k) for k in PROFILE}
    if data["modules"] is not None:
        unknown = [m for m in data["modules"] if m not in MODULES]
        if unknown:
            raise HTTPException(status_code=422, detail=f"Unknown module: {unknown[0]}")
        data["modules"] = sorted(set(data["modules"]), key=list(MODULES).index)
    return {**data, "name": data["name"].strip()}


def _full_admin(user: dict) -> bool:
    return effective_role(user.get("role")) == "admin" and is_usable(user) and user.get("modules") is None and user.get("access_level", "full") == "full"


def public(user: dict) -> dict:
    out = {k: v for k, v in user.items() if k not in ("verified_emails", "env")}
    return {"phone": "", "dob": "", "address": "", "gender": "", "department": "", "designation": "", "employee_no": "", "modules": None, "access_level": "full", "valid_until": "",
            **out, "active": is_usable(user), "role": effective_role(user.get("role")), "module_access": sorted(m for m, p in MODULES.items() if p & perms_of({**user, "role": effective_role(user.get("role"))}))}


@router.get("/user-control")
async def user_control(_: dict = Depends(require("user:manage"))):
    people = [public(p) for p in await erp.db.users.find(IN_ENV, {"_id": 0}).sort("name", 1).to_list(2000)]
    counts = {r: sum(1 for p in people if p["role"] == r) for r in ROLES}
    return {"users": people, "modules": {m: sorted({r for r in ROLES if MODULES[m] & erp.PERMS[r]}) for m in MODULES}, "roles": ROLES,
            "counts": {"total": len(people), **counts, "inactive": sum(1 for p in people if not p["active"])}}


@router.post("/user-control")
async def create_user(body: NewUser, admin: dict = Depends(require("user:manage"))):
    if body.role == "admin" and not _full_admin(admin):
        raise HTTPException(status_code=403, detail="Only an administrator with full access can create another administrator")
    data, email = _fields(body), body.email.lower()
    first, _, last = data["name"].partition(" ")
    created = await run_in_threadpool(_clerk, "POST", "/users", {"email_address": [email], "password": body.password, "first_name": first, "last_name": last})
    user = {"user_id": created["id"], "email": email, "verified_emails": [email], "env": ENV, **data, "role": body.role, "created_by": admin["user_id"], "created_at": now_iso()}
    await erp.db.users.update_one({"user_id": created["id"]}, {"$set": user}, upsert=True)
    await erp.log_activity("user", f"User created: {data['name']} ({body.role})")
    return public(user)


@router.put("/user-control/{user_id}")
async def update_user(user_id: str, body: UserUpdate, admin: dict = Depends(require("user:manage"))):
    target = await erp.db.users.find_one({"user_id": user_id, **IN_ENV}, {"_id": 0})
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    if not _full_admin(admin) and (user_id == admin["user_id"] or body.role == "admin" or effective_role(target.get("role")) == "admin"):
        raise HTTPException(status_code=403, detail="Only an administrator with full access can change an administrator or their own access")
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
