"""Iteration 14 — School van tracking: authorization, van CRUD, driver trip flow (morning/afternoon),
QR boarding, notifications + WhatsApp log, live view, ETA from campus coordinates, parent view, auto-close.

Keeps the preview's seed TEST Van 1 + its driver user untouched (only clears any open trip on the van at setup
and restores campus settings on teardown). Any extra vans created by this test file are soft-deleted at the end.
"""
import os
import subprocess
import time
import uuid
from datetime import datetime, timedelta, timezone

import pymongo
import pytest
import requests


def _url():
    for line in open("/app/frontend/.env"):
        if line.startswith("REACT_APP_BACKEND_URL="):
            return line.split("=", 1)[1].strip().strip('"').rstrip("/")
    raise RuntimeError("REACT_APP_BACKEND_URL not set")


def _mongo_env():
    env = {}
    for line in open("/app/backend/.env"):
        if "=" in line and not line.startswith("#"):
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip('"')
    return env


BASE = _url()
API = f"{BASE}/api/erp"
T = f"{API}/transport"
MONGO = _mongo_env()
DB = pymongo.MongoClient(MONGO["MONGO_URL"])[MONGO["DB_NAME"]]


def _tok(email):
    r = subprocess.run(["python3", "/tmp/tok.py", email], capture_output=True, text=True, timeout=30)
    if r.returncode != 0 or not r.stdout.strip():
        pytest.skip(f"tok.py failed for {email}: {r.stderr}")
    return r.stdout.strip().split()[1]


def H(tok):
    return {"Authorization": f"Bearer {tok}"}


# -------- Module fixtures --------
@pytest.fixture(scope="module")
def tokens():
    return {r: _tok(f"{r}+clerk_test@example.com") for r in ("admin", "principal", "staff", "teacher", "pending")}


@pytest.fixture(scope="module")
def driver_token():
    # The TEST Driver Ramesh (mobile 9000000005) user email in preview
    driver_user = DB.users.find_one({"role": "driver", "phone": "9000000005"})
    if not driver_user:
        pytest.skip("TEST Driver user not found in preview")
    return _tok(driver_user["email"])


@pytest.fixture(scope="module")
def van():
    v = DB.vans.find_one({"is_deleted": False, "name": "TEST Van 1"})
    if not v:
        pytest.skip("TEST Van 1 not seeded in preview")
    return v


def _close_open_trips(van_id):
    DB.van_trips.update_many(
        {"van_id": van_id, "active": True},
        {"$set": {"status": "ended", "active": False, "ended_at": datetime.now(timezone.utc).isoformat()}},
    )


@pytest.fixture(scope="module", autouse=True)
def restore_campus():
    """Save original campus settings and restore at module teardown."""
    doc = DB.meta.find_one({"name": "erp_settings"}, {"_id": 0, "campus": 1}) or {}
    original = doc.get("campus")
    yield
    if original is None:
        DB.meta.update_one({"name": "erp_settings"}, {"$unset": {"campus": ""}})
    else:
        DB.meta.update_one({"name": "erp_settings"}, {"$set": {"campus": original}})


# ============================================================
# 1. AUTHORIZATION
# ============================================================
class TestAuthorizationDriverRoleLocked:
    """Driver has only transport:drive; must be 403 on every other ERP route."""

    def test_driver_blocked_on_erp_data(self, driver_token):
        for path in ("/students", "/fees/overview", "/staff", "/user-control", "/payroll/overview",
                     "/transport/vans", "/transport/live", "/transport/drivers"):
            r = requests.get(f"{API}{path}", headers=H(driver_token), timeout=15)
            assert r.status_code == 403, f"driver should get 403 on {path} (got {r.status_code})"

    def test_driver_blocked_on_trips_history_get(self, driver_token):
        r = requests.get(f"{T}/trips", headers=H(driver_token), timeout=15)
        assert r.status_code == 403


class TestAuthorizationStaffOnDriverEndpoints:
    def test_admin_teacher_staff_principal_blocked_on_driver_home(self, tokens):
        for role in ("admin", "teacher", "staff", "principal"):
            r = requests.get(f"{T}/driver", headers=H(tokens[role]), timeout=15)
            assert r.status_code == 403, f"{role} should be 403 on /driver (got {r.status_code})"

    def test_admin_cannot_open_trip(self, tokens):
        r = requests.post(f"{T}/trips", json={"kind": "pickup"}, headers=H(tokens["admin"]), timeout=15)
        assert r.status_code == 403


