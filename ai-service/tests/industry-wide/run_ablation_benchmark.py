"""Reproducible 200-CV Multi-Sector Ablation Benchmark for SmartRecruit AI (H-CAME V4).

Evaluates 10 industries x 20 CVs (200 evaluations per configuration) deterministically
with local PhoBERT Bi-Encoder embeddings and LLM_ENABLED=false.
Saves structured outputs to ablation_metrics_summary.json and ABLATION_BENCHMARK_REPORT.md.
"""

from __future__ import annotations

from contextlib import ExitStack
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import platform
import random
import statistics
import sys
import time
from typing import Any, Callable, Dict, List, Optional, Tuple
from unittest.mock import patch

import numpy as np

# Ensure isolated, deterministic configuration before importing app singletons
os.environ["LLM_ENABLED"] = "false"

CURRENT_DIR = Path(__file__).resolve().parent
AI_SERVICE_DIR = CURRENT_DIR.parent.parent
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_DIR))

from app.schemas.matching import (  # noqa: E402
    CandidateProfilePayload,
    EvaluationRequest,
    JobPayload,
    JobWeightsConfig,
)
from app.services.matching.fraud_auditor import anti_inflation_auditor  # noqa: E402
from app.services.matching.knowledge_graph import skill_kg  # noqa: E402
from app.services.matching.late_interaction import late_interaction_scorer  # noqa: E402
from app.services.matching.matching_engine import matching_engine  # noqa: E402
from app.services.matching.semantic import semantic_matcher  # noqa: E402
from app.services.matching.temporal_engine import temporal_engine  # noqa: E402
from app.services.matching.transferable_skills import transferable_skills_engine  # noqa: E402

INDUSTRIES: List[Tuple[str, str]] = [
    ("it", "IND01 - Software / IT"),
    ("marketing", "IND02 - Digital Marketing"),
    ("sales", "IND03 - Sales / BD"),
    ("accounting", "IND04 - Accounting / Finance"),
    ("hr", "IND05 - Human Resources"),
    ("logistics", "IND06 - Logistics / Supply Chain"),
    ("design", "IND07 - Design / Creative"),
    ("data", "IND08 - Data Analytics"),
    ("engineering", "IND09 - Engineering / Mfg."),
    ("hospitality", "IND10 - Hospitality / CS"),
]

FREELANCE_MARKERS = (
    "freelance",
    "contractor",
    "self-employed",
    "tự do",
    "consultant",
    "consultancy",
    "independent",
)


def average_ranks(values: List[float]) -> List[float]:
    """Compute average 1-based ranks with proper tie handling for Spearman correlation."""
    n = len(values)
    indexed = sorted(enumerate(values), key=lambda item: item[1])
    ranks = [0.0] * n
    i = 0
    while i < n:
        j = i
        while j + 1 < n and indexed[j + 1][1] == indexed[i][1]:
            j += 1
        avg_rank = 0.5 * (i + j) + 1.0
        for k in range(i, j + 1):
            ranks[indexed[k][0]] = avg_rank
        i = j + 1
    return ranks


def pearson_corr(xs: List[float], ys: List[float]) -> float:
    """Compute Pearson correlation coefficient safely."""
    if len(xs) != len(ys) or len(xs) < 2:
        return 0.0
    mean_x = sum(xs) / len(xs)
    mean_y = sum(ys) / len(ys)
    num = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys))
    den_x = math.sqrt(sum((x - mean_x) ** 2 for x in xs))
    den_y = math.sqrt(sum((y - mean_y) ** 2 for y in ys))
    if den_x <= 1e-12 or den_y <= 1e-12:
        return 0.0
    return round(num / (den_x * den_y), 4)


def spearman_corr(xs: List[float], ys: List[float]) -> float:
    """Compute Spearman rank correlation coefficient with tie adjustment."""
    if len(xs) != len(ys) or len(xs) < 2:
        return 0.0
    return pearson_corr(average_ranks(xs), average_ranks(ys))


