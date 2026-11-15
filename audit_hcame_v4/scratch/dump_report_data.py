import json
from collections import Counter
from pathlib import Path

ROOT = Path(r"d:\DATN\Ai-Recruitment-System-Test-Deploy\audit_hcame_v4")

def dump_benchmark_summary():
    bs = json.loads((ROOT / "results" / "benchmark_summary.json").read_text(encoding="utf-8"))
    print("=== COLD LATENCY ===", json.dumps(bs.get("cold_uncached_latency_ms"), ensure_ascii=False))
    print("=== WARM TIMINGS ===", json.dumps(bs.get("warm_cache_timings"), ensure_ascii=False))

    t1a = bs["track_1a"]
    print("\n=== TRACK 1A OVERALL + SPLIT SUMMARY ===")
    for m, mv in t1a.items():
        print(f"MODEL={m} keys={list(mv.keys())}")
        ov = mv.get("overall", {})
        print("  overall:", {k: v for k, v in ov.items() if k not in ("cls_gate_aware_vs_oracle_gate", "cls_mand_status_pass_vs_oracle_gate")})
        print("  by_sampling_tier:", mv.get("by_sampling_tier"))
        for sp in ("DOUBLE_HOLDOUT_TEST", "DOUBLE_HOLDOUT_VAL", "DEV_CALIBRATION"):
            sp_d = (mv.get("by_holdout_split") or {}).get(sp)
            if sp_d:
                print(f"  {sp}: n={sp_d.get('n')} mean={sp_d.get('pred_score_mean')} mae={sp_d.get('mae')} rho={sp_d.get('spearman_rho_vs_oracle_score')} aucG={sp_d.get('auroc_vs_oracle_gate_pass')} prG={sp_d.get('pr_auc_vs_oracle_gate_pass')} fH={sp_d.get('false_high_ge75_on_fail')} ir={sp_d.get('ir_ranking')}")
        print("  it_vs_non_it:", mv.get("it_vs_non_it_summary"))

    hc = t1a["H_CAME_V4_OFFLINE"]
    b1 = t1a["B1_RULE_NO_EMBED"]
    print("\n=== TRACK 1A BY INDUSTRY (V4 vs B1) ===")
    for ind in sorted((hc.get("by_macro_industry") or {}).keys()):
        h = hc["by_macro_industry"][ind]
        b = (b1.get("by_macro_industry") or {}).get(ind, {})
        print(f"  IND|{ind}|n={h['n']}|V4_mean={h['pred_score_mean']}|V4_mae={h['mae']}|V4_rho={h['spearman_rho_vs_oracle_score']}|V4_aucG={h['auroc_vs_oracle_gate_pass']}|V4_fH={h['false_high_ge75_on_fail']}|V4_tierD={h['tier_d_cross_ind_mean']}|V4_tierD75={h['tier_d_cross_ind_ge75_rate']}|V4_ndcg10={h['ir_ranking']['ndcg_at_10']}|V4_top1={h['ir_ranking']['top1_accuracy']}|B1_rho={b.get('spearman_rho_vs_oracle_score')}|B1_fH={b.get('false_high_ge75_on_fail')}|B1_ndcg10={(b.get('ir_ranking') or {}).get('ndcg_at_10')}")

    print("\n=== TRACK 1A BY SENIORITY & COMPLETENESS ===")
    print("V4_seniority:", json.dumps(hc.get("by_seniority"), ensure_ascii=False))
    print("B1_seniority:", json.dumps(b1.get("by_seniority"), ensure_ascii=False))
    print("V4_completeness:", json.dumps(hc.get("by_completeness"), ensure_ascii=False))
    print("B1_completeness:", json.dumps(b1.get("by_completeness"), ensure_ascii=False))

    print("\n=== TRACK 1A 36 JOB FAMILIES (H_CAME_V4_OFFLINE) ===")
    for fam, fd in sorted((bs.get("track_1a_hcame_v4_job_families") or {}).items()):
        print(f"  FAM|{fam}|n={fd.get('n')}|mean={fd.get('pred_score_mean')}|mae={fd.get('mae')}|rho={fd.get('spearman_rho_vs_oracle_score')}|aucG={fd.get('auroc_vs_oracle_gate_pass')}|fH={fd.get('false_high_ge75_on_fail')}|tierD={fd.get('tier_d_cross_ind_mean')}|ndcg10={(fd.get('ir_ranking') or {}).get('ndcg_at_10')}|top1={(fd.get('ir_ranking') or {}).get('top1_accuracy')}")

    print("\n=== TRACK 1A ERROR FORENSICS ===")
    ef = bs.get("track_1a_error_forensics", {})
    print("summary counts:", {k: v for k, v in ef.items() if not isinstance(v, list)})
    for r in ef.get("top_30_false_highs", [])[:15]:
        print("  FH:", r)
    for r in ef.get("top_30_false_lows", [])[:15]:
        print("  FL:", r)

    print("\n=== TRACK 1B FULL ===")
    print(json.dumps(bs.get("track_1b", {}), ensure_ascii=False))


