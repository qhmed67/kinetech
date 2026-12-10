#!/usr/bin/env python3
"""Reset per-user progress between load stages (test project only).

Truncates video_views / exam_results / watch_events / play_sessions /
active_sessions, then re-seeds the unlocked flag on every lesson so the
next stage starts from the same state. Env: SUPA_TOKEN.
"""
import json, os, sys, urllib.request, urllib.error

TOKEN = os.environ.get("SUPA_TOKEN", "")
REF = os.environ.get("TEST_REF", "")

def main():
    if not TOKEN or not REF:
        print("SUPA_TOKEN and TEST_REF required"); sys.exit(1)
    query = """
    truncate public.video_views, public.exam_results, public.watch_events, public.play_sessions;
    truncate public.active_sessions;
    insert into public.video_views (user_id, video_id, views_count, unlocked)
    select u.id, v.id, 0, true
    from auth.users u, public.videos v
    join public.courses c on c.id = v.course_id
    where u.email like 'loadtest%@loadtest.local' and c.slug = 'load-test-course'
    on conflict (user_id, video_id) do update set unlocked = true, views_count = 0;
    """
    data = json.dumps({"query": query}).encode()
    req = urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{REF}/database/query",
        data=data, method="POST")
    req.add_header("Authorization", f"Bearer {TOKEN}")
    req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            print("reset ok http", r.status)
    except urllib.error.HTTPError as e:
        print("reset failed", e.code, e.read().decode()[:300]); sys.exit(1)

if __name__ == "__main__":
    main()
