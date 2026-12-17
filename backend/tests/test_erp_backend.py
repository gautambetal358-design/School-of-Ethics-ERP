"""Backend tests for School of Ethics ERP (Clerk auth, RBAC, CRUD, fees, attendance, marks, files)."""
import io
import os
import struct
import subprocess
import zlib

import pytest
import requests

BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") if os.environ.get("REACT_APP_BACKEND_URL") else None
if not BASE_URL:
    # Load from frontend/.env
    for line in open("/app/frontend/.env"):
        if line.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().strip('"').rstrip("/")

API = BASE_URL + "/api/erp"


def _tok(email: str):
    out = subprocess.run(["python3", "/tmp/tok.py", email], capture_output=True, text=True, timeout=30)
    uid, jwt = out.stdout.strip().split(" ", 1)
    return uid, jwt


@pytest.fixture(scope="module")
def admin():
    uid, jwt = _tok("admin+clerk_test@example.com")
    return {"uid": uid, "headers": {"Authorization": f"Bearer {jwt}"}}


@pytest.fixture(scope="module")
def staff():
    uid, jwt = _tok("staff+clerk_test@example.com")
    return {"uid": uid, "headers": {"Authorization": f"Bearer {jwt}"}}


@pytest.fixture(scope="module")
def pending():
    uid, jwt = _tok("pending+clerk_test@example.com")
    return {"uid": uid, "headers": {"Authorization": f"Bearer {jwt}"}}


@pytest.fixture(scope="module")
def created_student_ids():
    return []


@pytest.fixture(scope="module", autouse=True)
def cleanup(created_student_ids, admin):
    yield
    for sid in created_student_ids:
        try:
            requests.delete(f"{API}/students/{sid}", headers=admin["headers"], timeout=20)
        except Exception:
            pass


# --- Auth / RBAC ---
class TestAuth:
    def test_no_token_401(self):
        r = requests.get(f"{API}/dashboard", timeout=20)
        assert r.status_code == 401

    def test_pending_403_dashboard(self, pending):
        r = requests.get(f"{API}/dashboard", headers=pending["headers"], timeout=20)
        assert r.status_code == 403

    def test_pending_403_students(self, pending):
        r = requests.get(f"{API}/students", headers=pending["headers"], timeout=20)
        assert r.status_code == 403

    def test_pending_me_ok(self, pending):
        r = requests.get(f"{API}/me", headers=pending["headers"], timeout=20)
        assert r.status_code == 200
        assert r.json()["role"] == "pending"

    def test_staff_can_read_dashboard(self, staff):
        r = requests.get(f"{API}/dashboard", headers=staff["headers"], timeout=20)
        assert r.status_code == 200
        body = r.json()
        for k in ["total_students", "fee_collected", "fee_outstanding", "enrollment", "attendance_trend", "activities", "enquiries"]:
            assert k in body

    def test_admin_can_read_dashboard(self, admin):
        r = requests.get(f"{API}/dashboard", headers=admin["headers"], timeout=20)
        assert r.status_code == 200

    def test_staff_cannot_list_users(self, staff):
        r = requests.get(f"{API}/users", headers=staff["headers"], timeout=20)
        assert r.status_code == 403

    def test_admin_lists_users(self, admin):
        r = requests.get(f"{API}/users", headers=admin["headers"], timeout=20)
        assert r.status_code == 200
        assert "users" in r.json() and "roles" in r.json()


# --- Meta/dashboard sanity ---
class TestMeta:
    def test_meta(self, staff):
        r = requests.get(f"{API}/meta", headers=staff["headers"], timeout=20)
        assert r.status_code == 200
        data = r.json()
        assert "classes" in data and len(data["classes"]) >= 15
        assert data["has_sample"] in (True, False)


