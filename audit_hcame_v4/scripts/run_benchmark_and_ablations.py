"""
Comprehensive Multi-Industry Benchmark, Baselines & Ablation Suite (Phase 6) for H-CAME V4.

Evaluates 7 configurations across:
  - Track 1A: 5,364 real public CV-JD pairs across 12 industries (Kaggle Resume.csv x HuggingFace real_jobs.csv)
              with strict Double Holdout Test (2,124 pairs), Dev/Val splits, Job Families, Seniority,
              Completeness, and Independent Rubric Oracle.
  - Track 1B: 380 external Gemini-validated CV-JD pairs (97 JDs) from independent_test.csv.
  - Track 2: Existing repo synthetic benchmarks (200 industry-wide CVs + 15 Vietnamese IT mock requests).

Outputs:
  - audit_hcame_v4/results/benchmark_summary.json
  - audit_hcame_v4/results/track1a_predictions.json
  - audit_hcame_v4/results/track1b_predictions.json
  - audit_hcame_v4/results/track2_results.json

NOTE: Zero production code is modified. All ablations use in-memory monkeypatching.
"""

from __future__ import annotations

import collections
import copy
import ctypes
import datetime as dt
import gc
import json
import logging
import math
import os
import sys
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

os.environ.setdefault("OMP_NUM_THREADS", "2")
os.environ.setdefault("MKL_NUM_THREADS", "2")
os.environ.setdefault("OPENBLAS_NUM_THREADS", "2")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

import numpy as np
import torch
from scipy.stats import kendalltau, pearsonr, spearmanr
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import average_precision_score, ndcg_score, roc_auc_score
from sklearn.metrics.pairwise import cosine_similarity

ROOT_DIR = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT_DIR / "ai-service"))

from app.core.config import settings
settings.llm_enabled = False

import app.services.matching.semantic as semantic_mod
import app.services.matching.generic_matcher as gm_mod
from app.schemas.matching import EvaluationRequest
from app.services.matching.matching_engine import matching_engine
from app.services.matching.semantic import semantic_matcher
from app.services.matching.knowledge_graph import skill_kg
from app.services.matching.transferable_skills import transferable_skills_engine
from app.services.matching.late_interaction import late_interaction_scorer

# Expand semantic embedding cache cleanly in-process (verified bit-identical on 15 pairs)
semantic_mod.MAX_EMBEDDING_CACHE_SIZE = 150000

AUDIT_DIR = ROOT_DIR / "audit_hcame_v4"
DATASET_DIR = AUDIT_DIR / "datasets"
RESULTS_DIR = AUDIT_DIR / "results"
SCRATCH_DIR = AUDIT_DIR / "scratch"


def _proc_pm_mb() -> float:
    try:
        from ctypes import wintypes
        class _PMC(ctypes.Structure):
            _fields_ = [
                ("cb", wintypes.DWORD),
                ("PageFaultCount", wintypes.DWORD),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
            ]
        k32 = ctypes.windll.kernel32
        k32.GetCurrentProcess.restype = wintypes.HANDLE
        k32.K32GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.POINTER(_PMC), wintypes.DWORD]
        k32.K32GetProcessMemoryInfo.restype = wintypes.BOOL
        pmc = _PMC()
        pmc.cb = ctypes.sizeof(_PMC)
        if k32.K32GetProcessMemoryInfo(k32.GetCurrentProcess(), ctypes.byref(pmc), pmc.cb):
            return round(pmc.PagefileUsage / (1024 * 1024), 1)
    except Exception:
        pass
    return -1.0


def _safe_encode_texts(
    model: Any,
    texts: List[str],
    batch_size: int = 16,
    chunk_size: int = 256,
    label: str = "encode",
) -> np.ndarray:
    if not texts:
        return np.zeros((0, 768), dtype=np.float32)
    n = len(texts)
    order = sorted(range(n), key=lambda i: len(texts[i]))
    out = np.empty((n, 768), dtype=np.float32)
    t0 = time.perf_counter()
    with torch.inference_mode():
        for chunk_idx, start in enumerate(range(0, n, chunk_size), 1):
            end = min(start + chunk_size, n)
            idxs = order[start:end]
            sub = [texts[i] for i in idxs]
            bs = 32 if len(sub[-1]) <= 150 else batch_size
            vecs = model.encode(
                sub,
                batch_size=bs,
                convert_to_numpy=True,
                normalize_embeddings=True,
                show_progress_bar=False,
            )
            arr = np.asarray(vecs, dtype=np.float32)
            for pos, vec in zip(idxs, arr):
                out[pos] = vec
            del vecs, arr
            if (chunk_idx % 4 == 0) or (end == n):
                gc.collect()
                if n >= 500:
                    el = time.perf_counter() - t0
                    rate = end / max(el, 1e-6)
                    print(
                        f"    [{label}] {end}/{n} ({100.0 * end / n:.1f}%) | {rate:.1f} txt/s | PM={_proc_pm_mb()}MB",
                        flush=True,
                    )
    return out


def _silence_ai_loggers() -> None:
    for name in (
        "ai_matching",
        "ai_matching.semantic",
        "ai_matching.generic",
        "ai_matching.score",
        "ai_matching.llm",
    ):
        logging.getLogger(name).setLevel(logging.ERROR)


def build_track1a_requests(ds1a: Dict[str, Any]) -> Tuple[List[Dict[str, Any]], List[EvaluationRequest]]:
    cvs = ds1a["cvs"]
    jds = ds1a["jds"]
    eval_date = ds1a["metadata"]["evaluation_date"]
    pair_meta: List[Dict[str, Any]] = []
    reqs: List[EvaluationRequest] = []
    for p in ds1a["pairs"]:
        c = cvs[p["candidate_id"]]
        j = jds[p["jd_id"]]
        payload = {
            "application_id": p["pair_id"],
            "schema_version": 2,
            "evaluation_date": eval_date,
            "candidate_profile": c["profile"],
            "job": j["job_payload"],
            "weights": {"skills": 40.0, "experience": 30.0, "education": 15.0, "other": 15.0},
        }
        reqs.append(EvaluationRequest.model_validate(payload))
        pair_meta.append(p)
    return pair_meta, reqs


def _text_cv(c_prof: Dict[str, Any]) -> str:
    det = c_prof.get("profile") or {}
    skills = ", ".join(s.get("skill_name", "") for s in c_prof.get("skills", []))
    exps = " ".join(
        f"{e.get('position_title', '')} {e.get('description', '')}"
        for e in c_prof.get("work_experiences", [])
    )
    edus = " ".join(
        f"{e.get('degree', '') or ''} {e.get('major', '') or ''}"
        for e in c_prof.get("educations", [])
    )
    return f"{det.get('desired_title', '')}. {det.get('professional_summary', '')}. Skills: {skills}. Experience: {exps}. Education: {edus}".strip()


def _text_jd(j_pay: Dict[str, Any]) -> str:
    req_sk = ", ".join(s.get("skill_name", "") for s in j_pay.get("required_skills", []))
    return f"{j_pay.get('title', '')}. Skills: {req_sk}. {j_pay.get('requirements', '') or ''} {j_pay.get('description', '') or ''}".strip()


def safe_corr(fn: Callable, a: np.ndarray, b: np.ndarray) -> Optional[float]:
    if len(a) < 3 or np.std(a) < 1e-12 or np.std(b) < 1e-12:
        return None
    res = fn(a, b)
    val = getattr(res, "statistic", None)
    if val is None:
        val = res[0]
    if val is None or math.isnan(float(val)):
        return None
    return round(float(val), 4)


def safe_roc_auc(y_true: np.ndarray, y_score: np.ndarray) -> Optional[float]:
    if len(np.unique(y_true)) < 2:
        return None
    return round(float(roc_auc_score(y_true, y_score)), 4)


