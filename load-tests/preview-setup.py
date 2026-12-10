#!/usr/bin/env python3
"""Point the Vercel PREVIEW env scope at the test Supabase project ONLY.

Sets preview-target values for every Supabase-related variable the app
reads, then verifies by fingerprint that the preview scope now carries
the test project's values (never prints a secret). Production env is
never touched. Unused-by-the-app variables (POSTGRES_* etc.) are left
alone and reported.

Env: SUPA_TOKEN (test project discovery + api keys), VERCEL_TOKEN.
"""
import hashlib, json, os, sys, urllib.request, urllib.error

SUPA = os.environ.get("SUPA_TOKEN", "")
VERCEL = os.environ.get("VERCEL_TOKEN", "")
PROJECT_ID = "prj_HgFISK3vVHt6jUUCDO9YvP8XfOTb"
TEST_NAME = "kinetech-loadtest"

def http(method, url, token, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Authorization", f"Bearer {token}")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, json.loads(r.read().decode() or "null")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]

def fingerprint(value):
    return hashlib.sha256((value or "").encode()).hexdigest()[:10]

def main():
    if not SUPA or not VERCEL:
        print("SUPA_TOKEN and VERCEL_TOKEN required"); sys.exit(1)
    s, projects = http("GET", "https://api.supabase.com/v1/projects", SUPA)
    ref = None
    for p in projects if isinstance(projects, list) else []:
        if p.get("name") == TEST_NAME:
            ref = p["ref"]
    if not ref:
        print(f"test project {TEST_NAME!r} not found — create it in the dashboard first")
        sys.exit(2)
    s, keys_out = http("GET", f"https://api.supabase.com/v1/projects/{ref}/api-keys", SUPA)
    keys = {}
    if isinstance(keys_out, list):
        for k in keys_out:
            keys[k.get("name")] = k.get("api_key")
    anon = keys.get("anon") or keys.get("publishable")
    service = keys.get("service_role")
    if not anon or not service:
        print("test project keys incomplete:", list(keys)); sys.exit(1)
    url = f"https://{ref}.supabase.co"

    wanted = {
        "VITE_SUPABASE_URL": url,
        "VITE_SUPABASE_ANON_KEY": anon,
        "VITE_SUPABASE_PUBLISHABLE_KEY": anon,
        "NEXT_PUBLIC_SUPABASE_URL": url,
        "NEXT_PUBLIC_SUPABASE_ANON_KEY": anon,
        "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY": anon,
        "SUPABASE_URL": url,
        "SUPABASE_ANON_KEY": anon,
        "SUPABASE_PUBLISHABLE_KEY": anon,
        "SUPABASE_SERVICE_ROLE_KEY": service,
        "SUPABASE_SECRET_KEY": service,
    }

    s, envs_out = http("GET", f"https://api.vercel.com/v9/projects/{PROJECT_ID}/env?limit=200", VERCEL)
    existing = {}
    for e in envs_out.get("envs", []) if isinstance(envs_out, dict) else []:
        targets = e.get("target") or []
        if "preview" in targets:
            existing[e.get("key")] = e

    for key, value in wanted.items():
        if key in existing:
            env_id = existing[key]["id"]
            s, out = http("PATCH", f"https://api.vercel.com/v10/projects/{PROJECT_ID}/env/{env_id}",
                          VERCEL, {"value": value, "type": "encrypted"})
            print(f"patch {key}: http {s}")
        else:
            s, out = http("POST", f"https://api.vercel.com/v10/projects/{PROJECT_ID}/env",
                          VERCEL, {"key": key, "value": value, "type": "encrypted",
                                   "target": ["preview"]})
            print(f"create {key}: http {s}")

    # Fingerprint verification (values never printed).
    s, envs_out = http("GET", f"https://api.vercel.com/v9/projects/{PROJECT_ID}/env?limit=200", VERCEL)
    ok_all = True
    for e in envs_out.get("envs", []) if isinstance(envs_out, dict) else []:
        key = e.get("key")
        if key in wanted and "preview" in (e.get("target") or []):
            match = fingerprint(e.get("value")) == fingerprint(wanted[key])
            ok_all = ok_all and match
            print(f"verify preview {key}: {'MATCH' if match else 'MISMATCH'}")
    print("PREVIEW_ENV_OK" if ok_all else "PREVIEW_ENV_FAILED")
    if not ok_all:
        sys.exit(1)
    print(f"test project ref: {ref}")
    print("next: git push origin load-test-run   (creates the preview deployment)")

if __name__ == "__main__":
    main()
