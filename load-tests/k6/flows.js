// Realistic student flows, mirroring the web client's own calls
// (src/lib/db/authDb.ts loadSessionUser, /api/play grant, submit_exam RPC).
// Env: REST_URL, API_URL (local function server), ANON_KEY.
import http from "k6/http";
import { Trend, Rate } from "k6/metrics";

export const dashboardDuration = new Trend("flow_dashboard_duration", true);
export const playDuration = new Trend("flow_play_duration", true);
export const examDuration = new Trend("flow_exam_duration", true);
export const playOk = new Rate("flow_play_ok");
export const playCapped = new Rate("flow_play_capped");
export const examOk = new Rate("flow_exam_ok");
export const dashboardOk = new Rate("flow_dashboard_ok");

const REST = __ENV.REST_URL;
const API = __ENV.API_URL || "http://127.0.0.1:8787";
const ANON = __ENV.ANON_KEY;

function restHeaders(token) {
  return {
    apikey: ANON,
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

// Flow 2: dashboard load — profiles + tracks + enrollments in parallel
// (the client Promise.all()s these) plus the public course list.
export function dashboardFlow(user) {
  const start = Date.now();
  const responses = http.batch([
    ["GET", `${REST}/profiles?select=id,email,name,phone,role,banned&id=eq.${user.user_id}`, null,
      { headers: restHeaders(user.token), tags: { flow: "dashboard" } }],
    ["GET", `${REST}/user_tracks?select=track&user_id=eq.${user.user_id}`, null,
      { headers: restHeaders(user.token), tags: { flow: "dashboard" } }],
    ["GET", `${REST}/enrollments?select=courses!inner(slug)&user_id=eq.${user.user_id}`, null,
      { headers: restHeaders(user.token), tags: { flow: "dashboard" } }],
    ["GET", `${REST}/courses?select=id,slug,photo_card_url&limit=20`, null,
      { headers: restHeaders(user.token), tags: { flow: "dashboard" } }],
  ]);
  dashboardDuration.add(Date.now() - start);
  const ok = responses.every((r) => r.status === 200);
  dashboardOk.add(ok);
  return ok;
}

// Flow 3: open a video — POST /api/play (JWT + single-session + enroll/
// ban/3-view-cap/rate gates in request_play, then the source read).
// A 403 VIEW_CAP is a correct business rejection, counted separately.
export function playFlow(user, videoId, vu) {
  const res = http.post(
    `${API}/api/play`,
    JSON.stringify({ video_id: videoId }),
    {
      headers: {
        Authorization: `Bearer ${user.token}`,
        "Content-Type": "application/json",
        // Per-VU IP so R3 distinct-IP suspicion tracks real users, not the
        // shared localhost. Handler takes the last XFF hop.
        "X-Forwarded-For": `198.51.${Math.floor(vu / 250)}.${vu % 250}`,
        "User-Agent": "k6-loadtest",
      },
      tags: { flow: "play" },
    },
  );
  playDuration.add(res.timings.duration);
  let capped = false;
  if (res.status === 403) {
    try {
      capped = JSON.parse(res.body).code === "VIEW_CAP";
    } catch (e) {
      capped = false;
    }
  }
  playCapped.add(capped);
  playOk.add(res.status === 200);
  return res.status;
}

// Flow 4: submit the seeded exam (1 choice + 1 writing -> stays pending,
// resubmittable, so the loop doesn't degrade into rejections).
export function examFlow(user, examVideoId) {
  const res = http.post(
    `${REST}/rpc/submit_exam`,
    JSON.stringify({
      p_video: examVideoId,
      p_kind: "exam",
      p_answers: { q1: 1, q2: "load test answer" },
    }),
    { headers: restHeaders(user.token), tags: { flow: "exam" } },
  );
  examDuration.add(res.timings.duration);
  examOk.add(res.status === 200);
  return res.status;
}
