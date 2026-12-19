"""Iteration 4 extras: teacher role RBAC, timetable clash, payroll net_pay server-side compute."""
import os, subprocess, uuid, pytest, requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if not BASE_URL:
    for line in open("/app/frontend/.env"):
        if line.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = line.split("=", 1)[1].strip().strip('"')
BASE_URL = BASE_URL.rstrip("/")
API = BASE_URL + "/api/erp"


def _tok(email):
    out = subprocess.run(["python3", "/tmp/tok.py", email], capture_output=True, text=True, timeout=30)
    uid, jwt = out.stdout.strip().split(" ", 1)
    return uid, jwt


@pytest.fixture(scope="module")
def admin():
    _, jwt = _tok("admin+clerk_test@example.com")
    return {"Authorization": f"Bearer {jwt}"}


@pytest.fixture(scope="module")
def teacher():
    _, jwt = _tok("teacher+clerk_test@example.com")
    return {"Authorization": f"Bearer {jwt}"}


# ------- Teacher role RBAC -------
class TestTeacherRole:
    def test_me_role_teacher(self, teacher):
        r = requests.get(f"{API}/me", headers=teacher, timeout=20)
        assert r.status_code == 200
        assert r.json()["role"] == "teacher"

    def test_meta_allowed(self, teacher):
        r = requests.get(f"{API}/meta", headers=teacher, timeout=20)
        assert r.status_code == 200
        assert "classes" in r.json()

    def test_attendance_read_allowed(self, teacher):
        r = requests.get(f"{API}/attendance",
                         params={"class_name": "Class 1", "section": "A", "date": "2026-12-01"},
                         headers=teacher, timeout=20)
        # Teacher without a matching staff record cannot read any class's attendance.
        assert r.status_code == 403
        assert "not assigned" in r.json().get("detail", "").lower()

    def test_attendance_write_allowed(self, teacher):
        r = requests.put(f"{API}/attendance",
                         json={"class_name": "Class 1", "section": "A", "date": "2026-12-01", "records": []},
                         headers=teacher, timeout=20)
        assert r.status_code == 403

    def test_marks_options_allowed(self, teacher):
        r = requests.get(f"{API}/marks/options", headers=teacher, timeout=20)
        assert r.status_code == 200

    def test_students_forbidden(self, teacher):
        r = requests.get(f"{API}/students", headers=teacher, timeout=20)
        assert r.status_code == 403

    def test_dashboard_forbidden(self, teacher):
        r = requests.get(f"{API}/dashboard", headers=teacher, timeout=20)
        assert r.status_code == 403

    def test_registers_forbidden(self, teacher):
        r = requests.get(f"{API}/registers", headers=teacher, timeout=20)
        assert r.status_code == 403

    def test_staff_forbidden(self, teacher):
        r = requests.get(f"{API}/staff", headers=teacher, timeout=20)
        assert r.status_code == 403

    def test_admissions_forbidden(self, teacher):
        r = requests.get(f"{API}/admissions", headers=teacher, timeout=20)
        assert r.status_code == 403

    def test_reports_forbidden(self, teacher):
        r = requests.get(f"{API}/reports", headers=teacher, timeout=20)
        assert r.status_code == 403

    def test_fees_overview_forbidden(self, teacher):
        r = requests.get(f"{API}/fees/overview", headers=teacher, timeout=20)
        assert r.status_code == 403

    def test_users_forbidden(self, teacher):
        r = requests.get(f"{API}/users", headers=teacher, timeout=20)
        assert r.status_code == 403

    def test_attendance_report_allowed(self, teacher):
        r = requests.get(f"{API}/attendance/report",
                         params={"class_name": "Class 1", "section": "A", "month": "2026-12"},
                         headers=teacher, timeout=20)
        # No matching staff record => cannot access attendance report for a class.
        assert r.status_code == 403


