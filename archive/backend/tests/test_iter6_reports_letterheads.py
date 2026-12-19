"""Iteration 6 backend tests: reports catalog + xlsx/pdf export for every built-in key
and a few register keys; letterhead per certificate type (leaving/bonafide/noc/other)."""
import io
import os
import subprocess
import uuid
import pytest
import requests
from openpyxl import load_workbook

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if not BASE_URL:
    for _l in open("/app/frontend/.env"):
        if _l.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = _l.split("=", 1)[1].strip().strip('"')
BASE_URL = (BASE_URL or "").rstrip("/")
API = BASE_URL + "/api/erp"
TIMEOUT = 60


def _tok(email, mode=None):
    args = ["python3", "/tmp/tok.py", email] + ([mode] if mode else [])
    out = subprocess.run(args, capture_output=True, text=True, timeout=30)
    assert out.returncode == 0, out.stderr
    return out.stdout.strip()


@pytest.fixture(scope="module")
def admin():
    _uid, jwt = _tok("admin+clerk_test@example.com").split(" ", 1)
    return {"Authorization": f"Bearer {jwt}"}


@pytest.fixture(scope="module")
def staff():
    _uid, jwt = _tok("staff+clerk_test@example.com").split(" ", 1)
    return {"Authorization": f"Bearer {jwt}"}


@pytest.fixture(scope="module")
def teacher():
    _uid, jwt = _tok("teacher+clerk_test@example.com").split(" ", 1)
    return {"Authorization": f"Bearer {jwt}"}


@pytest.fixture(scope="module")
def pending_hdr():
    _uid, jwt = _tok("pending+clerk_test@example.com").split(" ", 1)
    return {"Authorization": f"Bearer {jwt}"}


# ===================== Reports catalog =====================
class TestReportsCatalog:
    def test_catalog_lists_built_ins(self, admin):
        r = requests.get(f"{API}/reports/catalog", headers=admin, timeout=TIMEOUT)
        assert r.status_code == 200, r.text
        data = r.json()
        assert isinstance(data, list) and len(data) >= 11
        keys = {d["key"] for d in data}
        for k in ("students", "general_register", "certificates", "enquiries",
                  "payments", "fees", "defaulters", "concessions",
                  "attendance", "marks", "staff"):
            assert k in keys, f"missing built-in {k}"
        # At least one register:* entry exists
        register_keys = [d for d in data if d["key"].startswith("register:")]
        assert len(register_keys) >= 1
        # Filters per spec
        f = {d["key"]: d["filters"] for d in data}
        assert f["students"] == "class"
        assert f["staff"] == ""
        assert f["payments"] == "class,dates"
        assert f["enquiries"] == "dates"

    def test_catalog_staff_200(self, staff):
        r = requests.get(f"{API}/reports/catalog", headers=staff, timeout=TIMEOUT)
        assert r.status_code == 200

    def test_catalog_teacher_403(self, teacher):
        r = requests.get(f"{API}/reports/catalog", headers=teacher, timeout=TIMEOUT)
        assert r.status_code == 403

    def test_catalog_pending_403(self, pending_hdr):
        r = requests.get(f"{API}/reports/catalog", headers=pending_hdr, timeout=TIMEOUT)
        assert r.status_code == 403

    def test_catalog_no_token_401(self):
        r = requests.get(f"{API}/reports/catalog", timeout=TIMEOUT)
        assert r.status_code == 401


# ===================== Reports export: built-ins =====================
BUILT_IN_KEYS = ["students", "general_register", "certificates", "enquiries",
                 "payments", "fees", "defaulters", "concessions",
                 "attendance", "marks", "staff"]
REGISTER_KEYS = ["register:expenses", "register:payroll", "register:books"]


