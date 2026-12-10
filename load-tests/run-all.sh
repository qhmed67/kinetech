#!/usr/bin/env bash
# Full load-test run against the Vercel PREVIEW deployment wired to the
# SEPARATE test Supabase project. Never production (verify-preview gate).
# Prereqs: preview-setup.py done + preview deployed + PREVIEW_URL in .env,
#          SUPA_TOKEN exported, k6 binary (K6=..., else newest in /tmp/opencode).
# Usage:   SKIP_SOAK=1 bash run-all.sh   # auth + ramp 50/200/500/1000 + spike
#          bash run-all.sh              # ... + soak 300 x 15m
set -euo pipefail
cd "$(dirname "$0")"

K6="${K6:-$(ls -d /tmp/opencode/k6-*/k6 2>/dev/null | sort | tail -1)}"
[ -n "$K6" ] && [ -x "$K6" ] || { echo "k6 not found — set K6=/path/to/k6"; exit 1; }
[ -f .env ] || { echo ".env missing — run seed.py first (creates it)"; exit 1; }
: "${SUPA_TOKEN:?SUPA_TOKEN required to mint tokens + reset between stages}"

# shellcheck disable=SC1091
set -a; . ./.env; set +a
: "${PREVIEW_URL:?PREVIEW_URL missing in .env (the preview deployment URL)}"
: "${TEST_REF:?TEST_REF missing in .env}"
PROD_REF="zvtzhcrmqzwkifcwnbcl"
mkdir -p results

echo "== safety gate: preview must be wired to the TEST project only =="
python3 verify-preview.py "$PREVIEW_URL" "$TEST_REF" "$PROD_REF"
export API_URL="$PREVIEW_URL"

mint() {
  echo "== minting fresh tokens (JWTs expire in 1h) =="
  SUPA_TOKEN="$SUPA_TOKEN" TEST_REF="$TEST_REF" python3 seed.py --mint-only
}

python3 host-watch.py > results/host-watch.log 2>&1 &
WATCH_PID=$!
trap 'kill $WATCH_PID 2>/dev/null || true' EXIT

mint
"$K6" run k6/auth-small.js --summary-export results/auth-small.summary.json

for VUS in 50 200 500 1000; do
  echo "=== stage: $VUS users ==="
  mint
  RUN_MODE=stage VUS=$VUS RAMP=30s HOLD=110s SUPA_TOKEN="$SUPA_TOKEN" TEST_REF="$TEST_REF" \
    "$K6" run k6/load-test.js --summary-export "results/stage-$VUS.summary.json"
  SUPA_TOKEN="$SUPA_TOKEN" TEST_REF="$TEST_REF" python3 reset.py
  sleep 5
done

echo "=== spike: 0 -> 1000 in 30s ==="
mint
RUN_MODE=spike "$K6" run k6/load-test.js --summary-export results/spike.summary.json
SUPA_TOKEN="$SUPA_TOKEN" TEST_REF="$TEST_REF" python3 reset.py

if [ "${SKIP_SOAK:-0}" != "1" ]; then
  echo "=== soak: 300 users, 15 min ==="
  mint
  RUN_MODE=soak VUS=300 RAMP=30s HOLD=15m "$K6" run k6/load-test.js \
    --summary-export results/soak.summary.json
  SUPA_TOKEN="$SUPA_TOKEN" TEST_REF="$TEST_REF" python3 reset.py
fi

echo "=== race check: 30 VUs, one user, one lesson ==="
mint
"$K6" run k6/race-check.js --summary-export results/race.summary.json

kill $WATCH_PID 2>/dev/null || true
trap - EXIT
python3 summarize.py
echo "done — see results/RESULTS.md + results/host-samples.csv"
