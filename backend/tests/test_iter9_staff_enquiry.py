"""Iter9: staff new fields (dept/dob/salary/notes etc), staff photos, enquiry details (priority/history/stages).

Covers:
- /api/erp/staff POST/PUT/GET accept and return new optional fields
- salary visibility: admin sees it, non-admin (staff/teacher) does NOT
- /api/erp/staff/{id}/photo upload: size/type validation (415), 404 unknown, 403 non-admin, GET photo
- /api/erp/admissions stages (New, Contacted, Under Review, Converted, Rejected), priority, history append, 422 validation, cannot edit Converted (404)
"""
import io
import os
import subprocess
import pytest
import requests

def _base():
    v = os.environ.get("REACT_APP_BACKEND_URL")
    if v:
        return v.rstrip("/")
    for line in open("/app/frontend/.env"):
        if line.startswith("REACT_APP_BACKEND_URL="):
            return line.split("=", 1)[1].strip().rstrip("/")
    raise SystemExit("no REACT_APP_BACKEND_URL")


BASE = _base()


def _tok(email: str) -> str:
    out = subprocess.check_output(["python3", "/tmp/tok.py", email], text=True).strip().split()
    return out[1]


@pytest.fixture(scope="module")
def admin_headers():
    return {"Authorization": f"Bearer {_tok('admin+clerk_test@example.com')}"}


@pytest.fixture(scope="module")
def staff_headers():
    return {"Authorization": f"Bearer {_tok('staff+clerk_test@example.com')}"}


@pytest.fixture(scope="module")
def teacher_headers():
    return {"Authorization": f"Bearer {_tok('teacher+clerk_test@example.com')}"}


@pytest.fixture(scope="module")
def created_staff_ids():
    return []


@pytest.fixture(scope="module", autouse=True)
def _cleanup_staff(created_staff_ids, admin_headers):
    yield
    for sid in created_staff_ids:
        try:
            requests.delete(f"{BASE}/api/erp/staff/{sid}", headers=admin_headers, timeout=20)
        except Exception:
            pass


# -------- 1) Staff create & new fields round-trip --------
class TestStaffNewFields:
    def test_create_with_all_new_fields(self, admin_headers, created_staff_ids):
        payload = {
            "name": "TEST_ Rahul Nine",
            "category": "Teaching",
            "designation": "Senior Teacher",
            "mobile": "9999900001",
            "email": "test_rahul9@example.com",
            "qualification": "M.Sc",
            "joining_date": "2024-06-01",
            "department": "Science",
            "gender": "Male",
            "dob": "1990-05-10",
            "blood_group": "O+",
            "marital_status": "Married",
            "experience_years": 7.5,
            "specialization": "Physics",
            "salary": 55000,
            "joining_type": "Regular",
            "notes": "Reference tests",
            "status": "Active",
            "subjects": ["Physics"],
        }
        r = requests.post(f"{BASE}/api/erp/staff", json=payload, headers=admin_headers, timeout=30)
        assert r.status_code == 200, r.text
        doc = r.json()
        sid = doc["id"]
        created_staff_ids.append(sid)
        for k in ["department", "gender", "dob", "blood_group", "marital_status",
                  "experience_years", "specialization", "salary", "joining_type", "notes"]:
            assert doc[k] == payload[k], f"{k} mismatch: {doc.get(k)!r} vs {payload[k]!r}"

    def test_list_returns_new_fields_and_has_photo(self, admin_headers, created_staff_ids):
        r = requests.get(f"{BASE}/api/erp/staff", headers=admin_headers, timeout=30)
        assert r.status_code == 200
        data = r.json()
        assert "stats" in data and {"total", "active", "on_leave", "departments"} <= set(data["stats"].keys())
        mine = next((p for p in data["staff"] if p["id"] == created_staff_ids[0]), None)
        assert mine is not None
        for k in ["department", "gender", "dob", "blood_group", "marital_status",
                  "experience_years", "specialization", "joining_type", "notes"]:
            assert k in mine, f"missing {k}"
        assert mine["has_photo"] is False
        assert "photo_path" not in mine

    def test_draft_status_accepted(self, admin_headers, created_staff_ids):
        r = requests.post(f"{BASE}/api/erp/staff", json={
            "name": "TEST_ Draft Nine", "mobile": "9999900002", "status": "Draft"}, headers=admin_headers, timeout=30)
        assert r.status_code == 200, r.text
        assert r.json()["status"] == "Draft"
        created_staff_ids.append(r.json()["id"])

    def test_update_new_fields(self, admin_headers, created_staff_ids):
        sid = created_staff_ids[0]
        payload = {"name": "TEST_ Rahul Nine", "mobile": "9999900001", "department": "Mathematics",
                   "salary": 61000, "notes": "updated", "experience_years": 9}
        r = requests.put(f"{BASE}/api/erp/staff/{sid}", json=payload, headers=admin_headers, timeout=30)
        assert r.status_code == 200
        # GET to verify
        g = requests.get(f"{BASE}/api/erp/staff", headers=admin_headers, timeout=30)
        row = next(p for p in g.json()["staff"] if p["id"] == sid)
        assert row["department"] == "Mathematics"
        assert row["salary"] == 61000
        assert row["notes"] == "updated"


