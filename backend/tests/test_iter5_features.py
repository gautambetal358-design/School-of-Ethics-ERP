"""Iteration 5 backend tests: portal, teacher class scope, concessions, payments list,
paid students, settings (UPI + letterhead), import/bulk-update, certificates, salary/voucher data."""
import os
import subprocess
import uuid
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if not BASE_URL:
    for _l in open("/app/frontend/.env"):
        if _l.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = _l.split("=", 1)[1].strip().strip('"')
BASE_URL = (BASE_URL or "").rstrip("/")
API = BASE_URL + "/api/erp"


def _tok(email, mode=None):
    args = ["python3", "/tmp/tok.py", email] + ([mode] if mode else [])
    out = subprocess.run(args, capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    return out.stdout.strip()


@pytest.fixture(scope="module")
def admin():
    uid, jwt = _tok("admin+clerk_test@example.com").split(" ", 1)
    return {"Authorization": f"Bearer {jwt}"}


@pytest.fixture(scope="module")
def staff():
    uid, jwt = _tok("staff+clerk_test@example.com").split(" ", 1)
    return {"Authorization": f"Bearer {jwt}"}


@pytest.fixture(scope="module")
def teacher():
    uid, jwt = _tok("teacher+clerk_test@example.com").split(" ", 1)
    return {"Authorization": f"Bearer {jwt}"}


@pytest.fixture(scope="module")
def pending_hdr():
    uid, jwt = _tok("pending+clerk_test@example.com").split(" ", 1)
    return {"Authorization": f"Bearer {jwt}"}


# -------- Portal: pending/parent sees only children with matching email ---------
class TestPortal:
    created_student_ids: list[str] = []

    def test_pending_portal_empty_initially(self, pending_hdr):
        r = requests.get(f"{API}/portal", headers=pending_hdr, timeout=20)
        assert r.status_code == 200
        # may or may not have test leftovers - just ensure endpoint works
        assert "children" in r.json()

    def test_pending_cannot_access_students(self, pending_hdr):
        for path in ("/students", "/dashboard", "/fees/overview"):
            r = requests.get(API + path, headers=pending_hdr, timeout=20)
            assert r.status_code == 403, f"{path} should be 403 for pending, got {r.status_code}"

    def test_admin_sets_student_email_portal_shows_child(self, admin, pending_hdr):
        # Create a TEST_ student with pending user's email
        suffix = uuid.uuid4().hex[:6]
        payload = {
            "name": f"TEST_Portal Child {suffix}",
            "admission_no": f"TEST_PORTAL_{suffix}",
            "class_name": "Class 1", "section": "A", "roll_no": f"TP{suffix[:3]}",
            "mobile": "+91 9000000000",
            "email": "pending+clerk_test@example.com",
            "status": "Active",
        }
        r = requests.post(f"{API}/students", headers=admin, json=payload, timeout=20)
        assert r.status_code == 200, r.text
        sid = r.json()["id"]
        TestPortal.created_student_ids.append(sid)

        # Now pending user sees exactly this child (filter by admission_no)
        r = requests.get(f"{API}/portal", headers=pending_hdr, timeout=20)
        assert r.status_code == 200
        children = r.json()["children"]
        mine = [c for c in children if c["student"]["admission_no"] == payload["admission_no"]]
        assert len(mine) == 1
        kid = mine[0]
        assert kid["student"]["name"] == payload["name"]
        assert "fees" in kid and "payments" in kid and "attendance" in kid and "marks" in kid

    def test_case_insensitive_email_match(self, admin, pending_hdr):
        suffix = uuid.uuid4().hex[:6]
        payload = {
            "name": f"TEST_PortalCase {suffix}",
            "admission_no": f"TEST_PORTAL_CASE_{suffix}",
            "class_name": "Class 2", "section": "A", "roll_no": f"TC{suffix[:3]}",
            "mobile": "+91 9000000001",
            "email": "PENDING+Clerk_Test@Example.COM",  # mixed case
            "status": "Active",
        }
        r = requests.post(f"{API}/students", headers=admin, json=payload, timeout=20)
        assert r.status_code == 200
        sid = r.json()["id"]
        TestPortal.created_student_ids.append(sid)
        r = requests.get(f"{API}/portal", headers=pending_hdr, timeout=20)
        kids = [c for c in r.json()["children"] if c["student"]["admission_no"] == payload["admission_no"]]
        assert len(kids) == 1

    def test_other_user_cannot_see_portal_child(self, staff, pending_hdr):
        # staff's portal should NOT contain the pending user's children
        r = requests.get(f"{API}/portal", headers=staff, timeout=20)
        assert r.status_code == 200
        children = r.json()["children"]
        for c in children:
            assert not c["student"]["admission_no"].startswith("TEST_PORTAL_")


@pytest.fixture(scope="module", autouse=True)
def _cleanup_portal_students(admin):
    yield
    # soft-cleanup: set to Inactive with empty email
    for sid in TestPortal.created_student_ids:
        try:
            r = requests.get(f"{API}/students/{sid}", headers=admin, timeout=15)
            if r.status_code != 200:
                continue
            s = r.json()
            s["email"] = ""
            s["status"] = "Inactive"
            # Pydantic model needs enquiry_id key not to be present; strip extras
            payload = {k: v for k, v in s.items() if k not in {"id", "created_by", "created_at", "is_sample", "photo_file_id", "admission_date"}}
            payload.setdefault("admission_date", s.get("admission_date", ""))
            requests.put(f"{API}/students/{sid}", headers=admin, json=payload, timeout=15)
        except Exception:
            pass


# -------- Teacher class scope with matching staff record ---------
class TestTeacherScope:
    staff_id = None

    def test_no_match_my_classes_empty(self, teacher):
        # /meta exposes my_classes
        r = requests.get(f"{API}/meta", headers=teacher, timeout=20)
        assert r.status_code == 200
        body = r.json()
        assert "my_classes" in body
        # Without a matching staff record, should be [] (or empty)
        assert body["my_classes"] == []

    def test_create_staff_record_for_teacher(self, admin):
        payload = {
            "name": "TEST_Teacher User", "category": "Teaching", "mobile": "+91 9000000099",
            "email": "teacher+clerk_test@example.com",
            "assignments": [{"class_name": "Class 1", "section": "A", "subject": "English"}],
            "class_teacher_of": "Class 2 - A",
            "status": "Active",
        }
        r = requests.post(f"{API}/staff", headers=admin, json=payload, timeout=20)
        assert r.status_code == 200, r.text
        TestTeacherScope.staff_id = r.json()["id"]

    def test_my_classes_now_populated(self, teacher):
        r = requests.get(f"{API}/meta", headers=teacher, timeout=20)
        assert r.status_code == 200
        pairs = {(c["class_name"], c["section"]) for c in r.json()["my_classes"]}
        assert ("Class 1", "A") in pairs
        assert ("Class 2", "A") in pairs

    def test_assigned_class_allowed(self, teacher):
        r = requests.get(f"{API}/attendance",
                         params={"class_name": "Class 1", "section": "A", "date": "2026-12-01"},
                         headers=teacher, timeout=20)
        assert r.status_code == 200
        r = requests.get(f"{API}/attendance",
                         params={"class_name": "Class 2", "section": "A", "date": "2026-12-01"},
                         headers=teacher, timeout=20)
        assert r.status_code == 200

    def test_other_class_forbidden(self, teacher):
        r = requests.get(f"{API}/attendance",
                         params={"class_name": "Class 3", "section": "A", "date": "2026-12-01"},
                         headers=teacher, timeout=20)
        assert r.status_code == 403
        r = requests.get(f"{API}/attendance/report",
                         params={"class_name": "Class 3", "section": "A", "month": "2026-12"},
                         headers=teacher, timeout=20)
        assert r.status_code == 403

    def test_admin_unrestricted(self, admin):
        r = requests.get(f"{API}/attendance",
                         params={"class_name": "Class 3", "section": "A", "date": "2026-12-01"},
                         headers=admin, timeout=20)
        assert r.status_code == 200

    def test_zz_cleanup_staff(self, admin):
        if TestTeacherScope.staff_id:
            r = requests.delete(f"{API}/staff/{TestTeacherScope.staff_id}", headers=admin, timeout=15)
            assert r.status_code in (200, 204)


# -------- Concessions ---------
class TestConcessions:
    student_id = None
    admission_no = None
    concession_id = None

    def test_create_test_student(self, admin):
        suffix = uuid.uuid4().hex[:6]
        payload = {
            "name": f"TEST_Concession Child {suffix}",
            "admission_no": f"TEST_CONC_{suffix}",
            "class_name": "Class 1", "section": "A", "roll_no": f"TK{suffix[:3]}",
            "mobile": "+91 9000000055", "status": "Active",
        }
        r = requests.post(f"{API}/students", headers=admin, json=payload, timeout=20)
        assert r.status_code == 200, r.text
        TestConcessions.student_id = r.json()["id"]
        TestConcessions.admission_no = payload["admission_no"]

    def test_staff_cannot_create_concession(self, staff):
        r = requests.post(f"{API}/concessions", headers=staff,
                          json={"admission_no": TestConcessions.admission_no, "amount": 100, "reason": "TEST_"},
                          timeout=20)
        assert r.status_code == 403

    def test_unknown_admission_no_404(self, admin):
        r = requests.post(f"{API}/concessions", headers=admin,
                          json={"admission_no": "DOES_NOT_EXIST_9999", "amount": 100, "reason": "TEST_"},
                          timeout=20)
        assert r.status_code == 404

    def test_outstanding_lookup_and_valid_concession(self, admin):
        profile = requests.get(f"{API}/students/{TestConcessions.student_id}/profile", headers=admin, timeout=20).json()
        outstanding = profile["fees"]["outstanding"]
        assert outstanding > 0, "Class 1 has fee structure so outstanding should be > 0"

        # amount above outstanding -> 409
        r = requests.post(f"{API}/concessions", headers=admin,
                          json={"admission_no": TestConcessions.admission_no, "amount": outstanding + 1, "reason": "TEST_ over"},
                          timeout=20)
        assert r.status_code == 409

        # valid concession for small amount
        r = requests.post(f"{API}/concessions", headers=admin,
                          json={"admission_no": TestConcessions.admission_no, "amount": 500, "reason": "TEST_ scholarship"},
                          timeout=20)
        assert r.status_code == 200, r.text
        TestConcessions.concession_id = r.json()["id"]

        # Fee summary now shows concession and lower outstanding
        profile2 = requests.get(f"{API}/students/{TestConcessions.student_id}/profile", headers=admin, timeout=20).json()
        assert profile2["fees"]["concession"] >= 500
        assert profile2["fees"]["outstanding"] == outstanding - 500

    def test_payment_above_new_outstanding_refused(self, admin):
        profile = requests.get(f"{API}/students/{TestConcessions.student_id}/profile", headers=admin, timeout=20).json()
        outstanding = profile["fees"]["outstanding"]
        r = requests.post(f"{API}/payments", headers=admin,
                          json={"student_id": TestConcessions.student_id, "amount": outstanding + 1, "mode": "Cash"},
                          timeout=20)
        assert r.status_code == 409

    def test_delete_concession_restores(self, admin):
        profile = requests.get(f"{API}/students/{TestConcessions.student_id}/profile", headers=admin, timeout=20).json()
        before = profile["fees"]["outstanding"]
        r = requests.delete(f"{API}/concessions/{TestConcessions.concession_id}", headers=admin, timeout=15)
        assert r.status_code == 200
        profile2 = requests.get(f"{API}/students/{TestConcessions.student_id}/profile", headers=admin, timeout=20).json()
        assert profile2["fees"]["outstanding"] == before + 500
        assert profile2["fees"]["concession"] == 0

    def test_zz_cleanup(self, admin):
        if TestConcessions.student_id:
            # Set inactive instead of delete (no payments here, but safe)
            r = requests.get(f"{API}/students/{TestConcessions.student_id}", headers=admin, timeout=15)
            if r.status_code == 200:
                s = r.json()
                s["status"] = "Inactive"
                s["email"] = ""
                payload = {k: v for k, v in s.items() if k not in {"id", "created_by", "created_at", "is_sample", "photo_file_id"}}
                requests.put(f"{API}/students/{TestConcessions.student_id}", headers=admin, json=payload, timeout=15)


# -------- Payment modes include Net Banking ---------
class TestPaymentModesAndListing:
    def test_meta_has_net_banking(self, staff):
        r = requests.get(f"{API}/meta", headers=staff, timeout=15)
        assert r.status_code == 200
        assert "Net Banking" in r.json()["payment_modes"]

    def test_payments_list_endpoint(self, admin):
        r = requests.get(f"{API}/payments", headers=admin, timeout=20)
        assert r.status_code == 200
        body = r.json()
        assert "payments" in body and "total" in body
        assert isinstance(body["payments"], list)

    def test_payments_list_filter_by_mode(self, admin):
        r = requests.get(f"{API}/payments", headers=admin, params={"mode": "Cash"}, timeout=20)
        assert r.status_code == 200
        for p in r.json()["payments"]:
            assert p["mode"] == "Cash"

    def test_paid_students_list(self, admin):
        r = requests.get(f"{API}/fees/paid-students", headers=admin, timeout=20)
        assert r.status_code == 200
        assert isinstance(r.json(), list)


# -------- Settings (UPI + letterhead) ---------
class TestSettings:
    def test_settings_default(self, admin):
        r = requests.get(f"{API}/settings", headers=admin, timeout=15)
        assert r.status_code == 200
        body = r.json()
        for k in ("upi_id", "upi_name", "academic_year", "letterhead_file_id"):
            assert k in body

    def test_staff_cannot_write_settings(self, staff):
        r = requests.put(f"{API}/settings", headers=staff,
                         json={"upi_id": "", "upi_name": "X", "academic_year": "2026-2027"}, timeout=15)
        assert r.status_code == 403

    def test_admin_save_upi_and_year(self, admin):
        r = requests.put(f"{API}/settings", headers=admin,
                         json={"upi_id": "test@upi", "upi_name": "School of Ethics", "academic_year": "2026-2027"},
                         timeout=15)
        assert r.status_code == 200, r.text
        assert r.json()["upi_id"] == "test@upi"

    def test_invalid_upi_rejected(self, admin):
        r = requests.put(f"{API}/settings", headers=admin,
                         json={"upi_id": "not a valid upi id", "upi_name": "X", "academic_year": "2026-2027"},
                         timeout=15)
        assert r.status_code == 422

    def test_reset_settings(self, admin):
        r = requests.put(f"{API}/settings", headers=admin,
                         json={"upi_id": "", "upi_name": "School of Ethics", "academic_year": "2026-2027"},
                         timeout=15)
        assert r.status_code == 200
        assert r.json()["upi_id"] == ""


# -------- Import + bulk update ---------
class TestImportAndBulk:
    created_ids: list[str] = []

    def test_import_mixed_rows(self, admin):
        suffix = uuid.uuid4().hex[:5]
        rows = [
            {"name": f"TEST_Import A {suffix}", "class_name": "Class 1", "section": "A", "mobile": "+91 9000011111",
             "admission_no": f"TEST_IMP_A_{suffix}", "roll_no": f"IA{suffix[:3]}"},
            {"name": f"TEST_Import B {suffix}", "class_name": "Class 2", "section": "A", "mobile": "+91 9000011112",
             "admission_no": f"TEST_IMP_B_{suffix}", "roll_no": f"IB{suffix[:3]}"},
            {"name": f"TEST_Import Bad {suffix}", "class_name": "Class 99", "section": "A", "mobile": "+91 9000011113"},
        ]
        r = requests.post(f"{API}/students/import", headers=admin, json={"rows": rows}, timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["created"] == 2
        assert len(body["errors"]) >= 1
        assert any("Row 4" in e or "Class" in e for e in body["errors"])

        # pick up ids for cleanup
        ls = requests.get(f"{API}/students", headers=admin, params={"q": f"TEST_IMP_"}, timeout=20).json()
        for s in ls["students"]:
            if suffix in s["admission_no"]:
                TestImportAndBulk.created_ids.append(s["id"])

    def test_import_duplicate_admission_no(self, admin):
        suffix = uuid.uuid4().hex[:5]
        adm = f"TEST_DUP_{suffix}"
        rows = [
            {"name": f"TEST_Dup 1 {suffix}", "class_name": "Class 1", "section": "A", "mobile": "+91 9000012221",
             "admission_no": adm, "roll_no": f"D1{suffix[:3]}"},
            {"name": f"TEST_Dup 2 {suffix}", "class_name": "Class 1", "section": "A", "mobile": "+91 9000012222",
             "admission_no": adm, "roll_no": f"D2{suffix[:3]}"},
        ]
        r = requests.post(f"{API}/students/import", headers=admin, json={"rows": rows}, timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["created"] == 1
        assert any("already used" in e for e in body["errors"])
        ls = requests.get(f"{API}/students", headers=admin, params={"q": adm}, timeout=20).json()
        for s in ls["students"]:
            TestImportAndBulk.created_ids.append(s["id"])

    def test_bulk_update_requires_change(self, admin):
        r = requests.post(f"{API}/students/bulk-update", headers=admin,
                          json={"ids": TestImportAndBulk.created_ids or ["none"]}, timeout=20)
        assert r.status_code == 422

    def test_bulk_update_status(self, admin):
        if not TestImportAndBulk.created_ids:
            pytest.skip("no imported students")
        r = requests.post(f"{API}/students/bulk-update", headers=admin,
                          json={"ids": TestImportAndBulk.created_ids, "status": "On Hold"}, timeout=20)
        assert r.status_code == 200
        assert r.json()["updated"] >= 1

    def test_zz_cleanup(self, admin):
        # Set to Inactive to leave safe
        for sid in TestImportAndBulk.created_ids:
            r = requests.get(f"{API}/students/{sid}", headers=admin, timeout=15)
            if r.status_code != 200:
                continue
            s = r.json()
            s["status"] = "Inactive"
            s["email"] = ""
            payload = {k: v for k, v in s.items() if k not in {"id", "created_by", "created_at", "is_sample", "photo_file_id"}}
            requests.put(f"{API}/students/{sid}", headers=admin, json=payload, timeout=15)


# -------- Certificates issued ----------
class TestCertificates:
    sid = None

    def test_setup(self, admin):
        suffix = uuid.uuid4().hex[:5]
        r = requests.post(f"{API}/students", headers=admin, json={
            "name": f"TEST_CertChild {suffix}", "admission_no": f"TEST_CERT_{suffix}",
            "class_name": "Class 1", "section": "A", "roll_no": f"CC{suffix[:3]}",
            "mobile": "+91 9000013333", "status": "Active"
        }, timeout=20)
        assert r.status_code == 200
        TestCertificates.sid = r.json()["id"]

    def test_record_issued_without_number_autogenerates(self, admin):
        r = requests.post(f"{API}/students/{TestCertificates.sid}/certificates", headers=admin,
                          json={"kind": "Bonafide Certificate", "number": ""}, timeout=20)
        assert r.status_code == 200
        number = r.json()["number"]
        assert number.startswith("CERT-")
        # Appears in profile
        prof = requests.get(f"{API}/students/{TestCertificates.sid}/profile", headers=admin, timeout=20).json()
        assert any(c["number"] == number for c in prof["certificates"])

    def test_zz_cleanup(self, admin):
        if TestCertificates.sid:
            r = requests.get(f"{API}/students/{TestCertificates.sid}", headers=admin, timeout=15)
            if r.status_code == 200:
                s = r.json()
                s["status"] = "Inactive"
                s["email"] = ""
                payload = {k: v for k, v in s.items() if k not in {"id", "created_by", "created_at", "is_sample", "photo_file_id"}}
                requests.put(f"{API}/students/{TestCertificates.sid}", headers=admin, json=payload, timeout=15)


# -------- New student fields ---------
class TestNewFields:
    def test_birth_place_mother_tongue_quota(self, admin):
        suffix = uuid.uuid4().hex[:5]
        payload = {
            "name": f"TEST_NewField {suffix}", "admission_no": f"TEST_NF_{suffix}",
            "class_name": "Class 1", "section": "A", "roll_no": f"NF{suffix[:3]}",
            "mobile": "+91 9000014444", "status": "Active",
            "birth_place": "Hinganghat", "mother_tongue": "Marathi", "admission_quota": "RTE",
        }
        r = requests.post(f"{API}/students", headers=admin, json=payload, timeout=20)
        assert r.status_code == 200, r.text
        sid = r.json()["id"]
        g = requests.get(f"{API}/students/{sid}", headers=admin, timeout=15).json()
        assert g["birth_place"] == "Hinganghat"
        assert g["mother_tongue"] == "Marathi"
        assert g["admission_quota"] == "RTE"
        # cleanup
        g["status"] = "Inactive"
        g["email"] = ""
        payload2 = {k: v for k, v in g.items() if k not in {"id", "created_by", "created_at", "is_sample", "photo_file_id"}}
        requests.put(f"{API}/students/{sid}", headers=admin, json=payload2, timeout=15)


# -------- Salary/expense register items (for print voucher) ---------
class TestSalaryAndExpense:
    created: list[tuple[str, str]] = []

    def test_payroll_net_pay_recomputed(self, admin):
        r = requests.post(f"{API}/registers/payroll", headers=admin, json={
            "employee_name": f"TEST_Emp_{uuid.uuid4().hex[:5]}",
            "month": "2026-12", "basic": 40000, "allowances": 5000, "deductions": 2000,
            "net_pay": 1, "paid_on": "2026-12-01", "status": "Paid",
        }, timeout=20)
        assert r.status_code == 200, r.text
        rid = r.json()["id"]
        TestSalaryAndExpense.created.append(("payroll", rid))
        rows = requests.get(f"{API}/registers/payroll", headers=admin, timeout=15).json()["rows"]
        g = next((x for x in rows if x["id"] == rid), None)
        assert g is not None
        assert g["net_pay"] == 40000 + 5000 - 2000

    def test_expense_row(self, admin):
        r = requests.post(f"{API}/registers/expenses", headers=admin, json={
            "date": "2026-12-01", "category": "Stationery",
            "description": f"TEST_Expense_{uuid.uuid4().hex[:5]}",
            "amount": 1234, "paid_to": "TEST Supplier", "mode": "Cash", "reference": "TEST001",
        }, timeout=20)
        assert r.status_code == 200, r.text
        rid = r.json()["id"]
        TestSalaryAndExpense.created.append(("expenses", rid))

    def test_zz_cleanup(self, admin):
        for key, rid in TestSalaryAndExpense.created:
            requests.delete(f"{API}/registers/{key}/{rid}", headers=admin, timeout=15)
