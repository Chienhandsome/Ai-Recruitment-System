import collections
import json
from pathlib import Path

print("=== 1. DATASET MANIFEST ===")
print(Path("audit_hcame_v4/datasets/dataset_manifest.json").read_text(encoding="utf-8"))

print("\n=== 2. MANUAL AUDIT IAA ===")
print(Path("audit_hcame_v4/results/manual_audit_iaa.json").read_text(encoding="utf-8"))

print("\n=== 3. ALL 58 EDGE CASES (BASELINE TRACK 3) ===")
ec_data = json.loads(Path("audit_hcame_v4/results/edge_case_results.json").read_text(encoding="utf-8"))
print("Top keys:", list(ec_data.keys()))
for k, v in ec_data.items():
    if k not in ("rows", "results", "cases", "details"):
        print(f"  {k}: {v}")
rows = ec_data.get("rows") or ec_data.get("results") or ec_data.get("cases") or []
for r in rows:
    print(
        f"  {r.get('test_id'):9s} | grp={str(r.get('group',''))[:18]:18s} | sev={r.get('severity_if_fail'):2s} | "
        f"pass={str(r.get('passed')):5s} | sc={str(r.get('overall_score')):6s} | st={str(r.get('mandatory_status')):14s} | "
        f"{str(r.get('detail') or r.get('message') or '')[:120]}"
    )

print("\n=== 4. TRACK 2 FULL BREAKDOWN ===")
t2 = json.loads(Path("audit_hcame_v4/results/track2_results.json").read_text(encoding="utf-8"))
iw = t2.get("industry_wide_200cv", {})
print("IW metrics:", {k: v for k, v in iw.items() if k != "mismatches"})
mm = iw.get("mismatches", [])
by_cv = collections.Counter((m["cv"], m["pattern"]) for m in mm)
print("Mismatch counts by (CV, pattern):", dict(by_cv))
for m in mm:
    print(f"  {m['industry']:12s} {m['cv']:4s} ({m['pattern']:30s}): exp={m['expected_status']} [{m['min_score']},{m['max_score']}] vs act={m['actual_status']} {m['actual_score']} ({m['match_level']})")

vn = t2.get("mock_15_vn_it", {})
print("\nVN metrics:", {k: v for k, v in vn.items() if k not in ("rows", "cases", "results")})
for r in vn.get("rows") or vn.get("results") or []:
    print(" ", r)

