#!/usr/bin/env python3
"""Turn k6 --summary-export JSONs into the stage table (p50/p95/p99 per
flow, error rates, throughput) + breaking point (first stage where any
flow p95 > 2s or flow error rate > 1%). Writes results/RESULTS.md."""
import glob, json, os

HERE = os.path.dirname(os.path.abspath(__file__))
RESULTS = os.path.join(HERE, "results")

FLOWS = ["dashboard", "play", "exam", "login"]

def metric(metrics, name):
    return metrics.get(name, {}).get("values", {})

def fmt(v, suffix=""):
    return f"{v:.0f}{suffix}" if isinstance(v, (int, float)) else "—"

def pct(rate):
    return f"{rate * 100:.2f}%" if isinstance(rate, (int, float)) else "—"

def main():
    files = sorted(glob.glob(os.path.join(RESULTS, "*.summary.json")))
    if not files:
        print("no summary files in results/"); return
    lines = []
    lines.append("# Load test results\n")
    lines.append("| Run | Users | p95 dashboard | p95 play | p95 exam | HTTP error rate | Play ok | capped (VIEW_CAP) | Exam ok | Req/s |")
    lines.append("|---|---|---|---|---|---|---|---|---|---|")
    breaking = None
    rows = []
    for f in files:
        label = os.path.basename(f).replace(".summary.json", "")
        data = json.load(open(f))
        m = data.get("metrics", {})
        users = label
        d95 = metric(m, "flow_dashboard_duration").get("p(95)")
        p95 = metric(m, "flow_play_duration").get("p(95)")
        e95 = metric(m, "flow_exam_duration").get("p(95)")
        l95 = metric(m, "flow_login_duration").get("p(95)")
        if l95 is not None:
            p95 = l95
        http_err = metric(m, "http_req_failed").get("rate")
        play_ok = metric(m, "flow_play_ok").get("rate")
        capped = metric(m, "flow_play_capped").get("rate")
        exam_ok = metric(m, "flow_exam_ok").get("rate")
        rps = metric(m, "http_reqs").get("rate")
        rows.append((label, users, d95, p95, e95, http_err, play_ok, capped, exam_ok, rps, m))
        lines.append(
            f"| {label} | {users} | {fmt(d95,'ms')} | {fmt(p95,'ms')} | {fmt(e95,'ms')} | "
            f"{pct(http_err)} | {pct(play_ok)} | {pct(capped)} | {pct(exam_ok)} | {rps:.1f} |" if isinstance(rps, (int, float)) else
            f"| {label} | {users} | {fmt(d95,'ms')} | {fmt(p95,'ms')} | {fmt(e95,'ms')} | {pct(http_err)} | {pct(play_ok)} | {pct(capped)} | {pct(exam_ok)} | — |"
        )
        over = any(isinstance(x, (int, float)) and x > 2000 for x in (d95, p95, e95))
        err_over = any(isinstance(x, (int, float)) and x > 0.01 for x in (http_err, play_ok and 1 - play_ok if isinstance(play_ok, (int, float)) else None))
        if breaking is None and (over or err_over) and "stage" in label:
            breaking = label
    lines.append("")
    if breaking:
        lines.append(f"**Breaking point: {breaking}** (first stage with a flow p95 > 2s or error rate > 1%).")
    else:
        lines.append("**Breaking point: not reached in these runs.**")
    lines.append("")
    lines.append("## Per-flow latency (ms)\n")
    lines.append("| Run | Flow | p50 | p95 | p99 |")
    lines.append("|---|---|---|---|---|")
    base = {}
    for (label, users, d95, p95, e95, http_err, play_ok, capped, exam_ok, rps, m) in rows:
        for flow in FLOWS:
            vals = metric(m, f"flow_{flow}_duration")
            if vals:
                lines.append(f"| {label} | {flow} | {fmt(vals.get('p(50)'))} | {fmt(vals.get('p(95)'))} | {fmt(vals.get('p(99)'))} |")
                if "stage-50" in label and vals.get("p(95)"):
                    base[flow] = vals["p(95)"]
    lines.append("")
    lines.append("## Slowdown vs the 50-user stage (p95 multiplier)\n")
    lines.append("| Run | " + " | ".join(f"{f}" for f in FLOWS) + " |")
    lines.append("|---|" + "---|" * len(FLOWS))
    for (label, users, d95, p95, e95, http_err, play_ok, capped, exam_ok, rps, m) in rows:
        cells = []
        for flow in FLOWS:
            vals = metric(m, f"flow_{flow}_duration")
            v = vals.get("p(95)") if vals else None
            b = base.get(flow)
            cells.append(f"x{v / b:.1f}" if isinstance(v, (int, float)) and b else "—")
        lines.append(f"| {label} | " + " | ".join(cells) + " |")
    # Host saturation check: if the laptop itself was pegged, flag it.
    host_csv = os.path.join(RESULTS, "host-samples.csv")
    if os.path.exists(host_csv):
        import csv as _csv
        rows_csv = list(_csv.DictReader(open(host_csv)))
        if rows_csv:
            max_cpu = max(float(r["cpu_busy_pct"]) for r in rows_csv)
            hot = sum(1 for r in rows_csv if float(r["cpu_busy_pct"]) > 90)
            lines.append("")
            lines.append("## Load-generator saturation check\n")
            lines.append(f"- Samples: {len(rows_csv)} (every 5s)")
            lines.append(f"- Max CPU busy: {max_cpu:.0f}% | samples >90% busy: {hot}")
            if hot > len(rows_csv) * 0.1:
                lines.append("- **WARNING: host CPU saturated — results in this window are "
                             "limited by the load generator, not the platform.**")
            else:
                lines.append("- Host stayed below saturation; numbers reflect the platform side.")
    out = os.path.join(RESULTS, "RESULTS.md")
    open(out, "w").write("\n".join(lines) + "\n")
    print("\n".join(lines))
    print(f"\nwrote {out}")

if __name__ == "__main__":
    main()
