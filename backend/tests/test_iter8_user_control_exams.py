"""Iteration 8: User Control, Exams, General Register entry, Admissions rename regression."""
import os
import random
import string
import subprocess
import time
import pytest
import requests

def _backend_url():
    v = os.environ.get("REACT_APP_BACKEND_URL", "")
    if not v and os.path.exists("/app/frontend/.env"):
        for line in open("/app/frontend/.env"):
            if line.startswith("REACT_APP_BACKEND_URL="):
                v = line.split("=", 1)[1].strip().strip('"')
    return v.rstrip("/")


BASE_URL = _backend_url()


def tok(email: str) -> str:
    out = subprocess.run(["python3", "/tmp/tok.py", email], capture_output=True, text=True, check=True).stdout.strip()
    return out.split()[1]


@pytest.fixture(scope="module")
def admin_h():
    return {"Authorization": "Bearer " + tok("admin+clerk_test@example.com")}


@pytest.fixture(scope="module")
def staff_h():
    return {"Authorization": "Bearer " + tok("staff+clerk_test@example.com")}


@pytest.fixture(scope="module")
def teacher_h():
    return {"Authorization": "Bearer " + tok("teacher+clerk_test@example.com")}


@pytest.fixture(scope="module")
def pending_h():
    return {"Authorization": "Bearer " + tok("pending+clerk_test@example.com")}


def rand() -> str:
    return "".join(random.choices(string.hexdigits.lower(), k=6))


# ---------- Meta permission (now any user with at least one perm) ----------
class TestMetaPerm:
    def test_meta_admin_200(self, admin_h):
        r = requests.get(f"{BASE_URL}/api/erp/meta", headers=admin_h, timeout=30)
        assert r.status_code == 200
        assert "classes" in r.json() and "academic_year" in r.json()

    def test_meta_staff_200(self, staff_h):
        assert requests.get(f"{BASE_URL}/api/erp/meta", headers=staff_h, timeout=30).status_code == 200

    def test_meta_teacher_200(self, teacher_h):
        assert requests.get(f"{BASE_URL}/api/erp/meta", headers=teacher_h, timeout=30).status_code == 200

    def test_meta_pending_403(self, pending_h):
        assert requests.get(f"{BASE_URL}/api/erp/meta", headers=pending_h, timeout=30).status_code == 403