def safe_pr_auc(y_true: np.ndarray, y_score: np.ndarray) -> Optional[float]:
    if len(np.unique(y_true)) < 2 or int(np.sum(y_true)) == 0:
        return None
    return round(float(average_precision_score(y_true, y_score)), 4)


def compute_ece(probs: np.ndarray, labels: np.ndarray, n_bins: int = 10) -> float:
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = len(probs)
    if n == 0:
        return 0.0
    for i in range(n_bins):
        if i == n_bins - 1:
            mask = (probs >= bins[i]) & (probs <= bins[i + 1])
        else:
            mask = (probs >= bins[i]) & (probs < bins[i + 1])
        cnt = int(np.sum(mask))
        if cnt > 0:
            acc = float(np.mean(labels[mask]))
            conf = float(np.mean(probs[mask]))
            ece += (cnt / n) * abs(acc - conf)
    return round(float(ece), 4)


def compute_classification(y_true: np.ndarray, y_pred: np.ndarray) -> Dict[str, Any]:
    tp = int(np.sum((y_true == 1) & (y_pred == 1)))
    fp = int(np.sum((y_true == 0) & (y_pred == 1)))
    tn = int(np.sum((y_true == 0) & (y_pred == 0)))
    fn = int(np.sum((y_true == 1) & (y_pred == 0)))
    n = max(len(y_true), 1)
    prec = tp / max(tp + fp, 1)
    rec = tp / max(tp + fn, 1)
    f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
    fpr = fp / max(fp + tn, 1)
    fnr = fn / max(fn + tp, 1)
    return {
        "n": int(len(y_true)),
        "positives": int(np.sum(y_true)),
        "tp": tp, "fp": fp, "tn": tn, "fn": fn,
        "accuracy": round((tp + tn) / n, 4),
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "f1": round(f1, 4),
        "fpr": round(fpr, 4),
        "fnr": round(fnr, 4),
    }


def compute_ir_metrics_grouped(
    group_ids: List[str],
    y_scores: np.ndarray,
    y_grades: np.ndarray,
    rel_threshold: int = 3,
) -> Dict[str, Optional[float]]:
    by_q: Dict[str, List[Tuple[float, int]]] = collections.defaultdict(list)
    for gid, s, g in zip(group_ids, y_scores, y_grades):
        by_q[gid].append((float(s), int(g)))

    mrrs, ndcg5s, ndcg10s, p3s, r5s, top1s, concord = [], [], [], [], [], [], []
    for gid, items in by_q.items():
        if len(items) < 2:
            continue
        sorted_items = sorted(items, key=lambda x: x[0], reverse=True)
        grades_desc = [g for _, g in sorted_items]
        scores_raw = [s for s, _ in items]
        grades_raw = [g for _, g in items]

        # Top-1 max grade match
        max_g = max(grades_raw)
        if max_g > 0:
            top1s.append(1.0 if grades_desc[0] == max_g else 0.0)

        # Binary rel for MRR/P@3/R@5
        has_rel = any(g >= rel_threshold for g in grades_raw)
        if has_rel:
            rr = 0.0
            for rank, g in enumerate(grades_desc, 1):
                if g >= rel_threshold:
                    rr = 1.0 / rank
                    break
            mrrs.append(rr)
            p3s.append(sum(1 for g in grades_desc[:3] if g >= rel_threshold) / min(3, len(grades_desc)))
            total_rel = sum(1 for g in grades_raw if g >= rel_threshold)
            r5s.append(sum(1 for g in grades_desc[:5] if g >= rel_threshold) / max(total_rel, 1))

        # NDCG on exponential gains (2^g - 1)
        if max(grades_raw) > 0:
            gains_true = np.asarray([[float((2 ** g) - 1) for g in grades_raw]])
            preds = np.asarray([scores_raw])
            ndcg5s.append(float(ndcg_score(gains_true, preds, k=5)))
            ndcg10s.append(float(ndcg_score(gains_true, preds, k=10)))

        # Pairwise concordance inside JD
        for i in range(len(items)):
            for j in range(i + 1, len(items)):
                si, gi = items[i]
                sj, gj = items[j]
                if gi == gj:
                    continue
                if gi > gj:
                    concord.append(1.0 if si > sj else (0.5 if si == sj else 0.0))
                else:
                    concord.append(1.0 if sj > si else (0.5 if sj == si else 0.0))

    def avg(xs: List[float]) -> Optional[float]:
        return round(float(np.mean(xs)), 4) if xs else None

    return {
        "queries_evaluated": len(by_q),
        "mrr": avg(mrrs),
        "ndcg_at_5": avg(ndcg5s),
        "ndcg_at_10": avg(ndcg10s),
        "precision_at_3": avg(p3s),
        "recall_at_5": avg(r5s),
        "top1_max_grade_acc": avg(top1s),
        "pairwise_concordance": avg(concord),
    }


def evaluate_track1a_slice(
    indices: List[int],
    pair_meta: List[Dict[str, Any]],
    preds: List[Dict[str, Any]],
    score_threshold_for_gate: float = 75.0,
) -> Dict[str, Any]:
    if not indices:
        return {"n": 0}
    scores = np.array([float(preds[i]["overall_score"]) for i in indices], dtype=float)
    o_scores = np.array([float(pair_meta[i]["oracle"]["oracle_competency_score"]) for i in indices], dtype=float)
    o_grades = np.array([int(pair_meta[i]["oracle"]["oracle_relevance_grade"]) for i in indices], dtype=int)
    o_pass = np.array([1 if pair_meta[i]["oracle"]["oracle_gate_status"] == "PASS" else 0 for i in indices], dtype=int)
    o_rel_bin = np.array([1 if pair_meta[i]["oracle"]["oracle_relevance_grade"] >= 3 else 0 for i in indices], dtype=int)

    # 1) Uncapped score-only HIGH prediction (reflects current UI & Ranking sort behavior)
    p_high_score_only = (scores >= score_threshold_for_gate).astype(int)
    # 2) Gate-enforced prediction (score >= 75 AND mandatory_status in {PASS, CONDITIONAL_PASS})
    p_gate_aware = np.array(
        [
            1 if (float(preds[i]["overall_score"]) >= score_threshold_for_gate and preds[i].get("mandatory_status") in ("PASS", "CONDITIONAL_PASS", "NOT_APPLICABLE")) else 0
            for i in indices
        ],
        dtype=int,
    )
    # 3) System explicit mandatory gate status alone
    p_mand_pass = np.array(
        [1 if preds[i].get("mandatory_status") in ("PASS", "CONDITIONAL_PASS") else 0 for i in indices],
        dtype=int,
    )

    mae = float(np.mean(np.abs(scores - o_scores)))
    rmse = float(np.sqrt(np.mean((scores - o_scores) ** 2)))
    bias = float(np.mean(scores - o_scores))

    # False high on hard/unrelated negatives
    fail_mask = (o_pass == 0)
    false_high_score_rate = float(np.mean(scores[fail_mask] >= 75.0)) if np.any(fail_mask) else 0.0
    false_med_score_rate = float(np.mean(scores[fail_mask] >= 60.0)) if np.any(fail_mask) else 0.0
    mean_score_on_fail = float(np.mean(scores[fail_mask])) if np.any(fail_mask) else 0.0
    mean_score_on_pass = float(np.mean(scores[o_pass == 1])) if np.any(o_pass == 1) else 0.0

    # Tier D FPR
    tier_d_idx = [i for i in indices if pair_meta[i]["sampling_tier"] == "TIER_D_CROSS_IND_NEG"]
    tier_d_mean = float(np.mean([preds[i]["overall_score"] for i in tier_d_idx])) if tier_d_idx else None
    tier_d_ge60 = float(np.mean([1 if preds[i]["overall_score"] >= 60.0 else 0 for i in tier_d_idx])) if tier_d_idx else None
    tier_d_ge75 = float(np.mean([1 if preds[i]["overall_score"] >= 75.0 else 0 for i in tier_d_idx])) if tier_d_idx else None

    jids = [pair_meta[i]["jd_id"] for i in indices]
    ir = compute_ir_metrics_grouped(jids, scores, o_grades, rel_threshold=3)

    return {
        "n": len(indices),
        "oracle_pass_rate": round(float(np.mean(o_pass)), 4),
        "oracle_rel_ge3_rate": round(float(np.mean(o_rel_bin)), 4),
        "pred_score_mean": round(float(np.mean(scores)), 2),
        "pred_score_std": round(float(np.std(scores)), 2),
        "oracle_score_mean": round(float(np.mean(o_scores)), 2),
        "score_bias_pred_minus_oracle": round(bias, 2),
        "mae": round(mae, 2),
        "rmse": round(rmse, 2),
        "spearman_rho_vs_oracle_score": safe_corr(spearmanr, scores, o_scores),
        "pearson_r_vs_oracle_score": safe_corr(pearsonr, scores, o_scores),
        "kendall_tau_vs_oracle_grade": safe_corr(kendalltau, scores, o_grades),
        "auroc_vs_oracle_gate_pass": safe_roc_auc(o_pass, scores),
        "pr_auc_vs_oracle_gate_pass": safe_pr_auc(o_pass, scores),
        "auroc_vs_oracle_rel_ge3": safe_roc_auc(o_rel_bin, scores),
        "pr_auc_vs_oracle_rel_ge3": safe_pr_auc(o_rel_bin, scores),
        "ece_vs_rel_ge3": compute_ece(np.clip(scores / 100.0, 0.0, 1.0), o_rel_bin),
        "ece_vs_gate_pass": compute_ece(np.clip(scores / 100.0, 0.0, 1.0), o_pass),
        "cls_score_ge_thr_vs_oracle_gate": compute_classification(o_pass, p_high_score_only),
        "cls_gate_aware_vs_oracle_gate": compute_classification(o_pass, p_gate_aware),
        "cls_mand_status_pass_vs_oracle_gate": compute_classification(o_pass, p_mand_pass),
        "cls_score_ge_thr_vs_rel_ge3": compute_classification(o_rel_bin, p_high_score_only),
        "false_high_ge75_on_fail": round(false_high_score_rate, 4),
        "false_med_ge60_on_fail": round(false_med_score_rate, 4),
        "mean_pred_on_oracle_fail": round(mean_score_on_fail, 2),
        "mean_pred_on_oracle_pass": round(mean_score_on_pass, 2),
        "tier_d_cross_ind_mean": round(tier_d_mean, 2) if tier_d_mean is not None else None,
        "tier_d_cross_ind_ge60_rate": round(tier_d_ge60, 4) if tier_d_ge60 is not None else None,
        "tier_d_cross_ind_ge75_rate": round(tier_d_ge75, 4) if tier_d_ge75 is not None else None,
        "ir_ranking": ir,
    }


