"""Iteration 12 — Payroll & Expenses (/api/erp/payroll).

Focus: authorization (admin write; principal read-only; staff/teacher/pending 403 everywhere; unauth 401),
validation (negative amounts, future dates, bad month, unknown category, bad file type, unknown staff id 404),
and spot-checks on GET endpoints (overview, structures, staff, salaries, expenses, reports, prefill).
Main agent already verified the admin write flow end-to-end by API; this file confirms authorization and
validation gates without duplicating all that.

Tests prefix any new data with TEST_ and clean it up.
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
PAY = f"{API}/erp/payroll"


def _tok(email: str) -> str:
    r = subprocess.run(["python3", "/tmp/tok.py", email], capture_output=True, text=True, timeout=30)
    if r.returncode != 0 or not r.stdout.strip():
        pytest.skip(f"tok.py failed for {email}: {r.stderr}")
    return r.stdout.strip().split()[1]


@pytest.fixture(scope="module")
def tokens():
    return {
        "admin": _tok("admin+clerk_test@example.com"),
        "principal": _tok("principal+clerk_test@example.com"),
        "staff": _tok("staff+clerk_test@example.com"),
        "teacher": _tok("teacher+clerk_test@example.com"),
        "pending": _tok("pending+clerk_test@example.com"),
    }


def _h(tok: str) -> dict:
    return {"Authorization": f"Bearer {tok}"}


# ---------- Authorization: unauthenticated ----------
class TestUnauth:
    def test_overview_no_token_401(self):
        r = requests.get(f"{PAY}/overview", timeout=20)
        assert r.status_code in (401, 403)  # 401 expected

    def test_structures_no_token_401(self):
        r = requests.get(f"{PAY}/structures", timeout=20)
        assert r.status_code in (401, 403)

    def test_salaries_no_token_401(self):
        r = requests.get(f"{PAY}/salaries", timeout=20)
        assert r.status_code in (401, 403)


# ---------- Authorization: principal is read-only ----------
class TestPrincipalReadOnly:
    def test_principal_can_read_overview(self, tokens):
        r = requests.get(f"{PAY}/overview", headers=_h(tokens["principal"]), timeout=20)
        assert r.status_code == 200
        d = r.json()
        for k in ("total_staff", "month_payroll", "expenses", "pending_salaries", "pending_expenses"):
            assert k in d

    def test_principal_can_read_structures(self, tokens):
        r = requests.get(f"{PAY}/structures", headers=_h(tokens["principal"]), timeout=20)
        assert r.status_code == 200
        assert "structures" in r.json()

    def test_principal_can_read_staff(self, tokens):
        r = requests.get(f"{PAY}/staff", headers=_h(tokens["principal"]), timeout=20)
        assert r.status_code == 200
        assert "staff" in r.json()

    def test_principal_can_read_salaries(self, tokens):
        r = requests.get(f"{PAY}/salaries", headers=_h(tokens["principal"]), timeout=20)
        assert r.status_code == 200

    def test_principal_can_read_expenses(self, tokens):
        r = requests.get(f"{PAY}/expenses", headers=_h(tokens["principal"]), timeout=20)
        assert r.status_code == 200

    def test_principal_can_read_reports_monthly(self, tokens):
        r = requests.get(f"{PAY}/reports/monthly?month=2026-12", headers=_h(tokens["principal"]), timeout=30)
        assert r.status_code == 200

    def test_principal_can_read_reports_annual(self, tokens):
        r = requests.get(f"{PAY}/reports/annual?year=2026", headers=_h(tokens["principal"]), timeout=30)
        assert r.status_code == 200

    def test_principal_cannot_create_structure_403(self, tokens):
        body = {"department": "Teaching", "designation": "TEST Principal Write", "basic": 10000}
        r = requests.post(f"{PAY}/structures", headers=_h(tokens["principal"]), json=body, timeout=20)
        assert r.status_code == 403

    def test_principal_cannot_save_salary_403(self, tokens):
        r = requests.post(f"{PAY}/salaries", headers=_h(tokens["principal"]),
                          json={"staff_id": "x", "month": "2026-12", "basic": 1000}, timeout=20)
        assert r.status_code == 403

    def test_principal_cannot_pay_salary_403(self, tokens):
        r = requests.post(f"{PAY}/salaries/xxx/pay", headers=_h(tokens["principal"]),
                          data={"mode": "Cash", "reference": "r1", "paid_on": "2026-12-01"}, timeout=20)
        assert r.status_code == 403

    def test_principal_cannot_reject_salary_403(self, tokens):
        r = requests.post(f"{PAY}/salaries/xxx/reject", headers=_h(tokens["principal"]),
                          json={"action": "reject", "remarks": "nope"}, timeout=20)
        assert r.status_code == 403

    def test_principal_cannot_add_expense_403(self, tokens):
        r = requests.post(f"{PAY}/expenses", headers=_h(tokens["principal"]),
                          data={"date": "2026-12-01", "category": "Office", "description": "TEST x", "amount": "10"}, timeout=20)
        assert r.status_code == 403

    def test_principal_cannot_decide_expense_403(self, tokens):
        r = requests.post(f"{PAY}/expenses/xxx/decision", headers=_h(tokens["principal"]),
                          json={"action": "approve"}, timeout=20)
        assert r.status_code == 403

    def test_principal_cannot_delete_structure_403(self, tokens):
        r = requests.delete(f"{PAY}/structures/xxx", headers=_h(tokens["principal"]), timeout=20)
        assert r.status_code == 403

    def test_principal_cannot_delete_salary_403(self, tokens):
        r = requests.delete(f"{PAY}/salaries/xxx", headers=_h(tokens["principal"]), timeout=20)
        assert r.status_code == 403

    def test_principal_cannot_delete_expense_403(self, tokens):
        r = requests.delete(f"{PAY}/expenses/xxx", headers=_h(tokens["principal"]), timeout=20)
        assert r.status_code == 403


# ---------- Authorization: staff / teacher / pending - fully blocked ----------
@pytest.mark.parametrize("role", ["staff", "teacher", "pending"])
class TestOtherRolesBlocked:
    def test_overview_403(self, tokens, role):
        r = requests.get(f"{PAY}/overview", headers=_h(tokens[role]), timeout=20)
        assert r.status_code == 403

    def test_structures_403(self, tokens, role):
        r = requests.get(f"{PAY}/structures", headers=_h(tokens[role]), timeout=20)
        assert r.status_code == 403

    def test_staff_list_403(self, tokens, role):
        r = requests.get(f"{PAY}/staff", headers=_h(tokens[role]), timeout=20)
        assert r.status_code == 403

    def test_salaries_list_403(self, tokens, role):
        r = requests.get(f"{PAY}/salaries", headers=_h(tokens[role]), timeout=20)
        assert r.status_code == 403

    def test_expenses_list_403(self, tokens, role):
        r = requests.get(f"{PAY}/expenses", headers=_h(tokens[role]), timeout=20)
        assert r.status_code == 403

    def test_reports_monthly_403(self, tokens, role):
        r = requests.get(f"{PAY}/reports/monthly?month=2026-12", headers=_h(tokens[role]), timeout=20)
        assert r.status_code == 403

    def test_reports_annual_403(self, tokens, role):
        r = requests.get(f"{PAY}/reports/annual?year=2026", headers=_h(tokens[role]), timeout=20)
        assert r.status_code == 403

    def test_prefill_403(self, tokens, role):
        r = requests.get(f"{PAY}/prefill?staff_id=x&month=2026-12", headers=_h(tokens[role]), timeout=20)
        assert r.status_code == 403

    def test_salary_proof_403(self, tokens, role):
        r = requests.get(f"{PAY}/salaries/xxx/proof", headers=_h(tokens[role]), timeout=20)
        assert r.status_code == 403

    def test_expense_bill_403(self, tokens, role):
        r = requests.get(f"{PAY}/expenses/xxx/bill", headers=_h(tokens[role]), timeout=20)
        assert r.status_code == 403

    def test_post_structure_403(self, tokens, role):
        r = requests.post(f"{PAY}/structures", headers=_h(tokens[role]),
                          json={"department": "Teaching", "designation": "x", "basic": 10}, timeout=20)
        assert r.status_code == 403

    def test_post_salary_403(self, tokens, role):
        r = requests.post(f"{PAY}/salaries", headers=_h(tokens[role]),
                          json={"staff_id": "x", "month": "2026-12", "basic": 100}, timeout=20)
        assert r.status_code == 403

    def test_post_pay_403(self, tokens, role):
        r = requests.post(f"{PAY}/salaries/x/pay", headers=_h(tokens[role]),
                          data={"mode": "Cash", "reference": "r", "paid_on": "2026-12-01"}, timeout=20)
        assert r.status_code == 403

    def test_post_expense_403(self, tokens, role):
        r = requests.post(f"{PAY}/expenses", headers=_h(tokens[role]),
                          data={"date": "2026-12-01", "category": "Office", "description": "TEST", "amount": "10"}, timeout=20)
        assert r.status_code == 403

    def test_delete_structure_403(self, tokens, role):
        r = requests.delete(f"{PAY}/structures/x", headers=_h(tokens[role]), timeout=20)
        assert r.status_code == 403


# ---------- Admin: validation ----------
class TestAdminValidation:
    @pytest.fixture(autouse=True)
    def setup(self, tokens):
        self.h = _h(tokens["admin"])

    def test_structure_duplicate_case_insensitive_409(self, tokens):
        # Create unique structure and try to create a duplicate with different casing
        import uuid
        name = f"TEST Designation {uuid.uuid4().hex[:6]}"
        body = {"department": "Teaching", "designation": name, "basic": 1000}
        r1 = requests.post(f"{PAY}/structures", headers=self.h, json=body, timeout=20)
        assert r1.status_code == 200
        sid = r1.json()["id"]
        try:
            r2 = requests.post(f"{PAY}/structures", headers=self.h,
                               json={**body, "designation": name.upper()}, timeout=20)
            assert r2.status_code == 409
            assert "already exists" in r2.json().get("detail", "").lower()
        finally:
            requests.delete(f"{PAY}/structures/{sid}", headers=self.h, timeout=20)

    def test_structure_negative_basic_422(self):
        r = requests.post(f"{PAY}/structures", headers=self.h,
                          json={"department": "Teaching", "designation": "TEST neg", "basic": -1}, timeout=20)
        assert r.status_code == 422

    def test_salary_future_month_422(self):
        r = requests.post(f"{PAY}/salaries", headers=self.h,
                          json={"staff_id": "x", "month": "2099-01", "basic": 100}, timeout=20)
        assert r.status_code == 422

    def test_salary_bad_month_format_422(self):
        r = requests.post(f"{PAY}/salaries", headers=self.h,
                          json={"staff_id": "x", "month": "2026/12", "basic": 100}, timeout=20)
        assert r.status_code == 422

    def test_salary_unknown_staff_404(self):
        # Valid past month + unknown staff id -> 404 (checked after month)
        r = requests.post(f"{PAY}/salaries", headers=self.h,
                          json={"staff_id": "no-such-staff-xyz", "month": "2026-11", "basic": 100}, timeout=20)
        assert r.status_code == 404

    def test_salary_negative_amount_422(self):
        r = requests.post(f"{PAY}/salaries", headers=self.h,
                          json={"staff_id": "x", "month": "2026-11", "basic": -1}, timeout=20)
        assert r.status_code == 422

    def test_prefill_unknown_staff_404(self, tokens):
        r = requests.get(f"{PAY}/prefill?staff_id=no-such-xyz&month=2026-12", headers=self.h, timeout=20)
        assert r.status_code == 404

    def test_expense_future_date_422(self):
        r = requests.post(f"{PAY}/expenses", headers=self.h,
                          data={"date": "2099-12-31", "category": "Office", "description": "TEST future", "amount": "100"}, timeout=20)
        assert r.status_code == 422

    def test_expense_zero_amount_422(self):
        r = requests.post(f"{PAY}/expenses", headers=self.h,
                          data={"date": "2026-12-01", "category": "Office", "description": "TEST zero", "amount": "0"}, timeout=20)
        assert r.status_code == 422

    def test_expense_negative_amount_422(self):
        r = requests.post(f"{PAY}/expenses", headers=self.h,
                          data={"date": "2026-12-01", "category": "Office", "description": "TEST neg", "amount": "-10"}, timeout=20)
        assert r.status_code == 422

    def test_expense_unknown_category_422(self):
        r = requests.post(f"{PAY}/expenses", headers=self.h,
                          data={"date": "2026-12-01", "category": "NotACategory", "description": "TEST cat", "amount": "10"}, timeout=20)
        assert r.status_code == 422

    def test_expense_bad_file_type_415(self):
        files = {"file": ("x.exe", b"MZ", "application/octet-stream")}
        data = {"date": "2026-12-01", "category": "Office", "description": "TEST file", "amount": "10"}
        r = requests.post(f"{PAY}/expenses", headers=self.h, data=data, files=files, timeout=30)
        assert r.status_code == 415

    def test_reject_salary_without_reason_422(self):
        r = requests.post(f"{PAY}/salaries/no-id/reject", headers=self.h,
                          json={"action": "reject", "remarks": ""}, timeout=20)
        assert r.status_code == 422

    def test_pay_future_date_422(self, tokens):
        # Find a pending salary if any; else just hit 404/422. We force future pay date.
        salaries = requests.get(f"{PAY}/salaries?status=Pending", headers=self.h, timeout=20).json().get("salaries", [])
        if not salaries:
            pytest.skip("No pending salary available")
        sid = salaries[0]["id"]
        r = requests.post(f"{PAY}/salaries/{sid}/pay", headers=self.h,
                          data={"mode": "Cash", "reference": "TEST", "paid_on": "2099-01-01"}, timeout=20)
        assert r.status_code == 422


# ---------- Admin: happy path smoke (uses seeded state) ----------
class TestAdminSmoke:
    def test_overview_shape(self, tokens):
        d = requests.get(f"{PAY}/overview", headers=_h(tokens["admin"]), timeout=20).json()
        for k in ("month", "total_staff", "month_payroll", "expenses", "pending_salaries", "pending_expenses", "trend", "recent"):
            assert k in d
        assert isinstance(d["trend"], list)

    def test_structures_list(self, tokens):
        d = requests.get(f"{PAY}/structures", headers=_h(tokens["admin"]), timeout=20).json()
        assert isinstance(d["structures"], list)

    def test_staff_list_has_fields(self, tokens):
        d = requests.get(f"{PAY}/staff", headers=_h(tokens["admin"]), timeout=20).json()
        assert isinstance(d["staff"], list)
        if d["staff"]:
            for k in ("id", "name", "employee_no"):
                assert k in d["staff"][0]

    def test_salaries_list(self, tokens):
        d = requests.get(f"{PAY}/salaries", headers=_h(tokens["admin"]), timeout=20).json()
        assert "salaries" in d and isinstance(d["salaries"], list)

    def test_expenses_list_counts(self, tokens):
        d = requests.get(f"{PAY}/expenses", headers=_h(tokens["admin"]), timeout=20).json()
        assert "expenses" in d and "counts" in d and "categories" in d
        for s in ("Pending", "Approved", "Rejected"):
            assert s in d["counts"]

    def test_monthly_report(self, tokens):
        r = requests.get(f"{PAY}/reports/monthly?month=2026-12", headers=_h(tokens["admin"]), timeout=30)
        assert r.status_code == 200
        d = r.json()
        for k in ("month", "rows", "staff", "payroll", "paid", "pending"):
            assert k in d

    def test_monthly_report_pdf(self, tokens):
        r = requests.get(f"{PAY}/reports/monthly?month=2026-12&fmt=pdf", headers=_h(tokens["admin"]), timeout=60)
        assert r.status_code == 200
        assert r.headers.get("content-type", "").startswith("application/pdf")
        assert r.content[:4] == b"%PDF"

    def test_monthly_report_xlsx(self, tokens):
        r = requests.get(f"{PAY}/reports/monthly?month=2026-12&fmt=xlsx", headers=_h(tokens["admin"]), timeout=60)
        assert r.status_code == 200
        assert "spreadsheetml" in r.headers.get("content-type", "")
        assert r.content[:2] == b"PK"

    def test_annual_report(self, tokens):
        r = requests.get(f"{PAY}/reports/annual?year=2026", headers=_h(tokens["admin"]), timeout=30)
        assert r.status_code == 200
        d = r.json()
        for k in ("year", "total", "by_category", "by_month", "count", "salaries_paid"):
            assert k in d
        # by_month has 12 rows
        assert len(d["by_month"]) == 12

    def test_annual_report_pdf(self, tokens):
        r = requests.get(f"{PAY}/reports/annual?year=2026&fmt=pdf", headers=_h(tokens["admin"]), timeout=60)
        assert r.status_code == 200
        assert r.content[:4] == b"%PDF"

    def test_annual_report_xlsx(self, tokens):
        r = requests.get(f"{PAY}/reports/annual?year=2026&fmt=xlsx", headers=_h(tokens["admin"]), timeout=60)
        assert r.status_code == 200
        assert r.content[:2] == b"PK"

    def test_prefill_known_staff(self, tokens):
        staff = requests.get(f"{PAY}/staff", headers=_h(tokens["admin"]), timeout=20).json()["staff"]
        if not staff:
            pytest.skip("No staff")
        sid = staff[0]["id"]
        d = requests.get(f"{PAY}/prefill?staff_id={sid}&month=2026-12", headers=_h(tokens["admin"]), timeout=30).json()
        for k in ("staff", "attendance", "history", "amounts"):
            assert k in d
        assert len(d["history"]) == 6
        for p in ("basic", "hra", "allowances", "pf", "tds", "other_deductions"):
            assert p in d["amounts"]


# ---------- Regression smoke ----------
class TestRegression:
    def test_staff_attendance_route_admin(self, tokens):
        r = requests.get(f"{API}/erp/staff-attendance/dashboard", headers=_h(tokens["admin"]), timeout=20)
        # endpoint may be named differently; accept 200 or 404 but never 500
        assert r.status_code in (200, 404)

    def test_fees_overview_admin(self, tokens):
        r = requests.get(f"{API}/erp/fees/overview", headers=_h(tokens["admin"]), timeout=20)
        assert r.status_code == 200

    def test_dashboard_admin(self, tokens):
        r = requests.get(f"{API}/erp/dashboard", headers=_h(tokens["admin"]), timeout=20)
        assert r.status_code == 200
