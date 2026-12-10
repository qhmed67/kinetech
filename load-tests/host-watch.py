#!/usr/bin/env python3
"""Sample this machine's CPU / load / memory / network every 5s while k6
runs, so a saturated laptop is flagged as generator-limited, not a
platform signal. Appends to results/host-samples.csv (summaries only —
no payloads). Stop with Ctrl-C or SIGTERM."""
import os, signal, sys, time

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "results", "host-samples.csv")
INTERVAL = 5
stop = False

def on_signal(*_):
    global stop
    stop = True

signal.signal(signal.SIGTERM, on_signal)
signal.signal(signal.SIGINT, on_signal)

def cpu_times():
    with open("/proc/stat") as f:
        parts = f.readline().split()
    vals = [int(x) for x in parts[1:]]
    idle = vals[3] + vals[4]
    return sum(vals), idle

def net_bytes():
    rx = tx = 0
    with open("/proc/net/dev") as f:
        next(f); next(f)
        for line in f:
            name, rest = line.split(":", 1)
            if name.strip() == "lo":
                continue
            fields = rest.split()
            rx += int(fields[0]); tx += int(fields[8])
    return rx, tx

def main():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    new_file = not os.path.exists(OUT)
    f = open(OUT, "a", buffering=1)
    if new_file:
        f.write("ts,cpu_busy_pct,load1,load5,mem_used_pct,net_rx_bps,net_tx_bps\n")
    prev_total, prev_idle = cpu_times()
    prev_rx, prev_tx = net_bytes()
    prev_t = time.time()
    while not stop:
        time.sleep(INTERVAL)
        total, idle = cpu_times()
        rx, tx = net_bytes()
        now = time.time()
        dt = max(now - prev_t, 0.001)
        busy = 100.0 * (1 - (idle - prev_idle) / max(total - prev_total, 1))
        load1, load5, _ = os.getloadavg()
        mem = {}
        with open("/proc/meminfo") as fh:
            for line in fh:
                k, v = line.split(":", 1)
                mem[k] = int(v.split()[0])
        mem_used = 100.0 * (1 - mem.get("MemAvailable", 0) / max(mem.get("MemTotal", 1), 1))
        f.write(f"{time.strftime('%H:%M:%S')},{busy:.1f},{load1:.2f},{load5:.2f},"
                f"{mem_used:.1f},{(rx-prev_rx)/dt:.0f},{(tx-prev_tx)/dt:.0f}\n")
        prev_total, prev_idle, prev_rx, prev_tx, prev_t = total, idle, rx, tx, now
    f.close()

if __name__ == "__main__":
    main()
