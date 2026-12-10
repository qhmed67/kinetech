# Load tests — KineTech (Vercel preview + separate test Supabase project)

> **Never run against production.** Everything here targets a dedicated
> Supabase project (`kinetech-loadtest`) through a Vercel **preview**
> deployment whose env vars point only at that test project.
> `verify-preview.py` is a hard gate in `run-all.sh`: if the preview is
> wired to the production ref, the run aborts before k6 starts.

## What is measured

Realistic student flows (mirroring the web client):

1. **Login** — password sign-in against the test project's Auth
   (`k6/auth-small.js`, low volume, measured separately).
2. **Dashboard** — profiles + user_tracks + enrollments (parallel, like
   `loadSessionUser`) + public course list.
3. **Open a video** — `POST /api/play` on the preview deployment:
   JWT verify, single-session gate, `request_play` RPC (enrolment, ban,
   3-view cap under row lock, R1/R2/R3), source read. No Google Drive
   traffic — the grant only builds the embed URL.
4. **Submit an exam** — `submit_exam` RPC (server-scored; seeded exam is
   choice+writing so it stays pending and resubmittable).

## Scenarios

| Run | Shape | Duration |
|---|---|---|
| auth-small | 5 VUs real sign-ins | 1m |
| stage-50/200/500/1000 | ramp 30s to N, hold | ~2m20s each |
| spike | 0 → 1000 in 30s, hold 60s | 2m |
| soak | 300 VUs constant | 15m |
| race-check | 30 VUs, ONE user token, one lesson, one hit each | seconds |

Tokens expire after 1h: `run-all.sh` re-mints fresh tokens
(`seed.py --mint-only`) **before every scenario**, and resets progress
(`reset.py`: truncate views/events/results/sessions, re-seed unlocks)
between stages so the 3-view cap doesn't pollute later stages.

## One-time setup

Prereqs: Node 24, Python 3, k6 binary (`K6=/path/to/k6` or newest under
`/tmp/opencode/k6-*/k6`), `SUPA_TOKEN`, `VERCEL_TOKEN` in env.

1. **Create the test project** in the Supabase dashboard (the scoped
   Management token cannot create projects):
   name `kinetech-loadtest`, same org as `kinetech-db`, free plan.
   Check first: `GET /v1/projects` — the org's free-project count must
   have a free slot; never pause/delete existing projects for this.
2. **Seed:** `SUPA_TOKEN=... python3 seed.py`
   Applies `supabase/migrations/*.sql` in order, seeds 1 course × 20
   lessons (last has the exam), creates 1000 users
   (`loadtestNNNN@loadtest.local`, admin API, `email_confirm: true` —
   fake domain, no mail sent), enrolls everyone, pre-unlocks all
   lessons, mints tokens. Writes gitignored `tokens.json` + `.env`
   (test ref, anon + service_role keys, REST/Auth URLs).
3. **Preview env:** `SUPA_TOKEN=... VERCEL_TOKEN=... python3 preview-setup.py`
   Sets every Supabase-related var on the Vercel **preview** target to
   the test project's values, then fingerprint-verifies (values are
   never printed). Production env untouched.
4. **Create the preview deployment:**
   `git push origin HEAD:load-test-run` then read the preview URL from
   the Vercel API (`GET /v6/deployments?limit=1` → `url`), and add
   `PREVIEW_URL=https://<preview-host>` to `.env`.
5. **Safety gate:** `python3 verify-preview.py <preview-url> <test-ref> zvtzhcrmqzwkifcwnbcl`
   must print `PREVIEW_SAFE`.

## Run

```sh
SUPA_TOKEN=... bash run-all.sh            # everything incl. 15m soak
SKIP_SOAK=1 SUPA_TOKEN=... bash run-all.sh # skip the soak
```

Only k6 `--summary-export` JSONs are kept (small); no raw output dumps.
`host-watch.py` samples this machine's CPU/load/net every 5s into
`results/host-samples.csv`; `summarize.py` flags saturation so a pegged
laptop is never mistaken for a platform result.

Outputs: `results/*.summary.json` + `results/RESULTS.md`
(users vs p95 vs error rate, per-flow p50/p95/p99, slowdown vs 50 users,
breaking point where p95 > 2s or errors > 1%).

## Correctness checks (after runs, via Management API SQL)

3-view cap race (race-check must leave `views_count <= 3`):

```sql
select user_id, video_id, views_count from public.video_views
where views_count > 3;
-- expect: 0 rows
```

Duplicate exam results (PK should make this impossible; verify anyway):

```sql
select user_id, video_id, kind, count(*) from public.exam_results
group by 1, 2, 3 having count(*) > 1;
-- expect: 0 rows
```

## Cleanup (manual, only when you say so)

- Test project: Supabase dashboard → `kinetech-loadtest` → Settings →
  Delete project (or `DELETE /v1/projects/<ref>` with an unscoped token).
- Preview deployment: Vercel dashboard → Deployments → the preview →
  Delete; then remove the preview-target env vars
  (`preview-setup.py` keys) or leave them harmlessly pointing at the
  deleted test project — better to delete them too.
- Local files: `tokens.json`, `.env` are gitignored; delete with the folder.

## Results

_Filled after the first full run._