def percentile(sorted_vals: List[float], p: float) -> float:
    """Linear-interpolated percentile on an already sorted non-empty list."""
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return sorted_vals[0]
    k = (len(sorted_vals) - 1) * (p / 100.0)
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return sorted_vals[int(k)]
    return sorted_vals[f] * (c - k) + sorted_vals[c] * (k - f)


def load_dataset() -> List[Dict[str, Any]]:
    """Load all 200 (industry, cv_id, job, weights, candidate, expected) records deterministically."""
    records: List[Dict[str, Any]] = []
    for ind_key, ind_label in INDUSTRIES:
        ind_dir = CURRENT_DIR / ind_key
        with open(ind_dir / "jd.json", "r", encoding="utf-8") as f:
            jd_raw = json.load(f)
        with open(ind_dir / "expected.json", "r", encoding="utf-8") as f:
            expected_all = json.load(f)

        job_payload = JobPayload.model_validate(jd_raw)
        weights_cfg = JobWeightsConfig(**jd_raw["ai_weights_config"])

        for cv_num in range(1, 21):
            cv_id = f"CV{cv_num:02d}"
            with open(ind_dir / "candidates" / f"{cv_id.lower()}.json", "r", encoding="utf-8") as f:
                cand_raw = json.load(f)
            cand_payload = CandidateProfilePayload.model_validate(cand_raw)
            records.append(
                {
                    "industry_key": ind_key,
                    "industry_label": ind_label,
                    "cv_id": cv_id,
                    "candidate_name": cand_raw.get("candidate_name", cv_id),
                    "job": job_payload,
                    "weights": weights_cfg,
                    "candidate": cand_payload,
                    "expected": expected_all[cv_id],
                }
            )
    return records


def _noop_audit(candidate_profile: Any, job: Any) -> Dict[str, Any]:
    return {
        "evidence_confidence": 1.0,
        "inflation_flags": [],
        "inflation_flag_details": [],
        "audit_summary": "Ablation baseline: anti-inflation auditor disabled.",
        "is_credible": True,
    }


def _noop_velocity(work_experiences: List[Any], eval_date: Any = None) -> Dict[str, Any]:
    return {
        "velocity_score": 1.0,
        "promotion_count": 0,
        "velocity_label": "STEADY",
        "trajectory_evidence": "",
    }


def _noop_recency(
    skill_name: str, work_experiences: List[Any], projects: List[Any], eval_date: Any = None
) -> Tuple[float, str]:
    return (1.0, "Ablation baseline: temporal decay disabled.")


def _noop_maxsim(jd_clauses: List[str], candidate_passages: List[str]) -> Tuple[Optional[float], List[Dict[str, Any]]]:
    return (None, [])


def _noop_domain_compat(job_dom: str, cand_dom: str) -> float:
    return 1.0


def _noop_kg_transfer(required_skill: str, candidate_skills: List[str], domain_compat: float = 1.0) -> Tuple[float, Optional[str], str]:
    return (0.0, None, "")


def _noop_is_discrete(skill_name: str) -> bool:
    return False


def _noop_transfer_best(*args: Any, **kwargs: Any) -> None:
    return None


def _is_freelance_experience(exp: Any) -> bool:
    title = (getattr(exp, "position_title", "") or "").lower()
    company = (getattr(exp, "company_name", "") or "").lower()
    return any(tok in title or tok in company for tok in FREELANCE_MARKERS)


def _naive_hard_gate_accept(record: Dict[str, Any], response: Any) -> bool:
    """Simulate a naive hard binary ATS gate: rejects non-exact mandatory skills & freelance-only experience."""
    if response.mandatory_status == "FAIL":
        return False

    job = record["job"]
    cand = record["candidate"]

    # Reject if any mandatory skill was only satisfied via transferable/semantic fallback instead of direct evidence
    for matched in response.matched_skills or []:
        if not isinstance(matched, dict):
            continue
        is_mand = bool(matched.get("isMandatory", matched.get("is_mandatory", False)))
        source = str(matched.get("source", "")).lower()
        if is_mand and (
            "transfer" in source
            or "chuyển giao" in source
            or "semantic" in source
            or "ngữ nghĩa" in source
            or "ngầm định" in source
        ):
            return False

    # Reject if REQUIRED experience relies solely on freelance / contractor engagements
    if getattr(job, "level_requirement_mode", "ADVISORY") == "REQUIRED" and (job.required_experience_years or 0) > 0:
        work_exps = cand.work_experiences or []
        if work_exps and all(_is_freelance_experience(exp) for exp in work_exps):
            return False

    return True