def _tune_dev_threshold(dev_indices: List[int], pair_meta: List[Dict[str, Any]], scores: List[float]) -> float:
    best_thr, best_f1 = 50.0, -1.0
    y_true = np.array([1 if pair_meta[i]["oracle"]["oracle_gate_status"] == "PASS" else 0 for i in dev_indices], dtype=int)
    s_arr = np.array([scores[i] for i in dev_indices], dtype=float)
    for thr in np.linspace(5.0, 90.0, 86):
        y_pred = (s_arr >= thr).astype(int)
        f1 = compute_classification(y_true, y_pred)["f1"]
        if f1 > best_f1:
            best_f1 = f1
            best_thr = float(thr)
    return round(best_thr, 2)


def run_matching_config(
    name: str,
    reqs: List[EvaluationRequest],
    setup_fn: Callable[[], Callable[[], None]],
) -> Tuple[List[Dict[str, Any]], Dict[str, float]]:
    t0 = time.perf_counter()
    restore_fn = setup_fn()
    preds: List[Dict[str, Any]] = []
    latencies: List[float] = []
    try:
        for idx_r, req in enumerate(reqs):
            s_t = time.perf_counter()
            resp = matching_engine.evaluate(req)
            latencies.append((time.perf_counter() - s_t) * 1000.0)
            if len(reqs) >= 1000 and ((idx_r + 1) % 1500 == 0 or (idx_r + 1) == len(reqs)):
                print(f"    [{name}] {idx_r + 1}/{len(reqs)} ({time.perf_counter() - t0:.1f}s)", flush=True)
            preds.append({
                "pair_id": req.application_id,
                "overall_score": resp.overall_score,
                "match_level": resp.match_level,
                "mandatory_status": resp.mandatory_status,
                "mandatory_ratio": resp.mandatory_ratio,
                "mandatory_failure_types": sorted({f.get("type", "UNK") for f in (resp.mandatory_failures or []) if isinstance(f, dict)}),
                "skills_score": resp.skills_score,
                "experience_score": resp.experience_score,
                "education_score": resp.education_score,
                "other_score": resp.other_score,
                "matched_skill_count": len(resp.matched_skills or []),
                "missing_skill_count": len(resp.missing_skills or []),
                "missing_mandatory_count": len(resp.missing_required_skills or []),
                "late_interaction_score": resp.late_interaction_score,
                "temporal_recency_score": resp.temporal_recency_score,
                "domain_compatibility": resp.domain_compatibility,
                "inflation_flag_count": len(resp.inflation_flags or []),
            })
    finally:
        restore_fn()
    total_s = time.perf_counter() - t0
    lat_arr = np.array(latencies, dtype=float)
    print(f"  [{name}] {len(reqs)} pairs evaluated in {total_s:.2f}s (warm mean={lat_arr.mean():.2f}ms, p95={np.percentile(lat_arr, 95):.2f}ms)")
    return preds, {
        "total_wall_seconds": round(total_s, 2),
        "warm_mean_ms": round(float(lat_arr.mean()), 2),
        "warm_p50_ms": round(float(np.percentile(lat_arr, 50)), 2),
        "warm_p95_ms": round(float(np.percentile(lat_arr, 95)), 2),
    }


def make_ablation_hooks(
    enable_embed: bool,
    enable_transfer_kg: bool,
    enable_late_interaction: bool,
) -> Callable[[], Callable[[], None]]:
    def _setup() -> Callable[[], None]:
        orig_sim = semantic_matcher.compute_similarity
        orig_best = semantic_matcher.compute_best_similarity
        orig_embed_batch = semantic_matcher.embed_batch
        orig_prefetch = semantic_matcher.prefetch
        orig_eval_trans = transferable_skills_engine.evaluate_best_candidate_skill
        orig_kg_trans = skill_kg.get_transferability
        orig_late = late_interaction_scorer.compute_clause_maxsim

        skill_kg._similarity_cache.clear()

        if not enable_embed:
            semantic_matcher.compute_similarity = lambda a, b: 0.0  # type: ignore
            semantic_matcher.compute_best_similarity = lambda t, cands: 0.0  # type: ignore
            semantic_matcher.embed_batch = lambda texts: np.zeros((len(texts), 768), dtype=float)  # type: ignore
            semantic_matcher.prefetch = lambda texts: None  # type: ignore

        if not enable_transfer_kg:
            transferable_skills_engine.evaluate_best_candidate_skill = lambda *args, **kwargs: None  # type: ignore
            skill_kg.get_transferability = lambda required_skill, candidate_skills, domain_compat=1.0: (0.0, None, "Ablated")  # type: ignore

        if not enable_late_interaction:
            late_interaction_scorer.compute_clause_maxsim = lambda jd_clauses, cand_passages: (None, [])  # type: ignore

        def _restore() -> None:
            semantic_matcher.compute_similarity = orig_sim  # type: ignore
            semantic_matcher.compute_best_similarity = orig_best  # type: ignore
            semantic_matcher.embed_batch = orig_embed_batch  # type: ignore
            semantic_matcher.prefetch = orig_prefetch  # type: ignore
            transferable_skills_engine.evaluate_best_candidate_skill = orig_eval_trans  # type: ignore
            skill_kg.get_transferability = orig_kg_trans  # type: ignore
            late_interaction_scorer.compute_clause_maxsim = orig_late  # type: ignore
            skill_kg._similarity_cache.clear()

        return _restore

    return _setup


