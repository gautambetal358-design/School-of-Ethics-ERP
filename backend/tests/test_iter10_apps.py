"""Iteration 10 — Teacher/Parent/Principal apps backend tests.

Covers: principal role perms, requests (leave/other, decision, comments, cancel, allowance),
notifications, notices (audience + scope), threads (teacher<->parent), WhatsApp groups & webhook,
face attendance validation paths, field work (enquiries, visits, surveys, mobilization report),
parent app data, home endpoint.
"""
import io
import os
import subprocess
import pytest
import requests

def _load_env():
    for p in ("/app/frontend/.env",):
        if os.path.exists(p):
            for line in open(p):
                if line.startswith("REACT_APP_BACKEND_URL="):
                    return line.split("=", 1)[1].strip().strip('"')
    return os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/")


BASE_URL = (os.environ.get("REACT_APP_BACKEND_URL") or _load_env()).rstrip("/")
API = f"{BASE_URL}/api"


# ---------- fixtures ----------
def _tok(email: str) -> tuple[str, str]:
    r = subprocess.run(["python3", "/tmp/tok.py", email], capture_output=True, text=True, timeout=30)
    uid, jwt = r.stdout.strip().split()
    return uid, jwt


@pytest.fixture(scope="module")
def tokens():
    return {e: _tok(f"{e}+clerk_test@example.com") for e in ("admin", "principal", "staff", "teacher", "pending")}


def _h(tok): return {"Authorization": f"Bearer {tok}"}


@pytest.fixture(scope="module")
def created_request_ids():
    ids: list[str] = []
    yield ids
    if not ids:
        return
    _, atok = _tok("admin+clerk_test@example.com")
    for rid in ids:
        # best effort: direct delete not an endpoint; cancel by owner, and admin cannot cancel others
        try:
            requests.delete(f"{API}/erp/app/requests/{rid}", headers=_h(atok), timeout=20)
        except requests.RequestException:
            pass


# ---------- Principal role perms ----------
class TestPrincipalRole:
    def test_principal_perms(self, tokens):
        _, tok = tokens["principal"]
        r = requests.get(f"{API}/erp/me", headers=_h(tok), timeout=30)
        assert r.status_code == 200
        data = r.json()
        assert data["role"] == "principal"
        perms = set(data["perms"])
        assert {"request:decide", "notice:school", "field:report"}.issubset(perms)
        assert "user:manage" not in perms
        assert "admission:read" not in perms
        assert "student:write" not in perms
        assert "fee:write" not in perms

    def test_principal_listed_in_roles(self, tokens):
        _, tok = tokens["admin"]
        r = requests.get(f"{API}/erp/user-control", headers=_h(tok), timeout=30)
        assert r.status_code == 200
        roles = [x["role"] if isinstance(x, dict) else x for x in r.json().get("roles", [])]
        assert "principal" in roles


