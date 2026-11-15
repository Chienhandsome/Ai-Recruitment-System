import json
from pathlib import Path

path = Path(r"d:\DATN\Ai-Recruitment-System-Test-Deploy\audit_hcame_v4\results\improvement_experiments.json")
with path.open("r", encoding="utf-8") as f:
    data = json.load(f)

exps = data["experiments"]
print("=== SUMMARY TABLE (DOUBLE_HOLDOUT_TEST n=2124) ===")
hdr = f"{'Config':40s} | {'rho':>6s} | {'IT_r':>6s} | {'NIT_r':>6s} | {'MAE':>6s} | {'AUROC':>6s} | {'PRAUC':>6s} | {'ECE':>6s} | {'F1_g':>6s} | {'F1_p':>6s} | {'fHigh':>6s} | {'TierD':>6s} | {'TD>=75':>6s} | {'NDCG10':>6s} | {'Top1':>6s} | {'1B_r':>6s} | {'1B_N10':>6s} | {'Edge':>5s}"
print(hdr)
print("-" * len(hdr))
for name, d in exps.items():
    o = d["track1a_double_holdout_test"]["overall"]
    it = d["track1a_double_holdout_test"]["it_only"]
    nit = d["track1a_double_holdout_test"]["non_it_all"]
    b = d["track1b"]
    t3 = d["track3_edge_cases"]
    print(
        f"{name:40s} | {o['spearman_rho_vs_oracle_score']:6.4f} | {it['spearman_rho_vs_oracle_score']:6.4f} | {nit['spearman_rho_vs_oracle_score']:6.4f} | "
        f"{o['mae']:6.2f} | {o['auroc_vs_oracle_gate_pass']:6.4f} | {o['pr_auc_vs_oracle_gate_pass']:6.4f} | {o['ece_vs_rel_ge3']:6.4f} | "
        f"{o['cls_gate_aware_vs_oracle_gate']['f1']:6.4f} | {o['cls_mand_status_pass_vs_oracle_gate']['f1']:6.4f} | "
        f"{100*o['false_high_ge75_on_fail']:5.2f}% | {o['tier_d_cross_ind_mean']:6.2f} | {100*o['tier_d_cross_ind_ge75_rate']:5.2f}% | "
        f"{o['ir_ranking']['ndcg_at_10']:6.4f} | {o['ir_ranking']['top1_accuracy']:6.4f} | "
        f"{b['spearman_vs_rel']:6.4f} | {b['ndcg_at_10']:6.4f} | {t3['passed']:2d}/{t3['total']:2d}"
    )

print("\n=== EXTRA OVERALL / IT / NON-IT DETAILS & POLICY COUNTERS ===")
for name, d in exps.items():
    o = d["track1a_double_holdout_test"]["overall"]
    it = d["track1a_double_holdout_test"]["it_only"]
    nit = d["track1a_double_holdout_test"]["non_it_all"]
    print(f"{name}:")
    print(f"  elapsed={d['elapsed_seconds']}s | counters={d['policy_counters']}")
    print(f"  overall: mean={o['pred_score_mean']} (std={o['pred_score_std']}) failMean={o['mean_pred_on_oracle_fail']} passMean={o['mean_pred_on_oracle_pass']} falseMed={100*o['false_med_ge60_on_fail']:.2f}% highOnFailGate={o['high_on_fail_gate_count']} tau={o['kendall_tau_vs_oracle_grade']} r={o['pearson_r_vs_oracle_score']} relAUROC={o['auroc_vs_oracle_rel_ge3']} relPRAUC={o['pr_auc_vs_oracle_rel_ge3']} mrr={o['ir_ranking']['mrr']}")
    print(f"  IT (n={it['n']}): mean={it['pred_score_mean']} mae={it['mae']} rho={it['spearman_rho_vs_oracle_score']} fHigh={100*it['false_high_ge75_on_fail']:.2f}% tierD={it['tier_d_cross_ind_mean']} auroc={it['auroc_vs_oracle_gate_pass']} f1_g={it['cls_gate_aware_vs_oracle_gate']['f1']} ndcg10={it['ir_ranking']['ndcg_at_10']} top1={it['ir_ranking']['top1_accuracy']}")
    print(f"  Non-IT (n={nit['n']}): mean={nit['pred_score_mean']} mae={nit['mae']} rho={nit['spearman_rho_vs_oracle_score']} fHigh={100*nit['false_high_ge75_on_fail']:.2f}% tierD={nit['tier_d_cross_ind_mean']} auroc={nit['auroc_vs_oracle_gate_pass']} f1_g={nit['cls_gate_aware_vs_oracle_gate']['f1']} ndcg10={nit['ir_ranking']['ndcg_at_10']} top1={nit['ir_ranking']['top1_accuracy']}")
    for pkey in ("partial_no_edu", "partial_no_dates"):
        ps = d["track1a_double_holdout_test"][pkey]
        print(f"  {pkey} (n={ps['n']}): mean={ps['pred_score_mean']} mae={ps['mae']} rho={ps['spearman_rho_vs_oracle_score']} fHigh={100*ps['false_high_ge75_on_fail']:.2f}% ndcg10={ps['ir_ranking']['ndcg_at_10']} top1={ps['ir_ranking']['top1_accuracy']} passMean={ps['mean_pred_on_oracle_pass']}")