# -------- 2) Salary visibility --------
class TestSalaryVisibility:
    def test_admin_sees_salary(self, admin_headers, created_staff_ids):
        r = requests.get(f"{BASE}/api/erp/staff", headers=admin_headers, timeout=30)
        assert r.status_code == 200
        row = next((p for p in r.json()["staff"] if p["id"] == created_staff_ids[0]), None)
        assert row is not None
        assert "salary" in row

    def test_non_admin_hidden_salary(self, staff_headers, teacher_headers):
        for hdrs in [staff_headers, teacher_headers]:
            r = requests.get(f"{BASE}/api/erp/staff", headers=hdrs, timeout=30)
            if r.status_code == 403:
                # If role lacks staffmember:read entirely it's ok — rule is "if they have read but not write"
                continue
            assert r.status_code == 200, r.text
            for row in r.json()["staff"]:
                assert "salary" not in row, f"{hdrs}: salary leaked on {row.get('name')}"


# -------- 3) Photo upload --------
_PNG_1x1 = (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
            b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\rIDATx\x9cc\xf8\xcf\xc0\x00\x00\x00\x03\x00\x01"
            b"\xf3\x7f\x8b\xd1\x00\x00\x00\x00IEND\xaeB`\x82")


class TestStaffPhoto:
    def test_admin_upload_png(self, admin_headers, created_staff_ids):
        sid = created_staff_ids[0]
        r = requests.post(f"{BASE}/api/erp/staff/{sid}/photo",
                          files={"file": ("a.png", _PNG_1x1, "image/png")},
                          headers=admin_headers, timeout=60)
        assert r.status_code == 200, r.text
        assert r.json().get("has_photo") is True
        # list reflects has_photo
        g = requests.get(f"{BASE}/api/erp/staff", headers=admin_headers, timeout=30)
        row = next(p for p in g.json()["staff"] if p["id"] == sid)
        assert row["has_photo"] is True
        # fetch photo
        gp = requests.get(f"{BASE}/api/erp/staff/{sid}/photo", headers=admin_headers, timeout=30)
        assert gp.status_code == 200
        assert gp.headers["content-type"].startswith("image/")
        assert len(gp.content) > 0

    def test_wrong_type_415(self, admin_headers, created_staff_ids):
        sid = created_staff_ids[0]
        r = requests.post(f"{BASE}/api/erp/staff/{sid}/photo",
                          files={"file": ("a.txt", b"hello", "text/plain")},
                          headers=admin_headers, timeout=30)
        assert r.status_code == 415

    def test_too_big_415(self, admin_headers, created_staff_ids):
        sid = created_staff_ids[0]
        big = b"\x89PNG\r\n\x1a\n" + b"x" * (2 * 1024 * 1024 + 10)
        r = requests.post(f"{BASE}/api/erp/staff/{sid}/photo",
                          files={"file": ("big.png", big, "image/png")},
                          headers=admin_headers, timeout=60)
        assert r.status_code == 415

    def test_unknown_staff_404(self, admin_headers):
        r = requests.post(f"{BASE}/api/erp/staff/does-not-exist/photo",
                          files={"file": ("a.png", _PNG_1x1, "image/png")},
                          headers=admin_headers, timeout=30)
        assert r.status_code == 404

    def test_non_admin_403(self, staff_headers, teacher_headers, created_staff_ids):
        sid = created_staff_ids[0]
        for hdrs in [staff_headers, teacher_headers]:
            r = requests.post(f"{BASE}/api/erp/staff/{sid}/photo",
                              files={"file": ("a.png", _PNG_1x1, "image/png")},
                              headers=hdrs, timeout=30)
            assert r.status_code == 403, f"expected 403 got {r.status_code}: {r.text[:200]}"

    def test_get_photo_404_when_none(self, admin_headers, created_staff_ids):
        # 2nd staff has no photo
        sid = created_staff_ids[1] if len(created_staff_ids) > 1 else None
        if not sid:
            pytest.skip("no 2nd staff")
        r = requests.get(f"{BASE}/api/erp/staff/{sid}/photo", headers=admin_headers, timeout=30)
        assert r.status_code == 404


