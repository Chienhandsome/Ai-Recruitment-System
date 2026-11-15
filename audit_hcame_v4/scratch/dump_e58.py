import json

with open("audit_hcame_v4/results/edge_case_results.json", encoding="utf-8") as f:
    d = json.load(f)

cases = d.get("results") or []
lines = [f"TOTAL: {len(cases)}, PASSED: {d.get('passed_expectation')}, FAILED: {d.get('failed_expectation')}"]
for c in cases:
    act = c.get("actual") or {}
    lines.append(
        f"{c['test_id']} | {c.get('severity_if_fail')} | {c.get('group')} "
        f"| pass={c.get('passed_audit_expectation')} | score={act.get('overall_score')} "
        f"| gate={act.get('mandatory_status')} | level={act.get('match_level')} "
        f"| {c.get('scenario','')} | note={c.get('observed_note','')} | expected={c.get('expected','')}"
    )

with open("audit_hcame_v4/scratch/edge_58_summary.txt", "w", encoding="utf-8") as out:
    out.write("\n".join(lines))
print(f"Wrote {len(cases)} rows")
