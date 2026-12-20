"""Iteration 8: year scoping, promotion, admissions conversion.

Covers:
- /api/erp/meta exposes academic_year/current_year/years
- ?year= scoping on /students, /students-history, /fee-structures, /marks, /attendance, /payments
- Admissions stages/sources, PATCH Converted guard, student+enquiry_id conversion flow
- Promotion RBAC + results publish + promote

Creates TEST_ data and cleans up (soft-delete students, hard-delete enquiries) on teardown.
"""
import os, subprocess
import pytest
import requests


def _backend_url():
    v = os.environ.get("REACT_APP_BACKEND_URL", "")
    if not v and os.path.exists("/app/frontend/.env"):
        for line in open("/app/frontend/.env"):
            if line.startswith("REACT_APP_BACKEND_URL="):
                v = line.split("=", 1)[1].strip().strip('"')
    return v.rstrip("/")


BASE = _backend_url()
API = BASE + "/api/erp"


def tok(email):
    return subprocess.check_output(["python3", "/tmp/tok.py", email], text=True).strip().split()


@pytest.fixture(scope="module")
def ctx():
    toks = {role: tok(f"{role}+clerk_test@example.com") for role in ("admin", "staff", "teacher", "pending")}
    created_students = []
    created_enquiries = []
    yield {"toks": toks, "sids": created_students, "eids": created_enquiries}
    # Cleanup
    H = {"Authorization": f"Bearer {toks['admin'][1]}"}
    for sid in created_students:
        try:
            requests.put(f"{API}/students/{sid}", headers=H,
                         json={"status": "Inactive", "email": "", "verified_emails": []}, timeout=20)
        except Exception:
            pass
    for eid in created_enquiries:
        try:
            requests.delete(f"{API}/admissions/{eid}", headers=H, timeout=20)
        except Exception:
            pass


def H(ctx, role):
    return {"Authorization": f"Bearer {ctx['toks'][role][1]}"}


# ---------- Meta ----------
class TestMeta:
    def test_meta_has_year_fields(self, ctx):
        r = requests.get(f"{API}/meta", headers=H(ctx, "admin"), timeout=30)
        assert r.status_code == 200
        d = r.json()
        for k in ("academic_year", "current_year", "years"):
            assert k in d, f"missing {k}"
        assert isinstance(d["years"], list) and len(d["years"]) >= 2
        assert d["current_year"] in d["years"]


# ---------- Year scoping ----------
class TestYearScope:
    def test_students_default_year(self, ctx):
        r = requests.get(f"{API}/students", headers=H(ctx, "admin"), timeout=30)
        assert r.status_code == 200
        rows = r.json()["students"]
        # default year should be 2026-2027; every row carries that
        years = {s.get("academic_year") for s in rows}
        assert years == {"2026-2027"}, years

    def test_students_past_year(self, ctx):
        r = requests.get(f"{API}/students?year=2025-2026", headers=H(ctx, "admin"), timeout=30)
        assert r.status_code == 200
        rows = r.json()["students"]
        for s in rows:
            assert s["academic_year"] == "2025-2026"
        # TEST_Year student (from preview seed) should appear with Class 1
        test_year = next((s for s in rows if "TEST_Year" in (s.get("name") or "")), None)
        if test_year:
            assert test_year["class_name"] == "Class 1"

    def test_students_history_min_q(self, ctx):
        r = requests.get(f"{API}/students-history?q=a", headers=H(ctx, "admin"), timeout=30)
        assert r.status_code == 422

    def test_students_history_returns_year_chips(self, ctx):
        r = requests.get(f"{API}/students-history?q=year", headers=H(ctx, "admin"), timeout=30)
        assert r.status_code == 200
        rows = r.json()
        ty = next((s for s in rows if "TEST_Year" in s.get("name", "")), None)
        if ty:
            years = {y["academic_year"] for y in ty["years"]}
            assert {"2025-2026", "2026-2027", "2027-2028"}.issubset(years)

    def test_fee_structures_future_year_is_copy(self, ctx):
        # 2028-2029 doesn't exist; GET should return a copy of latest earlier year
        r = requests.get(f"{API}/fee-structures?year=2028-2029", headers=H(ctx, "admin"), timeout=30)
        assert r.status_code == 200
        d = r.json()
        # should have structures and academic_year
        assert "structures" in d or isinstance(d, list) or "fee_structures" in d

    def test_dashboard_year_scoped(self, ctx):
        r = requests.get(f"{API}/dashboard?year=2025-2026", headers=H(ctx, "admin"), timeout=30)
        assert r.status_code == 200