def _enter_ablation_patches(
    stack: ExitStack,
    *,
    disable_kg_transfer: bool,
    disable_hcame_v4: bool,
) -> None:
    """Apply context-managed monkeypatches cleanly for an ablation configuration."""
    if disable_kg_transfer:
        stack.enter_context(patch.object(transferable_skills_engine, "evaluate_best_candidate_skill", side_effect=_noop_transfer_best))
        stack.enter_context(patch.object(skill_kg, "compute_domain_compatibility", side_effect=_noop_domain_compat))
        stack.enter_context(patch.object(skill_kg, "get_transferability", side_effect=_noop_kg_transfer))
        stack.enter_context(patch.object(skill_kg, "is_discrete_entity", side_effect=_noop_is_discrete))
    if disable_hcame_v4:
        stack.enter_context(patch.object(anti_inflation_auditor, "audit_profile", side_effect=_noop_audit))
        stack.enter_context(patch.object(temporal_engine, "calculate_career_velocity", side_effect=_noop_velocity))
        stack.enter_context(patch.object(temporal_engine, "calculate_skill_recency", side_effect=_noop_recency))
        stack.enter_context(patch.object(late_interaction_scorer, "compute_clause_maxsim", side_effect=_noop_maxsim))


def evaluate_config(
    config_id: str,
    label: str,
    records: List[Dict[str, Any]],
    *,
    flat_weights: bool = False,
    disable_kg_transfer: bool = False,
    disable_hcame_v4: bool = False,
    clear_global_cache: bool = False,
    decision_fn: Callable[[Dict[str, Any], Any], bool],
) -> Dict[str, Any]:
    """Execute one benchmark pass over all 200 CVs and return detailed metrics."""
    semantic_matcher.clear_cache()
    if clear_global_cache:
        semantic_matcher._global_cache.clear()

    latencies_ms: List[float] = []
    pass_scores: List[float] = []
    fail_scores: List[float] = []
    pred_scores: List[float] = []
    target_midpoints: List[float] = []
    range_hits = 0

    tp = fp = tn = fn = 0
    per_industry: Dict[str, Dict[str, Any]] = {
        ind_key: {"label": ind_label, "tp": 0, "fp": 0, "tn": 0, "fn": 0, "pass_scores": [], "fail_scores": []}
        for ind_key, ind_label in INDUSTRIES
    }
    anomalies: List[Dict[str, Any]] = []

    with ExitStack() as stack:
        _enter_ablation_patches(
            stack,
            disable_kg_transfer=disable_kg_transfer,
            disable_hcame_v4=disable_hcame_v4,
        )
        for rec in records:
            weights = (
                JobWeightsConfig(skills=25, experience=25, education=25, other=25)
                if flat_weights
                else rec["weights"]
            )
            req = EvaluationRequest(
                application_id=f"{config_id}-{rec['industry_key']}-{rec['cv_id'].lower()}",
                candidate_profile=rec["candidate"],
                job=rec["job"],
                weights=weights,
            )

            t0 = time.perf_counter()
            res = matching_engine.evaluate(req)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            latencies_ms.append(elapsed_ms)

            exp = rec["expected"]
            truth_pass = exp["expected_mandatory_status"] == "PASS"
            pred_pass = decision_fn(rec, res)
            score = float(res.overall_score)
            midpoint = 0.5 * (float(exp["min_score"]) + float(exp["max_score"]))

            pred_scores.append(score)
            target_midpoints.append(midpoint)
            if float(exp["min_score"]) <= score <= float(exp["max_score"]):
                range_hits += 1

            ind_bucket = per_industry[rec["industry_key"]]
            if truth_pass:
                pass_scores.append(score)
                ind_bucket["pass_scores"].append(score)
                if pred_pass:
                    tp += 1
                    ind_bucket["tp"] += 1
                else:
                    fn += 1
                    ind_bucket["fn"] += 1
                    anomalies.append(
                        {
                            "kind": "FN",
                            "industry": rec["industry_key"],
                            "cv_id": rec["cv_id"],
                            "pattern": exp.get("pattern_name", ""),
                            "score": score,
                            "mandatory_status": res.mandatory_status,
                            "failures": [
                                f.get("requirement") if isinstance(f, dict) else str(f)
                                for f in (res.mandatory_failures or [])
                            ],
                        }
                    )
            else:
                fail_scores.append(score)
                ind_bucket["fail_scores"].append(score)
                if pred_pass:
                    fp += 1
                    ind_bucket["fp"] += 1
                    anomalies.append(
                        {
                            "kind": "FP",
                            "industry": rec["industry_key"],
                            "cv_id": rec["cv_id"],
                            "pattern": exp.get("pattern_name", ""),
                            "score": score,
                            "mandatory_status": res.mandatory_status,
                        }
                    )
                else:
                    tn += 1
                    ind_bucket["tn"] += 1

    total = tp + fp + tn + fn
    acc = (tp + tn) / total if total else 0.0
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    fpr = fp / (fp + tn) if (fp + tn) else 0.0
    fnr = fn / (fn + tp) if (fn + tp) else 0.0

    mean_pass = sum(pass_scores) / len(pass_scores) if pass_scores else 0.0
    mean_fail = sum(fail_scores) / len(fail_scores) if fail_scores else 0.0
    mae_mid = sum(abs(p - t) for p, t in zip(pred_scores, target_midpoints)) / len(pred_scores)

    sorted_lat = sorted(latencies_ms)
    p50_ms = percentile(sorted_lat, 50.0)
    p95_ms = percentile(sorted_lat, 95.0)
    mean_ms = sum(sorted_lat) / len(sorted_lat) if sorted_lat else 0.0

    ind_summary = {
        k: {
            "label": v["label"],
            "tp": v["tp"],
            "fp": v["fp"],
            "tn": v["tn"],
            "fn": v["fn"],
            "accuracy_pct": round((v["tp"] + v["tn"]) / 20.0 * 100.0, 2),
            "mean_pass": round(sum(v["pass_scores"]) / len(v["pass_scores"]), 2),
            "mean_fail": round(sum(v["fail_scores"]) / len(v["fail_scores"]), 2),
        }
        for k, v in per_industry.items()
    }

    return {
        "config_id": config_id,
        "label": label,
        "total_evaluations": total,
        "confusion_matrix": {"tp": tp, "fp": fp, "tn": tn, "fn": fn},
        "accuracy_pct": round(acc * 100.0, 2),
        "precision_pct": round(precision * 100.0, 2),
        "recall_pct": round(recall * 100.0, 2),
        "f1_pct": round(f1 * 100.0, 2),
        "fpr_pct": round(fpr * 100.0, 2),
        "fnr_pct": round(fnr * 100.0, 2),
        "mean_pass_score": round(mean_pass, 2),
        "mean_fail_score": round(mean_fail, 2),
        "separation_gap": round(mean_pass - mean_fail, 2),
        "pass_min": round(min(pass_scores), 2),
        "pass_max": round(max(pass_scores), 2),
        "fail_min": round(min(fail_scores), 2),
        "fail_max": round(max(fail_scores), 2),
        "mae_vs_midpoint": round(mae_mid, 2),
        "pearson_r_vs_midpoint": pearson_corr(pred_scores, target_midpoints),
        "spearman_rho_vs_midpoint": spearman_corr(pred_scores, target_midpoints),
        "range_compliance_pct": round(range_hits / total * 100.0, 2),
        "latency_ms": {
            "mean": round(mean_ms, 2),
            "p50": round(p50_ms, 2),
            "p95": round(p95_ms, 2),
            "min": round(sorted_lat[0], 2),
            "max": round(sorted_lat[-1], 2),
        },
        "per_industry": ind_summary,
        "anomalies": anomalies[:20],
        "anomaly_count": len(anomalies),
    }