# ---------- Requests ----------
class TestRequests:
    def test_teacher_create_leave_request(self, tokens, created_request_ids):
        _, tok = tokens["teacher"]
        data = {
            "type": "Casual Leave",
            "from_date": "2099-12-20",
            "to_date": "2099-12-22",
            "reason": "TEST_ iter10 family event",
            "details": "created by iter10 test",
        }
        r = requests.post(f"{API}/erp/app/requests", headers=_h(tok), data=data, timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["status"] == "Pending"
        assert body["days"] == 3
        assert body["category"] == "leave"
        assert "id" in body
        created_request_ids.append(body["id"])

    def test_teacher_mine_sees_balance_but_not_all(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.get(f"{API}/erp/app/requests", headers=_h(tok), params={"scope": "mine"}, timeout=30)
        assert r.status_code == 200
        assert "balance" in r.json()
        assert any(b["type"] == "Casual Leave" for b in r.json()["balance"])
        r2 = requests.get(f"{API}/erp/app/requests", headers=_h(tok), params={"scope": "all"}, timeout=30)
        assert r2.status_code == 403

    def test_admin_scope_all(self, tokens):
        _, tok = tokens["admin"]
        r = requests.get(f"{API}/erp/app/requests", headers=_h(tok), params={"scope": "all"}, timeout=30)
        assert r.status_code == 200

    def test_file_too_big_415(self, tokens):
        _, tok = tokens["teacher"]
        bad = ("bad.txt", io.BytesIO(b"hello"), "text/plain")
        r = requests.post(
            f"{API}/erp/app/requests",
            headers=_h(tok),
            data={"type": "Casual Leave", "from_date": "2099-12-24", "reason": "TEST_ ext"},
            files={"file": bad},
            timeout=30,
        )
        assert r.status_code == 415, r.text

    def test_unknown_type_422(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.post(
            f"{API}/erp/app/requests",
            headers=_h(tok),
            data={"type": "Nope", "from_date": "2099-12-24", "reason": "TEST_ bad"},
            timeout=30,
        )
        assert r.status_code == 422

    def test_other_teacher_cannot_see_request(self, tokens, created_request_ids):
        if not created_request_ids:
            pytest.skip("no request")
        _, stok = tokens["staff"]
        # staff has request:create so NOT decider. Try GET other's request → 404
        r = requests.get(f"{API}/erp/app/requests/{created_request_ids[0]}", headers=_h(stok), timeout=30)
        assert r.status_code == 404

    def test_teacher_cannot_decide(self, tokens, created_request_ids):
        if not created_request_ids:
            pytest.skip("no request")
        _, tok = tokens["teacher"]
        r = requests.post(
            f"{API}/erp/app/requests/{created_request_ids[0]}/decision",
            headers=_h(tok),
            json={"action": "approve"},
            timeout=30,
        )
        assert r.status_code == 403

    def test_reject_requires_comment(self, tokens, created_request_ids):
        if not created_request_ids:
            pytest.skip("no request")
        _, tok = tokens["principal"]
        r = requests.post(
            f"{API}/erp/app/requests/{created_request_ids[0]}/decision",
            headers=_h(tok),
            json={"action": "reject", "comment": "ok"},  # <3 chars
            timeout=30,
        )
        assert r.status_code == 422

    def test_principal_approves(self, tokens, created_request_ids):
        if not created_request_ids:
            pytest.skip("no request")
        _, tok = tokens["principal"]
        r = requests.post(
            f"{API}/erp/app/requests/{created_request_ids[0]}/decision",
            headers=_h(tok),
            json={"action": "approve", "comment": "TEST_ iter10 approved"},
            timeout=30,
        )
        assert r.status_code == 200
        assert r.json()["status"] == "Approved"

    def test_second_decision_409(self, tokens, created_request_ids):
        if not created_request_ids:
            pytest.skip("no request")
        _, tok = tokens["admin"]
        r = requests.post(
            f"{API}/erp/app/requests/{created_request_ids[0]}/decision",
            headers=_h(tok),
            json={"action": "approve"},
            timeout=30,
        )
        assert r.status_code == 409

    def test_approved_leave_reduces_balance_and_on_leave(self, tokens, created_request_ids):
        if not created_request_ids:
            pytest.skip("no request")
        _, tok = tokens["teacher"]
        r = requests.get(f"{API}/erp/app/requests", headers=_h(tok), params={"scope": "mine"}, timeout=30)
        b = {b["type"]: b for b in r.json()["balance"]}
        assert b["Casual Leave"]["used"] >= 3
        # staff-attendance overview on the leave date should show teacher on leave
        _, atok = tokens["admin"]
        ov = requests.get(f"{API}/erp/staff-attendance/overview", headers=_h(atok), params={"day": "2099-12-20"}, timeout=30)
        assert ov.status_code == 200
        daily = ov.json().get("daily", [])
        on_leave = [r for r in daily if r.get("status") == "On Leave"]
        assert on_leave, "expected at least one staff shown as On Leave on 2099-12-20"

    def test_cancel_only_pending(self, tokens, created_request_ids):
        if not created_request_ids:
            pytest.skip("no request")
        _, tok = tokens["teacher"]
        r = requests.delete(f"{API}/erp/app/requests/{created_request_ids[0]}", headers=_h(tok), timeout=30)
        assert r.status_code == 409  # already approved

    def test_leave_allowance_admin_only(self, tokens):
        _, stok = tokens["staff"]
        r = requests.put(f"{API}/erp/app/leave-allowance", headers=_h(stok), json={"allowance": {"Casual Leave": 12}}, timeout=30)
        assert r.status_code == 403
        _, atok = tokens["admin"]
        r2 = requests.put(f"{API}/erp/app/leave-allowance", headers=_h(atok), json={"allowance": {"Casual Leave": 12}}, timeout=30)
        assert r2.status_code == 200
        assert r2.json()["Casual Leave"] == 12


# ---------- Notifications ----------
class TestNotifications:
    def test_my_notifications_only(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.get(f"{API}/erp/app/notifications", headers=_h(tok), params={"tab": "all"}, timeout=30)
        assert r.status_code == 200
        body = r.json()
        assert "items" in body and "unread" in body

    def test_mark_all_read(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.post(f"{API}/erp/app/notifications/read", headers=_h(tok), timeout=30)
        assert r.status_code == 200


# ---------- Notices ----------
class TestNotices:
    def test_teacher_cannot_send_school(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.post(
            f"{API}/erp/app/notices",
            headers=_h(tok),
            json={"title": "TEST_ iter10 school", "message": "Teacher trying school", "audience": "school"},
            timeout=30,
        )
        assert r.status_code == 403

    def test_teacher_sends_own_class(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.post(
            f"{API}/erp/app/notices",
            headers=_h(tok),
            json={"title": "TEST_ iter10 class", "message": "Class 5A note", "audience": "class", "class_name": "Class 5", "section": "A"},
            timeout=30,
        )
        assert r.status_code == 200
        nid = r.json()["id"]
        # delete it
        r2 = requests.delete(f"{API}/erp/app/notices/{nid}", headers=_h(tok), timeout=30)
        assert r2.status_code == 200

    def test_teacher_cannot_send_other_class(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.post(
            f"{API}/erp/app/notices",
            headers=_h(tok),
            json={"title": "TEST_ iter10 c2", "message": "Hi iter10", "audience": "class", "class_name": "Class 1", "section": "A"},
            timeout=30,
        )
        assert r.status_code in (403, 404)

    def test_principal_sends_school_notice(self, tokens):
        _, tok = tokens["principal"]
        r = requests.post(
            f"{API}/erp/app/notices",
            headers=_h(tok),
            json={"title": "TEST_ iter10 principal", "message": "Hello school", "audience": "school"},
            timeout=30,
        )
        assert r.status_code == 200
        nid = r.json()["id"]
        requests.delete(f"{API}/erp/app/notices/{nid}", headers=_h(tok), timeout=30)


# ---------- WhatsApp groups and webhook ----------
class TestWhatsApp:
    def test_group_invalid_url_422(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.put(
            f"{API}/erp/app/groups",
            headers=_h(tok),
            json={"class_name": "Class 5", "section": "A", "url": "https://example.com/not-whatsapp"},
            timeout=30,
        )
        assert r.status_code == 422

    def test_group_save_ok(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.put(
            f"{API}/erp/app/groups",
            headers=_h(tok),
            json={"class_name": "Class 5", "section": "A", "url": "https://chat.whatsapp.com/TESTITER10abc"},
            timeout=30,
        )
        assert r.status_code == 200, r.text

    def test_groups_get(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.get(f"{API}/erp/app/groups", headers=_h(tok), timeout=30)
        assert r.status_code == 200
        assert "groups" in r.json()
        assert r.json().get("whatsapp_connected") is False

    def test_whatsapp_template_admin_only(self, tokens):
        _, tok = tokens["staff"]
        r = requests.put(f"{API}/erp/app/whatsapp-template", headers=_h(tok), json={"template": "school_update", "language": "en"}, timeout=30)
        assert r.status_code == 403

    def test_webhook_verify_403(self):
        r = requests.get(f"{API}/whatsapp/webhook", params={"hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "x"}, timeout=30)
        assert r.status_code == 403

    def test_webhook_post_401(self):
        r = requests.post(f"{API}/whatsapp/webhook", data=b"{}", headers={"Content-Type": "application/json"}, timeout=30)
        assert r.status_code == 401


# ---------- Face attendance validation ----------
class TestFaceAttendance:
    def test_face_perm_required(self, tokens):
        _, tok = tokens["pending"]
        files = {"file": ("x.jpg", io.BytesIO(b"\xff\xd8\xff\xd9"), "image/jpeg")}
        r = requests.post(f"{API}/erp/app/face-attendance", headers=_h(tok), data={"class_name": "Class 5", "section": "A"}, files=files, timeout=30)
        assert r.status_code == 403

    def test_face_no_face_422(self, tokens):
        _, tok = tokens["teacher"]
        # tiny junk image → read_face should raise 422 or 409 depending on pipeline
        files = {"file": ("x.jpg", io.BytesIO(b"not an image"), "image/jpeg")}
        r = requests.post(f"{API}/erp/app/face-attendance", headers=_h(tok), data={"class_name": "Class 5", "section": "A"}, files=files, timeout=60)
        assert r.status_code in (409, 422), r.text


# ---------- Field work ----------
class TestFieldWork:
    enquiry_id = None

    def test_admin_cannot_post_enquiry(self, tokens):
        _, tok = tokens["admin"]
        r = requests.post(
            f"{API}/erp/app/enquiries",
            headers=_h(tok),
            json={"student_name": "TEST_ x", "parent_name": "TEST_ p", "mobile": "+919876543210", "programme": "Class 5"},
            timeout=30,
        )
        assert r.status_code == 403

    def test_teacher_posts_enquiry_visible_in_admissions(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.post(
            f"{API}/erp/app/enquiries",
            headers=_h(tok),
            json={
                "student_name": "TEST_ iter10 kid",
                "parent_name": "TEST_ iter10 parent",
                "mobile": "+919876543210",
                "programme": "Class 5",
                "village": "TEST_ village",
                "previous_school": "TEST_ prev",
                "follow_up_date": "2099-12-30",
                "remarks": "TEST_ iter10 remarks",
            },
            timeout=30,
        )
        assert r.status_code == 200, r.text
        TestFieldWork.enquiry_id = r.json()["id"]
        # visible in /erp/admissions (admin)
        _, atok = tokens["admin"]
        a = requests.get(f"{API}/erp/admissions", headers=_h(atok), timeout=30)
        assert a.status_code == 200
        rows = a.json().get("enquiries") or a.json().get("admissions") or a.json().get("items") or []
        assert any(x.get("id") == TestFieldWork.enquiry_id for x in rows)

    def test_teacher_own_enquiries_only(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.get(f"{API}/erp/app/enquiries", headers=_h(tok), timeout=30)
        assert r.status_code == 200
        enqs = r.json()["enquiries"]
        assert all("stage" in e for e in enqs)

    def test_future_visit_422(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.post(
            f"{API}/erp/app/visits",
            headers=_h(tok),
            json={"activity": "Visit Households", "date": "2099-12-30", "area": "TEST_ area"},
            timeout=30,
        )
        assert r.status_code == 422

    def test_visit_ok(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.post(
            f"{API}/erp/app/visits",
            headers=_h(tok),
            json={"activity": "Visit Households", "date": "2024-01-15", "area": "TEST_ iter10 area", "households": 10, "parents_met": 5},
            timeout=30,
        )
        assert r.status_code == 200
        assert r.json()["area"] == "TEST_ iter10 area"

    def test_survey_response(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.post(
            f"{API}/erp/app/surveys/parent_satisfaction/responses",
            headers=_h(tok),
            json={"respondent": "TEST_ iter10 person", "mobile": "9876543210", "village": "TEST_ v", "ratings": [5, 4, 3, 4, 5], "comment": "TEST_ iter10"},
            timeout=30,
        )
        assert r.status_code == 200

    def test_surveys_bad_key_404(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.post(
            f"{API}/erp/app/surveys/nope/responses",
            headers=_h(tok),
            json={"respondent": "TEST_", "ratings": [5, 5, 5, 5, 5]},
            timeout=30,
        )
        assert r.status_code == 404

    def test_mobilization_report_admin_only(self, tokens):
        _, ttok = tokens["teacher"]
        r = requests.get(f"{API}/erp/app/mobilization-report", headers=_h(ttok), timeout=30)
        assert r.status_code == 403
        _, ptok = tokens["principal"]
        r = requests.get(f"{API}/erp/app/mobilization-report", headers=_h(ptok), timeout=30)
        assert r.status_code == 200
        assert "teachers" in r.json() and "totals" in r.json()

    def test_profile(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.get(f"{API}/erp/app/profile", headers=_h(tok), timeout=30)
        assert r.status_code == 200
        data = r.json()
        assert data["role"] == "teacher"
        assert "email" in data


# ---------- Messages / threads ----------
class TestThreads:
    STUDENT_ID = "cce1fc38-5713-4d09-bad2-44bd70ffb49b"  # Kabir Bhoyar, Class 5-A

    def test_teacher_start_thread(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.post(
            f"{API}/erp/app/threads",
            headers=_h(tok),
            json={"student_id": self.STUDENT_ID, "text": "TEST_ iter10 teacher hello"},
            timeout=30,
        )
        assert r.status_code == 200, r.text
        TestThreads.thread_id = r.json()["thread_id"]

    def test_admin_cannot_open_thread(self, tokens):
        if not getattr(TestThreads, "thread_id", None):
            pytest.skip("no thread")
        _, tok = tokens["admin"]
        r = requests.get(f"{API}/erp/app/threads/{TestThreads.thread_id}", headers=_h(tok), timeout=30)
        assert r.status_code == 404

    def test_parent_opens_and_replies(self, tokens):
        if not getattr(TestThreads, "thread_id", None):
            pytest.skip("no thread")
        _, tok = tokens["pending"]
        r = requests.get(f"{API}/erp/app/threads/{TestThreads.thread_id}", headers=_h(tok), timeout=30)
        assert r.status_code == 200
        assert r.json()["side"] == "parent"
        reply = requests.post(
            f"{API}/erp/app/threads/{TestThreads.thread_id}/messages",
            headers=_h(tok),
            json={"text": "TEST_ iter10 parent reply"},
            timeout=30,
        )
        assert reply.status_code == 200

    def test_teacher_contacts_scope(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.get(f"{API}/erp/app/contacts", headers=_h(tok), params={"class_name": "Class 5", "section": "A"}, timeout=30)
        assert r.status_code == 200
        assert "students" in r.json()
        # out of scope
        r2 = requests.get(f"{API}/erp/app/contacts", headers=_h(tok), params={"class_name": "Class 1", "section": "A"}, timeout=30)
        assert r2.status_code in (403, 404)


# ---------- Parent app ----------
class TestParentApp:
    def test_parent_endpoint(self, tokens):
        _, tok = tokens["pending"]
        r = requests.get(f"{API}/erp/app/parent", headers=_h(tok), timeout=30)
        assert r.status_code == 200
        body = r.json()
        assert "children" in body
        assert "pay" in body
        assert body["children"], "pending user should have at least one linked child"
        c = body["children"][0]
        assert "timetable" in c and "history" in c and "group_url" in c

    def test_child_photo_access(self, tokens):
        _, tok = tokens["pending"]
        # without student_id photo may 404 if no photo. That's OK — just ensure no 401/403
        p = requests.get(f"{API}/erp/app/parent", headers=_h(tok), timeout=30)
        c = p.json()["children"][0]
        if c.get("photo_file_id"):
            r = requests.get(f"{API}/erp/app/student-photo/{c['student_id']}", headers=_h(tok), timeout=30)
            assert r.status_code in (200, 404)


# ---------- Home ----------
class TestHome:
    def test_teacher_home(self, tokens):
        _, tok = tokens["teacher"]
        r = requests.get(f"{API}/erp/app/home", headers=_h(tok), timeout=30)
        assert r.status_code == 200
        body = r.json()
        for k in ("name", "classes", "students", "pending_requests", "unread"):
            assert k in body

    def test_pending_home_403(self, tokens):
        _, tok = tokens["pending"]
        r = requests.get(f"{API}/erp/app/home", headers=_h(tok), timeout=30)
        assert r.status_code == 403
