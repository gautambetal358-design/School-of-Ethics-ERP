"""Iteration 7 extras: flow tests that need to mutate state.

We don't delete attendance rows (by design); instead we temporarily rewrite today's TEST rows' `date`
to '1970-01-01' in Mongo so fresh in/out can run, then restore. Also tests campus restrict enforcement,
stamp fields, admin reset flow, and single-person isolation.
"""
import os
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
import requests
from pymongo import MongoClient


def _backend_url():
    v = os.environ.get("REACT_APP_BACKEND_URL", "")
    if not v and os.path.exists("/app/frontend/.env"):
        for line in open("/app/frontend/.env"):
            if line.startswith("REACT_APP_BACKEND_URL="):
                v = line.split("=", 1)[1].strip().strip('"')
    return v.rstrip("/")


def _env(name, path="/app/backend/.env"):
    for line in open(path):
        if line.startswith(name + "="):
            return line.split("=", 1)[1].strip().strip('"')
    raise RuntimeError(name)


BASE = _backend_url()
API = BASE + "/api/erp"
MONGO = MongoClient(_env("MONGO_URL"))
DB = MONGO[_env("DB_NAME")]


def tok(email):
    import subprocess
    return subprocess.check_output(["python3", "/tmp/tok.py", email], text=True).strip().split()


@pytest.fixture(scope="module")
def ctx():
    toks = {role: tok(f"{role}+clerk_test@example.com") for role in ("admin", "staff", "teacher")}
    # ensure staff/teacher registered
    for role, img in (("staff", "/tmp/f1.jpg"), ("teacher", "/tmp/f3.jpg")):
        me = requests.get(f"{API}/staff-attendance/me", headers={"Authorization": f"Bearer {toks[role][1]}"}, timeout=30).json()
        if not me.get("registered"):
            with open(img, "rb") as f:
                requests.post(f"{API}/staff-attendance/face",
                              headers={"Authorization": f"Bearer {toks[role][1]}"},
                              files={"file": ("f.jpg", f, "image/jpeg")}, timeout=60)
    yield toks


def H(toks, role):
    return {"Authorization": f"Bearer {toks[role][1]}"}


def ist_today():
    return datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y-%m-%d")


def hide_today_row(user_id, sentinel="1970-01-01"):
    """Rewrite today's attendance row's date so fresh in/out can run. Returns the original date to restore."""
    # Clean up any leftover sentinel rows for this user from prior aborted runs.
    DB.staff_attendance.delete_many({"user_id": user_id, "date": sentinel})
    day = ist_today()
    doc = DB.staff_attendance.find_one({"user_id": user_id, "date": day})
    if doc:
        DB.staff_attendance.update_one({"_id": doc["_id"]}, {"$set": {"date": sentinel}})
        return doc["_id"]
    return None


def restore_row(doc_id):
    if doc_id:
        DB.staff_attendance.update_one({"_id": doc_id}, {"$set": {"date": ist_today()}})


def mark(toks, role, kind, lat, lng, acc, img):
    with open(img, "rb") as f:
        return requests.post(f"{API}/staff-attendance/mark",
                             headers=H(toks, role),
                             data={"kind": kind, "lat": str(lat), "lng": str(lng), "accuracy": str(acc)},
                             files={"file": ("s.jpg", f, "image/jpeg")}, timeout=60)


def set_campus(toks, lat=None, lng=None, radius_m=200, restrict=False):
    return requests.put(f"{API}/staff-attendance/campus",
                        json={"lat": lat, "lng": lng, "radius_m": radius_m, "restrict": restrict},
                        headers=H(toks, "admin"), timeout=30)