print("\n=== TRACK 1B MEANS BY REL LEVEL & TOP1 ===")
for name, d in exps.items():
    b = d["track1b"]
    print(f"{name:40s}: rho={b['spearman_vs_rel']:.4f} tau={b['kendall_vs_rel']:.4f} means={b['mean_by_rel_level']} ndcg10={b['ndcg_at_10']:.4f} mrr={b['mrr']:.4f} top1={b['top1_accuracy']:.4f} p@3={b['precision_at_3']:.4f}")

print("\n=== PER-INDUSTRY DOUBLE_HOLDOUT_TEST (BASELINE vs EXP-1 vs EXP-2 vs EXP-3 vs EXP-5) ===")
inds = sorted(exps["BASELINE_V4"]["track1a_double_holdout_test"]["by_industry"].keys())
cols = ["BASELINE_V4", "Exp-1_Gate_DecisionB_And_Bugs", "Exp-2_Debiased_Embed_And_Calib", "Exp-3_MultiIndustry_Taxonomy", "Exp-5_Combined_HCAME_V4_1"]
short = ["Base", "Exp1", "Exp2", "Exp3", "Exp5"]
for ind in inds:
    parts = []
    for c, s in zip(cols, short):
        m = exps[c]["track1a_double_holdout_test"]["by_industry"][ind]
        parts.append(f"{s}[r={m['spearman_rho_vs_oracle_score']:.3f},fh={100*m['false_high_ge75_on_fail']:.1f}%,td={m['tier_d_cross_ind_mean']:.1f},n10={m['ir_ranking']['ndcg_at_10']:.3f},t1={m['ir_ranking']['top1_accuracy']:.2f},mae={m['mae']:.1f}]")
    print(f"{ind:26s} (n={exps['BASELINE_V4']['track1a_double_holdout_test']['by_industry'][ind]['n']}): " + " | ".join(parts))

print("\n=== TRACK 3 EDGE DELTAS & FAILURES PER CONFIG ===")
for name, d in exps.items():
    t3 = d["track3_edge_cases"]
    delta = d["track3_delta_vs_baseline"]
    print(f"{name}: {t3['passed']}/{t3['total']} | sev={t3['failures_by_severity']} | fixed={delta.get('fixed_ids')} | regressed={delta.get('regressed_ids')}")
    for r in t3["rows"]:
        if (not r["passed"]) or r["test_id"] in set(delta.get("regressed_ids", [])):
            print(f"    -> {r['test_id']} ({r['severity']} passed={r['passed']}): score={r['overall_score']} {r['match_level']} {r['mandatory_status']} cap={r.get('mandatory_score_cap')} | {r['detail'][:140]}")