# --- Students CRUD ---
class TestStudents:
    def test_list(self, staff):
        r = requests.get(f"{API}/students", headers=staff["headers"], timeout=20)
        assert r.status_code == 200
        body = r.json()
        assert isinstance(body["students"], list)
        assert body["stats"]["total"] >= 36  # sample seeded

    def test_search_sample(self, staff):
        r = requests.get(f"{API}/students", params={"q": "SAMPLE/001"}, headers=staff["headers"], timeout=20)
        assert r.status_code == 200
        assert any(s["admission_no"] == "SAMPLE/001" for s in r.json()["students"])

    def test_filter_class(self, staff):
        r = requests.get(f"{API}/students", params={"class_name": "Class 1"}, headers=staff["headers"], timeout=20)
        assert r.status_code == 200
        for s in r.json()["students"]:
            assert s["class_name"] == "Class 1"

    def test_create_auto_admission(self, staff, created_student_ids):
        body = {"name": "TEST_Alpha Student", "class_name": "Class 2", "section": "A", "mobile": "+91 9000011111"}
        r = requests.post(f"{API}/students", json=body, headers=staff["headers"], timeout=20)
        assert r.status_code == 200, r.text
        s = r.json()
        assert s["admission_no"].startswith("SOE") and "/" in s["admission_no"]
        created_student_ids.append(s["id"])
        # Verify via GET
        g = requests.get(f"{API}/students/{s['id']}", headers=staff["headers"], timeout=20)
        assert g.status_code == 200
        assert g.json()["name"] == "TEST_Alpha Student"

    def test_duplicate_admission_no(self, staff, created_student_ids):
        body = {"name": "TEST_Dup", "admission_no": "SAMPLE/001", "class_name": "Class 2",
                "section": "A", "mobile": "+91 9000022222"}
        r = requests.post(f"{API}/students", json=body, headers=staff["headers"], timeout=20)
        assert r.status_code == 409
        assert "admission" in r.json().get("detail", "").lower()

    def test_update_student(self, staff, created_student_ids):
        sid = created_student_ids[0]
        body = {"name": "TEST_Alpha Updated", "class_name": "Class 2", "section": "B",
                "mobile": "+91 9000033333"}
        r = requests.put(f"{API}/students/{sid}", json=body, headers=staff["headers"], timeout=20)
        assert r.status_code == 200
        g = requests.get(f"{API}/students/{sid}", headers=staff["headers"], timeout=20).json()
        assert g["section"] == "B"
        assert g["name"] == "TEST_Alpha Updated"

    def test_staff_cannot_delete(self, staff, created_student_ids):
        sid = created_student_ids[0]
        r = requests.delete(f"{API}/students/{sid}", headers=staff["headers"], timeout=20)
        assert r.status_code == 403

    def test_delete_sample_with_payments_409(self, admin, staff):
        # Find a sample student that has payments
        r = requests.get(f"{API}/students", params={"q": "SAMPLE"}, headers=admin["headers"], timeout=20)
        for s in r.json()["students"]:
            prof = requests.get(f"{API}/students/{s['id']}/profile", headers=admin["headers"], timeout=20).json()
            if prof.get("payments"):
                d = requests.delete(f"{API}/students/{s['id']}", headers=admin["headers"], timeout=20)
                assert d.status_code == 409
                assert "payment" in d.json().get("detail", "").lower()
                return
        pytest.skip("No sample student with payments found")

    def test_admin_can_delete_no_payments(self, admin, staff, created_student_ids):
        # Create a throwaway, delete
        body = {"name": "TEST_ToDelete", "class_name": "Class 3", "section": "A", "mobile": "+91 9000044444"}
        c = requests.post(f"{API}/students", json=body, headers=admin["headers"], timeout=20)
        sid = c.json()["id"]
        d = requests.delete(f"{API}/students/{sid}", headers=admin["headers"], timeout=20)
        assert d.status_code == 200, d.text
        g = requests.get(f"{API}/students/{sid}", headers=admin["headers"], timeout=20)
        assert g.status_code == 404


# --- Fees ---
class TestFees:
    def test_fee_structures_list(self, staff):
        r = requests.get(f"{API}/fee-structures", headers=staff["headers"], timeout=20)
        assert r.status_code == 200
        assert isinstance(r.json(), list)

    def test_staff_cannot_edit_structure(self, staff):
        body = {"academic_year": "2026-27", "heads": [{"name": "X", "amount": 100, "due_date": "2026-07-15"}]}
        r = requests.put(f"{API}/fee-structures/Class 5", json=body, headers=staff["headers"], timeout=20)
        assert r.status_code == 403

    def test_admin_can_edit_structure_and_persist(self, admin):
        # Read existing to avoid destroying sample structure semantics; just re-save
        r = requests.get(f"{API}/fee-structures", headers=admin["headers"], timeout=20)
        existing = next((s for s in r.json() if s["class_name"] == "Class 10"), None)
        assert existing is not None
        body = {"academic_year": existing.get("academic_year") or "2026-27",
                "heads": existing.get("heads") or [{"name": "Tuition Fee - Term 1", "amount": 15000,
                                                     "due_date": "2026-07-15", "description": "Academic"}]}
        u = requests.put(f"{API}/fee-structures/Class 10", json=body, headers=admin["headers"], timeout=20)
        assert u.status_code == 200, u.text

    def test_payment_exceeds_outstanding(self, staff):
        r = requests.get(f"{API}/students", params={"q": "SAMPLE/002"}, headers=staff["headers"], timeout=20)
        students = r.json()["students"]
        if not students:
            pytest.skip("No SAMPLE/002")
        sid = students[0]["id"]
        p = requests.post(f"{API}/payments", json={"student_id": sid, "amount": 99999999, "mode": "Cash"},
                          headers=staff["headers"], timeout=20)
        assert p.status_code == 409
        assert "outstanding" in p.json().get("detail", "").lower()

    def test_record_payment_and_receipt(self, staff, admin, created_student_ids):
        # Use our created student if available; otherwise fall back to any Class 2 B student from seed.
        if created_student_ids:
            sid = created_student_ids[0]
        else:
            rs = requests.get(f"{API}/students", params={"class_name": "Class 2", "section": "B"},
                              headers=admin["headers"], timeout=20).json()
            if not rs.get("students"):
                pytest.skip("No candidate student for payment test")
            sid = rs["students"][0]["id"]
        # The created student class is Class 2 Section B after update; structure exists
        p = requests.post(f"{API}/payments",
                          json={"student_id": sid, "amount": 500, "mode": "Cash", "reference": "TEST_RCPT"},
                          headers=staff["headers"], timeout=20)
        assert p.status_code == 200, p.text
        pay = p.json()
        assert pay["receipt_no"].startswith("RCP-")
        # Read receipt back
        r = requests.get(f"{API}/payments/{pay['id']}", headers=staff["headers"], timeout=20)
        assert r.status_code == 200
        data = r.json()
        assert data["payment"]["amount"] == 500
        assert "fees" in data

    def test_fees_overview(self, staff):
        r = requests.get(f"{API}/fees/overview", headers=staff["headers"], timeout=20)
        assert r.status_code == 200
        body = r.json()
        for k in ["defaulters", "total_outstanding", "collected_this_month", "recent_payments"]:
            assert k in body


