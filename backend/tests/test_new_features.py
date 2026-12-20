"""Backend tests for iteration 4: Staff, Admissions, Student new fields, Fee reminder cron, Registers, Attendance report."""
import os
import subprocess
import uuid
import copy
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if not BASE_URL:
    for line in open("/app/frontend/.env"):
        if line.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().strip('"')
BASE_URL = BASE_URL.rstrip("/")
API = BASE_URL + "/api/erp"
CRON = BASE_URL + "/api/cron"
IST = ZoneInfo("Asia/Kolkata")


def _tok(email):
    out = subprocess.run(["python3", "/tmp/tok.py", email], capture_output=True, text=True, timeout=30)
    uid, jwt = out.stdout.strip().split(" ", 1)
    return uid, jwt


def _secret():
    if os.environ.get("WEBHOOK_CRON_SECRET"):
        return os.environ["WEBHOOK_CRON_SECRET"]
    for line in open("/app/backend/.env"):
        if line.startswith("WEBHOOK_CRON_SECRET="):
            return line.split("=", 1)[1].strip().strip('"')
    pytest.skip("No WEBHOOK_CRON_SECRET")


@pytest.fixture(scope="module")
def admin():
    _, jwt = _tok("admin+clerk_test@example.com")
    return {"Authorization": f"Bearer {jwt}"}


@pytest.fixture(scope="module")
def staff():
    _, jwt = _tok("staff+clerk_test@example.com")
    return {"Authorization": f"Bearer {jwt}"}


@pytest.fixture(scope="module")
def pending():
    _, jwt = _tok("pending+clerk_test@example.com")
    return {"Authorization": f"Bearer {jwt}"}


