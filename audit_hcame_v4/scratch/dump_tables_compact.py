import json
from collections import Counter
from pathlib import Path

ROOT = Path(r"d:\DATN\Ai-Recruitment-System-Test-Deploy\audit_hcame_v4")

bs = json.loads((ROOT / "results" / "benchmark_summary.json").read_text(encoding="utf-8"))
t1a = bs["track_1a"]
print("=== TRACK 1A MODELS SUMMARY (OVERALL / TEST / VAL / DEV / IT / NON-IT / LOIO) ===")
for m, mv in t1a.items():
    ov = mv["overall"]
    ts = mv.get("double_holdout_test") or {}
    vl = mv.get("double_holdout_val") or {}
    dv = mv.get("dev_calibration") or {}
    it = mv.get("it_only") or {}
    nit = mv.get("non_it_all") or {}
    lo = mv.get("loio_spearman_min_max_mean") or {}
    print(f"\nMODEL: {m} (thr={mv.get('threshold_used_for_cls')})")
    for tag, d in [("OVERALL", ov), ("TEST", ts), ("VAL", vl), ("DEV", dv), ("IT", it), ("NON_IT", nit)]:
        if d:
            ir = d.get("ir_ranking") or {}
            cls_g = d.get("cls_score_ge_thr_vs_oracle_gate") or {}
            cls_ga = d.get("cls_gate_aware_vs_oracle_gate") or {}
            print(f"  {tag:7s}: n={d['n']} mean={d['pred_score_mean']} std={d['pred_score_std']} bias={d['score_bias_pred_minus_oracle']} mae={d['mae']} rmse={d['rmse']} rho={d['spearman_rho_vs_oracle_score']} r={d['pearson_r_vs_oracle_score']} tau={d['kendall_tau_vs_oracle_grade']} aucG={d['auroc_vs_oracle_gate_pass']} prG={d['pr_auc_vs_oracle_gate_pass']} aucR3={d['auroc_vs_oracle_rel_ge3']} prR3={d['pr_auc_vs_oracle_rel_ge3']} eceR3={d['ece_vs_rel_ge3']} fH={d['false_high_ge75_on_fail']} fM={d['false_med_ge60_on_fail']} mFail={d['mean_pred_on_oracle_fail']} mPass={d['mean_pred_on_oracle_pass']} tierD={d['tier_d_cross_ind_mean']} tD60={d['tier_d_cross_ind_ge60_rate']} tD75={d['tier_d_cross_ind_ge75_rate']} | ir(mrr={ir.get('mrr')} n5={ir.get('ndcg_at_5')} n10={ir.get('ndcg_at_10')} p3={ir.get('precision_at_3')} r5={ir.get('recall_at_5')} top1={ir.get('top1_max_grade_acc')} conc={ir.get('pairwise_concordance')}) | f1={cls_g.get('f1')} gaF1={cls_ga.get('f1')}")
    print(f"  IT_DIFF: bias_diff={mv.get('it_bias_minus_non_it_bias')} fpr_diff={mv.get('it_fpr_minus_non_it_fpr')} loio={lo}")

print("\n=== TRACK 1A 12 INDUSTRIES (H_CAME_V4_OFFLINE vs B1) ===")
v4_ind = t1a["H_CAME_V4_OFFLINE"]["by_industry"]
b1_ind = t1a["B1_RULE_NO_EMBED"]["by_industry"]
for ind in sorted(v4_ind.keys()):
    h = v4_ind[ind]
    b = b1_ind[ind]
    ir_h = h["ir_ranking"]
    ir_b = b["ir_ranking"]
    print(f"  {ind}: n={h['n']} | V4 mean={h['pred_score_mean']} mae={h['mae']} rho={h['spearman_rho_vs_oracle_score']} aucG={h['auroc_vs_oracle_gate_pass']} fH={h['false_high_ge75_on_fail']} tD={h['tier_d_cross_ind_mean']} tD75={h['tier_d_cross_ind_ge75_rate']} n10={ir_h['ndcg_at_10']} top1={ir_h['top1_max_grade_acc']} | B1 mean={b['pred_score_mean']} mae={b['mae']} rho={b['spearman_rho_vs_oracle_score']} aucG={b['auroc_vs_oracle_gate_pass']} fH={b['false_high_ge75_on_fail']} tD={b['tier_d_cross_ind_mean']} n10={ir_b['ndcg_at_10']} top1={ir_b['top1_max_grade_acc']}")

print("\n=== H_CAME_V4_OFFLINE & A2 BY SAMPLING TIER ===")
for m in ("A2_PLUS_TRANSFER_KG", "H_CAME_V4_OFFLINE"):
    print("TIER:", m)
    for t, td in t1a[m]["by_sampling_tier"].items():
        print(f"  {t}: n={td['n']} mean={td['pred_score_mean']} mae={td['mae']} rho={td['spearman_rho_vs_oracle_score']} aucG={td['auroc_vs_oracle_gate_pass']} fH={td['false_high_ge75_on_fail']} mFail={td['mean_pred_on_oracle_fail']} mPass={td['mean_pred_on_oracle_pass']} n10={td['ir_ranking']['ndcg_at_10']}")

print("\n=== TRACK 2 ALL 39 MISMATCHES ===")
t2 = json.loads((ROOT / "results" / "track2_results.json").read_text(encoding="utf-8"))
mm = t2["industry_wide_200cv"]["mismatches"]
print("by_cv:", dict(Counter(r["cv"] for r in mm)))
print("by_pattern:", dict(Counter(r["pattern"] for r in mm)))
print("by_industry:", dict(Counter(r["industry"] for r in mm)))
for r in mm:
    print("  MM:", r)