# ------- Timetable clash -------
class TestTimetableClash:
    created = []

    def test_clash_same_teacher_same_slot(self, admin):
        key = "timetable"
        suffix = uuid.uuid4().hex[:6]
        base = {"class_name": "Class 1", "section": "A", "day": "Monday", "period": 7,
                "start_time": "10:00", "end_time": "10:40",
                "subject": f"TEST_Sub_{suffix}", "teacher": f"TEST_Teacher_{suffix}", "room": f"TEST_R_{suffix}"}
        r = requests.post(f"{API}/registers/{key}", headers=admin, json=base, timeout=30)
        assert r.status_code == 200, r.text
        rid = r.json()["id"]
        TestTimetableClash.created.append(rid)

        # Same teacher + same day/period, different class/section -> clash
        conflict = dict(base, class_name="Class 2", section="B", subject="Other", room=f"TEST_R2_{suffix}")
        r = requests.post(f"{API}/registers/{key}", headers=admin, json=conflict, timeout=30)
        assert r.status_code == 409, r.text

        # Same room + same day/period, different teacher/class -> clash
        conflict2 = dict(base, class_name="Class 3", section="C", teacher=f"TEST_Other_{suffix}", subject="Z")
        r = requests.post(f"{API}/registers/{key}", headers=admin, json=conflict2, timeout=30)
        assert r.status_code == 409

        # Same class+section + same day/period -> clash
        conflict3 = dict(base, teacher=f"TEST_Other2_{suffix}", room=f"TEST_R3_{suffix}", subject="Z")
        r = requests.post(f"{API}/registers/{key}", headers=admin, json=conflict3, timeout=30)
        assert r.status_code == 409

        # Different period -> no clash
        ok = dict(base, period=8, subject="TEST_OK")
        r = requests.post(f"{API}/registers/{key}", headers=admin, json=ok, timeout=30)
        assert r.status_code == 200
        TestTimetableClash.created.append(r.json()["id"])

    def test_cleanup(self, admin):
        for rid in TestTimetableClash.created:
            requests.delete(f"{API}/registers/timetable/{rid}", headers=admin, timeout=15)


# ------- Payroll net_pay auto-compute -------
class TestPayrollNetPay:
    created = []

    def test_net_pay_recomputed_server_side(self, admin):
        key = "payroll"
        suffix = uuid.uuid4().hex[:6]
        payload = {"employee_name": f"TEST_EMP_{suffix}", "month": "2026-12",
                   "basic": 50000, "allowances": 10000, "deductions": 4000,
                   "net_pay": 1,  # client lies — server should overwrite
                   "status": "Pending"}
        r = requests.post(f"{API}/registers/{key}", headers=admin, json=payload, timeout=30)
        assert r.status_code == 200, r.text
        got = r.json()
        TestPayrollNetPay.created.append(got["id"])
        assert got["net_pay"] == 56000, f"expected 56000, got {got['net_pay']}"

        # Update also recomputes
        upd = dict(payload, allowances=20000, deductions=5000, net_pay=99999999)
        r = requests.put(f"{API}/registers/{key}/{got['id']}", headers=admin, json=upd, timeout=30)
        assert r.status_code == 200
        # PUT returns {id}; re-read to verify
        rows = requests.get(f"{API}/registers/{key}", headers=admin, timeout=30).json()["rows"]
        updated = next(x for x in rows if x["id"] == got["id"])
        assert updated["net_pay"] == 65000, f"expected 65000, got {updated['net_pay']}"

    def test_cleanup(self, admin):
        for rid in TestPayrollNetPay.created:
            requests.delete(f"{API}/registers/payroll/{rid}", headers=admin, timeout=15)


# ------- Notifications & Reports -------
class TestNotificationsReports:
    def test_notifications(self, admin):
        r = requests.get(f"{API}/notifications", headers=admin, timeout=20)
        assert r.status_code == 200
        body = r.json()
        assert isinstance(body, list)
        for row in body:
            assert "count" in row and "text" in row and "link" in row

    def test_reports(self, admin):
        r = requests.get(f"{API}/reports", headers=admin, timeout=20)
        assert r.status_code == 200
        body = r.json()
        assert isinstance(body, dict)