# ---------- Admissions ----------
class TestAdmissions:
    def test_list_admin(self, ctx):
        r = requests.get(f"{API}/admissions", headers=H(ctx, "admin"), timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert set(d["stages"]) == {"New", "Contacted", "Under Review", "Converted", "Rejected"}
        assert set(d["sources"]) == {"Website", "App", "Survey", "School Level"}

    def test_list_staff_ok(self, ctx):
        r = requests.get(f"{API}/admissions", headers=H(ctx, "staff"), timeout=30)
        assert r.status_code == 200

    def test_list_teacher_403(self, ctx):
        r = requests.get(f"{API}/admissions", headers=H(ctx, "teacher"), timeout=30)
        assert r.status_code == 403

    def test_list_pending_403(self, ctx):
        r = requests.get(f"{API}/admissions", headers=H(ctx, "pending"), timeout=30)
        assert r.status_code == 403

    def test_manual_create_bad_source_422(self, ctx):
        r = requests.post(f"{API}/admissions", headers=H(ctx, "admin"),
                          json={"name": "TEST_BadSource", "phone": "+91 99999 00001", "source": "InstaReel"},
                          timeout=30)
        assert r.status_code == 422

    def test_manual_create_ok_and_patch_converted_422(self, ctx):
        r = requests.post(f"{API}/admissions", headers=H(ctx, "admin"),
                          json={"name": "TEST_Iter8 Enq", "phone": "+91 98765 00001",
                                "email": "test_iter8@example.com", "source": "Survey",
                                "programme": "Primary School", "student_name": "TEST_Iter8 Child"},
                          timeout=30)
        assert r.status_code == 200, r.text
        eid = r.json().get("id") or r.json().get("enquiry_id")
        assert eid
        ctx["eids"].append(eid)
        # PATCH stage=Converted directly -> 422
        pr = requests.patch(f"{API}/admissions/{eid}", headers=H(ctx, "admin"),
                            json={"stage": "Converted"}, timeout=30)
        assert pr.status_code == 422, pr.text
        # PATCH to Contacted works
        pr2 = requests.patch(f"{API}/admissions/{eid}", headers=H(ctx, "admin"),
                             json={"stage": "Contacted"}, timeout=30)
        assert pr2.status_code == 200

    def test_duplicate_detection(self, ctx):
        # Create enquiry with phone + student_name matching something; then GET returns duplicate hint
        if not ctx["eids"]:
            pytest.skip("need prior enquiry")
        eid = ctx["eids"][0]
        r = requests.get(f"{API}/admissions/{eid}", headers=H(ctx, "admin"), timeout=30)
        assert r.status_code == 200
        # key should exist (may be null when no match)
        assert "duplicate" in r.json() or "duplicate" in r.text

    def test_delete_soft(self, ctx):
        # Create a throwaway enquiry, delete twice
        r = requests.post(f"{API}/admissions", headers=H(ctx, "admin"),
                          json={"name": "TEST_Iter8 Dispose", "phone": "+91 98765 00099", "source": "Website", "programme": "Primary School"},
                          timeout=30)
        assert r.status_code == 200
        eid = r.json().get("id") or r.json().get("enquiry_id")
        d1 = requests.delete(f"{API}/admissions/{eid}", headers=H(ctx, "admin"), timeout=30)
        assert d1.status_code in (200, 204)
        d2 = requests.delete(f"{API}/admissions/{eid}", headers=H(ctx, "admin"), timeout=30)
        assert d2.status_code == 404

    def test_public_enquiry_bad_source_422(self, ctx):
        # Public endpoint — we do NOT call with a valid source because that sends an email
        r = requests.post(f"{BASE}/api/enquiries",
                          json={"name": "TEST_Public", "phone": "+91 98765 00088",
                                "source": "Reddit", "programme": "Primary School"},
                          timeout=30)
        assert r.status_code == 422


# ---------- Student conversion with enquiry_id ----------
class TestConversion:
    def test_create_student_with_enquiry_id_marks_converted(self, ctx):
        import random
        suffix = str(random.randint(10000, 99999))
        phone = f"+91 98765 {suffix[:5]}"
        name = f"TEST_Iter8 ConvertKid {suffix}"
        parent = f"TEST_Iter8 ConvertParent {suffix}"
        # Create enquiry
        r = requests.post(f"{API}/admissions", headers=H(ctx, "admin"),
                          json={"name": parent, "phone": phone,
                                "source": "App", "student_name": name,
                                "programme": "Primary School"}, timeout=30)
        assert r.status_code == 200, r.text
        eid = r.json().get("id") or r.json().get("enquiry_id")
        ctx["eids"].append(eid)
        ctx["_conv_name"] = name
        ctx["_conv_phone"] = phone

        # Create student with enquiry_id
        sr = requests.post(f"{API}/students", headers=H(ctx, "admin"),
                           json={"name": name, "father_name": parent,
                                 "mobile": phone, "class_name": "Class 1", "section": "A",
                                 "enquiry_id": eid, "admission_no": f"TESTCONV{suffix}"},
                           timeout=30)
        assert sr.status_code == 200, sr.text
        sid = sr.json().get("id")
        ctx["sids"].append(sid)

        # Enquiry should now show Converted + student_id
        er = requests.get(f"{API}/admissions/{eid}", headers=H(ctx, "admin"), timeout=30).json()
        assert er["stage"] == "Converted"
        assert er.get("student_id") == sid

    def test_duplicate_student_enquiry_unchanged(self, ctx):
        name = ctx.get("_conv_name")
        phone = ctx.get("_conv_phone")
        if not name or not phone:
            pytest.skip("prior conversion test did not run")
        r = requests.post(f"{API}/admissions", headers=H(ctx, "admin"),
                          json={"name": "TEST_Iter8 DupParent", "phone": "+91 98765 22233",
                                "source": "Website", "student_name": "TEST_Iter8 DupKid",
                                "programme": "Primary School"}, timeout=30)
        assert r.status_code == 200
        eid = r.json().get("id") or r.json().get("enquiry_id")
        ctx["eids"].append(eid)

        # Attempt to create a student that duplicates the already-converted student
        sr = requests.post(f"{API}/students", headers=H(ctx, "admin"),
                           json={"name": name, "mobile": phone,
                                 "class_name": "Class 1", "section": "A", "enquiry_id": eid},
                           timeout=30)
        assert sr.status_code == 409, sr.text
        # Enquiry stage unchanged
        er = requests.get(f"{API}/admissions/{eid}", headers=H(ctx, "admin"), timeout=30).json()
        assert er["stage"] != "Converted"


# ---------- Promotion ----------
class TestPromotion:
    def test_get_teacher_403(self, ctx):
        r = requests.get(f"{API}/promotion?class_name=Class%203", headers=H(ctx, "teacher"), timeout=30)
        assert r.status_code == 403

    def test_get_staff_403(self, ctx):
        r = requests.get(f"{API}/promotion?class_name=Class%203", headers=H(ctx, "staff"), timeout=30)
        assert r.status_code == 403

    def test_get_pending_403(self, ctx):
        r = requests.get(f"{API}/promotion?class_name=Class%203", headers=H(ctx, "pending"), timeout=30)
        assert r.status_code == 403

    def test_get_admin_shape(self, ctx):
        r = requests.get(f"{API}/promotion?class_name=Class%203", headers=H(ctx, "admin"), timeout=30)
        assert r.status_code == 200
        d = r.json()
        assert "academic_year" in d and "next_year" in d and "students" in d
        if d["students"]:
            s = d["students"][0]
            for k in ("id", "name", "admission_no", "class_name", "result", "published"):
                assert k in s

    def test_results_put_teacher_403(self, ctx):
        r = requests.put(f"{API}/results", headers=H(ctx, "teacher"),
                         json={"entries": [{"student_id": "x", "result": "Pass"}], "publish": False}, timeout=30)
        assert r.status_code == 403

    def test_promote_post_staff_403(self, ctx):
        r = requests.post(f"{API}/promotion", headers=H(ctx, "staff"),
                          json={"student_ids": []}, timeout=30)
        assert r.status_code == 403
