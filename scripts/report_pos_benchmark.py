"""CI-only reporting for the synthetic FARMI_POS_BENCH_V1 experiment."""
import json
import math
import statistics
import sys
from pathlib import Path

MARKER = "FARMI_POS_BENCH_V1 "

def report(log):
    matches = [line.split(MARKER, 1)[1] for line in log.splitlines() if MARKER in line]
    if len(matches) != 1:
        raise ValueError("Expected exactly one completed POS benchmark")
    m = json.loads(matches[0])
    if (m.get("products"), m.get("addedSyntheticImages"), m.get("samplesPerRoute"), m.get("warmupPerRoute")) != (1754, 255, 3, 1):
        raise ValueError("Unexpected benchmark configuration")
    for route in ("full", "delta"):
        values = m[route + "Ms"]
        if len(values) != 3 or any(type(x) not in (int, float) or not math.isfinite(x) or x <= 0 for x in values):
            raise ValueError("Invalid measured samples")
        if m[route + "MedianMs"] != statistics.median(values):
            raise ValueError("Median does not agree with samples")
        if type(m[route + "PayloadBytes"]) is not int or m[route + "PayloadBytes"] <= 0:
            raise ValueError("Invalid payload size")
    full, delta = m["fullMedianMs"], m["deltaMedianMs"]
    full_bytes, delta_bytes = m["fullPayloadBytes"], m["deltaPayloadBytes"]
    return "\n".join([
        "### Synthetic POS benchmark (1,754 products)",
        "",
        "| Route | Samples (ms) | Median (ms) | Estimated JSON bytes |",
        "| --- | --- | ---: | ---: |",
        f"| Full commit | {', '.join(map(str, m['fullMs']))} | {full:.3f} | {full_bytes:,} |",
        f"| POS delta | {', '.join(map(str, m['deltaMs']))} | {delta:.3f} | {delta_bytes:,} |",
        "",
        f"- Server time reduction (signed): {(1 - delta/full)*100:.2f}%.",
        f"- JSON size reduction (signed): {(1 - delta_bytes/full_bytes)*100:.2f}%.",
        "- Alternating order, one warm-up and three samples per route; identical synthetic starting state.",
        "- No timing threshold or production performance claim. Excludes HTTP, network, browser, printing, and transaction commit.",
        ""
    ])

if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: report_pos_benchmark.py SYNTHETIC_CI_LOG")
    print(report(Path(sys.argv[1]).read_text(encoding="utf-8")))
