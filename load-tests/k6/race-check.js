// Correctness probe (NOT a load scenario): N virtual users ALL carrying
// the SAME student's token fire one play request at the SAME lesson at
// the same moment. After the run, reset.py-adjacent SQL must show
// views_count <= 3 for that (user, video) — the cap is enforced under a
// row lock inside request_play (SELECT ... FOR UPDATE).
//
// Run:  k6 run race-check.js   (defaults: RUN_MODE=race, 30 VUs x 1 hit)
// Then: check via SQL (see README "Correctness checks").
import { SharedArray } from "k6/data";
import { playFlow } from "./flows.js";

const data = new SharedArray("tokens", () => JSON.parse(open("../tokens.json")));
const user = data.users[0];
const videoId = data.video_ids[0];

export const options = {
  scenarios: {
    race: {
      executor: "per-vu-iterations",
      vus: Number(__ENV.RACE_VUS || 30),
      iterations: 1,
      maxDuration: "1m",
    },
  },
  summaryTrendStats: ["avg", "min", "med", "max", "p(50)", "p(95)", "p(99)"],
};

export default function () {
  playFlow(user, videoId, __VU);
}