def run_b0_tfidf(
    cv_texts_map: Dict[str, str],
    jd_texts_map: Dict[str, str],
    pair_ids: List[Tuple[str, str, str]],
) -> List[Dict[str, Any]]:
    all_jds = list(jd_texts_map.keys())
    all_cvs = list(cv_texts_map.keys())
    jd_idx = {k: i for i, k in enumerate(all_jds)}
    cv_idx = {k: i for i, k in enumerate(all_cvs)}
    vec = TfidfVectorizer(stop_words="english", max_features=12000, ngram_range=(1, 2))
    mat = vec.fit_transform([jd_texts_map[k] for k in all_jds] + [cv_texts_map[k] for k in all_cvs])
    sim_mat = cosine_similarity(mat[: len(all_jds)], mat[len(all_jds) :])
    out = []
    for pid, jid, cid in pair_ids:
        sim = float(sim_mat[jd_idx[jid], cv_idx[cid]])
        sc = round(min(100.0, max(0.0, sim * 100.0)), 2)
        out.append({
            "pair_id": pid,
            "overall_score": sc,
            "mandatory_status": "NOT_APPLICABLE",
        })
    return out


def run_b2_embedding_only(
    cv_texts_map: Dict[str, str],
    jd_texts_map: Dict[str, str],
    pair_ids: List[Tuple[str, str, str]],
) -> List[Dict[str, Any]]:
    model = semantic_matcher._model
    assert model is not None
    all_jds = list(jd_texts_map.keys())
    all_cvs = list(cv_texts_map.keys())
    jd_vecs = _safe_encode_texts(model, [jd_texts_map[k] for k in all_jds], batch_size=16, chunk_size=300, label="B2_JD")
    cv_vecs = _safe_encode_texts(model, [cv_texts_map[k] for k in all_cvs], batch_size=16, chunk_size=300, label="B2_CV")
    jd_idx = {k: i for i, k in enumerate(all_jds)}
    cv_idx = {k: i for i, k in enumerate(all_cvs)}
    out = []
    for pid, jid, cid in pair_ids:
        sim = float(np.dot(jd_vecs[jd_idx[jid]], cv_vecs[cv_idx[cid]]))
        sc = round(min(100.0, max(0.0, sim * 100.0)), 2)
        out.append({
            "pair_id": pid,
            "overall_score": sc,
            "mandatory_status": "NOT_APPLICABLE",
        })
    return out