def write_markdown_report(summary: Dict[str, Any], out_path: Path) -> None:
    """Write human-readable benchmark report strictly from measured summary data."""
    lines = [
        "# SmartRecruit AI — 200-CV Multi-Sector Ablation Benchmark Report",
        "",
        f"- **Timestamp (UTC)**: `{summary['timestamp_utc']}`",
        f"- **Dataset**: `{summary['dataset_size']}` CVs across `{summary['industries_count']}` industries (50 PASS / 150 FAIL)",
        f"- **Embedding Model**: `{summary['embedding_model']}` (`LLM_ENABLED=false`, deterministic seed=42)",
        f"- **Environment**: Python `{summary['environment']['python']}`, Platform `{summary['environment']['platform']}`",
        (
            f"- **Config D Uncached CPU Vector Latency**: Mean `{summary['cold_vector_latency_ms']['mean']:.2f} ms`, "
            f"P50 `{summary['cold_vector_latency_ms']['p50']:.2f} ms`, P95 `{summary['cold_vector_latency_ms']['p95']:.2f} ms` "
            "(table columns below report warm-LRU cache latency for apples-to-apples algorithmic overhead comparison)"
        ),
        "",
        "## Ablation Comparison Table",
        "",
        "| Config | Accuracy | Precision | Recall | F1 | FPR | FNR | Mean PASS | Mean FAIL | Gap | MAE | Spearman rho | P50 (ms) | P95 (ms) |",
        "| :--- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |",
    ]
    for cfg in summary["configurations"]:
        lines.append(
            f"| {cfg['label']} | {cfg['accuracy_pct']:.2f}% | {cfg['precision_pct']:.2f}% | "
            f"{cfg['recall_pct']:.2f}% | {cfg['f1_pct']:.2f}% | {cfg['fpr_pct']:.2f}% | "
            f"{cfg['fnr_pct']:.2f}% | {cfg['mean_pass_score']:.2f} | {cfg['mean_fail_score']:.2f} | "
            f"{cfg['separation_gap']:.2f} | {cfg['mae_vs_midpoint']:.2f} | "
            f"{cfg['spearman_rho_vs_midpoint']:.4f} | {cfg['latency_ms']['p50']:.2f} | {cfg['latency_ms']['p95']:.2f} |"
        )

    lines.extend(["", "## Full Config D (Orthogonal Mandatory Gate) Per-Industry Breakdown", ""])
    lines.append("| Industry | PASS (TP/5) | FAIL Correctly Rejected (TN/15) | FP | FN | Mean PASS | Mean FAIL | Gate Acc |")
    lines.append("| :--- | --: | --: | --: | --: | --: | --: | --: |")
    full_cfg = summary["configurations"][-1]
    for ind_key, _ in INDUSTRIES:
        ind = full_cfg["per_industry"][ind_key]
        lines.append(
            f"| {ind['label']} | {ind['tp']}/5 | {ind['tn']}/15 | {ind['fp']} | {ind['fn']} | "
            f"{ind['mean_pass']:.2f} | {ind['mean_fail']:.2f} | {ind['accuracy_pct']:.1f}% |"
        )

    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    random.seed(42)
    np.random.seed(42)

    records = load_dataset()
    assert len(records) == 200, f"Expected 200 records, got {len(records)}"

    # Warmup model and static ESCO taxonomy embeddings once before timing runs
    warmup_req = EvaluationRequest(
        application_id="warmup",
        candidate_profile=records[0]["candidate"],
        job=records[0]["job"],
        weights=records[0]["weights"],
    )
    _ = matching_engine.evaluate(warmup_req)

    threshold_gate = lambda _rec, res: float(res.overall_score) >= 75.0
    orthogonal_gate = lambda _rec, res: res.mandatory_status in ("PASS", "CONDITIONAL_PASS", "NOT_APPLICABLE")

    # Measure true uncached-vector CPU latency for Config D first (which also warms up LRU vector cache cleanly)
    d_cold = evaluate_config(
        "D_cold_vector_cpu",
        "D (Uncached Vector CPU): Full SmartRecruit AI",
        records,
        flat_weights=False,
        disable_kg_transfer=False,
        disable_hcame_v4=False,
        clear_global_cache=True,
        decision_fn=orthogonal_gate,
    )

    configs = [
        evaluate_config(
            "A0_flat_bi_encoder",
            "A0: Flat 25% Bi-Encoder (No KG, No V4, No Gate)",
            records,
            flat_weights=True,
            disable_kg_transfer=True,
            disable_hcame_v4=True,
            clear_global_cache=False,
            decision_fn=threshold_gate,
        ),
        evaluate_config(
            "A_baseline",
            "A: Weighted Rule + Naive Bi-Encoder (No Gate)",
            records,
            flat_weights=False,
            disable_kg_transfer=True,
            disable_hcame_v4=True,
            clear_global_cache=False,
            decision_fn=threshold_gate,
        ),
        evaluate_config(
            "B_kg_transfer",
            "B: + Directed Transfer & ESCO KG (No Gate)",
            records,
            flat_weights=False,
            disable_kg_transfer=False,
            disable_hcame_v4=True,
            clear_global_cache=False,
            decision_fn=threshold_gate,
        ),
        evaluate_config(
            "C_hcame_no_gate",
            "C1: + H-CAME V4 Temporal/MaxSim/Auditor (No Gate)",
            records,
            flat_weights=False,
            disable_kg_transfer=False,
            disable_hcame_v4=False,
            clear_global_cache=False,
            decision_fn=threshold_gate,
        ),
        evaluate_config(
            "C_naive_hard_gate",
            "C2: + H-CAME V4 + Naive Hard Binary Gate",
            records,
            flat_weights=False,
            disable_kg_transfer=False,
            disable_hcame_v4=False,
            clear_global_cache=False,
            decision_fn=_naive_hard_gate_accept,
        ),
        evaluate_config(
            "D_full_smartrecruit",
            "D: Full SmartRecruit AI (+ Orthogonal Mandatory Gate)",
            records,
            flat_weights=False,
            disable_kg_transfer=False,
            disable_hcame_v4=False,
            clear_global_cache=False,
            decision_fn=orthogonal_gate,
        ),
    ]

    summary = {
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        "dataset_size": len(records),
        "industries_count": len(INDUSTRIES),
        "embedding_model": str(getattr(semantic_matcher, "_model_name", "unknown")),
        "llm_enabled": False,
        "seed": 42,
        "environment": {
            "python": platform.python_version(),
            "platform": platform.platform(),
            "cpu_count": os.cpu_count(),
        },
        "cold_vector_latency_ms": d_cold["latency_ms"],
        "configurations": configs,
    }

    json_out = CURRENT_DIR / "ablation_metrics_summary.json"
    md_out = CURRENT_DIR / "ABLATION_BENCHMARK_REPORT.md"
    json_out.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    write_markdown_report(summary, md_out)

    print("\n=== ABLATION BENCHMARK COMPLETE ===")
    print(
        f"D_cold_vector_cpu: Mean={d_cold['latency_ms']['mean']}ms "
        f"P50={d_cold['latency_ms']['p50']}ms P95={d_cold['latency_ms']['p95']}ms"
    )
    for cfg in configs:
        cm = cfg["confusion_matrix"]
        print(
            f"{cfg['config_id']}: Acc={cfg['accuracy_pct']}% F1={cfg['f1_pct']}% "
            f"FPR={cfg['fpr_pct']}% FNR={cfg['fnr_pct']}% "
            f"(TP={cm['tp']} FP={cm['fp']} TN={cm['tn']} FN={cm['fn']}) "
            f"PASS={cfg['mean_pass_score']} FAIL={cfg['mean_fail_score']} "
            f"MAE={cfg['mae_vs_midpoint']} rho={cfg['spearman_rho_vs_midpoint']} "
            f"P50={cfg['latency_ms']['p50']}ms P95={cfg['latency_ms']['p95']}ms"
        )


if __name__ == "__main__":
    main()