class TestReportsExport:
    @pytest.mark.parametrize("key", BUILT_IN_KEYS)
    def test_xlsx_each_built_in(self, admin, key):
        r = requests.get(f"{API}/reports/export", params={"key": key, "fmt": "xlsx"},
                         headers=admin, timeout=TIMEOUT)
        assert r.status_code == 200, f"{key}: {r.status_code} {r.text[:200]}"
        assert "spreadsheetml" in r.headers.get("content-type", "")
        assert "attachment" in r.headers.get("content-disposition", "").lower()
        # Open with openpyxl and verify header/title rows
        book = load_workbook(io.BytesIO(r.content))
        sh = book.active
        assert sh["A1"].value == "School of Ethics", f"{key}: row1={sh['A1'].value}"
        assert sh["A2"].value is not None and len(str(sh["A2"].value)) > 0
        # header row is row 5, data begins row 6
        header_vals = [c.value for c in sh[5] if c.value is not None]
        assert len(header_vals) >= 2, f"{key}: headers {header_vals}"

    @pytest.mark.parametrize("key", BUILT_IN_KEYS)
    def test_pdf_each_built_in(self, admin, key):
        r = requests.get(f"{API}/reports/export", params={"key": key, "fmt": "pdf"},
                         headers=admin, timeout=TIMEOUT)
        assert r.status_code == 200, f"{key}: {r.status_code}"
        assert r.content.startswith(b"%PDF"), f"{key}: bad pdf magic {r.content[:8]!r}"
        assert r.headers.get("content-type") == "application/pdf"

    @pytest.mark.parametrize("key", REGISTER_KEYS)
    def test_register_exports(self, admin, key):
        for fmt in ("xlsx", "pdf"):
            r = requests.get(f"{API}/reports/export", params={"key": key, "fmt": fmt},
                             headers=admin, timeout=TIMEOUT)
            assert r.status_code == 200, f"{key}/{fmt}: {r.status_code} {r.text[:200]}"
            if fmt == "pdf":
                assert r.content.startswith(b"%PDF")
            else:
                load_workbook(io.BytesIO(r.content))  # parse ok

    def test_unknown_key_404(self, admin):
        r = requests.get(f"{API}/reports/export", params={"key": "doesnotexist", "fmt": "xlsx"},
                         headers=admin, timeout=TIMEOUT)
        assert r.status_code == 404

    def test_bad_fmt_422(self, admin):
        r = requests.get(f"{API}/reports/export", params={"key": "students", "fmt": "docx"},
                         headers=admin, timeout=TIMEOUT)
        assert r.status_code == 422

    def test_bad_date_422(self, admin):
        r = requests.get(f"{API}/reports/export",
                         params={"key": "payments", "fmt": "xlsx", "date_from": "not-a-date"},
                         headers=admin, timeout=TIMEOUT)
        assert r.status_code == 422

    def test_no_token_401(self):
        r = requests.get(f"{API}/reports/export", params={"key": "students", "fmt": "xlsx"},
                         timeout=TIMEOUT)
        assert r.status_code == 401

    def test_teacher_403(self, teacher):
        r = requests.get(f"{API}/reports/export", params={"key": "students", "fmt": "xlsx"},
                         headers=teacher, timeout=TIMEOUT)
        assert r.status_code == 403

    def test_pending_403(self, pending_hdr):
        r = requests.get(f"{API}/reports/export", params={"key": "students", "fmt": "xlsx"},
                         headers=pending_hdr, timeout=TIMEOUT)
        assert r.status_code == 403

    def test_staff_200(self, staff):
        r = requests.get(f"{API}/reports/export", params={"key": "students", "fmt": "xlsx"},
                         headers=staff, timeout=TIMEOUT)
        assert r.status_code == 200


