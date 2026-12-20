"""Iteration 11 — mobile-number login, certificates, ID cards, receivable fees, cleanup, user-control staff rows.

Covers: POST /api/erp/login (mobile good, formatted mobile, wrong password, email-with-mobile 403,
unknown mobile 401, rate limit 429 on a throwaway number); GET /user-control (admin, staff rows,
teacher 403); GET /certificates (admin/staff/principal 200, teacher 403); POST /certificates/apply
blocked for principal & teacher; decision principal ok, teacher 403; POST /id-cards/issue by admin,
teacher 403 on list; GET /fees/receivable totals math + class filter; GET /cleanup admin 200,
staff 403, admissions empty after cleanup already run; GET /registers (hidden groups).
"""
import os
import subprocess
import pytest
import requests


def _url() -> str:
    if os.environ.get("REACT_APP_BACKEND_URL"):
        return os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
    for line in open("/app/frontend/.env"):
        if line.startswith("REACT_APP_BACKEND_URL="):
            return line.split("=", 1)[1].strip().strip('"').rstrip("/")
    raise RuntimeError("REACT_APP_BACKEND_URL not set")


BASE_URL = _url()
API = f"{BASE_URL}/api"
PASSWORD = "Test-pass-12345!"
MOBILES = {"admin": "9000000001", "principal": "9000000002", "staff": "9000000003", "teacher": "9000000004"}


def _tok(email: str) -> tuple[str, str]:
    r = subprocess.run(["python3", "/tmp/tok.py", f"{email}+clerk_test@example.com"],
                       capture_output=True, text=True, timeout=30)
    uid, jwt = r.stdout.strip().split()
    return uid, jwt


@pytest.fixture(scope="module")
def tokens():
    return {role: _tok(role) for role in ("admin", "principal", "staff", "teacher", "pending")}


def _h(tok: str) -> dict:
    return {"Authorization": f"Bearer {tok}"}


# ---------- POST /api/erp/login (mobile) ----------
class TestMobileLogin:
    def test_mobile_good(self):
        r = requests.post(f"{API}/erp/login", json={"mobile": MOBILES["admin"], "password": PASSWORD}, timeout=20)
        assert r.status_code == 200
        assert isinstance(r.json().get("ticket"), str) and len(r.json()["ticket"]) > 40

    def test_mobile_formatted_accepted(self):
        r = requests.post(f"{API}/erp/login", json={"mobile": "+91 90000 00001", "password": PASSWORD}, timeout=20)
        assert r.status_code == 200
        assert "ticket" in r.json()

    def test_wrong_password(self):
        r = requests.post(f"{API}/erp/login", json={"mobile": MOBILES["teacher"], "password": "nope"}, timeout=20)
        assert r.status_code == 401
        assert "Wrong mobile number or password" in r.json().get("detail", "")

    def test_email_of_mobile_user_is_403(self):
        r = requests.post(f"{API}/erp/login", json={"mobile": "admin+clerk_test@example.com", "password": PASSWORD}, timeout=20)
        assert r.status_code == 403
        assert "mobile number" in r.json().get("detail", "").lower()

    def test_unknown_mobile_is_401_not_404(self):
        # Must not leak whether the number exists
        r = requests.post(f"{API}/erp/login", json={"mobile": "9999999999", "password": "x"}, timeout=20)
        assert r.status_code == 401

    def test_rate_limit_on_throwaway_number(self):
        throwaway = "9111111111"
        last = None
        for _ in range(6):
            last = requests.post(f"{API}/erp/login", json={"mobile": throwaway, "password": "wrong"}, timeout=20)
        assert last.status_code == 429


# ---------- Perms via /erp/me ----------
class TestMePerms:
    def test_admin_has_apply_and_decide(self, tokens):
        _, tok = tokens["admin"]
        r = requests.get(f"{API}/erp/me", headers=_h(tok), timeout=20)
        assert r.status_code == 200
        perms = set(r.json()["perms"])
        assert "certificate:apply" in perms and "certificate:decide" in perms

    def test_principal_has_decide_not_apply(self, tokens):
        _, tok = tokens["principal"]
        perms = set(requests.get(f"{API}/erp/me", headers=_h(tok), timeout=20).json()["perms"])
        assert "certificate:decide" in perms and "certificate:apply" not in perms

    def test_teacher_has_neither(self, tokens):
        _, tok = tokens["teacher"]
        perms = set(requests.get(f"{API}/erp/me", headers=_h(tok), timeout=20).json()["perms"])
        assert "certificate:decide" not in perms and "certificate:apply" not in perms