def dump_dataset_stats():
    d1a = json.loads((ROOT / "datasets" / "real_public_benchmark.json").read_text(encoding="utf-8"))
    pairs = d1a["pairs"]
    print("\n=== TRACK 1A DATASET EXACT COUNTS ===")
    print("cvs:", len(d1a["cvs"]), "jds:", len(d1a["jds"]), "pairs:", len(pairs))
    print("splits:", dict(Counter(p["holdout_split"] for p in pairs)))
    print("tiers:", dict(Counter(p["sampling_tier"] for p in pairs)))
    print("comp:", dict(Counter(p["completeness_tier"] for p in pairs)))
    print("oracle_gate:", dict(Counter(p["oracle"]["oracle_gate_status"] for p in pairs)))
    print("oracle_grade:", dict(Counter(p["oracle"]["oracle_relevance_grade"] for p in pairs)))
    print("jd seniority:", dict(Counter(j["seniority_band"] for j in d1a["jds"].values())))
    print("jd macro_industry:", dict(Counter(j["macro_industry"] for j in d1a["jds"].values())))

    d1b = json.loads((ROOT / "datasets" / "independent_test_structured.json").read_text(encoding="utf-8"))
    print("\n=== TRACK 1B DATASET EXACT COUNTS ===")
    print("top keys:", list(d1b.keys()))
    items = d1b["items"]
    print("n_items:", len(items), "item0 keys:", list(items[0].keys()))
    print("unique jds:", len({x["jd_id"] for x in items}), "unique cvs:", len({x.get("cv_id") or x.get("candidate_id") for x in items}))
    print("rel_level:", dict(Counter(x["external_relevance_level"] for x in items)))
    zero_sk_c = sum(1 for x in items if not x["evaluation_request"]["candidate_profile"]["skills"])
    zero_ex_c = sum(1 for x in items if not x["evaluation_request"]["candidate_profile"]["work_experiences"])
    zero_ed_c = sum(1 for x in items if not x["evaluation_request"]["candidate_profile"]["educations"])
    zero_sk_j = sum(1 for x in items if not x["evaluation_request"]["job"]["required_skills"])
    avg_jd_req_len = sum(len(x["evaluation_request"]["job"].get("requirements") or "") for x in items) / len(items)
    avg_cv_sum_len = sum(len((x["evaluation_request"]["candidate_profile"].get("profile") or {}).get("professional_summary") or "") for x in items) / len(items)
    print(f"sparsity: cv_no_sk={zero_sk_c}, cv_no_exp={zero_ex_c}, cv_no_edu={zero_ed_c}, jd_no_req_sk={zero_sk_j}, avg_jd_req_chars={avg_jd_req_len:.1f}, avg_cv_sum_chars={avg_cv_sum_len:.1f}")


def dump_track2():
    t2 = json.loads((ROOT / "results" / "track2_results.json").read_text(encoding="utf-8"))
    print("\n=== TRACK 2 ===")
    iw = t2["industry_wide_200cv"]
    print("200cv summary:", {k: v for k, v in iw.items() if not isinstance(v, list)})
    for key, val in iw.items():
        if isinstance(val, list):
            fails = [r for r in val if not r.get("range_ok", r.get("in_range", True))]
            print(f"200cv list key={key} len={len(val)} fails={len(fails)}")
            if val:
                print("  sample row:", val[0])
            print("  fail by cv:", dict(Counter(r.get("cv_id") for r in fails)))
            print("  fail by jd:", dict(Counter(r.get("jd_id") for r in fails)))
            for f in fails[:20]:
                print("   200cv_fail:", f)

    m15 = t2["mock_15_vn_it"]
    print("15_vn summary:", {k: v for k, v in m15.items() if not isinstance(v, list)})
    for key, val in m15.items():
        if isinstance(val, list):
            print(f"15_vn list key={key} len={len(val)}")
            for r in val:
                print("   15_vn:", r)


def dump_llm_probe():
    lp = json.loads((ROOT / "results" / "llm_adjudicator_probe.json").read_text(encoding="utf-8"))
    print("\n=== LLM PROBE ===")
    for k, v in lp.items():
        if not isinstance(v, list):
            print(f"  {k}: {v}")
        else:
            print(f"  list {k} len={len(v)}:")
            for r in v:
                print("   ", r)


def dump_edge_cases():
    er = json.loads((ROOT / "results" / "edge_case_results.json").read_text(encoding="utf-8"))
    print("\n=== EDGE CASES ===")
    print("summary:", er.get("summary") or {k: v for k, v in er.items() if not isinstance(v, list)})
    for k, v in er.items():
        if isinstance(v, list):
            print(f"list {k} len={len(v)}")
            for r in v:
                print("EC_ROW:", json.dumps(r, ensure_ascii=False))


if __name__ == "__main__":
    dump_benchmark_summary()
    dump_dataset_stats()
    dump_track2()
    dump_llm_probe()
    dump_edge_cases()