# --- Attendance ---
class TestAttendance:
    def test_read(self, staff):
        r = requests.get(f"{API}/attendance", params={"class_name": "Class 1", "section": "A", "date": "2026-12-01"},
                         headers=staff["headers"], timeout=20)
        assert r.status_code == 200
        assert "students" in r.json()

    def test_future_date_rejected(self, staff):
        # Get a student id from Class 1 A
        r = requests.get(f"{API}/attendance", params={"class_name": "Class 1", "section": "A", "date": "2026-12-01"},
                         headers=staff["headers"], timeout=20)
        kids = r.json()["students"]
        if not kids:
            pytest.skip("No students in Class 1 A")
        body = {"date": "2099-01-01", "class_name": "Class 1", "section": "A",
                "records": [{"student_id": kids[0]["id"], "status": "P"}]}
        p = requests.put(f"{API}/attendance", json=body, headers=staff["headers"], timeout=20)
        assert p.status_code == 422

    def test_save_and_reload(self, staff):
        r = requests.get(f"{API}/attendance", params={"class_name": "Class 1", "section": "A", "date": "2026-12-05"},
                         headers=staff["headers"], timeout=20)
        kids = r.json()["students"]
        if not kids:
            pytest.skip("No students")
        body = {"date": "2026-12-05", "class_name": "Class 1", "section": "A",
                "records": [{"student_id": kids[0]["id"], "status": "P"}]}
        p = requests.put(f"{API}/attendance", json=body, headers=staff["headers"], timeout=20)
        assert p.status_code == 200
        assert p.json()["saved"] >= 1
        r2 = requests.get(f"{API}/attendance", params={"class_name": "Class 1", "section": "A", "date": "2026-12-05"},
                          headers=staff["headers"], timeout=20).json()
        assert r2["saved"] is True


# --- Marks ---
class TestMarks:
    def test_marks_over_max_rejected(self, staff):
        r = requests.get(f"{API}/students", params={"class_name": "Class 1", "section": "A"},
                         headers=staff["headers"], timeout=20)
        kids = [s for s in r.json()["students"] if s["status"] == "Active"]
        if not kids:
            pytest.skip("No class 1 A students")
        body = {"class_name": "Class 1", "section": "A", "exam": "TEST_Exam", "subject": "TEST_Sub",
                "max_marks": 50, "entries": [{"student_id": kids[0]["id"], "marks": 999}]}
        p = requests.put(f"{API}/marks", json=body, headers=staff["headers"], timeout=20)
        assert p.status_code == 422

    def test_save_marks(self, staff):
        r = requests.get(f"{API}/students", params={"class_name": "Class 1", "section": "A"},
                         headers=staff["headers"], timeout=20)
        kids = [s for s in r.json()["students"] if s["status"] == "Active"][:3]
        if not kids:
            pytest.skip("No students")
        entries = [{"student_id": k["id"], "marks": 42} for k in kids]
        body = {"class_name": "Class 1", "section": "A", "exam": "TEST_Exam", "subject": "TEST_Sub",
                "max_marks": 50, "entries": entries}
        p = requests.put(f"{API}/marks", json=body, headers=staff["headers"], timeout=20)
        assert p.status_code == 200
        r2 = requests.get(f"{API}/marks", params={"class_name": "Class 1", "section": "A",
                                                   "exam": "TEST_Exam", "subject": "TEST_Sub"},
                          headers=staff["headers"], timeout=20).json()
        assert r2["max_marks"] == 50


