import json
from pathlib import Path

with Path("audit_hcame_v4/results/benchmark_summary.json").open("r", encoding="utf-8") as f:
    data = json.load(f)

t1a = data["track_1a"]
splits = ["overall", "dev_calibration", "double_holdout_val", "double_holdout_test", "it_only", "non_it_all"]

print("=== 1. TRACK 1A ALL MODELS x SPLITS ===")
for mname, mdata in t1a.items():
    print(f"\nMODEL: {mname} (thr={mdata.get('threshold_used_for_cls')})")
    for sp in splits:
        s = mdata.get(sp, {})
        if not s:
            continue
        ir = s.get("ir_ranking", {})
        c_ga = s.get("cls_gate_aware_vs_oracle_gate", {})
        c_ms = s.get("cls_mand_status_pass_vs_oracle_gate", {})
        c_thr = s.get("cls_score_ge_thr_vs_oracle_gate", {})
        print(
            f"  {sp:20s} n={s['n']:4d} pred={s['pred_score_mean']:5.2f}(sd={s['pred_score_std']:5.2f}) "
            f"oracle={s['oracle_score_mean']:5.2f} bias={s['score_bias_pred_minus_oracle']:+6.2f} "
            f"mae={s['mae']:5.2f} rmse={s['rmse']:5.2f} "
            f"rho={s['spearman_rho_vs_oracle_score']:.4f} r={s['pearson_r_vs_oracle_score']:.4f} tau={s['kendall_tau_vs_oracle_grade']:.4f} "
            f"aucG={s['auroc_vs_oracle_gate_pass']:.4f} prG={s['pr_auc_vs_oracle_gate_pass']:.4f} "
            f"aucR3={s['auroc_vs_oracle_rel_ge3']:.4f} prR3={s['pr_auc_vs_oracle_rel_ge3']:.4f} "
            f"eceG={s['ece_vs_gate_pass']:.4f} eceR3={s['ece_vs_rel_ge3']:.4f} "
            f"fH={s['false_high_ge75_on_fail']:.4f} fM={s['false_med_ge60_on_fail']:.4f} "
            f"tierD={s['tier_d_cross_ind_mean']:5.2f}(>=60:{s['tier_d_cross_ind_ge60_rate']:.4f},>=75:{s['tier_d_cross_ind_ge75_rate']:.4f}) "
            f"ndcg10={ir.get('ndcg_at_10', 0):.4f} ndcg5={ir.get('ndcg_at_5', 0):.4f} mrr={ir.get('mrr', 0):.4f} top1={ir.get('top1_max_grade_acc', 0):.4f} conc={ir.get('pairwise_concordance', 0):.4f} "
            f"gaF1={c_ga.get('f1', 0):.4f}(P={c_ga.get('precision', 0):.4f},R={c_ga.get('recall', 0):.4f}) "
            f"msF1={c_ms.get('f1', 0):.4f} thrF1={c_thr.get('f1', 0):.4f}"
        )
    loio = mdata.get("loio", {})
    if loio:
        print("  LOIO:", json.dumps(loio))

print("\n=== 2. TRACK 1A BY INDUSTRY (ALL MODELS BRIEF + B1 vs HCAME FULL) ===")
for mname in ["B0_TFIDF", "B2_EMBEDDING_ONLY", "B1_RULE_NO_EMBED", "A1_RULE_PLUS_EMBED", "A2_PLUS_TRANSFER_KG", "H_CAME_V4_OFFLINE"]:
    mdata = t1a.get(mname, {})
    by_ind = mdata.get("by_industry", {})
    print(f"\n-- Industry breakdown for {mname} --")
    for ind, s in sorted(by_ind.items()):
        ir = s.get("ir_ranking", {})
        c_ga = s.get("cls_gate_aware_vs_oracle_gate", {})
        print(
            f"  {ind:30s} n={s['n']:3d} pred={s['pred_score_mean']:5.2f} oracle={s['oracle_score_mean']:5.2f} "
            f"mae={s['mae']:5.2f} rho={s['spearman_rho_vs_oracle_score']:.4f} aucG={s.get('auroc_vs_oracle_gate_pass')} "
            f"fH={s['false_high_ge75_on_fail']:.4f} fM={s['false_med_ge60_on_fail']:.4f} "
            f"tierD={s['tier_d_cross_ind_mean']:5.2f}(>=75:{s['tier_d_cross_ind_ge75_rate']:.4f}) "
            f"ndcg10={ir.get('ndcg_at_10', 0):.4f} top1={ir.get('top1_max_grade_acc', 0):.4f} gaF1={c_ga.get('f1', 0):.4f}"
        )

