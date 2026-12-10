#!/usr/bin/env python3
"""Seed the SEPARATE load-test Supabase project (never production).

Finds the project named kinetech-loadtest via the Management API, applies
supabase/migrations/*.sql in order, seeds one course with 20 lessons (the
last carries a mixed choice+writing exam), creates 1000 test students via
the Auth Admin API, enrolls them, pre-unlocks every lesson, then signs
each student in once and writes tokens.json for k6.

Env: SUPA_TOKEN (Management API personal access token).
Output: tokens.json, .env, seed-report.json (all gitignored).
--mint-only: re-signs-in the seeded users and rewrites tokens.json
(JWTs expire after 1h; run-all.sh does this before every scenario).
"""
import json, os, sys, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
TOKEN = os.environ.get("SUPA_TOKEN", "")
MGMT = "https://api.supabase.com/v1"
PROJECT_NAME = "kinetech-loadtest"
N_USERS = 1000
PASSWORD = "LoadTest-2026-Pass!"
VIDEOS = 20

def mgmt(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(MGMT + path, data=data, method=method)
    req.add_header("Authorization", f"Bearer {TOKEN}")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.status, json.loads(r.read().decode() or "null")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:400]

def sql(ref, query):
    return mgmt("POST", f"/projects/{ref}/database/query", {"query": query})

def rows(out):
    return out if isinstance(out, list) else []

def find_project():
    s, projects = mgmt("GET", "/projects")
    if s != 200 or not isinstance(projects, list):
        print(f"cannot list projects (http {s})"); sys.exit(1)
    for p in projects:
        if p.get("name") == PROJECT_NAME:
            return p["ref"]
    print(f"project {PROJECT_NAME!r} not found. Create it in the dashboard")
    print("(same org as kinetech-db, free plan), then re-run this script.")
    sys.exit(2)

def apply_migrations(ref):
    import glob
    files = sorted(glob.glob(os.path.join(REPO, "supabase", "migrations", "*.sql")))
    failures = []
    for i, f in enumerate(files, 1):
        text = open(f).read()
        s, out = sql(ref, text)
        name = os.path.basename(f)
        if s >= 300:
            failures.append({"file": name, "http": s, "error": str(out)[:300]})
            print(f"[{i}/{len(files)}] FAIL {name}: {str(out)[:160]}", flush=True)
        else:
            print(f"[{i}/{len(files)}] ok {name}", flush=True)
    return failures

def api_keys(ref):
    s, out = mgmt("GET", f"/projects/{ref}/api-keys")
    keys = {}
    if isinstance(out, list):
        for k in out:
            keys[k.get("name")] = k.get("api_key")
    return keys

def rest_call(ref, anon, path, method="GET", payload=None, token=None):
    url = f"https://{ref}.supabase.co{path}"
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("apikey", anon)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read().decode() or "null")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]

def seed_content(ref):
    # videos.src_url was dropped by later migrations; discover what's there.
    s, cols = sql(ref, "select column_name from information_schema.columns where table_name='videos'")
    colnames = {r["column_name"] for r in rows(cols)}
    src_expr = "'https://drive.google.com/file/d/LOADTESTVIEW/view'" if "src_url" in colnames else None
    cols_list = "course_id,module_id,sort_order,mins,exam_json,assign_json" + (",src_url" if src_expr else "")
    vals_list = "c.id,m.id,g,10,'{}'::jsonb,'{}'::jsonb" + (f",{src_expr}" if src_expr else "")
    query = f"""
    with c as (
      insert into public.courses (slug) values ('load-test-course')
      on conflict (slug) do update set slug = excluded.slug returning id
    ),
    m as (
      insert into public.modules (course_id, sort_order) select id, 0 from c
      on conflict (course_id, sort_order) do update set sort_order = 0 returning id
    )
    insert into public.videos ({cols_list})
    select {vals_list} from c, m, generate_series(0, {VIDEOS - 1}) g
    on conflict (course_id, sort_order) do update set mins = 10
    returning id, sort_order
    """
    s, out = sql(ref, query)
    if s >= 300:
        print("seed content failed:", str(out)[:400]); sys.exit(1)
    vids = sorted(rows(out), key=lambda r: r["sort_order"])
    exam_vid = vids[-1]["id"]
    exam_json = json.dumps({"title": "Load test exam", "questions": [
        {"id": "q1", "kind": "choice", "prompt": "2+2?", "choices": ["3", "4", "5"]},
        {"id": "q2", "kind": "writing", "prompt": "Explain briefly"},
    ]})
    s, out = sql(ref, f"""
    update public.videos set exam_json = '{exam_json}'::jsonb where id = '{exam_vid}';
    insert into public.exam_keys (video_id, kind, key)
    values ('{exam_vid}', 'exam', '{{"q1": 1}}'::jsonb)
    on conflict (video_id, kind) do update set key = excluded.key;
    insert into public.video_sources (video_id, src_url)
    select id, 'https://drive.google.com/file/d/LOADTEST' || sort_order || '/view' from public.videos
    on conflict (video_id) do update set src_url = excluded.src_url;
    """)
    ids = [v["id"] for v in vids]
    return ids, exam_vid