# ---------- User Control API ----------
class TestUserControl:
    created_emails: list = []
    created_ids: list = []

    def test_list_admin_200(self, admin_h):
        r = requests.get(f"{BASE_URL}/api/erp/user-control", headers=admin_h, timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert "users" in d and "modules" in d and "roles" in d and "counts" in d
        assert "User Control" in d["modules"] and "Students" in d["modules"]
        assert set(d["counts"]) >= {"total", "admin", "staff", "teacher", "pending", "inactive"}

    def test_list_staff_403(self, staff_h):
        assert requests.get(f"{BASE_URL}/api/erp/user-control", headers=staff_h, timeout=30).status_code == 403

    def test_list_teacher_403(self, teacher_h):
        assert requests.get(f"{BASE_URL}/api/erp/user-control", headers=teacher_h, timeout=30).status_code == 403

    def test_list_pending_403(self, pending_h):
        assert requests.get(f"{BASE_URL}/api/erp/user-control", headers=pending_h, timeout=30).status_code == 403

    def test_create_user_duplicate_409(self, admin_h):
        payload = {
            "email": "admin+clerk_test@example.com",
            "password": "Test-pass-12345!",
            "name": "Dup Admin",
            "role": "staff",
        }
        r = requests.post(f"{BASE_URL}/api/erp/user-control", json=payload, headers=admin_h, timeout=60)
        assert r.status_code == 409, r.text

    def test_create_password_too_short_422(self, admin_h):
        email = f"test_{rand()}+clerk_test@example.com"
        r = requests.post(f"{BASE_URL}/api/erp/user-control", json={
            "email": email, "password": "short1", "name": "Short Pass", "role": "staff"
        }, headers=admin_h, timeout=60)
        assert r.status_code == 422, r.text

    def test_create_bad_role_422(self, admin_h):
        r = requests.post(f"{BASE_URL}/api/erp/user-control", json={
            "email": f"test_{rand()}+clerk_test@example.com", "password": "Test-pass-12345!",
            "name": "Bad Role", "role": "superuser"
        }, headers=admin_h, timeout=60)
        assert r.status_code == 422, r.text

    def test_create_unknown_module_422(self, admin_h):
        r = requests.post(f"{BASE_URL}/api/erp/user-control", json={
            "email": f"test_{rand()}+clerk_test@example.com", "password": "Test-pass-12345!",
            "name": "Mod Bad", "role": "staff", "modules": ["NotAModule"]
        }, headers=admin_h, timeout=60)
        assert r.status_code == 422, r.text

    def test_create_user_success_then_perms(self, admin_h):
        email = f"test_{rand()}+clerk_test@example.com"
        payload = {
            "email": email, "password": "Test-pass-12345!",
            "name": "TEST_ New Staff", "role": "staff",
            "modules": ["Students"], "access_level": "view", "active": True,
        }
        r = requests.post(f"{BASE_URL}/api/erp/user-control", json=payload, headers=admin_h, timeout=60)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["email"] == email
        assert d["role"] == "staff"
        assert d["modules"] == ["Students"]
        assert d["access_level"] == "view"
        TestUserControl.created_emails.append(email)
        TestUserControl.created_ids.append(d["user_id"])

        # New user signs in now and calls /me
        h = {"Authorization": "Bearer " + tok(email)}
        me = requests.get(f"{BASE_URL}/api/erp/me", headers=h, timeout=30)
        assert me.status_code == 200
        perms = set(me.json()["perms"])
        # Student read only — view level
        assert "student:read" in perms
        assert "student:write" not in perms  # view level
        assert "fee:read" not in perms  # module restricted

        # Enforcement: GET /students 200, POST /students 403
        assert requests.get(f"{BASE_URL}/api/erp/students", headers=h, timeout=30).status_code == 200
        bad = requests.post(f"{BASE_URL}/api/erp/students", headers=h, json={"name": "x"}, timeout=30)
        assert bad.status_code == 403
        # /admissions 403, /fees/overview 403
        assert requests.get(f"{BASE_URL}/api/erp/admissions", headers=h, timeout=30).status_code == 403
        assert requests.get(f"{BASE_URL}/api/erp/fees/overview", headers=h, timeout=30).status_code == 403

    def test_update_user_role_and_modules(self, admin_h):
        if not TestUserControl.created_ids:
            pytest.skip("no created user")
        uid = TestUserControl.created_ids[0]
        email = TestUserControl.created_emails[0]
        r = requests.put(f"{BASE_URL}/api/erp/user-control/{uid}", headers=admin_h, timeout=30, json={
            "name": "TEST_ New Staff", "role": "teacher", "modules": ["Attendance"], "access_level": "full", "active": True
        })
        assert r.status_code == 200, r.text
        assert r.json()["role"] == "teacher"
        # /me reflects
        h = {"Authorization": "Bearer " + tok(email)}
        me = requests.get(f"{BASE_URL}/api/erp/me", headers=h, timeout=30).json()
        assert me["role"] == "teacher"
        assert "attendance:read" in me["perms"]
        assert "marks:read" not in me["perms"]  # Examinations module not allowed

    def test_update_user_valid_until_past_makes_pending(self, admin_h):
        if not TestUserControl.created_ids:
            pytest.skip("no created user")
        uid = TestUserControl.created_ids[0]
        email = TestUserControl.created_emails[0]
        r = requests.put(f"{BASE_URL}/api/erp/user-control/{uid}", headers=admin_h, timeout=30, json={
            "name": "TEST_ New Staff", "role": "teacher", "modules": None, "access_level": "full",
            "valid_until": "2020-01-01", "active": True
        })
        assert r.status_code == 200
        h = {"Authorization": "Bearer " + tok(email)}
        me = requests.get(f"{BASE_URL}/api/erp/me", headers=h, timeout=30).json()
        assert me["role"] == "pending"

    def test_update_user_inactive_makes_pending(self, admin_h):
        if not TestUserControl.created_ids:
            pytest.skip("no created user")
        uid = TestUserControl.created_ids[0]
        email = TestUserControl.created_emails[0]
        r = requests.put(f"{BASE_URL}/api/erp/user-control/{uid}", headers=admin_h, timeout=30, json={
            "name": "TEST_ New Staff", "role": "staff", "modules": None, "access_level": "full",
            "valid_until": "", "active": False
        })
        assert r.status_code == 200
        h = {"Authorization": "Bearer " + tok(email)}
        me = requests.get(f"{BASE_URL}/api/erp/me", headers=h, timeout=30).json()
        assert me["role"] == "pending"

    def test_admin_cannot_demote_self(self, admin_h):
        me = requests.get(f"{BASE_URL}/api/erp/me", headers=admin_h, timeout=30).json()
        uid = me["user_id"]
        r = requests.put(f"{BASE_URL}/api/erp/user-control/{uid}", headers=admin_h, timeout=30, json={
            "name": me.get("name") or "Admin", "role": "admin", "modules": ["Students"], "access_level": "view", "active": True
        })
        assert r.status_code == 409, r.text

    def test_staff_write_denied(self, staff_h):
        r = requests.post(f"{BASE_URL}/api/erp/user-control", headers=staff_h, timeout=30, json={
            "email": f"test_{rand()}+clerk_test@example.com", "password": "Test-pass-12345!",
            "name": "Nope", "role": "staff"
        })
        assert r.status_code == 403


@pytest.fixture(scope="module", autouse=True)
def cleanup_users():
    """Deactivate TEST_ users created in TestUserControl at end."""
    yield
    if not TestUserControl.created_ids:
        return
    h = {"Authorization": "Bearer " + tok("admin+clerk_test@example.com")}
    for uid in TestUserControl.created_ids:
        requests.put(f"{BASE_URL}/api/erp/user-control/{uid}", headers=h, timeout=30, json={
            "name": "TEST_ New Staff", "role": "pending", "modules": None, "access_level": "full",
            "valid_until": "", "active": False
        })


# ---------- Exams API ----------
class TestExams:
    created_ids: list = []
    exam_name: str = ""

    def test_list_admin(self, admin_h):
        r = requests.get(f"{BASE_URL}/api/erp/exams", headers=admin_h, timeout=30)
        assert r.status_code == 200
        d = r.json()
        for k in ("exams", "types", "subjects", "kpis"):
            assert k in d
        for k in ("total", "completed", "upcoming", "appeared"):
            assert k in d["kpis"]

    def test_list_teacher_200(self, teacher_h):
        assert requests.get(f"{BASE_URL}/api/erp/exams", headers=teacher_h, timeout=30).status_code == 200

    def test_list_pending_403(self, pending_h):
        assert requests.get(f"{BASE_URL}/api/erp/exams", headers=pending_h, timeout=30).status_code == 403

    def test_create_teacher_403(self, teacher_h):
        r = requests.post(f"{BASE_URL}/api/erp/exams", headers=teacher_h, timeout=30, json={
            "name": f"TEST_T {rand()}", "class_name": "Class 2", "exam_type": "Unit Test",
            "subjects": [{"name": "English", "max_marks": 100}]
        })
        assert r.status_code == 403

    def test_create_admin_ok(self, admin_h):
        name = f"TEST_Iter8 {rand()}"
        r = requests.post(f"{BASE_URL}/api/erp/exams", headers=admin_h, timeout=30, json={
            "name": name, "class_name": "Class 2", "exam_type": "Unit Test",
            "subjects": [{"name": "English", "max_marks": 100}, {"name": "Mathematics", "max_marks": 100}],
            "total_marks": 100, "pass_marks": 35, "status": "Scheduled"
        })
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["name"] == name
        TestExams.created_ids.append(d["id"])
        TestExams.exam_name = name

    def test_create_staff_ok_exam_manage(self, staff_h):
        name = f"TEST_Staff {rand()}"
        r = requests.post(f"{BASE_URL}/api/erp/exams", headers=staff_h, timeout=30, json={
            "name": name, "class_name": "Class 3", "exam_type": "Unit Test",
            "subjects": [{"name": "English", "max_marks": 100}]
        })
        assert r.status_code == 200, r.text
        TestExams.created_ids.append(r.json()["id"])

    def test_pass_gt_total_422(self, admin_h):
        r = requests.post(f"{BASE_URL}/api/erp/exams", headers=admin_h, timeout=30, json={
            "name": f"TEST_ {rand()}", "class_name": "Class 2", "exam_type": "Unit Test",
            "subjects": [{"name": "English", "max_marks": 100}],
            "total_marks": 100, "pass_marks": 150
        })
        assert r.status_code == 422

    def test_end_before_start_422(self, admin_h):
        r = requests.post(f"{BASE_URL}/api/erp/exams", headers=admin_h, timeout=30, json={
            "name": f"TEST_ {rand()}", "class_name": "Class 2", "exam_type": "Unit Test",
            "subjects": [{"name": "English", "max_marks": 100}],
            "start_date": "2026-06-10", "end_date": "2026-06-01"
        })
        assert r.status_code == 422

    def test_duplicate_subject_422(self, admin_h):
        r = requests.post(f"{BASE_URL}/api/erp/exams", headers=admin_h, timeout=30, json={
            "name": f"TEST_ {rand()}", "class_name": "Class 2", "exam_type": "Unit Test",
            "subjects": [{"name": "English", "max_marks": 100}, {"name": "english", "max_marks": 50}],
        })
        assert r.status_code == 422

    def test_empty_subjects_422(self, admin_h):
        r = requests.post(f"{BASE_URL}/api/erp/exams", headers=admin_h, timeout=30, json={
            "name": f"TEST_ {rand()}", "class_name": "Class 2", "exam_type": "Unit Test", "subjects": []
        })
        assert r.status_code == 422

    def test_duplicate_name_409(self, admin_h):
        if not TestExams.exam_name:
            pytest.skip()
        r = requests.post(f"{BASE_URL}/api/erp/exams", headers=admin_h, timeout=30, json={
            "name": TestExams.exam_name, "class_name": "Class 2", "exam_type": "Unit Test",
            "subjects": [{"name": "English", "max_marks": 100}]
        })
        assert r.status_code == 409

    def test_update_pre_existing(self, admin_h):
        if not TestExams.created_ids:
            pytest.skip()
        eid = TestExams.created_ids[0]
        r = requests.put(f"{BASE_URL}/api/erp/exams/{eid}", headers=admin_h, timeout=30, json={
            "name": TestExams.exam_name, "class_name": "Class 2", "exam_type": "Unit Test",
            "subjects": [{"name": "English", "max_marks": 100}, {"name": "Mathematics", "max_marks": 100}],
            "instructions": "Updated", "status": "Scheduled"
        })
        assert r.status_code == 200
        assert r.json()["instructions"] == "Updated"

    def test_results_shape(self, admin_h):
        if not TestExams.created_ids:
            pytest.skip()
        eid = TestExams.created_ids[0]
        r = requests.get(f"{BASE_URL}/api/erp/exams/{eid}/results", headers=admin_h, timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert "exam" in d and "students" in d and "top" in d and "subject_average" in d

    def test_marks_options_includes_exam(self, admin_h):
        if not TestExams.exam_name:
            pytest.skip()
        r = requests.get(f"{BASE_URL}/api/erp/marks/options", headers=admin_h, timeout=30)
        assert r.status_code == 200
        exams = r.json().get("exams", [])
        # Options include names (strings or objects)
        names = [e["name"] if isinstance(e, dict) else e for e in exams]
        assert TestExams.exam_name in names

    def test_soft_delete(self, admin_h):
        # Create a throwaway to delete
        name = f"TEST_Del {rand()}"
        r = requests.post(f"{BASE_URL}/api/erp/exams", headers=admin_h, timeout=30, json={
            "name": name, "class_name": "Class 4", "exam_type": "Unit Test",
            "subjects": [{"name": "English", "max_marks": 100}]
        })
        assert r.status_code == 200
        eid = r.json()["id"]
        d = requests.delete(f"{BASE_URL}/api/erp/exams/{eid}", headers=admin_h, timeout=30)
        assert d.status_code == 200
        g = requests.get(f"{BASE_URL}/api/erp/exams/{eid}", headers=admin_h, timeout=30)
        assert g.status_code == 404

    def test_draft_status(self, admin_h):
        r = requests.post(f"{BASE_URL}/api/erp/exams", headers=admin_h, timeout=30, json={
            "name": f"TEST_Draft {rand()}", "class_name": "Class 5", "exam_type": "Unit Test",
            "subjects": [{"name": "English", "max_marks": 100}], "status": "Draft"
        })
        assert r.status_code == 200
        assert r.json()["status"] == "Draft"
        TestExams.created_ids.append(r.json()["id"])


@pytest.fixture(scope="module", autouse=True)
def cleanup_exams():
    yield
    if not TestExams.created_ids:
        return
    h = {"Authorization": "Bearer " + tok("admin+clerk_test@example.com")}
    for eid in TestExams.created_ids:
        requests.delete(f"{BASE_URL}/api/erp/exams/{eid}", headers=h, timeout=30)


# ---------- General Register Entry ----------
class TestGeneralRegister:
    def test_save_entry_admin_200(self, admin_h):
        # Find first real student
        r = requests.get(f"{BASE_URL}/api/erp/students?limit=1", headers=admin_h, timeout=30)
        assert r.status_code == 200
        students = r.json().get("students") or []
        if not students:
            pytest.skip("no students")
        sid = students[0]["id"]
        payload = {
            "nationality": "Indian", "mother_tongue": "Marathi", "religion": "", "caste": "",
            "caste_category": "", "birth_place": "Pune", "pen_no": "", "aadhaar_no": "",
            "previous_school": "", "previous_class": "", "admission_date": "",
            "gr_progress": "Good", "gr_conduct": "Excellent",
            "leaving_reason": "", "left_class": "", "leaving_date": ""
        }
        res = requests.put(f"{BASE_URL}/api/erp/general-register/{sid}", json=payload, headers=admin_h, timeout=30)
        assert res.status_code == 200, res.text
        d = res.json()
        assert d["gr_progress"] == "Good"
        assert d["gr_conduct"] == "Excellent"
        assert d["birth_place"] == "Pune"

    def test_save_entry_teacher_403(self, teacher_h, admin_h):
        r = requests.get(f"{BASE_URL}/api/erp/students?limit=1", headers=admin_h, timeout=30)
        students = r.json().get("students") or []
        if not students:
            pytest.skip()
        sid = students[0]["id"]
        res = requests.put(f"{BASE_URL}/api/erp/general-register/{sid}", json={
            "nationality": "", "mother_tongue": "", "religion": "", "caste": "",
            "caste_category": "", "birth_place": "", "pen_no": "", "aadhaar_no": "",
            "previous_school": "", "previous_class": "", "admission_date": "",
            "gr_progress": "", "gr_conduct": "", "leaving_reason": "", "left_class": "", "leaving_date": ""
        }, headers=teacher_h, timeout=30)
        assert res.status_code == 403

    def test_save_entry_staff_200(self, staff_h, admin_h):
        r = requests.get(f"{BASE_URL}/api/erp/students?limit=1", headers=admin_h, timeout=30)
        students = r.json().get("students") or []
        if not students:
            pytest.skip()
        sid = students[0]["id"]
        res = requests.put(f"{BASE_URL}/api/erp/general-register/{sid}", json={
            "nationality": "Indian", "mother_tongue": "", "religion": "", "caste": "",
            "caste_category": "", "birth_place": "", "pen_no": "", "aadhaar_no": "",
            "previous_school": "", "previous_class": "", "admission_date": "",
            "gr_progress": "Good", "gr_conduct": "Good",
            "leaving_reason": "", "left_class": "", "leaving_date": ""
        }, headers=staff_h, timeout=30)
        assert res.status_code == 200, res.text