print("\n=== 3. TRACK 1A BY SENIORITY & COMPLETENESS (B1 vs H_CAME_V4_OFFLINE) ===")
for mname in ["B1_RULE_NO_EMBED", "H_CAME_V4_OFFLINE"]:
    mdata = t1a[mname]
    print(f"\n-- {mname} BY_SENIORITY --")
    for k, s in sorted(mdata.get("by_seniority", {}).items()):
        ir = s.get("ir_ranking", {})
        print(
            f"  {k:20s} n={s['n']:4d} pred={s['pred_score_mean']:5.2f} mae={s['mae']:5.2f} "
            f"rho={s['spearman_rho_vs_oracle_score']:.4f} aucG={s.get('auroc_vs_oracle_gate_pass')} "
            f"fH={s['false_high_ge75_on_fail']:.4f} ndcg10={ir.get('ndcg_at_10', 0):.4f} top1={ir.get('top1_max_grade_acc', 0):.4f}"
        )
    print(f"\n-- {mname} BY_COMPLETENESS --")
    for k, s in sorted(mdata.get("by_completeness", {}).items()):
        print(
            f"  {k:20s} n={s['n']:4d} pred={s['pred_score_mean']:5.2f} mae={s['mae']:5.2f} "
            f"rho={s['spearman_rho_vs_oracle_score']:.4f} aucG={s.get('auroc_vs_oracle_gate_pass')} "
            f"fH={s['false_high_ge75_on_fail']:.4f} fM={s['false_med_ge60_on_fail']:.4f}"
        )

print("\n=== 4. H_CAME_V4_OFFLINE BY 36 JOB FAMILIES ===")
for jf, s in sorted(data.get("track_1a_hcame_v4_job_families", {}).items()):
    ir = s.get("ir_ranking", {})
    print(
        f"  {jf:58s} n={s['n']:3d} pred={s['pred_score_mean']:5.2f} orc={s['oracle_score_mean']:5.2f} "
        f"mae={s['mae']:5.2f} rho={s['spearman_rho_vs_oracle_score']:.4f} aucG={s.get('auroc_vs_oracle_gate_pass')} "
        f"fH={s['false_high_ge75_on_fail']:.4f} ndcg10={ir.get('ndcg_at_10', 0):.4f} top1={ir.get('top1_max_grade_acc', 0):.4f}"
    )

print("\n=== 5. TRACK 1A ERROR FORENSICS ===")
ef = data.get("track_1a_error_forensics", {})
print("Counts:", {k: v for k, v in ef.items() if not isinstance(v, list)})
print("Top 15 False Highs:")
for row in ef.get("top_30_false_highs", [])[:15]:
    print(" ", row)
print("Top 15 False Lows:")
for row in ef.get("top_30_false_lows", [])[:15]:
    print(" ", row)
print("All 30 False High CV/JD industries breakdown:")
fh30 = ef.get("top_30_false_highs", [])
fl30 = ef.get("top_30_false_lows", [])
print("FH30 oracle_failures:", [r.get("oracle_failures") for r in fh30])
print("FL30 oracle_score / pred_score / pred_gate / pred_failures:")
for r in fl30:
    print(" ", r)