def run_b3_embed_no_rule_guard(
    ds1a: Dict[str, Any],
    b2_preds: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    model = semantic_matcher._model
    assert model is not None
    cvs = ds1a["cvs"]
    jds = ds1a["jds"]

    def _skill_str(skills: List[Dict[str, Any]]) -> str:
        return ", ".join(s.get("skill_name", "") for s in skills) or "none"

    def _exp_str(prof: Dict[str, Any]) -> str:
        return " | ".join(f"{e.get('position_title', '')}: {e.get('description', '')[:160]}" for e in prof.get("work_experiences", [])) or "none"

    def _edu_str(prof: Dict[str, Any]) -> str:
        return " | ".join(f"{e.get('degree', '') or ''} in {e.get('major', '') or ''}" for e in prof.get("educations", [])) or "none"

    c_keys = list(cvs.keys())
    j_keys = list(jds.keys())
    c_sk_vecs = _safe_encode_texts(model, [_skill_str(cvs[k]["profile"]["skills"]) for k in c_keys], batch_size=16, chunk_size=500, label="B3_CSK")
    j_sk_vecs = _safe_encode_texts(model, [_skill_str(jds[k]["job_payload"]["required_skills"]) for k in j_keys], batch_size=16, chunk_size=500, label="B3_JSK")
    c_ex_vecs = _safe_encode_texts(model, [_exp_str(cvs[k]["profile"]) for k in c_keys], batch_size=16, chunk_size=400, label="B3_CEX")
    j_ex_vecs = _safe_encode_texts(model, [f"{jds[k]['job_payload']['title']}. {jds[k]['job_payload']['requirements'][:300]}" for k in j_keys], batch_size=16, chunk_size=400, label="B3_JEX")
    c_ed_vecs = _safe_encode_texts(model, [_edu_str(cvs[k]["profile"]) for k in c_keys], batch_size=16, chunk_size=500, label="B3_CED")
    j_ed_vecs = _safe_encode_texts(model, [jds[k].get("required_education_label") or jds[k]["job_payload"]["title"] for k in j_keys], batch_size=16, chunk_size=500, label="B3_JED")

    ci = {k: i for i, k in enumerate(c_keys)}
    ji = {k: i for i, k in enumerate(j_keys)}

    out = []
    for p, b2 in zip(ds1a["pairs"], b2_preds):
        c_k, j_k = p["candidate_id"], p["jd_id"]
        s_sk = max(0.0, float(np.dot(j_sk_vecs[ji[j_k]], c_sk_vecs[ci[c_k]])))
        s_ex = max(0.0, float(np.dot(j_ex_vecs[ji[j_k]], c_ex_vecs[ci[c_k]])))
        s_ed = max(0.0, float(np.dot(j_ed_vecs[ji[j_k]], c_ed_vecs[ci[c_k]])))
        s_ov = float(b2["overall_score"]) / 100.0
        raw = 100.0 * (0.40 * s_sk + 0.30 * s_ex + 0.15 * s_ed + 0.15 * s_ov)
        sc = round(min(100.0, max(0.0, raw)), 2)
        out.append({
            "pair_id": p["pair_id"],
            "overall_score": sc,
            "mandatory_status": "PASS" if sc >= 75.0 else "FAIL",
        })
    return out


def evaluate_track1b(ds1b: Dict[str, Any]) -> Dict[str, Any]:
    items = ds1b["items"]
    reqs = [EvaluationRequest.model_validate(x["evaluation_request"]) for x in items]
    rels = np.array([int(x["external_relevance_level"]) for x in items], dtype=int)
    vals = np.array([float(x["external_validator_score"]) for x in items], dtype=float)
    jids = [x["jd_id"] for x in items]

    # B0 TF-IDF on Track 1B
    vec = TfidfVectorizer(stop_words="english", max_features=8000, ngram_range=(1, 2))
    jd_txts = [f"{x['evaluation_request']['job']['title']} {x['evaluation_request']['job']['requirements']} {x['evaluation_request']['job']['description']}" for x in items]
    cv_txts = [_text_cv(x["evaluation_request"]["candidate_profile"]) for x in items]
    mat = vec.fit_transform(jd_txts + cv_txts)
    b0_scores = np.array([float(cosine_similarity(mat[i], mat[len(items) + i])[0, 0]) * 100.0 for i in range(len(items))], dtype=float)

    # B2 Embedding-only on Track 1B
    model = semantic_matcher._model
    assert model is not None
    jv = model.encode(jd_txts, batch_size=8, convert_to_numpy=True, normalize_embeddings=True, show_progress_bar=False)
    cv = model.encode(cv_txts, batch_size=8, convert_to_numpy=True, normalize_embeddings=True, show_progress_bar=False)
    b2_scores = np.array([max(0.0, float(np.dot(jv[i], cv[i]))) * 100.0 for i in range(len(items))], dtype=float)

    # B3 Naive Multi-Pillar Semantic without rule guard on Track 1B
    sk_j = model.encode([", ".join(s.get("skill_name", "") for s in x["evaluation_request"]["job"]["required_skills"]) or "none" for x in items], batch_size=8, convert_to_numpy=True, normalize_embeddings=True, show_progress_bar=False)
    sk_c = model.encode([", ".join(s.get("skill_name", "") for s in x["evaluation_request"]["candidate_profile"]["skills"]) or "none" for x in items], batch_size=8, convert_to_numpy=True, normalize_embeddings=True, show_progress_bar=False)
    ex_j = model.encode([f"{x['evaluation_request']['job']['title']}. {x['evaluation_request']['job']['requirements'][:300]}" for x in items], batch_size=8, convert_to_numpy=True, normalize_embeddings=True, show_progress_bar=False)
    ex_c = model.encode([(x["evaluation_request"]["candidate_profile"].get("profile") or {}).get("professional_summary", "") or "none" for x in items], batch_size=8, convert_to_numpy=True, normalize_embeddings=True, show_progress_bar=False)
    b3_scores = np.array([
        min(100.0, max(0.0, 100.0 * (0.45 * max(0.0, float(np.dot(sk_j[i], sk_c[i]))) + 0.35 * max(0.0, float(np.dot(ex_j[i], ex_c[i]))) + 0.20 * (b2_scores[i] / 100.0))))
        for i in range(len(items))
    ], dtype=float)

    configs = [
        ("B1_RULE_NO_EMBED", make_ablation_hooks(False, False, False)),
        ("A1_RULE_PLUS_EMBED", make_ablation_hooks(True, False, False)),
        ("A2_PLUS_TRANSFER_KG", make_ablation_hooks(True, True, False)),
        ("H_CAME_V4_OFFLINE", make_ablation_hooks(True, True, True)),
    ]

    summary: Dict[str, Any] = {}
    per_pair_records: Dict[str, List[float]] = {
        "B0_TFIDF": b0_scores.tolist(),
        "B2_EMBEDDING_ONLY": b2_scores.tolist(),
        "B3_EMBED_NO_RULE_GUARD": b3_scores.tolist(),
    }

    for cname, s_arr in [("B0_TFIDF", b0_scores), ("B2_EMBEDDING_ONLY", b2_scores), ("B3_EMBED_NO_RULE_GUARD", b3_scores)]:
        ir = compute_ir_metrics_grouped(jids, s_arr, rels, rel_threshold=2)
        summary[cname] = {
            "n": len(items),
            "spearman_vs_rel": safe_corr(spearmanr, s_arr, rels),
            "pearson_vs_rel": safe_corr(pearsonr, s_arr, rels),
            "kendall_vs_rel": safe_corr(kendalltau, s_arr, rels),
            "spearman_vs_validator": safe_corr(spearmanr, s_arr, vals),
            "mean_by_rel_level": {str(lv): round(float(np.mean(s_arr[rels == lv])), 2) for lv in range(4)},
            **ir,
        }

    for cname, hook in configs:
        preds, timing = run_matching_config(f"1B:{cname}", reqs, hook)
        s_arr = np.array([p["overall_score"] for p in preds], dtype=float)
        per_pair_records[cname] = s_arr.tolist()
        ir = compute_ir_metrics_grouped(jids, s_arr, rels, rel_threshold=2)
        summary[cname] = {
            "n": len(items),
            "spearman_vs_rel": safe_corr(spearmanr, s_arr, rels),
            "pearson_vs_rel": safe_corr(pearsonr, s_arr, rels),
            "kendall_vs_rel": safe_corr(kendalltau, s_arr, rels),
            "spearman_vs_validator": safe_corr(spearmanr, s_arr, vals),
            "mean_by_rel_level": {str(lv): round(float(np.mean(s_arr[rels == lv])), 2) for lv in range(4)},
            "timing": timing,
            **ir,
        }

    return {"summary": summary, "scores_by_model": per_pair_records}


def evaluate_track2() -> Dict[str, Any]:
    # 1. Existing 200 synthetic industry-wide CVs (10 industries x 20 CVs)
    iw_root = ROOT_DIR / "ai-service" / "tests" / "industry-wide"
    industries_dirs = [
        "it", "data", "accounting", "marketing", "sales",
        "hr", "engineering", "hospitality", "design", "logistics",
    ]
    iw_rows = []
    for ind_dir in industries_dirs:
        p_dir = iw_root / ind_dir
        with open(p_dir / "jd.json", encoding="utf-8") as f:
            jd = json.load(f)
        with open(p_dir / "expected.json", encoding="utf-8") as f:
            exp = json.load(f)
        weights = jd.get("ai_weights_config") or {"skills": 40.0, "experience": 30.0, "education": 15.0, "other": 15.0}
        for i in range(1, 21):
            cv_key = f"CV{i:02d}"
            with open(p_dir / "candidates" / f"cv{i:02d}.json", encoding="utf-8") as f:
                cand = json.load(f)
            req = EvaluationRequest.model_validate({
                "application_id": f"{ind_dir}-{cv_key}",
                "schema_version": 2,
                "evaluation_date": "2026-11-13T00:00:00Z",
                "candidate_profile": cand,
                "job": jd,
                "weights": weights,
            })
            resp = matching_engine.evaluate(req)
            e_info = exp[cv_key]
            in_range = (e_info["min_score"] <= resp.overall_score <= e_info["max_score"])
            exp_status = e_info["expected_mandatory_status"]
            gate_ok = (resp.mandatory_status == exp_status) or (exp_status == "CONDITIONAL_PASS" and resp.mandatory_status in ("CONDITIONAL_PASS", "PASS"))
            iw_rows.append({
                "industry": ind_dir,
                "cv": cv_key,
                "pattern": e_info.get("pattern_name"),
                "expected_status": exp_status,
                "actual_status": resp.mandatory_status,
                "gate_match": gate_ok,
                "min_score": e_info["min_score"],
                "max_score": e_info["max_score"],
                "actual_score": resp.overall_score,
                "in_expected_range": in_range,
                "match_level": resp.match_level,
            })

    # 2. 15 Mock Vietnamese IT requests (D:\DATN\Du_lieu_gia_AI_Service_Tuyen_dung)
    mock_dir = Path(r"D:\DATN\Du_lieu_gia_AI_Service_Tuyen_dung")
    mock_rows = []
    req_file = mock_dir / "evaluation_requests.json"
    exp_file = mock_dir / "expected_score_ranges.json"
    if req_file.exists() and exp_file.exists():
        with open(req_file, encoding="utf-8") as f:
            m_reqs = json.load(f)
        with open(exp_file, encoding="utf-8") as f:
            m_exps = json.load(f)
        exp_map = {}
        if isinstance(m_exps, list):
            exp_map = {x["application_id"]: x for x in m_exps if isinstance(x, dict) and "application_id" in x}
        elif isinstance(m_exps, dict) and "items" in m_exps:
            exp_map = {x["application_id"]: x for x in m_exps["items"] if isinstance(x, dict) and "application_id" in x}
        elif isinstance(m_exps, dict):
            exp_map = m_exps
        for item in m_reqs:
            req = EvaluationRequest.model_validate(item)
            resp = matching_engine.evaluate(req)
            app_id = item["application_id"]
            e = exp_map.get(app_id, {})
            lo = e.get("expected_score_min")
            hi = e.get("expected_score_max")
            exp_lvl = e.get("expected_match_level")
            in_rng = (lo <= resp.overall_score <= hi) if (lo is not None and hi is not None) else None
            mock_rows.append({
                "application_id": app_id,
                "job_code": e.get("job_code"),
                "candidate_code": e.get("candidate_code"),
                "jd_title": req.job.title,
                "actual_score": resp.overall_score,
                "actual_status": resp.mandatory_status,
                "match_level": resp.match_level,
                "expected_match_level": exp_lvl,
                "level_match": (resp.match_level == exp_lvl) if exp_lvl else None,
                "expected_range": [lo, hi] if lo is not None else None,
                "in_expected_range": in_rng,
            })

    by_ind_iw = {}
    for ind_dir in industries_dirs:
        sub = [x for x in iw_rows if x["industry"] == ind_dir]
        by_ind_iw[ind_dir] = {
            "n": len(sub),
            "gate_match_rate": round(sum(1 for x in sub if x["gate_match"]) / len(sub), 4),
            "range_compliance_rate": round(sum(1 for x in sub if x["in_expected_range"]) / len(sub), 4),
            "mean_score": round(float(np.mean([x["actual_score"] for x in sub])), 2),
        }

    return {
        "industry_wide_200cv": {
            "total": len(iw_rows),
            "gate_match_count": sum(1 for x in iw_rows if x["gate_match"]),
            "gate_match_rate": round(sum(1 for x in iw_rows if x["gate_match"]) / len(iw_rows), 4),
            "range_compliance_count": sum(1 for x in iw_rows if x["in_expected_range"]),
            "range_compliance_rate": round(sum(1 for x in iw_rows if x["in_expected_range"]) / len(iw_rows), 4),
            "by_industry": by_ind_iw,
            "mismatches": [x for x in iw_rows if not x["in_expected_range"] or not x["gate_match"]][:40],
        },
        "mock_15_vn_it": {
            "total": len(mock_rows),
            "rows": mock_rows,
        },
    }


def main() -> None:
    _silence_ai_loggers()
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    semantic_matcher.initialize()
    assert semantic_matcher._model is not None, "Embedder failed to load; aborting!"

    print("Loading Track 1A & 1B datasets...")
    with open(DATASET_DIR / "real_public_benchmark.json", encoding="utf-8") as f:
        ds1a = json.load(f)
    with open(DATASET_DIR / "independent_test_structured.json", encoding="utf-8") as f:
        ds1b = json.load(f)

    pair_meta, reqs_1a = build_track1a_requests(ds1a)

    # 1. Measure genuine COLD uncached latency on 12 stratified Track 1A pairs (1 per industry x 12)
    SCRATCH_DIR.mkdir(parents=True, exist_ok=True)
    torch.set_num_threads(int(os.environ.get("OMP_NUM_THREADS", "2")))
    try:
        torch.set_num_interop_threads(1)
    except Exception:
        pass

    print("Measuring genuine cold uncached latency on 12 stratified Track 1A pairs (1 per industry)...", flush=True)
    by_ind_idx = collections.defaultdict(list)
    for i, p in enumerate(pair_meta):
        by_ind_idx[p["macro_industry"]].append(i)
    cold_indices = [idxs[len(idxs)//2] for idxs in by_ind_idx.values()]
    cold_latencies = []
    uncached_ref_scores = []
    for k_i, i in enumerate(cold_indices):
        semantic_matcher._global_cache.clear()
        skill_kg._similarity_cache.clear()
        t0 = time.perf_counter()
        r = matching_engine.evaluate(reqs_1a[i])
        ms = (time.perf_counter() - t0) * 1000.0
        cold_latencies.append(ms)
        uncached_ref_scores.append(r.overall_score)
        if (k_i + 1) % 4 == 0 or (k_i + 1) == len(cold_indices):
            print(f"    cold latency progress: {k_i + 1}/{len(cold_indices)} pairs (last={ms:.1f}ms | PM={_proc_pm_mb()}MB)", flush=True)
    cold_arr = np.array(cold_latencies, dtype=float)
    print(f"  Cold latency (n={len(cold_latencies)}): mean={cold_arr.mean():.1f}ms, p50={np.percentile(cold_arr, 50):.1f}ms, p95={np.percentile(cold_arr, 95):.1f}ms", flush=True)
    semantic_matcher._global_cache.clear()
    skill_kg._similarity_cache.clear()
    gc.collect()

    # 2. Pre-warm all unique CV & JD texts/clauses/titles/prototypes across Track 1A into _global_cache in checkpointed chunks
    print("Pre-warming embedding cache in chunked batch_size=16 across all Track 1A unique texts...", flush=True)
    w_t0 = time.perf_counter()
    import re as _re
    _sen_pat = _re.compile(
        r"(?:^|\s)(?:intern|internship|thực tập sinh|thực tập|fresher|junior|jr\.?|middle|mid|senior|sr\.?|lead|principal|staff|nhân viên|chuyên viên|trưởng nhóm|quản lý)(?=\s|$)",
        _re.IGNORECASE,
    )
    unique_texts: set[str] = set(skill_kg._macro_prototypes.values())
    try:
        from app.services.matching.fraud_auditor import _EXEC_SCOPE_PROTOTYPE
        unique_texts.add(_EXEC_SCOPE_PROTOTYPE)
    except Exception:
        pass
    for r in reqs_1a:
        unique_texts.update(generic_texts.strip() for generic_texts in gm_mod.generic_matching_engine._collect_semantic_texts(r.candidate_profile, r.job) if generic_texts and generic_texts.strip())
        j_txt = f"{r.job.title or ''} {r.job.description or ''} {r.job.requirements or ''}".lower()
        if j_txt.strip():
            unique_texts.add(j_txt[:320])
        c_prof = r.candidate_profile
        c_det = f"{c_prof.profile.desired_title or ''} {c_prof.profile.professional_summary or ''}" if c_prof.profile else ""
        c_sk = " ".join(s.skill_name for s in (c_prof.skills or []))
        c_ex = " ".join(f"{e.position_title or ''} {e.description or ''}" for e in (c_prof.work_experiences or []))
        c_full = f"{c_det} {c_sk} {c_ex}".lower()
        if c_full.strip():
            unique_texts.add(c_full[:320])
        jt = (r.job.title or "").lower().strip()
        jc = _re.sub(r"\s+", " ", _sen_pat.sub(" ", jt)).strip()
        if jt:
            unique_texts.add(jt)
        if jc:
            unique_texts.add(jc)
        for cl in late_interaction_scorer.extract_clauses_from_job(r.job):
            if cl and cl.strip():
                unique_texts.add(cl.strip())
        for ps in late_interaction_scorer.extract_passages_from_profile(r.candidate_profile):
            if ps and ps.strip():
                unique_texts.add(ps.strip())
        for ex in (r.candidate_profile.work_experiences or []):
            pt = (ex.position_title or "").lower().strip()
            pc = _re.sub(r"\s+", " ", _sen_pat.sub(" ", pt)).strip()
            full_ex = f"{(ex.description or '').lower()} {(ex.achievements or '').lower()}".strip()
            if pt:
                unique_texts.add(pt)
            if pc:
                unique_texts.add(pc)
            if full_ex:
                unique_texts.add(full_ex)
    unique_list = sorted((t for t in unique_texts if len(t) > 0), key=len)
    print(f"  Total unique Track 1A short texts/clauses: {len(unique_list)}", flush=True)

    emb_cache_npy = SCRATCH_DIR / "track1a_emb_cache.npy"
    emb_keys_json = SCRATCH_DIR / "track1a_emb_keys.json"
    disk_map: Dict[str, np.ndarray] = {}
    if emb_cache_npy.exists() and emb_keys_json.exists():
        try:
            k_saved = json.loads(emb_keys_json.read_text(encoding="utf-8"))
            v_saved = np.load(emb_cache_npy)
            for kt, kv in zip(k_saved, v_saved):
                disk_map[kt] = np.asarray(kv, dtype=np.float32)
            del v_saved
            print(f"  Loaded {len(disk_map)} pre-computed embeddings from scratch disk cache.", flush=True)
        except Exception as exc:
            print(f"  Scratch cache load skipped ({exc}); re-encoding cleanly.", flush=True)
            disk_map.clear()

    missing_list = sorted((t for t in unique_list if t not in disk_map), key=len)
    if missing_list:
        print(f"  Encoding {len(missing_list)} remaining texts (length-sorted, chunk=256, adaptive bs=32/16)...", flush=True)
        chunk_sz = 256
        enc_t0 = time.perf_counter()
        with torch.inference_mode():
            for chunk_idx, st in enumerate(range(0, len(missing_list), chunk_sz), 1):
                en = min(st + chunk_sz, len(missing_list))
                batch_txts = missing_list[st:en]
                bs = 32 if len(batch_txts[-1]) <= 150 else 16
                vecs = semantic_matcher._model.encode(
                    batch_txts,
                    batch_size=bs,
                    convert_to_numpy=True,
                    normalize_embeddings=True,
                    show_progress_bar=False,
                )
                for txt, vec in zip(batch_txts, vecs):
                    disk_map[txt] = np.asarray(vec, dtype=np.float32)
                del vecs
                if (chunk_idx % 4 == 0) or (en == len(missing_list)):
                    gc.collect()
                    el = time.perf_counter() - enc_t0
                    print(
                        f"    prewarm progress: {en}/{len(missing_list)} ({100.0 * en / len(missing_list):.1f}%) | max_len={len(batch_txts[-1])} | {en / max(el, 1e-6):.1f} txt/s | PM={_proc_pm_mb()}MB",
                        flush=True,
                    )
                if (chunk_idx % 8 == 0) or (en == len(missing_list)):
                    tmp_k = SCRATCH_DIR / "track1a_emb_keys.tmp.json"
                    tmp_v = SCRATCH_DIR / "track1a_emb_cache.tmp.npy"
                    save_keys = [t for t in unique_list if t in disk_map]
                    save_vecs = np.stack([disk_map[t] for t in save_keys]).astype(np.float32)
                    tmp_k.write_text(json.dumps(save_keys, ensure_ascii=False), encoding="utf-8")
                    with open(tmp_v, "wb") as fv:
                        np.save(fv, save_vecs)
                    os.replace(tmp_k, emb_keys_json)
                    os.replace(tmp_v, emb_cache_npy)
                    del save_vecs, save_keys
                    gc.collect()

    for txt in unique_list:
        if txt in disk_map:
            semantic_matcher._put_global_cache(txt, disk_map[txt])
    disk_map.clear()
    gc.collect()
    print(f"  Pre-warmed {len(unique_list)} unique texts in {time.perf_counter() - w_t0:.2f}s (cache len={len(semantic_matcher._global_cache)} | PM={_proc_pm_mb()}MB)", flush=True)

    # Verify cache equivalence (bit-identical vs uncached reference)
    max_diff = max(
        abs(matching_engine.evaluate(reqs_1a[i]).overall_score - ref_s)
        for i, ref_s in zip(cold_indices, uncached_ref_scores)
    )
    print(f"  Cache exactness check on {len(cold_indices)} cold pairs: max_abs_diff={max_diff:.6f}", flush=True)
    assert max_diff < 1e-4, f"Cache mismatch detected: {max_diff}"

    # 3. Run ALL 7 Models on Track 1A
    print("Evaluating all 7 models on Track 1A (5,364 pairs)...", flush=True)
    cv_texts_map = {cid: _text_cv(c["profile"]) for cid, c in ds1a["cvs"].items()}
    jd_texts_map = {jid: _text_jd(j["job_payload"]) for jid, j in ds1a["jds"].items()}
    pair_ids = [(p["pair_id"], p["jd_id"], p["candidate_id"]) for p in pair_meta]

    preds_by_model: Dict[str, List[Dict[str, Any]]] = {}
    timings_by_model: Dict[str, Any] = {}

    def _run_or_load_t1a(mname: str, fn: Callable[[], Tuple[List[Dict[str, Any]], Optional[Dict[str, Any]]]]) -> None:
        cp_path = SCRATCH_DIR / f"t1a_{mname}.json"
        if cp_path.exists():
            data = json.loads(cp_path.read_text(encoding="utf-8"))
            preds_by_model[mname] = data["preds"]
            if data.get("timing") is not None:
                timings_by_model[mname] = data["timing"]
            print(f"  [checkpoint] Loaded {mname} ({len(data['preds'])} pairs)", flush=True)
            return
        preds_m, tm_m = fn()
        preds_by_model[mname] = preds_m
        if tm_m is not None:
            timings_by_model[mname] = tm_m
        tmp_cp = SCRATCH_DIR / f"t1a_{mname}.tmp.json"
        tmp_cp.write_text(json.dumps({"preds": preds_m, "timing": tm_m}, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp_cp, cp_path)
        gc.collect()
        print(f"  [done] {mname} | PM={_proc_pm_mb()}MB", flush=True)

    _run_or_load_t1a("B0_TFIDF", lambda: (run_b0_tfidf(cv_texts_map, jd_texts_map, pair_ids), None))
    _run_or_load_t1a("B2_EMBEDDING_ONLY", lambda: (run_b2_embedding_only(cv_texts_map, jd_texts_map, pair_ids), None))
    _run_or_load_t1a("B3_EMBED_NO_RULE_GUARD", lambda: (run_b3_embed_no_rule_guard(ds1a, preds_by_model["B2_EMBEDDING_ONLY"]), None))

    for mname, e_emb, e_tr, e_li in [
        ("B1_RULE_NO_EMBED", False, False, False),
        ("A1_RULE_PLUS_EMBED", True, False, False),
        ("A2_PLUS_TRANSFER_KG", True, True, False),
        ("H_CAME_V4_OFFLINE", True, True, True),
    ]:
        _run_or_load_t1a(
            mname,
            lambda e_emb=e_emb, e_tr=e_tr, e_li=e_li, mname=mname: run_matching_config(mname, reqs_1a, make_ablation_hooks(e_emb, e_tr, e_li)),
        )
        assert semantic_matcher._model is not None, "Model unloaded unexpectedly!"

    # 4. Compute full stratified metrics on Track 1A
    print("Computing stratified metrics across splits, 12 industries, job families, seniority, completeness...")
    n_pairs = len(pair_meta)
    all_idx = list(range(n_pairs))
    dev_idx = [i for i, p in enumerate(pair_meta) if p["holdout_split"] == "DEV_CALIBRATION"]
    val_idx = [i for i, p in enumerate(pair_meta) if p["holdout_split"] == "DOUBLE_HOLDOUT_VAL"]
    test_idx = [i for i, p in enumerate(pair_meta) if p["holdout_split"] == "DOUBLE_HOLDOUT_TEST"]

    industries = sorted({p["macro_industry"] for p in pair_meta})
    it_idx = [i for i, p in enumerate(pair_meta) if p["macro_industry"] == "IT & Software"]
    non_it_idx = [i for i, p in enumerate(pair_meta) if p["macro_industry"] != "IT & Software"]

    track1a_metrics: Dict[str, Any] = {}
    for mname, preds in preds_by_model.items():
        # Tune binary threshold on Dev ONLY for score-only baselines B0, B2, B3; fixed 75.0 for H-CAME models
        if mname in ("B0_TFIDF", "B2_EMBEDDING_ONLY", "B3_EMBED_NO_RULE_GUARD"):
            thr = _tune_dev_threshold(dev_idx, pair_meta, [float(x["overall_score"]) for x in preds])
        else:
            thr = 75.0

        by_ind = {
            ind: evaluate_track1a_slice([i for i, p in enumerate(pair_meta) if p["macro_industry"] == ind], pair_meta, preds, thr)
            for ind in industries
        }
        overall_m = evaluate_track1a_slice(all_idx, pair_meta, preds, thr)
        it_m = evaluate_track1a_slice(it_idx, pair_meta, preds, thr)
        non_it_m = evaluate_track1a_slice(non_it_idx, pair_meta, preds, thr)

        # Leave-One-Industry-Out (12 macro averages when excluding each industry)
        loio_rho_vals = [
            evaluate_track1a_slice([i for i, p in enumerate(pair_meta) if p["macro_industry"] != ind], pair_meta, preds, thr)["spearman_rho_vs_oracle_score"]
            for ind in industries
        ]
        valid_loio = [v for v in loio_rho_vals if v is not None]

        track1a_metrics[mname] = {
            "threshold_used_for_cls": thr,
            "overall": overall_m,
            "double_holdout_test": evaluate_track1a_slice(test_idx, pair_meta, preds, thr),
            "double_holdout_val": evaluate_track1a_slice(val_idx, pair_meta, preds, thr),
            "dev_calibration": evaluate_track1a_slice(dev_idx, pair_meta, preds, thr),
            "it_only": it_m,
            "non_it_all": non_it_m,
            "it_bias_minus_non_it_bias": round(it_m["score_bias_pred_minus_oracle"] - non_it_m["score_bias_pred_minus_oracle"], 2),
            "it_fpr_minus_non_it_fpr": round(it_m["false_high_ge75_on_fail"] - non_it_m["false_high_ge75_on_fail"], 4),
            "loio_spearman_min_max_mean": {
                "min": round(min(valid_loio), 4) if valid_loio else None,
                "max": round(max(valid_loio), 4) if valid_loio else None,
                "mean": round(float(np.mean(valid_loio)), 4) if valid_loio else None,
            },
            "by_industry": by_ind,
            "by_seniority": {
                sen: evaluate_track1a_slice([i for i, p in enumerate(pair_meta) if p["seniority_band"] == sen], pair_meta, preds, thr)
                for sen in sorted({p["seniority_band"] for p in pair_meta})
            },
            "by_completeness": {
                comp: evaluate_track1a_slice([i for i, p in enumerate(pair_meta) if p["completeness_tier"] == comp], pair_meta, preds, thr)
                for comp in sorted({p["completeness_tier"] for p in pair_meta})
            },
            "by_sampling_tier": {
                st: evaluate_track1a_slice([i for i, p in enumerate(pair_meta) if p["sampling_tier"] == st], pair_meta, preds, thr)
                for st in sorted({p["sampling_tier"] for p in pair_meta})
            },
        }

    # Detailed Job Family slice ONLY for H_CAME_V4_OFFLINE (to keep JSON crisp while exhaustive)
    hc_preds = preds_by_model["H_CAME_V4_OFFLINE"]
    by_job_family = {}
    for (ind, fam) in sorted({(p["macro_industry"], p["job_family"]) for p in pair_meta}):
        f_idx = [i for i, p in enumerate(pair_meta) if p["macro_industry"] == ind and p["job_family"] == fam]
        by_job_family[f"{ind} :: {fam}"] = evaluate_track1a_slice(f_idx, pair_meta, hc_preds, 75.0)

    # Error Forensics on H_CAME_V4_OFFLINE: Top False-High (oracle FAIL, pred >= 75) & Top False-Low (oracle PASS, pred < 65)
    false_highs = []
    false_lows = []
    for p, pr in zip(pair_meta, hc_preds):
        o = p["oracle"]
        if o["oracle_gate_status"] == "FAIL" and float(pr["overall_score"]) >= 75.0:
            false_highs.append({
                "pair_id": p["pair_id"],
                "industry": p["macro_industry"],
                "cv_industry": p["cv_verified_industry"],
                "sampling_tier": p["sampling_tier"],
                "oracle_score": o["oracle_competency_score"],
                "oracle_failures": o["oracle_gate_failures"],
                "pred_score": pr["overall_score"],
                "pred_gate": pr["mandatory_status"],
                "pred_match_level": pr["match_level"],
                "pred_failures": pr["mandatory_failure_types"],
                "skills_score": pr["skills_score"],
                "experience_score": pr["experience_score"],
                "education_score": pr["education_score"],
            })
        elif o["oracle_gate_status"] == "PASS" and float(pr["overall_score"]) < 68.0:
            false_lows.append({
                "pair_id": p["pair_id"],
                "industry": p["macro_industry"],
                "oracle_score": o["oracle_competency_score"],
                "pred_score": pr["overall_score"],
                "pred_gate": pr["mandatory_status"],
                "pred_failures": pr["mandatory_failure_types"],
                "skills_score": pr["skills_score"],
                "experience_score": pr["experience_score"],
                "education_score": pr["education_score"],
            })
    false_highs.sort(key=lambda x: x["pred_score"] - x["oracle_score"], reverse=True)
    false_lows.sort(key=lambda x: x["oracle_score"] - x["pred_score"], reverse=True)

    # 5. Track 1B External Benchmark
    print("Evaluating Track 1B (380 external pairs across 97 JDs)...")
    t1b_res = evaluate_track1b(ds1b)

    # 6. Track 2 Repo Synthetic Benchmarks
    print("Evaluating Track 2 (200 industry-wide CVs + 15 mock requests)...")
    t2_res = evaluate_track2()

    assert semantic_matcher._model is not None, "Embedder unexpectedly lost during run!"

    summary = {
        "generated_at_utc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "embedder_verified_loaded": True,
        "cache_exactness_max_abs_diff": float(max_diff),
        "cold_uncached_latency_ms": {
            "sample_n": len(cold_latencies),
            "mean": round(float(cold_arr.mean()), 2),
            "p50": round(float(np.percentile(cold_arr, 50)), 2),
            "p95": round(float(np.percentile(cold_arr, 95)), 2),
            "max": round(float(cold_arr.max()), 2),
        },
        "warm_cache_timings": timings_by_model,
        "track_1a": track1a_metrics,
        "track_1a_hcame_v4_job_families": by_job_family,
        "track_1a_error_forensics": {
            "total_false_high_ge75_on_oracle_fail": len(false_highs),
            "false_high_where_hcame_also_said_PASS": sum(1 for x in false_highs if x["pred_gate"] in ("PASS", "NOT_APPLICABLE", "CONDITIONAL_PASS")),
            "false_high_where_hcame_said_FAIL_but_emitted_HIGH": sum(1 for x in false_highs if x["pred_gate"] == "FAIL"),
            "total_false_low_lt68_on_oracle_pass": len(false_lows),
            "top_30_false_highs": false_highs[:30],
            "top_30_false_lows": false_lows[:30],
        },
        "track_1b": t1b_res["summary"],
        "track_2": t2_res,
    }

    with open(RESULTS_DIR / "benchmark_summary.json", "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)
    with open(RESULTS_DIR / "track1a_predictions.json", "w", encoding="utf-8") as f:
        json.dump(preds_by_model, f, ensure_ascii=False)
    with open(RESULTS_DIR / "track1b_predictions.json", "w", encoding="utf-8") as f:
        json.dump(t1b_res["scores_by_model"], f, ensure_ascii=False)
    with open(RESULTS_DIR / "track2_results.json", "w", encoding="utf-8") as f:
        json.dump(t2_res, f, ensure_ascii=False, indent=2)

    print("\n=== SUMMARY SNAPSHOT (TRACK 1A OVERALL / DOUBLE-HOLDOUT TEST / TRACK 1B) ===")
    for m in ["B0_TFIDF", "B1_RULE_NO_EMBED", "B2_EMBEDDING_ONLY", "B3_EMBED_NO_RULE_GUARD", "A1_RULE_PLUS_EMBED", "A2_PLUS_TRANSFER_KG", "H_CAME_V4_OFFLINE"]:
        o = track1a_metrics[m]["overall"]
        t = track1a_metrics[m]["double_holdout_test"]
        b1 = t1b_res["summary"][m]
        print(
            f"  {m:24s} | 1A rho={o['spearman_rho_vs_oracle_score']} MAE={o['mae']} AUC={o['auroc_vs_oracle_gate_pass']} NDCG10={o['ir_ranking']['ndcg_at_10']} "
            f"| DH_TEST rho={t['spearman_rho_vs_oracle_score']} | 1B rho={b1['spearman_vs_rel']} Top1={b1['top1_max_grade_acc']} NDCG4={b1['ndcg_at_5']}"
        )


if __name__ == "__main__":
    main()
