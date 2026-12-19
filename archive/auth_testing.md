# Testing: Emergent-managed Clerk (web) — School of Ethics ERP

On preview the app uses Clerk's development instance. **Clerk's bot protection blocks sign-up and password sign-in from automated/headless browsers** (it passes invisibly for real users), and screenshot browsers may leave `<SignIn/>` loading. Both are expected, not bugs: never rewrite auth or drop Clerk because of them. Do not try to get past it with form automation, `setSession`, or handshake URLs. Use these instead:

**Backend (signed-in API calls):** create a test user and a session token with the dev secret key (read from env, falling back to `/app/backend/.env` inside the script — never print the key or open `.env` with a view/cat tool):
```python
import os, json, urllib.request, urllib.parse
def _dev_secret(name="CLERK_SECRET_KEY"):
    if os.environ.get(name): return os.environ[name]
    for path in ("/app/backend/.env", "/app/.env"):
        if os.path.exists(path):
            for line in open(path):
                if line.startswith(name + "="): return line.split("=", 1)[1].strip().strip('"')
    raise SystemExit(name + " is not set: report that clerk_init has not reached the preview")
SK = _dev_secret()  # sk_test_… on preview; never print it
def bapi(path, body=None, method="POST"):
    req = urllib.request.Request("https://api.clerk.com/v1" + path, data=json.dumps(body).encode() if body is not None else None, method=method,
        headers={"Authorization": "Bearer " + SK, "Content-Type": "application/json", "User-Agent": "emergent-test"})
    return json.load(urllib.request.urlopen(req))
def get_user(email):  # the three test users already exist; reuse them
    found = bapi("/users?email_address=" + urllib.parse.quote(email), method="GET")
    return found[0] if found else bapi("/users", {"email_address": [email], "password": "Test-pass-12345!", "skip_password_checks": True})
user = get_user("admin+clerk_test@example.com")
session = bapi("/sessions", {"user_id": user["id"]})           # development instances only
token = bapi(f"/sessions/{session['id']}/tokens", {"expires_in_seconds": 600})["jwt"]
# curl -H "Authorization: Bearer $token" "$REACT_APP_BACKEND_URL/api/erp/me"  → 200; without it → 401
```
Always send a `User-Agent` header to api.clerk.com (its edge rejects Python's default one).

**Roles:** existing test users (see `/app/memory/test_credentials.md`): `admin+clerk_test@example.com` (admin), `staff+clerk_test@example.com` (staff), `pending+clerk_test@example.com` (pending). Their `role` and `"env": "preview"` are set directly in the `users` collection; keep them after testing. Check: staff → admin route **403**; pending → every ERP route **403**; no token **401**; a `role` sent in the request body is ignored; a user demoted in the database is denied on the next call; demoting the only admin answers **409**; a doc with a role the code doesn't know shows the default role (`pending`). Insert a doc with `"env": "other"` and `"role": "admin"`: it is not on the Users page, changing it answers **404**, and it does not count as an admin; then delete it.

**UI (signed-in screens):** create a one-time sign-in ticket for the same user, open `<preview_url>/sign-in`, wait for `window.Clerk?.loaded`, and sign in directly in page JS (do not pass `?__clerk_ticket=` in the URL query string):
```python
ticket = bapi("/sign_in_tokens", {"user_id": user["id"], "expires_in_seconds": 600})["token"]
# In Playwright/page JS on <preview_url>/sign-in:
#   const si = await window.Clerk.client.signIn.create({strategy: "ticket", ticket});
#   await window.Clerk.setActive({session: si.createdSessionId});
# then page.goto(<preview_url>/erp)
```
Test sign-up by hand: `+clerk_test` emails always get the verification code `424242`, and no real email is sent.

**Verify:** a protected API returns 401 without a token and 200 with one; the signed-in UI renders; sign-out returns to the signed-out UI.