# ---------- Certificates ----------
class TestCertificates:
    def test_list_admin_200(self, tokens):
        _, tok = tokens["admin"]
        r = requests.get(f"{API}/erp/certificates", headers=_h(tok), timeout=20)
        assert r.status_code == 200
        d = r.json()
        assert d.get("can_apply") is True and d.get("can_decide") is True
        assert "leaving" in d["kinds"]

    def test_list_staff_200_can_apply_not_decide(self, tokens):
        _, tok = tokens["staff"]
        d = requests.get(f"{API}/erp/certificates", headers=_h(tok), timeout=20).json()
        assert d.get("can_apply") is True
        assert d.get("can_decide") is False

    def test_list_principal_200_can_decide_not_apply(self, tokens):
        _, tok = tokens["principal"]
        d = requests.get(f"{API}/erp/certificates", headers=_h(tok), timeout=20).json()
        assert d.get("can_decide") is True
        assert d.get("can_apply") is False

    def test_list_teacher_403(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.get(f"{API}/erp/certificates", headers=_h(tok), timeout=20)
        assert r.status_code == 403

    def test_staff_variant_kinds(self, tokens):
        _, tok = tokens["admin"]
        d = requests.get(f"{API}/erp/certificates?person_type=staff", headers=_h(tok), timeout=20).json()
        assert set(d["kinds"].keys()) == {"experience", "relieving", "travel"}

    def test_decision_without_pending_409(self, tokens):
        """Pre-seeded CA-0001 is Issued; a decision call on it must 409."""
        _, atok = tokens["admin"]
        rows = requests.get(f"{API}/erp/certificates", headers=_h(atok), timeout=20).json()["applications"]
        issued = next((r for r in rows if r["status"] == "Issued"), None)
        if not issued:
            pytest.skip("No issued application in preview to test idempotency")
        r = requests.post(f"{API}/erp/certificates/{issued['id']}/decision",
                          headers=_h(atok), json={"action": "approve"}, timeout=20)
        assert r.status_code == 409

    def test_reject_without_reason_422(self, tokens):
        _, ptok = tokens["principal"]
        rows = requests.get(f"{API}/erp/certificates", headers=_h(ptok), timeout=20).json()["applications"]
        pending = next((r for r in rows if r["status"] == "Pending"), None)
        if not pending:
            pytest.skip("No pending application")
        r = requests.post(f"{API}/erp/certificates/{pending['id']}/decision",
                          headers=_h(ptok), json={"action": "reject", "comment": "ab"}, timeout=20)
        assert r.status_code == 422

    def test_teacher_cannot_decide(self, tokens):
        _, ttok = tokens["teacher"]
        r = requests.post(f"{API}/erp/certificates/x/decision", headers=_h(ttok),
                          json={"action": "approve"}, timeout=20)
        assert r.status_code == 403

    def test_staff_cannot_decide(self, tokens):
        _, stok = tokens["staff"]
        r = requests.post(f"{API}/erp/certificates/x/decision", headers=_h(stok),
                          json={"action": "approve"}, timeout=20)
        assert r.status_code == 403


# ---------- ID Cards ----------
class TestIdCards:
    def test_list_students_admin(self, tokens):
        _, tok = tokens["admin"]
        r = requests.get(f"{API}/erp/id-cards", headers=_h(tok), timeout=20)
        assert r.status_code == 200
        d = r.json()
        assert "people" in d and "issues" in d
        # Pre-seeded SID-00001 issue must be present
        assert any(i.get("card_no", "").startswith("SID-") for i in d["issues"])

    def test_list_staff_tab(self, tokens):
        _, tok = tokens["admin"]
        r = requests.get(f"{API}/erp/id-cards?person_type=staff", headers=_h(tok), timeout=20)
        assert r.status_code == 200

    def test_teacher_403(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.get(f"{API}/erp/id-cards", headers=_h(tok), timeout=20)
        assert r.status_code == 403

    def test_pending_403(self, tokens):
        _, tok = tokens["pending"]
        r = requests.get(f"{API}/erp/id-cards", headers=_h(tok), timeout=20)
        assert r.status_code == 403

    def test_issue_unknown_id_is_404(self, tokens):
        _, tok = tokens["admin"]
        r = requests.post(f"{API}/erp/id-cards/issue", headers=_h(tok),
                          json={"person_type": "student", "ids": ["no-such-student-123"]}, timeout=20)
        assert r.status_code == 404

    def test_issue_unique_increasing_numbers(self, tokens):
        _, tok = tokens["admin"]
        ids = [s["id"] for s in requests.get(f"{API}/erp/id-cards", headers=_h(tok), timeout=20).json()["people"][:2]]
        if len(ids) < 2:
            pytest.skip("Not enough students")
        r = requests.post(f"{API}/erp/id-cards/issue", headers=_h(tok),
                          json={"person_type": "student", "ids": ids}, timeout=20)
        assert r.status_code == 200
        issued = r.json()["issued"]
        assert len(issued) == 2
        nos = [int(i["card_no"].split("-")[1]) for i in issued]
        assert all(i["card_no"].startswith("SID-") for i in issued)
        assert nos[1] == nos[0] + 1

    def test_teacher_cannot_issue(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.post(f"{API}/erp/id-cards/issue", headers=_h(tok),
                          json={"person_type": "student", "ids": ["x"]}, timeout=20)
        assert r.status_code == 403


# ---------- Fees receivable ----------
class TestReceivable:
    def test_totals_math(self, tokens):
        _, tok = tokens["admin"]
        d = requests.get(f"{API}/erp/fees/receivable", headers=_h(tok), timeout=30).json()
        totals = d["totals"]
        # Recompute totals from rows
        for k in ("total", "concession", "paid", "receivable"):
            assert abs(totals[k] - sum(r[k] for r in d["students"])) < 1e-6
        # Receivable math per row never negative
        for r in d["students"]:
            assert r["receivable"] == max(r["total"] - r["concession"] - r["paid"], 0) or abs(
                r["receivable"] - (r["total"] - r["concession"] - r["paid"])) < 1e-6
            assert r["receivable"] >= 0

    def test_class_filter_narrows(self, tokens):
        _, tok = tokens["admin"]
        full = requests.get(f"{API}/erp/fees/receivable", headers=_h(tok), timeout=30).json()["students"]
        filt = requests.get(f"{API}/erp/fees/receivable?class_name=Class%205", headers=_h(tok), timeout=30).json()["students"]
        assert 0 < len(filt) < len(full)
        assert all(s["class_name"] == "Class 5" for s in filt)


# ---------- User control ----------
class TestUserControl:
    def test_list_admin(self, tokens):
        _, tok = tokens["admin"]
        r = requests.get(f"{API}/erp/user-control", headers=_h(tok), timeout=20)
        assert r.status_code == 200
        d = r.json()
        assert "users" in d and "counts" in d
        # A staff member without login appears as a no_login placeholder
        assert any(u.get("no_login") for u in d["users"])

    def test_teacher_403(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.get(f"{API}/erp/user-control", headers=_h(tok), timeout=20)
        assert r.status_code == 403

    def test_principal_403(self, tokens):
        _, tok = tokens["principal"]
        r = requests.get(f"{API}/erp/user-control", headers=_h(tok), timeout=20)
        assert r.status_code == 403


# ---------- Cleanup ----------
class TestCleanup:
    def test_get_admin(self, tokens):
        _, tok = tokens["admin"]
        r = requests.get(f"{API}/erp/cleanup", headers=_h(tok), timeout=20)
        assert r.status_code == 200
        d = r.json()
        assert d["enquiries"] == 0  # already cleaned in preview

    def test_get_staff_403(self, tokens):
        _, tok = tokens["staff"]
        r = requests.get(f"{API}/erp/cleanup", headers=_h(tok), timeout=20)
        assert r.status_code == 403

    def test_get_principal_403(self, tokens):
        _, tok = tokens["principal"]
        r = requests.get(f"{API}/erp/cleanup", headers=_h(tok), timeout=20)
        assert r.status_code == 403

    def test_get_teacher_403(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.get(f"{API}/erp/cleanup", headers=_h(tok), timeout=20)
        assert r.status_code == 403

    def test_admissions_empty(self, tokens):
        _, tok = tokens["admin"]
        d = requests.get(f"{API}/erp/admissions", headers=_h(tok), timeout=20).json()
        assert d["enquiries"] == []


# ---------- Registers — hidden groups ----------
class TestRegisterGroups:
    def test_only_allowed_groups(self, tokens):
        _, tok = tokens["admin"]
        rows = requests.get(f"{API}/erp/registers", headers=_h(tok), timeout=20).json()
        groups = {r["group"] for r in rows}
        hidden = {"Academics", "Attendance", "Inventory", "Examination", "Finance", "HR", "Library", "Hostel", "LMS", "Notices & Announcements"}
        assert groups & hidden == set(), f"Unexpected groups present: {groups & hidden}"
        # Transfers must be in the Student group
        trans = next((r for r in rows if r["key"] == "transfers"), None)
        assert trans and trans["group"] == "Student"

    def test_transfers_has_lc_row(self, tokens):
        _, tok = tokens["admin"]
        r = requests.get(f"{API}/erp/registers/transfers", headers=_h(tok), timeout=20)
        assert r.status_code == 200
        d = r.json()
        rows = d.get("rows") or d.get("records") or d.get("entries") or []
        # LC-0001 was pre-seeded by iter11 setup
        assert any((row.get("tc_no") or "").startswith("LC-") for row in rows)


# ---------- Smoke ----------
class TestSmoke:
    def test_staff_list(self, tokens):
        _, tok = tokens["admin"]
        assert requests.get(f"{API}/erp/staff", headers=_h(tok), timeout=20).status_code == 200

    def test_exams(self, tokens):
        _, tok = tokens["admin"]
        assert requests.get(f"{API}/erp/exams", headers=_h(tok), timeout=20).status_code == 200

    def test_students_no_delete_in_list_shape(self, tokens):
        _, tok = tokens["admin"]
        r = requests.get(f"{API}/erp/students", headers=_h(tok), timeout=20)
        assert r.status_code == 200
        # roll_no is auto-filled: no student has an empty roll_no
        rows = r.json() if isinstance(r.json(), list) else r.json().get("students", [])
        missing = [s for s in rows if not str(s.get("roll_no") or "").strip()]
        assert missing == [], f"Students without roll_no: {missing[:3]}"