class TestAuthorizationVanManageAdminOnly:
    def test_non_admin_blocked_on_van_crud(self, tokens, van):
        for role in ("teacher", "staff", "principal"):
            r = requests.post(f"{T}/vans", json={"name": "TEST_X", "stops": [], "riders": []},
                              headers=H(tokens[role]), timeout=15)
            assert r.status_code == 403, f"{role} POST /vans"
            r = requests.get(f"{T}/drivers", headers=H(tokens[role]), timeout=15)
            assert r.status_code == 403, f"{role} GET /drivers"
            r = requests.delete(f"{T}/vans/{van['id']}", headers=H(tokens[role]), timeout=15)
            assert r.status_code == 403, f"{role} DELETE /vans"


class TestAuthorizationParent:
    def test_parent_blocked_on_live_vans_trips(self, tokens):
        for path in ("/live", "/vans", "/trips"):
            r = requests.get(f"{T}{path}", headers=H(tokens["pending"]), timeout=15)
            assert r.status_code == 403, f"parent should be 403 on {path}"

    def test_parent_my_returns_only_own_child(self, tokens):
        r = requests.get(f"{API}/transport/my", headers=H(tokens["pending"]), timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        names = [c["name"] for c in data["children"]]
        # pending+clerk_test is the parent of Kabir Bhoyar
        assert "Kabir Bhoyar" in names
        # Must NOT leak the other rider (Shruti Ingole / any other rider on the same van)
        assert "Shruti Ingole" not in names
        for c in data["children"]:
            assert "van" in c and "name" in c["van"]


class TestAuthorizationUnauthenticated:
    def test_no_token_401(self):
        for path in ("/driver", "/live", "/vans"):
            r = requests.get(f"{T}{path}", timeout=15)
            assert r.status_code == 401, path


# ============================================================
# 2. DRIVER-SPECIFIC CHECKS
# ============================================================
class TestDriverOtherVanIsolation:
    """A driver cannot act on a trip for another driver's van (404)."""

    def test_driver_sees_404_on_unknown_trip(self, driver_token):
        r = requests.post(f"{T}/trips/{uuid.uuid4()}/board", json={"student_id": "x"},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 404


# ============================================================
# 3. VAN MANAGEMENT (admin only)
# ============================================================
class TestVanManagement:

    @pytest.fixture(scope="class")
    def admin_tok(self):
        return _tok("admin+clerk_test@example.com")

    @pytest.fixture(scope="class")
    def created(self):
        return []

    def _any_student_not_on_a_van(self):
        on_van = set()
        for v in DB.vans.find({"is_deleted": False}, {"riders": 1}):
            on_van |= {r["student_id"] for r in v.get("riders", [])}
        s = DB.students.find_one({"id": {"$nin": list(on_van)}, "is_deleted": {"$ne": True}}, {"_id": 0, "id": 1, "name": 1})
        return s

    def test_drivers_list_admin(self, admin_tok):
        r = requests.get(f"{T}/drivers", headers=H(admin_tok), timeout=15)
        assert r.status_code == 200
        names = [d["name"] for d in r.json()["drivers"]]
        assert any("Ramesh" in n for n in names)

    def test_duplicate_driver_409(self, admin_tok, van, created):
        s = self._any_student_not_on_a_van()
        if not s:
            pytest.skip("No free student")
        body = {"name": f"TEST_Van_{uuid.uuid4().hex[:6]}", "driver_user_id": van["driver_user_id"],
                "stops": [{"id": "", "name": "TEST Stop"}],
                "riders": [{"student_id": s["id"], "stop_id": ""}]}
        r = requests.post(f"{T}/vans", json=body, headers=H(admin_tok), timeout=15)
        assert r.status_code == 409, r.text
        assert "drives" in r.text.lower()

    def test_rider_on_another_van_409(self, admin_tok, van, created):
        rider_sid = van["riders"][0]["student_id"]
        body = {"name": f"TEST_Van_{uuid.uuid4().hex[:6]}",
                "stops": [{"id": "", "name": "TEST Stop"}],
                "riders": [{"student_id": rider_sid, "stop_id": ""}]}
        r = requests.post(f"{T}/vans", json=body, headers=H(admin_tok), timeout=15)
        assert r.status_code == 409, r.text
        assert van["name"] in r.json().get("detail", "")

    def test_non_driver_user_422(self, admin_tok, created):
        # Use the admin's own user_id as "driver_user_id" → not a driver role → 422
        me = DB.users.find_one({"email": "admin+clerk_test@example.com"}, {"_id": 0, "user_id": 1})
        body = {"name": f"TEST_Van_{uuid.uuid4().hex[:6]}", "driver_user_id": me["user_id"],
                "stops": [], "riders": []}
        r = requests.post(f"{T}/vans", json=body, headers=H(admin_tok), timeout=15)
        assert r.status_code == 422, r.text

    def test_create_edit_preserves_stops_and_riders(self, admin_tok, created):
        s = self._any_student_not_on_a_van()
        if not s:
            pytest.skip("No free student")
        body = {"name": f"TEST_Van_{uuid.uuid4().hex[:6]}", "vehicle_no": "MH-TEST-01",
                "stops": [{"id": "new-a", "name": "TEST Stop A"}, {"id": "new-b", "name": "TEST Stop B"}],
                "riders": [{"student_id": s["id"], "stop_id": "new-a"}]}
        r = requests.post(f"{T}/vans", json=body, headers=H(admin_tok), timeout=15)
        assert r.status_code == 200, r.text
        van_id = r.json()["id"]
        created.append(van_id)
        # Verify saved: rider must point to the new stop id (not 'new-a')
        saved = DB.vans.find_one({"id": van_id}, {"_id": 0})
        assert len(saved["stops"]) == 2
        stop_a_real_id = next(st["id"] for st in saved["stops"] if st["name"] == "TEST Stop A")
        assert stop_a_real_id != "new-a"
        assert saved["riders"][0]["stop_id"] == stop_a_real_id

        # Edit: rename one stop, keep ids → rider still linked correctly
        edit_body = {"name": body["name"], "vehicle_no": "MH-TEST-02",
                     "stops": [{"id": stop_a_real_id, "name": "TEST Stop A Renamed"},
                               {"id": saved["stops"][1]["id"], "name": "TEST Stop B"}],
                     "riders": [{"student_id": s["id"], "stop_id": stop_a_real_id}]}
        r = requests.put(f"{T}/vans/{van_id}", json=edit_body, headers=H(admin_tok), timeout=15)
        assert r.status_code == 200
        saved2 = DB.vans.find_one({"id": van_id}, {"_id": 0})
        assert saved2["vehicle_no"] == "MH-TEST-02"
        assert saved2["riders"][0]["stop_id"] == stop_a_real_id
        assert any(st["name"] == "TEST Stop A Renamed" for st in saved2["stops"])

    def test_delete_refused_while_trip_open_MOVED(self, admin_tok, driver_token, van):
        pass  # moved to TestVanTripFlows

    @classmethod
    def teardown_class(cls):
        # The class-scope `created` fixture is not accessible here; soft-delete any TEST_Van_ we made
        tok = _tok("admin+clerk_test@example.com")
        for v in DB.vans.find({"is_deleted": False, "name": {"$regex": "^TEST_Van_"}}, {"id": 1}):
            try:
                requests.delete(f"{T}/vans/{v['id']}", headers=H(tok), timeout=10)
            except Exception:
                pass


# ============================================================
# 4+5+6+7+8+9. DRIVER + QR + LIVE + PARENT + AUTO-CLOSE
# All of these touch TEST Van 1's open trip so they must run serially on one xdist worker.
# pytest.ini uses --dist loadscope → one class == one worker, so we merge them.
# ============================================================
class TestVanTripFlows:

    @pytest.fixture(autouse=True)
    def _close_trips(self, van):
        _close_open_trips(van["id"])
        yield
        _close_open_trips(van["id"])

    def test_driver_home(self, driver_token, van):
        r = requests.get(f"{T}/driver", headers=H(driver_token), timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["van"]["id"] == van["id"]
        assert data["qr_prefix"] == "SOE-STUDENT:"

    def test_full_morning_cycle(self, driver_token, van):
        # Open trip
        r = requests.post(f"{T}/trips", json={"kind": "pickup"}, headers=H(driver_token), timeout=15)
        assert r.status_code == 200, r.text
        trip = r.json()
        trip_id = trip["id"]

        # Second POST → 409 (only one open trip per van)
        r = requests.post(f"{T}/trips", json={"kind": "pickup"}, headers=H(driver_token), timeout=15)
        assert r.status_code == 409

        rider_sid = van["riders"][0]["student_id"]

        # Location before start → 409 ("start the trip first")
        r = requests.post(f"{T}/trips/{trip_id}/location", json={"lat": 20.5, "lng": 78.8},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 409

        # Board
        r = requests.post(f"{T}/trips/{trip_id}/board", json={"student_id": rider_sid},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["already"] is False
        assert body["trip"]["boarded"] >= 1

        # Board again → already:true, no re-notify
        r = requests.post(f"{T}/trips/{trip_id}/board", json={"student_id": rider_sid},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200
        assert r.json()["already"] is True

        # Unboard before start
        r = requests.post(f"{T}/trips/{trip_id}/unboard", json={"student_id": rider_sid},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200
        assert r.json()["boarded"] == 0

        # Re-board
        r = requests.post(f"{T}/trips/{trip_id}/board", json={"student_id": rider_sid},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200

        # Start without lat/lng → 422
        r = requests.post(f"{T}/trips/{trip_id}/start", json={}, headers=H(driver_token), timeout=15)
        assert r.status_code == 422

        # Start properly
        r = requests.post(f"{T}/trips/{trip_id}/start", json={"lat": 20.56, "lng": 78.85},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200
        assert r.json()["status"] == "running"

        # Second start → 409
        r = requests.post(f"{T}/trips/{trip_id}/start", json={"lat": 20.56, "lng": 78.85},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 409

        # Location while running
        r = requests.post(f"{T}/trips/{trip_id}/location", json={"lat": 20.57, "lng": 78.86},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200
        assert r.json()["ok"] is True

        # Reached stop
        stop_id = van["stops"][0]["id"]
        r = requests.post(f"{T}/trips/{trip_id}/reached-stop",
                          json={"stop_id": stop_id, "lat": 20.57, "lng": 78.85},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200

        # End before reached-school → 409 (boarded students, no reached_school_at)
        r = requests.post(f"{T}/trips/{trip_id}/end", json={"lat": 20.58, "lng": 78.86},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 409

        # Reached school
        r = requests.post(f"{T}/trips/{trip_id}/reached-school", json={"lat": 20.59, "lng": 78.87},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200
        assert r.json()["reached_school_at"]

        # End OK
        r = requests.post(f"{T}/trips/{trip_id}/end", json={"lat": 20.59, "lng": 78.87},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200
        assert r.json()["ended"] is True

        # Location after end → 409
        r = requests.post(f"{T}/trips/{trip_id}/location", json={"lat": 20.60, "lng": 78.87},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 409

        # Notifications and whatsapp_log must have 'van' rows for this trip
        parent_user_id = DB.users.find_one({"email": "pending+clerk_test@example.com"}, {"user_id": 1})["user_id"]
        n = DB.notifications.count_documents({"user_id": parent_user_id, "kind": "van"})
        assert n > 0, "Parent should have received van notifications"
        wa = DB.whatsapp_log.count_documents({"kind": "van", "status": "not_connected"})
        assert wa > 0, "WhatsApp log should record van sends as not_connected"


# ============================================================
# 5. DRIVER FLOW - AFTERNOON DROP
# ============================================================
    # merged from class TestDriverAfternoonFlow:

    def test_afternoon_drop_cycle(self, driver_token, van):
        r = requests.post(f"{T}/trips", json={"kind": "drop"}, headers=H(driver_token), timeout=15)
        assert r.status_code == 200
        trip_id = r.json()["id"]

        # Start before any boarded → 409
        r = requests.post(f"{T}/trips/{trip_id}/start", json={"lat": 20.55, "lng": 78.85},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 409

        # Board
        rider_sid = van["riders"][0]["student_id"]
        r = requests.post(f"{T}/trips/{trip_id}/board", json={"student_id": rider_sid},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200

        # Start now ok
        r = requests.post(f"{T}/trips/{trip_id}/start", json={"lat": 20.55, "lng": 78.85},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200

        # reached-school refused on drop
        r = requests.post(f"{T}/trips/{trip_id}/reached-school", json={"lat": 20.55, "lng": 78.85},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 409

        # End while boarded not dropped → 409
        r = requests.post(f"{T}/trips/{trip_id}/end", json={"lat": 20.55, "lng": 78.85},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 409

        # Reached stop drops the boarded students of that stop
        stop_id = next(r["stop_id"] for r in van["riders"] if r["student_id"] == rider_sid)
        r = requests.post(f"{T}/trips/{trip_id}/reached-stop",
                          json={"stop_id": stop_id, "lat": 20.57, "lng": 78.84},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200
        trip = DB.van_trips.find_one({"id": trip_id})
        assert rider_sid in trip["dropped"]

        # End now ok
        r = requests.post(f"{T}/trips/{trip_id}/end", json={"lat": 20.55, "lng": 78.85},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200


# ============================================================
# 6. QR BOARDING
# ============================================================
    # merged from class TestQrBoarding:

    def test_qr_code_board_and_errors(self, driver_token, van):
        r = requests.post(f"{T}/trips", json={"kind": "pickup"}, headers=H(driver_token), timeout=15)
        assert r.status_code == 200
        trip_id = r.json()["id"]

        rider_sid = van["riders"][0]["student_id"]
        rider = DB.students.find_one({"id": rider_sid}, {"_id": 0, "admission_no": 1})

        # Unknown code → 404
        r = requests.post(f"{T}/trips/{trip_id}/board", json={"code": "SOE-STUDENT:NOT-A-STUDENT"},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 404

        # Code of a student not on this van → 409
        other = DB.students.find_one({"admission_no": {"$nin": [r["admission_no"] for r in [rider]]}, "is_deleted": {"$ne": True}}, {"_id": 0, "admission_no": 1})
        on_van = {r["student_id"] for v in DB.vans.find({"is_deleted": False}) for r in v["riders"]}
        other2 = DB.students.find_one({"id": {"$nin": list(on_van)}, "is_deleted": {"$ne": True}}, {"admission_no": 1, "_id": 0})
        if other2:
            r = requests.post(f"{T}/trips/{trip_id}/board",
                              json={"code": f"SOE-STUDENT:{other2['admission_no']}"},
                              headers=H(driver_token), timeout=15)
            assert r.status_code == 409

        # Valid QR
        r = requests.post(f"{T}/trips/{trip_id}/board",
                          json={"code": f"SOE-STUDENT:{rider['admission_no']}"},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200
        assert r.json()["already"] is False

        # Twice → already:true
        r = requests.post(f"{T}/trips/{trip_id}/board",
                          json={"code": f"SOE-STUDENT:{rider['admission_no']}"},
                          headers=H(driver_token), timeout=15)
        assert r.status_code == 200
        assert r.json()["already"] is True


# ============================================================
# 7. LIVE VIEW + ETA
# ============================================================
    # merged from class TestLiveAndETA:

    def test_live_visible_to_teacher_and_admin(self, tokens):
        for role in ("admin", "teacher", "staff", "principal"):
            r = requests.get(f"{T}/live", headers=H(tokens[role]), timeout=15)
            assert r.status_code == 200, f"{role} /live"
            assert "vans" in r.json()

    def test_eta_null_without_school_coords(self, tokens, driver_token, van):
        # Ensure campus lat/lng are null
        DB.meta.update_one({"name": "erp_settings"},
                           {"$set": {"campus.lat": None, "campus.lng": None}})
        # Open & start a morning trip
        r = requests.post(f"{T}/trips", json={"kind": "pickup"}, headers=H(driver_token), timeout=15)
        trip_id = r.json()["id"]
        requests.post(f"{T}/trips/{trip_id}/board",
                      json={"student_id": van["riders"][0]["student_id"]},
                      headers=H(driver_token), timeout=15)
        requests.post(f"{T}/trips/{trip_id}/start", json={"lat": 20.55, "lng": 78.85},
                      headers=H(driver_token), timeout=15)
        r = requests.get(f"{T}/live", headers=H(tokens["admin"]), timeout=15)
        assert r.status_code == 200
        trip = next(v["trip"] for v in r.json()["vans"] if v["id"] == van["id"])
        assert trip is not None
        assert trip["eta_min"] is None

    def test_eta_integer_with_school_coords(self, tokens, driver_token, van):
        DB.meta.update_one({"name": "erp_settings"},
                           {"$set": {"campus.lat": 20.60, "campus.lng": 78.90, "campus.radius_m": 200,
                                     "campus.restrict": False, "campus.late_after": "09:30"}}, upsert=True)
        # Fresh trip
        r = requests.post(f"{T}/trips", json={"kind": "pickup"}, headers=H(driver_token), timeout=15)
        trip_id = r.json()["id"]
        requests.post(f"{T}/trips/{trip_id}/board",
                      json={"student_id": van["riders"][0]["student_id"]},
                      headers=H(driver_token), timeout=15)
        requests.post(f"{T}/trips/{trip_id}/start", json={"lat": 20.55, "lng": 78.85},
                      headers=H(driver_token), timeout=15)
        r = requests.get(f"{T}/live", headers=H(tokens["admin"]), timeout=15)
        trip = next(v["trip"] for v in r.json()["vans"] if v["id"] == van["id"])
        assert isinstance(trip["eta_min"], int)
        assert trip["eta_min"] >= 1


# ============================================================
# 8. PARENT VIEW
# ============================================================
    # merged from class TestParentView:

    def test_parent_my_during_trip(self, tokens, driver_token, van):
        # Open+start a morning trip and board the child
        kabir = DB.students.find_one({"name": "Kabir Bhoyar"}, {"id": 1})
        r = requests.post(f"{T}/trips", json={"kind": "pickup"}, headers=H(driver_token), timeout=15)
        trip_id = r.json()["id"]
        requests.post(f"{T}/trips/{trip_id}/board", json={"student_id": kabir["id"]},
                      headers=H(driver_token), timeout=15)
        requests.post(f"{T}/trips/{trip_id}/start", json={"lat": 20.55, "lng": 78.85},
                      headers=H(driver_token), timeout=15)

        r = requests.get(f"{API}/transport/my", headers=H(tokens["pending"]), timeout=15)
        assert r.status_code == 200
        kids = r.json()["children"]
        child = next(c for c in kids if c["name"] == "Kabir Bhoyar")
        assert child["trip"] is not None
        assert child["trip"]["state"] in ("boarded", "at_school")
        assert child["trip"]["boarded_at"]


# ============================================================
# 9. AUTO-CLOSE OLD TRIP
# ============================================================
    # merged from class TestAutoCloseOldTrip:

    def test_delete_refused_while_trip_open(self, driver_token, van):
        admin_tok = _tok("admin+clerk_test@example.com")
        r = requests.post(f"{T}/trips", json={"kind": "pickup"}, headers=H(driver_token), timeout=15)
        assert r.status_code == 200, r.text
        r2 = requests.delete(f"{T}/vans/{van['id']}", headers=H(admin_tok), timeout=15)
        assert r2.status_code == 409

    def test_auto_close_yesterday(self, driver_token, van):
        yesterday = (datetime.now(timezone.utc).date() - timedelta(days=1)).isoformat()
        stale_id = str(uuid.uuid4())
        DB.van_trips.insert_one({
            "id": stale_id, "van_id": van["id"], "van_name": van["name"],
            "vehicle_no": "", "driver_user_id": van["driver_user_id"],
            "driver_name": "", "driver_mobile": "", "kind": "pickup", "date": yesterday,
            "status": "running", "active": True, "riders": van["riders"], "stops": van["stops"],
            "boarded": {}, "dropped": {}, "stops_reached": {}, "delays": [],
            "track": [], "last": None, "started_at": None, "reached_school_at": None,
            "ended_at": None, "created_at": datetime.now(timezone.utc).isoformat(),
            "env": "preview",
        })
        # Driver opens the app → _close_old() should end the stale trip
        r = requests.get(f"{T}/driver", headers=H(driver_token), timeout=15)
        assert r.status_code == 200
        stale = DB.van_trips.find_one({"id": stale_id})
        assert stale["active"] is False
        assert stale["status"] == "ended"
        assert stale.get("auto_ended") is True
        DB.van_trips.delete_one({"id": stale_id})