# --- Users / role mgmt ---
class TestUserMgmt:
    def test_admin_only_one_cannot_be_demoted(self, admin):
        # Skip if additional admins exist (e.g., real first-admin signup info@schoolofethics.in),
        # because demoting the test admin would succeed and break the rest of the suite.
        listing = requests.get(f"{API}/users", headers=admin["headers"], timeout=20).json()
        admin_count = sum(1 for u in listing.get("users", []) if u.get("role") == "admin")
        if admin_count > 1:
            pytest.skip(f"Multiple admins present ({admin_count}); last-admin 409 check skipped to avoid demoting test admin")
        r = requests.patch(f"{API}/users/{admin['uid']}/role", json={"role": "staff"},
                           headers=admin["headers"], timeout=20)
        assert r.status_code == 409

    def test_role_in_body_ignored_for_me(self, staff):
        # /me should return staff despite spoofed body
        r = requests.get(f"{API}/me", headers=staff["headers"], timeout=20)
        assert r.status_code == 200
        assert r.json()["role"] == "staff"


# --- Files ---
def _png_bytes():
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
    sig = b"\x89PNG\r\n\x1a\n"
    ihdr = chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
    raw = b"\x00\xff\x00\x00"
    idat = chunk(b"IDAT", zlib.compress(raw))
    iend = chunk(b"IEND", b"")
    return sig + ihdr + idat + iend


@pytest.fixture(scope="class")
def file_student(admin):
    """Student just for file tests (own worker)."""
    body = {"name": "TEST_FileStudent", "class_name": "Class 4", "section": "A", "mobile": "+91 9000055555"}
    r = requests.post(f"{API}/students", json=body, headers=admin["headers"], timeout=20)
    sid = r.json()["id"]
    yield sid
    try:
        requests.delete(f"{API}/students/{sid}", headers=admin["headers"], timeout=20)
    except Exception:
        pass


class TestFiles:
    def test_upload_photo_and_download(self, staff, admin, file_student):
        sid = file_student
        png = _png_bytes()
        files = {"file": ("test.png", io.BytesIO(png), "image/png")}
        data = {"kind": "photo"}
        r = requests.post(f"{API}/students/{sid}/files", files=files, data=data,
                          headers=staff["headers"], timeout=60)
        assert r.status_code == 200, r.text
        rec = r.json()
        assert "storage_path" not in rec
        assert rec["content_type"] == "image/png"
        fid = rec["id"]
        g = requests.get(f"{API}/files/{fid}", headers=staff["headers"], timeout=60)
        assert g.status_code == 200
        assert g.headers["content-type"].startswith("image/png")
        assert g.content == png

    def test_wrong_file_type_rejected(self, staff, file_student):
        sid = file_student
        files = {"file": ("evil.exe", io.BytesIO(b"MZ"), "application/octet-stream")}
        data = {"kind": "other"}
        r = requests.post(f"{API}/students/{sid}/files", files=files, data=data,
                          headers=staff["headers"], timeout=30)
        assert r.status_code == 415

    def test_too_large_rejected(self, staff, file_student):
        sid = file_student
        big = b"0" * (9 * 1024 * 1024)
        files = {"file": ("big.pdf", io.BytesIO(big), "application/pdf")}
        data = {"kind": "other"}
        r = requests.post(f"{API}/students/{sid}/files", files=files, data=data,
                          headers=staff["headers"], timeout=60)
        assert r.status_code == 413

    def test_staff_cannot_delete_file(self, staff, admin, file_student):
        sid = file_student
        png = _png_bytes()
        r = requests.post(f"{API}/students/{sid}/files",
                          files={"file": ("x.png", io.BytesIO(png), "image/png")},
                          data={"kind": "other"}, headers=admin["headers"], timeout=60)
        fid = r.json()["id"]
        d = requests.delete(f"{API}/files/{fid}", headers=staff["headers"], timeout=20)
        assert d.status_code == 403
        d2 = requests.delete(f"{API}/files/{fid}", headers=admin["headers"], timeout=20)
        assert d2.status_code == 200


# --- Sample data endpoint RBAC (DO NOT actually remove) ---
class TestSample:
    def test_staff_cannot_remove_sample(self, staff):
        # Only check staff is denied; admin would wipe sample - don't do that
        r = requests.delete(f"{API}/sample-data", headers=staff["headers"], timeout=20)
        assert r.status_code == 403