# ===================== Data correctness =====================
class TestReportsData:
    def test_students_xlsx_count_matches_api(self, admin):
        meta = requests.get(f"{API}/meta", headers=admin, timeout=TIMEOUT).json()
        cls = "Class 10"
        if cls not in meta.get("classes", []):
            cls = meta["classes"][0]
        all_in_class = requests.get(f"{API}/students", params={"class_name": cls},
                                    headers=admin, timeout=TIMEOUT).json().get("students", [])
        r = requests.get(f"{API}/reports/export",
                         params={"key": "students", "fmt": "xlsx", "class_name": cls},
                         headers=admin, timeout=TIMEOUT)
        assert r.status_code == 200
        sh = load_workbook(io.BytesIO(r.content)).active
        data_rows = sh.max_row - 5
        assert data_rows == len(all_in_class), (
            f"xlsx has {data_rows}; /students returned {len(all_in_class)}")

    def test_class_filter_limits_rows(self, admin):
        # All-classes export has >= per-class export
        all_r = requests.get(f"{API}/reports/export", params={"key": "students", "fmt": "xlsx"},
                             headers=admin, timeout=TIMEOUT)
        one_r = requests.get(f"{API}/reports/export",
                             params={"key": "students", "fmt": "xlsx", "class_name": "Class 10"},
                             headers=admin, timeout=TIMEOUT)
        a = load_workbook(io.BytesIO(all_r.content)).active.max_row
        b = load_workbook(io.BytesIO(one_r.content)).active.max_row
        assert a >= b

    def test_payments_sum_matches_date_range(self, admin):
        # Use a wide range; sum from xlsx equals sum from /payments list
        r_list = requests.get(f"{API}/payments",
                              params={"date_from": "2020-01-01", "date_to": "2099-12-31"},
                              headers=admin, timeout=TIMEOUT)
        assert r_list.status_code == 200
        payments = r_list.json().get("payments", [])
        api_sum = sum(p["amount"] for p in payments)
        r = requests.get(f"{API}/reports/export",
                         params={"key": "payments", "fmt": "xlsx",
                                 "date_from": "2020-01-01", "date_to": "2099-12-31"},
                         headers=admin, timeout=TIMEOUT)
        assert r.status_code == 200
        sh = load_workbook(io.BytesIO(r.content)).active
        header = [c.value for c in sh[5]]
        amt_col = header.index("Amount") + 1  # 1-indexed
        total = 0
        for row in sh.iter_rows(min_row=6, values_only=True):
            v = row[amt_col - 1]
            if v is not None:
                total += v
        # xlsx is scoped to students returned by _students (no filter = all); should match
        assert total == api_sum, f"xlsx total={total}, api total={api_sum}"

    def test_payments_date_range_bounds(self, admin):
        df, dt = "2024-01-01", "2024-12-31"
        r = requests.get(f"{API}/reports/export",
                         params={"key": "payments", "fmt": "xlsx",
                                 "date_from": df, "date_to": dt},
                         headers=admin, timeout=TIMEOUT)
        assert r.status_code == 200
        sh = load_workbook(io.BytesIO(r.content)).active
        header = [c.value for c in sh[5]]
        date_col = header.index("Date") + 1
        for row in sh.iter_rows(min_row=6, values_only=True):
            d = row[date_col - 1]
            if d:
                s = str(d)[:10]
                assert df <= s <= dt, f"date {s} out of range"


