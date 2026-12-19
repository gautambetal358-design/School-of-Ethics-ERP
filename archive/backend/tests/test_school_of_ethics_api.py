"""Regression checks for the public School of Ethics API."""

import os
import requests


BASE_URL = os.environ.get("REACT_APP_BACKEND_URL")
if not BASE_URL:
    for _line in open("/app/frontend/.env"):
        if _line.startswith("REACT_APP_BACKEND_URL="):
            BASE_URL = _line.split("=", 1)[1].strip().strip('"')
BASE_URL = (BASE_URL or "").rstrip("/")


def test_root_api_message():
    response = requests.get(f"{BASE_URL}/api/", timeout=20)
    assert response.status_code == 200
    assert response.json() == {"message": "School of Ethics API"}


def test_enquiry_submission_returns_normalized_response():
    payload = {
        "name": "TEST_API Parent",
        "email": "TEST_API.Parent@Example.com",
        "phone": "+00 123 456 789",
        "programme": "Primary School",
        "message": "TEST_API Please share admissions information.",
    }
    response = requests.post(f"{BASE_URL}/api/enquiries", json=payload, timeout=20)
    assert response.status_code == 200
    data = response.json()
    assert isinstance(data["id"], str) and data["id"]
    assert data["name"] == payload["name"]
    assert data["email"] == payload["email"].lower()
    assert data["programme"] == payload["programme"]
    assert data["message"] == payload["message"]
    assert "created_at" in data