# -------- 4) Enquiry / Admissions --------
@pytest.fixture(scope="module")
def created_enquiry_ids():
    return []


@pytest.fixture(scope="module", autouse=True)
def _cleanup_enq(created_enquiry_ids, admin_headers):
    yield
    for eid in created_enquiry_ids:
        try:
            requests.delete(f"{BASE}/api/erp/admissions/{eid}", headers=admin_headers, timeout=20)
        except Exception:
            pass


class TestAdmissionsStagesPriorityHistory:
    def _create(self, admin_headers, created_enquiry_ids, suffix=""):
        body = {"name": f"TEST_API Parent{suffix}", "student_name": f"TEST_API Kid{suffix}",
                "phone": "9888800001", "email": "t@example.com", "programme": "Class 2",
                "source": "School Level"}
        r = requests.post(f"{BASE}/api/erp/admissions", json=body, headers=admin_headers, timeout=30)
        assert r.status_code == 200, r.text
        eid = r.json()["id"]
        created_enquiry_ids.append(eid)
        return eid

    def test_list_stages_are_new_set(self, admin_headers):
        r = requests.get(f"{BASE}/api/erp/admissions", headers=admin_headers, timeout=30)
        assert r.status_code == 200
        data = r.json()
        assert data["stages"] == ["New", "Contacted", "Under Review", "Converted", "Rejected"]

    def test_get_returns_priority_and_history_defaults(self, admin_headers, created_enquiry_ids):
        eid = self._create(admin_headers, created_enquiry_ids, "A")
        r = requests.get(f"{BASE}/api/erp/admissions/{eid}", headers=admin_headers, timeout=30)
        assert r.status_code == 200
        doc = r.json()
        assert doc["priority"] == "Normal"
        assert doc["history"] == []

    def test_patch_saves_priority_and_appends_history_on_stage_change(self, admin_headers, created_enquiry_ids):
        eid = self._create(admin_headers, created_enquiry_ids, "B")
        r = requests.patch(f"{BASE}/api/erp/admissions/{eid}",
                           json={"stage": "Contacted", "note": "call ok", "priority": "High"},
                           headers=admin_headers, timeout=30)
        assert r.status_code == 200, r.text
        g = requests.get(f"{BASE}/api/erp/admissions/{eid}", headers=admin_headers, timeout=30).json()
        assert g["priority"] == "High"
        assert len(g["history"]) == 1
        assert g["history"][0]["stage"] == "Contacted"
        assert "at" in g["history"][0] and "by" in g["history"][0]

    def test_history_not_appended_when_stage_unchanged(self, admin_headers, created_enquiry_ids):
        eid = self._create(admin_headers, created_enquiry_ids, "C")
        requests.patch(f"{BASE}/api/erp/admissions/{eid}",
                       json={"stage": "Contacted", "priority": "Low"},
                       headers=admin_headers, timeout=30)
        before = requests.get(f"{BASE}/api/erp/admissions/{eid}", headers=admin_headers, timeout=30).json()
        requests.patch(f"{BASE}/api/erp/admissions/{eid}",
                       json={"stage": "Contacted", "note": "another", "priority": "Normal"},
                       headers=admin_headers, timeout=30)
        after = requests.get(f"{BASE}/api/erp/admissions/{eid}", headers=admin_headers, timeout=30).json()
        assert len(after["history"]) == len(before["history"])  # no new entry
        assert after["priority"] == "Normal"

    def test_unknown_priority_422(self, admin_headers, created_enquiry_ids):
        eid = self._create(admin_headers, created_enquiry_ids, "D")
        r = requests.patch(f"{BASE}/api/erp/admissions/{eid}",
                           json={"stage": "Contacted", "priority": "Urgent"},
                           headers=admin_headers, timeout=30)
        assert r.status_code == 422

    def test_cannot_set_converted_directly(self, admin_headers, created_enquiry_ids):
        eid = self._create(admin_headers, created_enquiry_ids, "E")
        r = requests.patch(f"{BASE}/api/erp/admissions/{eid}",
                           json={"stage": "Converted"}, headers=admin_headers, timeout=30)
        assert r.status_code == 422

    def test_rejected_stage_works(self, admin_headers, created_enquiry_ids):
        eid = self._create(admin_headers, created_enquiry_ids, "F")
        r = requests.patch(f"{BASE}/api/erp/admissions/{eid}",
                           json={"stage": "Rejected", "note": "no response"},
                           headers=admin_headers, timeout=30)
        assert r.status_code == 200
        g = requests.get(f"{BASE}/api/erp/admissions/{eid}", headers=admin_headers, timeout=30).json()
        assert g["stage"] == "Rejected"
        assert any(h["stage"] == "Rejected" for h in g["history"])