def create_user(ref, anon, service, i):
    email = f"loadtest{i:04d}@loadtest.local"
    for attempt in range(4):
        s, out = rest_call(ref, anon, "/auth/v1/admin/users", "POST", {
            "email": email, "password": PASSWORD, "email_confirm": True,
            "user_metadata": {"name": f"Load Test {i}"},
        }, token=service)
        if s in (200, 201):
            uid = out.get("id") if isinstance(out, dict) else None
            return email, uid, None
        if isinstance(out, str) and "already" in out.lower():
            return email, None, "exists"
        time.sleep(2 ** attempt)
    return email, None, f"http {s}: {str(out)[:150]}"

def sign_in(ref, anon, email):
    for attempt in range(5):
        s, out = rest_call(ref, anon, "/auth/v1/token?grant_type=password", "POST",
                           {"email": email, "password": PASSWORD})
        if s == 200 and isinstance(out, dict) and out.get("access_token"):
            return out["access_token"], out.get("user", {}).get("id")
        time.sleep(2 ** attempt)
    return None, None

def mint_tokens(ref, anon):
    """Sign in every seeded user once and return fresh access tokens."""
    emails = [f"loadtest{i:04d}@loadtest.local" for i in range(1, N_USERS + 1)]
    tokens, failed = [], []
    def one(email):
        tok, uid = sign_in(ref, anon, email)
        return {"user_id": uid, "email": email, "token": tok} if tok else None
    with ThreadPoolExecutor(max_workers=20) as ex:
        for email, res in zip(emails, ex.map(one, emails)):
            if res:
                tokens.append(res)
            else:
                failed.append(email)
    print(f"tokens minted: {len(tokens)}, failed: {len(failed)}")
    return tokens, failed

def existing_meta(ref):
    s, out = sql(ref, """
    select v.id, v.sort_order from public.videos v
    join public.courses c on c.id = v.course_id
    where c.slug = 'load-test-course' order by v.sort_order
    """)
    vids = [r["id"] for r in rows(out)]
    s, out = sql(ref, "select video_id from public.exam_keys where kind='exam' limit 1")
    exam_vid = rows(out)[0]["video_id"] if rows(out) else (vids[-1] if vids else None)
    return vids, exam_vid

def main():
    if not TOKEN:
        print("SUPA_TOKEN env missing"); sys.exit(1)
    if "--mint-only" in sys.argv:
        ref = find_project()
        keys = api_keys(ref)
        anon = keys.get("anon") or keys.get("publishable")
        tokens, failed = mint_tokens(ref, anon)
        video_ids, exam_vid = existing_meta(ref)
        with open(os.path.join(HERE, "tokens.json"), "w") as f:
            json.dump({"exam_video_id": exam_vid, "video_ids": video_ids, "users": tokens}, f)
        print(f"tokens.json refreshed: {len(tokens)} tokens, {len(failed)} failed")
        return
    ref = find_project()
    print("test project ref:", ref)
    failures = apply_migrations(ref)
    keys = api_keys(ref)
    anon = keys.get("anon") or keys.get("publishable")
    service = keys.get("service_role")
    if not anon or not service:
        print("missing anon/service_role keys:", list(keys)); sys.exit(1)

    video_ids, exam_vid = seed_content(ref)
    print(f"seeded course with {len(video_ids)} videos; exam video: {exam_vid}")

    print(f"creating {N_USERS} users via Auth Admin API...")
    created, errors = 0, []
    with ThreadPoolExecutor(max_workers=10) as ex:
        for email, uid, err in ex.map(lambda i: create_user(ref, anon, service, i), range(1, N_USERS + 1)):
            if uid or err == "exists":
                created += 1
            else:
                errors.append({"email": email, "error": err})
    print(f"users ready: {created}, errors: {len(errors)}")

    s, out = sql(ref, """
    insert into public.enrollments (user_id, course_id)
    select u.id, c.id from auth.users u, public.courses c
    where u.email like 'loadtest%@loadtest.local' and c.slug = 'load-test-course'
    on conflict do nothing;
    insert into public.video_views (user_id, video_id, views_count, unlocked)
    select u.id, v.id, 0, true
    from auth.users u, public.videos v
    join public.courses c on c.id = v.course_id
    where u.email like 'loadtest%@loadtest.local' and c.slug = 'load-test-course'
    on conflict (user_id, video_id) do update set unlocked = true;
    """)
    print("enroll+unlock seeded, http", s)

    print("signing in to pre-generate tokens...")
    tokens, failed = mint_tokens(ref, anon)

    with open(os.path.join(HERE, "tokens.json"), "w") as f:
        json.dump({"exam_video_id": exam_vid, "video_ids": video_ids, "users": tokens}, f)
    with open(os.path.join(HERE, ".env"), "w") as f:
        f.write(f"TEST_REF={ref}\nSUPABASE_ANON_KEY={anon}\nSUPABASE_SERVICE_ROLE_KEY={service}\n")
        f.write(f"REST_URL=https://{ref}.supabase.co/rest/v1\n")
        f.write(f"AUTH_URL=https://{ref}.supabase.co/auth/v1\n")
    report = {
        "ref": ref, "migration_failures": failures,
        "users_ready": created, "user_errors": errors[:10],
        "tokens_minted": len(tokens), "token_failures": failed[:10],
        "exam_video_id": exam_vid, "videos": len(video_ids),
    }
    with open(os.path.join(HERE, "seed-report.json"), "w") as f:
        json.dump(report, f, indent=2)
    print(json.dumps({k: report[k] for k in ("users_ready", "tokens_minted")}), 
          "migration failures:", len(failures))
    print("wrote tokens.json + .env (gitignored)")

if __name__ == "__main__":
    main()
