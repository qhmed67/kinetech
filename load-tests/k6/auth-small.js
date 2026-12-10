// Flow 1 (measured separately, low volume): real password sign-in +
// session shape against the TEST project auth endpoint. Kept tiny so it
// never trips GoTrue rate limits; the main scenarios use pre-minted tokens.
import http from "k6/http";
import { check } from "k6";
import { Trend, Rate } from "k6/metrics";
import { SharedArray } from "k6/data";

const data = new SharedArray("tokens", () => JSON.parse(open("../tokens.json")));
const loginDuration = new Trend("flow_login_duration", true);
const loginOk = new Rate("flow_login_ok");

const AUTH = __ENV.AUTH_URL;
const ANON = __ENV.ANON_KEY;
const PASSWORD = __ENV.TEST_PASSWORD || "LoadTest-2026-Pass!";

export const options = {
  scenarios: {
    small: {
      executor: "constant-vus",
      vus: 5,
      duration: "1m",
    },
  },
  summaryTrendStats: ["avg", "min", "med", "max", "p(50)", "p(90)", "p(95)", "p(99)"],
};

export default function () {
  // Each VU walks a distinct slice of users: 5 VUs x ~12 sign-ins in 1m.
  const idx = ((__VU - 1) * 20 + (__ITER % 20)) % data.users.length;
  const email = data.users[idx].email;
  const res = http.post(
    `${AUTH}/token?grant_type=password`,
    JSON.stringify({ email, password: PASSWORD }),
    {
      headers: { apikey: ANON, "Content-Type": "application/json" },
      tags: { flow: "login" },
    },
  );
  loginDuration.add(res.timings.duration);
  const ok = res.status === 200;
  loginOk.add(ok);
  check(res, { "login 200": (r) => r.status === 200 });
}