class TestMarkFlow:
    def test_staff_out_before_in_409(self, ctx):
        """Hide today's staff row, try OUT before IN."""
        uid = ctx["staff"][0]
        doc_id = hide_today_row(uid)
        try:
            r = mark(ctx, "staff", "out", 20.55, 78.84, 10, "/tmp/f1.jpg")
            assert r.status_code == 409, r.text
            assert "check in" in r.text.lower() or "checkin" in r.text.lower()
        finally:
            restore_row(doc_id)

    def test_staff_in_then_in_409(self, ctx):
        uid = ctx["staff"][0]
        doc_id = hide_today_row(uid)
        new_id = None
        try:
            r1 = mark(ctx, "staff", "in", 20.55, 78.84, 10, "/tmp/f1.jpg")
            assert r1.status_code == 200, r1.text
            new_id = r1.json()["id"]
            # Validate stamp fields
            stamp = r1.json()["in"]
            for k in ("time", "lat", "lng", "accuracy_m", "distance_m", "inside_campus", "face_score"):
                assert k in stamp
            assert "path" not in stamp and "embedding" not in stamp
            assert stamp["inside_campus"] is True
            assert isinstance(stamp["face_score"], (int, float))
            # second in -> 409
            r2 = mark(ctx, "staff", "in", 20.55, 78.84, 10, "/tmp/f1.jpg")
            assert r2.status_code == 409
        finally:
            # delete the new row we created and restore original
            if new_id:
                DB.staff_attendance.delete_one({"id": new_id})
            restore_row(doc_id)

    def test_in_then_out_then_second_out_409(self, ctx):
        uid = ctx["staff"][0]
        doc_id = hide_today_row(uid)
        new_id = None
        try:
            r1 = mark(ctx, "staff", "in", 20.55, 78.84, 10, "/tmp/f1.jpg")
            assert r1.status_code == 200
            new_id = r1.json()["id"]
            r2 = mark(ctx, "staff", "out", 20.55, 78.84, 10, "/tmp/f1b.jpg")
            assert r2.status_code == 200
            out = r2.json()["out"]
            assert out["inside_campus"] is True
            r3 = mark(ctx, "staff", "out", 20.55, 78.84, 10, "/tmp/f1b.jpg")
            assert r3.status_code == 409
        finally:
            if new_id:
                DB.staff_attendance.delete_one({"id": new_id})
            restore_row(doc_id)


class TestCampusEnforcement:
    def test_restrict_true_outside_403(self, ctx):
        """Campus is set to 20.55/78.84 restrict=true. Mark from far away -> 403 with distance in message."""
        uid = ctx["staff"][0]
        doc_id = hide_today_row(uid)
        try:
            r = mark(ctx, "staff", "in", 28.0, 77.0, 10, "/tmp/f1.jpg")
            assert r.status_code == 403, r.text
            assert "m from" in r.text.lower() or "campus" in r.text.lower()
            # no row created
            assert DB.staff_attendance.find_one({"user_id": uid, "date": ist_today()}) is None
        finally:
            restore_row(doc_id)

    def test_restrict_false_outside_200_inside_false(self, ctx):
        """Switch campus off (restrict=false), mark from far away -> success, inside_campus false, distance recorded."""
        uid = ctx["staff"][0]
        doc_id = hide_today_row(uid)
        new_id = None
        try:
            set_campus(ctx, lat=20.55, lng=78.84, radius_m=200, restrict=False)
            r = mark(ctx, "staff", "in", 28.0, 77.0, 10, "/tmp/f1.jpg")
            assert r.status_code == 200, r.text
            new_id = r.json()["id"]
            stamp = r.json()["in"]
            assert stamp["inside_campus"] is False
            assert isinstance(stamp["distance_m"], int) and stamp["distance_m"] > 100000
        finally:
            # restore campus to what the briefing says
            set_campus(ctx, lat=20.55, lng=78.84, radius_m=200, restrict=True)
            if new_id:
                DB.staff_attendance.delete_one({"id": new_id})
            restore_row(doc_id)

    def test_no_campus_set_distance_null(self, ctx):
        """Without a campus location, distance_m and inside_campus are null."""
        uid = ctx["staff"][0]
        doc_id = hide_today_row(uid)
        new_id = None
        try:
            set_campus(ctx, lat=None, lng=None, radius_m=200, restrict=False)
            r = mark(ctx, "staff", "in", 10.0, 10.0, 10, "/tmp/f1.jpg")
            assert r.status_code == 200
            new_id = r.json()["id"]
            stamp = r.json()["in"]
            assert stamp["distance_m"] is None
            assert stamp["inside_campus"] is None
        finally:
            set_campus(ctx, lat=20.55, lng=78.84, radius_m=200, restrict=True)
            if new_id:
                DB.staff_attendance.delete_one({"id": new_id})
            restore_row(doc_id)