# -------- Staff --------
class TestStaff:
    created_ids = []

    def test_staff_list_as_staff_ok(self, staff):
        r = requests.get(f"{API}/staff", headers=staff, timeout=30)
        assert r.status_code == 200
        assert "staff" in r.json() and "stats" in r.json()

    def test_staff_pending_forbidden(self, pending):
        r = requests.get(f"{API}/staff", headers=pending, timeout=30)
        assert r.status_code == 403

    def test_staff_create_requires_admin(self, staff):
        r = requests.post(f"{API}/staff", headers=staff, json={"name": "TEST_Nope", "mobile": "1234567890"}, timeout=30)
        assert r.status_code == 403

    def test_staff_create_admin(self, admin):
        payload = {
            "name": "TEST_Teacher One", "mobile": "9999900000", "category": "Teaching",
            "designation": "Primary Teacher", "subjects": ["Math", "Science"],
            "assignments": [{"class_name": "Class 1", "section": "A", "subject": "Math"}],
            "class_teacher_of": "Class 1 A"
        }
        r = requests.post(f"{API}/staff", headers=admin, json=payload, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["name"] == "TEST_Teacher One"
        assert data["employee_no"].startswith("EMP-")
        assert len(data["employee_no"]) == 8  # EMP-NNNN
        assert data["subjects"] == ["Math", "Science"]
        TestStaff.created_ids.append(data["id"])

        # GET verifies persistence
        listing = requests.get(f"{API}/staff", headers=admin, timeout=30).json()
        assert any(p["id"] == data["id"] and p["name"] == "TEST_Teacher One" for p in listing["staff"])

    def test_staff_invalid_class_assignment(self, admin):
        r = requests.post(f"{API}/staff", headers=admin, json={
            "name": "TEST_Bad", "mobile": "1", "assignments": [{"class_name": "Class 99", "section": "A", "subject": "X"}]
        }, timeout=30)
        assert r.status_code == 422

    def test_staff_update(self, admin):
        if not TestStaff.created_ids:
            pytest.skip("no created")
        sid = TestStaff.created_ids[0]
        r = requests.put(f"{API}/staff/{sid}", headers=admin, json={
            "name": "TEST_Teacher One Updated", "mobile": "9999900001", "designation": "Senior Teacher",
            "subjects": ["Math"], "assignments": []
        }, timeout=30)
        assert r.status_code == 200, r.text
        assert r.json()["name"] == "TEST_Teacher One Updated"

    def test_staff_delete_requires_admin(self, staff):
        if not TestStaff.created_ids:
            pytest.skip()
        r = requests.delete(f"{API}/staff/{TestStaff.created_ids[0]}", headers=staff, timeout=30)
        assert r.status_code == 403

    def test_staff_delete(self, admin):
        if not TestStaff.created_ids:
            pytest.skip()
        r = requests.delete(f"{API}/staff/{TestStaff.created_ids[0]}", headers=admin, timeout=30)
        assert r.status_code == 200
        # Should not appear in list
        listing = requests.get(f"{API}/staff", headers=admin, timeout=30).json()
        assert not any(p["id"] == TestStaff.created_ids[0] for p in listing["staff"])
        TestStaff.created_ids.clear()


# -------- Admissions --------
class TestAdmissions:
    def test_list(self, admin):
        r = requests.get(f"{API}/admissions", headers=admin, timeout=30)
        assert r.status_code == 200
        body = r.json()
        assert "enquiries" in body and "stages" in body and "counts" in body
        assert set(body["stages"]) == {"New", "Contacted", "Under Review", "Converted", "Rejected"}

    def test_patch_unknown_stage(self, admin):
        listing = requests.get(f"{API}/admissions", headers=admin, timeout=30).json()
        if not listing["enquiries"]:
            pytest.skip("no enquiries")
        eid = listing["enquiries"][0]["id"]
        r = requests.patch(f"{API}/admissions/{eid}", headers=admin, json={"stage": "Garbage"}, timeout=30)
        assert r.status_code == 422

    def test_patch_404(self, admin):
        r = requests.patch(f"{API}/admissions/nope-xxxx", headers=admin, json={"stage": "Contacted"}, timeout=30)
        assert r.status_code == 404

    def test_patch_stage_roundtrip(self, admin):
        listing = requests.get(f"{API}/admissions", headers=admin, timeout=30).json()
        candidate = next((e for e in listing["enquiries"] if e["stage"] != "Converted" and "TEST_" in (e.get("name") or "")), None)
        if candidate is None:
            candidate = next((e for e in listing["enquiries"] if e["stage"] != "Converted"), None)
        if candidate is None:
            pytest.skip("no mutable enquiry")
        prev_stage = candidate["stage"]
        prev_note = candidate.get("note", "")
        eid = candidate["id"]
        r = requests.patch(f"{API}/admissions/{eid}", headers=admin, json={"stage": "Contacted", "note": "TEST_touched"}, timeout=30)
        assert r.status_code == 200
        read = requests.get(f"{API}/admissions/{eid}", headers=admin, timeout=30).json()
        assert read["stage"] == "Contacted" and read["note"] == "TEST_touched"
        # restore
        requests.patch(f"{API}/admissions/{eid}", headers=admin, json={"stage": prev_stage, "note": prev_note}, timeout=30)


# -------- Student new fields --------
class TestStudentFields:
    created_ids = []

    def test_create_with_new_fields(self, admin):
        payload = {
            "name": "TEST_NewFields Child", "class_name": "Class 5", "section": "A", "mobile": "9800011111",
            "aadhaar_no": "1234 5678 9012", "apaar_id": "APAAR-X1", "pen_no": "PEN-99",
            "religion": "Hindu", "caste": "General", "caste_category": "General",
            "previous_class": "Class 4", "leaving_certificate_no": "LC-77", "last_exam_passed": "Class 4",
            "father_occupation": "Engineer", "father_income": "500000", "father_mobile": "9811111111",
            "mother_occupation": "Teacher", "mother_income": "300000", "mother_mobile": "9822222222",
            "bank_account_holder": "TEST_ Dad", "bank_account_no": "0001112223", "bank_name": "SBI", "bank_ifsc": "SBIN0001234",
        }
        r = requests.post(f"{API}/students", headers=admin, json=payload, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        TestStudentFields.created_ids.append(data["id"])

        # verify every field roundtrips
        read = requests.get(f"{API}/students/{data['id']}", headers=admin, timeout=30).json()
        for key in ("aadhaar_no", "apaar_id", "pen_no", "religion", "caste", "caste_category",
                    "previous_class", "leaving_certificate_no", "last_exam_passed",
                    "father_occupation", "father_income", "father_mobile",
                    "mother_occupation", "mother_income", "mother_mobile",
                    "bank_account_holder", "bank_account_no", "bank_name", "bank_ifsc"):
            assert read[key] == payload[key], f"field {key} mismatch: {read[key]!r} vs {payload[key]!r}"

    def test_update_keeps_fields(self, admin):
        if not TestStudentFields.created_ids:
            pytest.skip()
        sid = TestStudentFields.created_ids[0]
        current = requests.get(f"{API}/students/{sid}", headers=admin, timeout=30).json()
        update = {**current, "religion": "Buddhist"}
        # strip fields not in StudentIn
        for k in ("id", "admission_date", "photo_file_id", "is_sample", "created_by", "created_at"):
            update.pop(k, None)
        r = requests.put(f"{API}/students/{sid}", headers=admin, json=update, timeout=30)
        assert r.status_code == 200, r.text
        after = requests.get(f"{API}/students/{sid}", headers=admin, timeout=30).json()
        assert after["religion"] == "Buddhist"
        assert after["apaar_id"] == "APAAR-X1"  # preserved

    def test_cleanup_mark_inactive(self, admin):
        for sid in TestStudentFields.created_ids:
            cur = requests.get(f"{API}/students/{sid}", headers=admin, timeout=30).json()
            for k in ("id", "admission_date", "photo_file_id", "is_sample", "created_by", "created_at"):
                cur.pop(k, None)
            cur["status"] = "Inactive"
            requests.put(f"{API}/students/{sid}", headers=admin, json=cur, timeout=30)
            # try hard delete
            requests.delete(f"{API}/students/{sid}", headers=admin, timeout=30)


# -------- Fee Reminders Cron --------
class TestFeeReminders:
    temp_state = {}

    def test_cron_no_auth(self):
        r = requests.post(f"{CRON}/fee-reminders", json={}, timeout=30)
        assert r.status_code == 401

    def test_cron_wrong_bearer(self):
        r = requests.post(f"{CRON}/fee-reminders", headers={"Authorization": "Bearer wrong"}, json={}, timeout=30)
        assert r.status_code == 401

    def test_cron_bad_body(self):
        s = _secret()
        r = requests.post(f"{CRON}/fee-reminders", headers={"Authorization": f"Bearer {s}"}, data="not json", timeout=30)
        assert r.status_code == 400

    def test_cron_full_flow(self, admin):
        # Choose Class 12 - least likely to have active students
        target_class = "Class 12"
        s = _secret()
        # Snapshot fee structures via GET
        fs_list = requests.get(f"{API}/fee-structures", headers=admin, timeout=30).json()
        current = next((f for f in fs_list if f["class_name"] == target_class), None)
        assert current is not None
        TestFeeReminders.temp_state["class"] = target_class
        TestFeeReminders.temp_state["original"] = copy.deepcopy(current)

        # Compute due date = today+3 (IST)
        due = (datetime.now(IST).date() + timedelta(days=3)).isoformat()
        unique = f"TEST_HEAD_{uuid.uuid4().hex[:6]}"
        new_heads = list(current.get("heads") or []) + [{"name": unique, "amount": 101, "due_date": due}]
        year = current.get("academic_year") or f"{datetime.now(IST).year}-{datetime.now(IST).year+1}"
        r = requests.put(f"{API}/fee-structures/{target_class}", headers=admin,
                         json={"academic_year": year, "heads": new_heads}, timeout=30)
        assert r.status_code == 200, r.text
        TestFeeReminders.temp_state["head_name"] = unique

        # Create TEST_ student in this class with email delivered@resend.dev
        payload = {"name": "TEST_Reminder Child", "class_name": target_class, "section": "A",
                   "mobile": "9800000000", "email": "delivered@resend.dev"}
        r = requests.post(f"{API}/students", headers=admin, json=payload, timeout=30)
        assert r.status_code == 200, r.text
        sid = r.json()["id"]
        TestFeeReminders.temp_state["student_id"] = sid

        # Reminders list before
        before = requests.get(f"{API}/fee-reminders", headers=admin, timeout=30).json()
        pre_count = sum(1 for row in before["reminders"] if row.get("student_id") == sid)

        # Fire cron
        run_id = f"test-{uuid.uuid4().hex[:8]}"
        r = requests.post(f"{CRON}/fee-reminders",
                          headers={"Authorization": f"Bearer {s}", "X-Webhook-Id": run_id},
                          json={"run_id": run_id}, timeout=30)
        assert r.status_code == 200, r.text
        assert r.json().get("accepted") is True
        assert r.json().get("duplicate") is not True

        # Wait for background task
        import time
        time.sleep(6)

        # Same webhook id → duplicate ack
        r2 = requests.post(f"{CRON}/fee-reminders",
                           headers={"Authorization": f"Bearer {s}", "X-Webhook-Id": run_id},
                           json={"run_id": run_id}, timeout=30)
        assert r2.status_code == 200
        assert r2.json().get("duplicate") is True

        # Fire with a different run id - should NOT send a second reminder for same key (idempotent via fee_reminders._id)
        run_id2 = f"test-{uuid.uuid4().hex[:8]}"
        r3 = requests.post(f"{CRON}/fee-reminders",
                           headers={"Authorization": f"Bearer {s}", "X-Webhook-Id": run_id2},
                           json={"run_id": run_id2}, timeout=30)
        assert r3.status_code == 200
        time.sleep(4)

        # Check reminders - exactly one new row for our student + head + due
        after = requests.get(f"{API}/fee-reminders", headers=admin, timeout=30).json()
        matching = [row for row in after["reminders"]
                    if row.get("student_id") == sid and row.get("head") == unique and row.get("due_date") == due]
        assert len(matching) == 1, f"Expected exactly 1 reminder row, got {len(matching)}: {matching}"
        assert matching[0]["email"] == "delivered@resend.dev"
        assert matching[0]["status"] in ("sent", "sending", "failed")
        assert "students_with_email" in after and "students_total" in after

    def test_cleanup(self, admin):
        st = TestFeeReminders.temp_state
        if "student_id" in st:
            # mark inactive first, then try delete
            cur = requests.get(f"{API}/students/{st['student_id']}", headers=admin, timeout=30).json()
            for k in ("id", "admission_date", "photo_file_id", "is_sample", "created_by", "created_at"):
                cur.pop(k, None)
            cur["status"] = "Inactive"
            requests.put(f"{API}/students/{st['student_id']}", headers=admin, json=cur, timeout=30)
            requests.delete(f"{API}/students/{st['student_id']}", headers=admin, timeout=30)
        if "original" in st:
            orig = st["original"]
            requests.put(f"{API}/fee-structures/{st['class']}", headers=admin,
                         json={"academic_year": orig.get("academic_year") or "2026-2027",
                               "heads": orig.get("heads") or []}, timeout=30)


# -------- Registers --------
class TestRegisters:
    created = []  # (key, id)

    def test_list_registers(self, staff):
        r = requests.get(f"{API}/registers", headers=staff, timeout=30)
        assert r.status_code == 200
        data = r.json()
        assert isinstance(data, list) and len(data) > 10
        keys = {m["key"] for m in data}
        for k in ("expenses", "timetable", "books", "book_issues", "notices", "payroll", "leave_requests"):
            assert k in keys

    def test_pending_forbidden(self, pending):
        r = requests.get(f"{API}/registers", headers=pending, timeout=30)
        assert r.status_code == 403

    def test_unknown_key_404(self, admin):
        r = requests.get(f"{API}/registers/does-not-exist", headers=admin, timeout=30)
        assert r.status_code == 404

    def test_read_register_fields(self, admin):
        r = requests.get(f"{API}/registers/expenses", headers=admin, timeout=30)
        assert r.status_code == 200
        body = r.json()
        assert body["key"] == "expenses" and "fields" in body and "rows" in body
        names = {f["name"] for f in body["fields"]}
        assert {"date", "category", "description", "amount"} <= names

    def test_add_record_required_missing(self, staff):
        # missing required 'date' etc.
        r = requests.post(f"{API}/registers/expenses", headers=staff, json={"description": "x"}, timeout=30)
        assert r.status_code == 422

    def test_add_record_bad_number(self, staff):
        r = requests.post(f"{API}/registers/expenses", headers=staff,
                          json={"date": "2026-12-01", "category": "Other", "description": "TEST_x", "amount": "not-a-number"},
                          timeout=30)
        assert r.status_code == 422

    def test_add_record_unknown_select(self, staff):
        r = requests.post(f"{API}/registers/expenses", headers=staff,
                          json={"date": "2026-12-01", "category": "NotInList", "description": "TEST_", "amount": 10},
                          timeout=30)
        assert r.status_code == 422

    def test_add_edit_search_delete(self, admin, staff):
        # Staff writes
        r = requests.post(f"{API}/registers/notices", headers=staff,
                          json={"title": "TEST_Notice A", "audience": "Everyone", "date": "2026-12-01", "message": "hi"},
                          timeout=30)
        assert r.status_code == 200, r.text
        rec = r.json()
        TestRegisters.created.append(("notices", rec["id"]))
        assert rec["title"] == "TEST_Notice A"

        # Read-back
        rows = requests.get(f"{API}/registers/notices", headers=admin, timeout=30).json()["rows"]
        assert any(x["id"] == rec["id"] for x in rows)

        # Edit
        r = requests.put(f"{API}/registers/notices/{rec['id']}", headers=staff,
                         json={"title": "TEST_Notice A Updated", "audience": "Staff", "date": "2026-12-02", "message": "hi2"},
                         timeout=30)
        assert r.status_code == 200
        rows = requests.get(f"{API}/registers/notices", headers=admin, timeout=30).json()["rows"]
        got = next(x for x in rows if x["id"] == rec["id"])
        assert got["title"] == "TEST_Notice A Updated" and got["audience"] == "Staff"

        # Staff cannot delete
        r = requests.delete(f"{API}/registers/notices/{rec['id']}", headers=staff, timeout=30)
        assert r.status_code == 403

        # Admin deletes
        r = requests.delete(f"{API}/registers/notices/{rec['id']}", headers=admin, timeout=30)
        assert r.status_code == 200
        rows = requests.get(f"{API}/registers/notices", headers=admin, timeout=30).json()["rows"]
        assert not any(x["id"] == rec["id"] for x in rows)
        TestRegisters.created.remove(("notices", rec["id"]))

    def test_cleanup(self, admin):
        for key, rid in TestRegisters.created:
            requests.delete(f"{API}/registers/{key}/{rid}", headers=admin, timeout=15)
        TestRegisters.created.clear()


# -------- Attendance report --------
class TestAttendanceReport:
    def test_report(self, admin):
        month = datetime.now(IST).date().strftime("%Y-%m")
        r = requests.get(f"{API}/attendance/report", headers=admin,
                         params={"class_name": "Class 1", "section": "A", "month": month}, timeout=30)
        assert r.status_code == 200
        data = r.json()
        assert "rows" in data and isinstance(data["rows"], list)
        for row in data["rows"]:
            assert "present" in row and "absent" in row and "percent" in row

    def test_report_pending_forbidden(self, pending):
        month = datetime.now(IST).date().strftime("%Y-%m")
        r = requests.get(f"{API}/attendance/report", headers=pending,
                         params={"class_name": "Class 1", "section": "A", "month": month}, timeout=30)
        assert r.status_code == 403