# ===================== Formula-injection + Marathi text =====================
class TestReportsSafety:
    _created_id = None

    def test_formula_injection_stored_as_text(self, admin):
        # Create a TEST_ expense with a leading = in description; it must be stored as text in xlsx
        payload = {"date": "2026-01-01", "description": "=1+1",
                   "category": "Stationery", "amount": 1, "mode": "Cash"}
        r = requests.post(f"{API}/registers/expenses", json=payload, headers=admin, timeout=TIMEOUT)
        assert r.status_code == 200, r.text
        TestReportsSafety._created_id = r.json()["id"]
        try:
            resp = requests.get(f"{API}/reports/export",
                                params={"key": "register:expenses", "fmt": "xlsx"},
                                headers=admin, timeout=TIMEOUT)
            assert resp.status_code == 200
            sh = load_workbook(io.BytesIO(resp.content)).active
            # find a cell containing 1+1 and verify data_type is 's' (string), not formula ('f').
            # make_xlsx prepends an apostrophe so the stored value is "'=1+1".
            hit = False
            for row in sh.iter_rows(min_row=6):
                for cell in row:
                    if isinstance(cell.value, str) and "1+1" in cell.value:
                        assert cell.data_type == "s", f"data_type={cell.data_type}"
                        assert cell.value.startswith("'"), f"value={cell.value!r} missing escape"
                        hit = True
                        break
                if hit:
                    break
            assert hit, "Did not find 1+1 cell in xlsx"
        finally:
            # cleanup via soft-delete endpoint
            requests.delete(f"{API}/registers/expenses/{TestReportsSafety._created_id}",
                            headers=admin, timeout=TIMEOUT)

    def test_pdf_handles_unicode_rows(self, admin):
        # just build enquiries PDF: Marathi may already be in data; ensure no crash
        r = requests.get(f"{API}/reports/export", params={"key": "enquiries", "fmt": "pdf"},
                         headers=admin, timeout=TIMEOUT)
        assert r.status_code == 200
        assert r.content.startswith(b"%PDF")


# ===================== Letterhead per certificate type =====================
PNG_1x1 = (b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
           b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\rIDATx\x9cc\xf8\xcf"
           b"\xc0\xf0\x1f\x00\x05\x00\x01\x01\x00^\x1a\xae\x0b\x00\x00\x00\x00IEND\xaeB`\x82")


class TestLetterheads:
    def test_settings_returns_letterheads_dict(self, admin):
        r = requests.get(f"{API}/settings", headers=admin, timeout=TIMEOUT)
        assert r.status_code == 200
        data = r.json()
        assert "letterheads" in data
        for k in ("leaving", "bonafide", "noc", "other"):
            assert k in data["letterheads"]
        # legacy mirror
        assert data["letterhead_file_id"] == data["letterheads"]["other"]

    def test_upload_bonafide_and_other_then_remove(self, admin):
        for kind in ("bonafide", "other"):
            r = requests.post(f"{API}/settings/letterhead",
                              params={"kind": kind},
                              files={"file": (f"lh_{kind}.png", PNG_1x1, "image/png")},
                              headers=admin, timeout=TIMEOUT)
            assert r.status_code == 200, f"{kind}: {r.text}"
            data = r.json()
            assert data["letterheads"][kind], f"{kind} not set"
            if kind == "other":
                assert data["letterhead_file_id"] == data["letterheads"]["other"]
        # remove both
        for kind in ("bonafide", "other"):
            r = requests.delete(f"{API}/settings/letterhead", params={"kind": kind},
                                headers=admin, timeout=TIMEOUT)
            assert r.status_code == 200
            assert r.json()["letterheads"][kind] == ""

    def test_invalid_kind_422(self, admin):
        r = requests.post(f"{API}/settings/letterhead",
                          params={"kind": "bogus"},
                          files={"file": ("x.png", PNG_1x1, "image/png")},
                          headers=admin, timeout=TIMEOUT)
        assert r.status_code == 422

    def test_non_image_415(self, admin):
        r = requests.post(f"{API}/settings/letterhead",
                          params={"kind": "other"},
                          files={"file": ("x.txt", b"hello", "text/plain")},
                          headers=admin, timeout=TIMEOUT)
        assert r.status_code == 415

    def test_staff_cannot_upload_403(self, staff):
        r = requests.post(f"{API}/settings/letterhead",
                          params={"kind": "other"},
                          files={"file": ("x.png", PNG_1x1, "image/png")},
                          headers=staff, timeout=TIMEOUT)
        assert r.status_code == 403

    def test_delete_invalid_kind_422(self, admin):
        r = requests.delete(f"{API}/settings/letterhead", params={"kind": "bogus"},
                            headers=admin, timeout=TIMEOUT)
        assert r.status_code == 422