class TestAdminResetFlow:
    def test_reset_face_requires_admin(self, ctx):
        r = requests.delete(f"{API}/staff-attendance/faces/{ctx['staff'][0]}", headers=H(ctx, "staff"), timeout=30)
        assert r.status_code == 403

    def test_reset_face_then_me_shows_unregistered_but_rows_remain(self, ctx):
        # Use teacher — they have 1 row today (check-in), so after reset the row must still be there
        uid = ctx["teacher"][0]
        rows_before = DB.staff_attendance.count_documents({"user_id": uid})
        r = requests.delete(f"{API}/staff-attendance/faces/{uid}", headers=H(ctx, "admin"), timeout=30)
        assert r.status_code == 200
        me = requests.get(f"{API}/staff-attendance/me", headers=H(ctx, "teacher"), timeout=30).json()
        assert me["registered"] is False
        rows_after = DB.staff_attendance.count_documents({"user_id": uid})
        assert rows_before == rows_after
        # Second delete -> 404
        r2 = requests.delete(f"{API}/staff-attendance/faces/{uid}", headers=H(ctx, "admin"), timeout=30)
        assert r2.status_code == 404
        # Re-register
        with open("/tmp/f3.jpg", "rb") as f:
            rr = requests.post(f"{API}/staff-attendance/face", headers=H(ctx, "teacher"),
                               files={"file": ("f.jpg", f, "image/jpeg")}, timeout=60)
        assert rr.status_code == 200 and rr.json()["registered"] is True


class TestFaceRegistrationErrors:
    def test_no_face_422(self, ctx):
        """Register a plain color image → no face detected."""
        import io
        try:
            from PIL import Image
        except ImportError:
            pytest.skip("Pillow unavailable")
        buf = io.BytesIO()
        Image.new("RGB", (200, 200), (20, 20, 20)).save(buf, "JPEG")
        buf.seek(0)
        # staff already registered; use pending user? pending can't register (no perm)
        # Instead: reset teacher, try no-face, then restore
        uid = ctx["teacher"][0]
        requests.delete(f"{API}/staff-attendance/faces/{uid}", headers=H(ctx, "admin"), timeout=30)
        try:
            r = requests.post(f"{API}/staff-attendance/face", headers=H(ctx, "teacher"),
                              files={"file": ("f.jpg", buf, "image/jpeg")}, timeout=60)
            assert r.status_code == 422, r.text
        finally:
            with open("/tmp/f3.jpg", "rb") as f:
                requests.post(f"{API}/staff-attendance/face", headers=H(ctx, "teacher"),
                              files={"file": ("f.jpg", f, "image/jpeg")}, timeout=60)


class TestIsolation:
    def test_staff_cannot_mark_using_another_tokens_photo(self, ctx):
        """A staff user marking with a *different* person's face should get 403 face mismatch (never
        create a row for themself using someone else's identity)."""
        uid = ctx["staff"][0]
        doc_id = hide_today_row(uid)
        try:
            r = mark(ctx, "staff", "in", 20.55, 78.84, 10, "/tmp/f3.jpg")
            # f3 is teacher's face; marking as staff -> face mismatch 403
            assert r.status_code == 403, r.text
            assert DB.staff_attendance.find_one({"user_id": uid, "date": ist_today()}) is None
        finally:
            restore_row(doc_id)


def test_final_restore_state(ctx):
    """Final check — ensure briefing state (campus set, faces registered) still holds for next runs."""
    me_s = requests.get(f"{API}/staff-attendance/me", headers=H(ctx, "staff"), timeout=30).json()
    me_t = requests.get(f"{API}/staff-attendance/me", headers=H(ctx, "teacher"), timeout=30).json()
    assert me_s["registered"] and me_t["registered"]
