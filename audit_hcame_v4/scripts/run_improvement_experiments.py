"""
Phase 8: Sandboxed Improvement Experiments (H-CAME V4 -> Exp-1..5 / H-CAME V4.1).

Strictly in-memory monkeypatched experiments (ZERO production files modified).
Reuses Track 1A precomputed float32 embeddings from scratch/track1a_emb_cache.npy.
Fits embedding debiasing / calibration strictly on Track 1A DEV_CALIBRATION + DOUBLE_HOLDOUT_VAL
(zero overlap with DOUBLE_HOLDOUT_TEST or Track 1B).

Evaluates:
  - Track 1A DOUBLE_HOLDOUT_TEST (2,124 pairs across 12 industries + COMPLETE/PARTIAL splits)
  - Track 1A DEV+VAL calibration diagnostics
  - Track 1B Independent External LLM-Validated Benchmark (380 pairs across 97 JDs)
  - Track 3 Adversarial Edge Case Suite (58 cases via run_edge_cases.build_edge_cases())

Outputs:
  - audit_hcame_v4/results/improvement_experiments.json
"""

from __future__ import annotations

import collections
import contextlib
import copy
import datetime as dt_mod
import gc
import importlib.util
import inspect
import json
import math
import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

import numpy as np
import torch
from pydantic import ConfigDict
from scipy.stats import kendalltau, pearsonr, spearmanr
from sklearn.metrics import average_precision_score, roc_auc_score

ROOT_DIR = Path(r"d:\DATN\Ai-Recruitment-System-Test-Deploy")
AI_SERVICE_DIR = ROOT_DIR / "ai-service"
AUDIT_DIR = ROOT_DIR / "audit_hcame_v4"
DATASET_DIR = AUDIT_DIR / "datasets"
RESULTS_DIR = AUDIT_DIR / "results"
SCRATCH_DIR = AUDIT_DIR / "scratch"

sys.path.insert(0, str(AI_SERVICE_DIR))

import logging

import app.services.matching.fraud_auditor as fa_mod
import app.services.matching.generic_matcher as gm_mod
import app.services.matching.knowledge_graph as kg_mod
import app.services.matching.late_interaction as li_mod
import app.services.matching.matching_engine as me_mod
import app.services.matching.score_engine as se_mod
import app.services.matching.semantic as semantic_mod
import app.services.matching.transferable_skills as ts_mod
import app.utils.normalizer as norm_mod
from app.schemas.matching import (
    CandidateCertificate,
    CandidateProfilePayload,
    EvaluationRequest,
)
from app.services.matching.generic_matcher import GenericMatchingEngine, generic_matching_engine
from app.services.matching.knowledge_graph import skill_kg
from app.services.matching.late_interaction import late_interaction_scorer
from app.services.matching.matching_engine import matching_engine
from app.services.matching.score_engine import score_engine
from app.services.matching.semantic import semantic_matcher
from app.services.matching.transferable_skills import transferable_skills_engine


def _silence_logs() -> None:
    for name in (
        "ai_matching",
        "ai_matching.semantic",
        "ai_matching.generic",
        "ai_matching.score",
        "ai_matching.llm",
    ):
        logging.getLogger(name).setLevel(logging.ERROR)


def _load_edge_case_builder() -> Callable[[], List[Dict[str, Any]]]:
    spec = importlib.util.spec_from_file_location(
        "audit_run_edge_cases", AUDIT_DIR / "scripts" / "run_edge_cases.py"
    )
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.build_edge_cases


# ---------------------------------------------------------------------------
# Metric helpers (aligned identically with run_benchmark_and_ablations.py)
# ---------------------------------------------------------------------------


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
    return {
        "n": int(len(y_true)),
        "positives": int(np.sum(y_true)),
        "tp": tp,
        "fp": fp,
        "tn": tn,
        "fn": fn,
        "accuracy": round((tp + tn) / n, 4),
        "precision": round(prec, 4),
        "recall": round(rec, 4),
        "f1": round(f1, 4),
        "fpr": round(fp / max(fp + tn, 1), 4),
        "fnr": round(fn / max(fn + tp, 1), 4),
    }


def _dcg(rels: List[float], k: int) -> float:
    return sum((2.0 ** r - 1.0) / math.log2(idx + 2) for idx, r in enumerate(rels[:k]))


def compute_ir_metrics_grouped(
    group_ids: List[str],
    y_scores: np.ndarray,
    y_grades: np.ndarray,
    rel_threshold: int = 3,
) -> Dict[str, Optional[float]]:
    by_q: Dict[str, List[Tuple[float, int]]] = collections.defaultdict(list)
    for gid, s, g in zip(group_ids, y_scores, y_grades):
        by_q[gid].append((float(s), int(g)))

    mrrs, ndcg5s, ndcg10s, p3s, r5s, top1s = [], [], [], [], [], []
    for _, items in by_q.items():
        if len(items) < 2:
            continue
        sorted_items = sorted(items, key=lambda x: x[0], reverse=True)
        grades_desc = [g for _, g in sorted_items]
        grades_raw = [g for _, g in items]
        max_g = max(grades_raw)
        if max_g > 0:
            top1s.append(1.0 if grades_desc[0] == max_g else 0.0)
            ideal = sorted(grades_raw, reverse=True)
            idcg5 = _dcg(ideal, 5)
            idcg10 = _dcg(ideal, 10)
            if idcg5 > 0:
                ndcg5s.append(_dcg(grades_desc, 5) / idcg5)
            if idcg10 > 0:
                ndcg10s.append(_dcg(grades_desc, 10) / idcg10)

        if any(g >= rel_threshold for g in grades_raw):
            rr = 0.0
            for rank, g in enumerate(grades_desc, 1):
                if g >= rel_threshold:
                    rr = 1.0 / rank
                    break
            mrrs.append(rr)
            p3s.append(
                sum(1 for g in grades_desc[:3] if g >= rel_threshold)
                / min(3, len(grades_desc))
            )
            total_rel = sum(1 for g in grades_raw if g >= rel_threshold)
            r5s.append(
                sum(1 for g in grades_desc[:5] if g >= rel_threshold) / max(total_rel, 1)
            )

    def _m(arr: List[float]) -> Optional[float]:
        return round(float(np.mean(arr)), 4) if arr else None

    return {
        "mrr": _m(mrrs),
        "ndcg_at_5": _m(ndcg5s),
        "ndcg_at_10": _m(ndcg10s),
        "precision_at_3": _m(p3s),
        "recall_at_5": _m(r5s),
        "top1_accuracy": _m(top1s),
    }


def evaluate_track1a_slice(
    indices: List[int],
    pair_meta: List[Dict[str, Any]],
    preds: List[Dict[str, Any]],
    thr: float = 75.0,
) -> Dict[str, Any]:
    scores = np.array([float(preds[i]["overall_score"]) for i in indices], dtype=float)
    o_scores = np.array([float(pair_meta[i]["oracle"]["oracle_competency_score"]) for i in indices], dtype=float)
    o_grades = np.array([int(pair_meta[i]["oracle"]["oracle_relevance_grade"]) for i in indices], dtype=int)
    o_pass = np.array(
        [1 if pair_meta[i]["oracle"]["oracle_gate_status"] == "PASS" else 0 for i in indices],
        dtype=int,
    )
    o_rel_bin = (o_grades >= 3).astype(int)

    p_high = (scores >= thr).astype(int)
    p_gate_aware = np.array(
        [
            1
            if (
                float(preds[i]["overall_score"]) >= thr
                and preds[i].get("mandatory_status") in ("PASS", "CONDITIONAL_PASS", "NOT_APPLICABLE")
            )
            else 0
            for i in indices
        ],
        dtype=int,
    )
    p_mand = np.array(
        [
            1 if preds[i].get("mandatory_status") in ("PASS", "CONDITIONAL_PASS") else 0
            for i in indices
        ],
        dtype=int,
    )

    fail_mask = o_pass == 0
    tier_d_idx = [i for i in indices if pair_meta[i]["sampling_tier"] == "TIER_D_CROSS_IND_NEG"]
    jids = [pair_meta[i]["jd_id"] for i in indices]
    ir = compute_ir_metrics_grouped(jids, scores, o_grades, rel_threshold=3)

    return {
        "n": len(indices),
        "oracle_pass_rate": round(float(np.mean(o_pass)), 4),
        "pred_score_mean": round(float(np.mean(scores)), 2),
        "pred_score_std": round(float(np.std(scores)), 2),
        "oracle_score_mean": round(float(np.mean(o_scores)), 2),
        "mae": round(float(np.mean(np.abs(scores - o_scores))), 2),
        "rmse": round(float(np.sqrt(np.mean((scores - o_scores) ** 2))), 2),
        "spearman_rho_vs_oracle_score": safe_corr(spearmanr, scores, o_scores),
        "pearson_r_vs_oracle_score": safe_corr(pearsonr, scores, o_scores),
        "kendall_tau_vs_oracle_grade": safe_corr(kendalltau, scores, o_grades),
        "auroc_vs_oracle_gate_pass": safe_roc_auc(o_pass, scores),
        "pr_auc_vs_oracle_gate_pass": safe_pr_auc(o_pass, scores),
        "auroc_vs_oracle_rel_ge3": safe_roc_auc(o_rel_bin, scores),
        "pr_auc_vs_oracle_rel_ge3": safe_pr_auc(o_rel_bin, scores),
        "ece_vs_rel_ge3": compute_ece(np.clip(scores / 100.0, 0.0, 1.0), o_rel_bin),
        "cls_gate_aware_vs_oracle_gate": compute_classification(o_pass, p_gate_aware),
        "cls_mand_status_pass_vs_oracle_gate": compute_classification(o_pass, p_mand),
        "false_high_ge75_on_fail": round(float(np.mean(scores[fail_mask] >= 75.0)), 4)
        if np.any(fail_mask)
        else 0.0,
        "false_med_ge60_on_fail": round(float(np.mean(scores[fail_mask] >= 60.0)), 4)
        if np.any(fail_mask)
        else 0.0,
        "mean_pred_on_oracle_fail": round(float(np.mean(scores[fail_mask])), 2)
        if np.any(fail_mask)
        else 0.0,
        "mean_pred_on_oracle_pass": round(float(np.mean(scores[o_pass == 1])), 2)
        if np.any(o_pass == 1)
        else 0.0,
        "tier_d_cross_ind_mean": round(
            float(np.mean([preds[i]["overall_score"] for i in tier_d_idx])), 2
        )
        if tier_d_idx
        else None,
        "tier_d_cross_ind_ge60_rate": round(
            float(np.mean([1 if preds[i]["overall_score"] >= 60.0 else 0 for i in tier_d_idx])), 4
        )
        if tier_d_idx
        else None,
        "tier_d_cross_ind_ge75_rate": round(
            float(np.mean([1 if preds[i]["overall_score"] >= 75.0 else 0 for i in tier_d_idx])), 4
        )
        if tier_d_idx
        else None,
        "high_on_fail_gate_count": int(
            sum(
                1
                for i in indices
                if preds[i].get("mandatory_status") == "FAIL" and float(preds[i]["overall_score"]) >= 75.0
            )
        ),
        "ir_ranking": ir,
    }


# ---------------------------------------------------------------------------
# Cache warmup & Dev+Val Embedding Debiasing Calibration (Zero Test Leakage)
# ---------------------------------------------------------------------------


def _collect_all_cache_texts(reqs: List[EvaluationRequest]) -> List[str]:
    sen_pat = re.compile(
        r"(?:^|\s)(?:intern|internship|thực tập sinh|thực tập|fresher|junior|jr\.?|middle|mid|senior|sr\.?|lead|principal|staff|nhân viên|chuyên viên|trưởng nhóm|quản lý)(?=\s|$)",
        re.IGNORECASE,
    )
    txts: Set[str] = set(skill_kg._macro_prototypes.values())
    try:
        txts.add(fa_mod._EXEC_SCOPE_PROTOTYPE)
    except Exception:
        pass
    for r in reqs:
        txts.update(
            t.strip()
            for t in generic_matching_engine._collect_semantic_texts(r.candidate_profile, r.job)
            if t and t.strip()
        )
        j_txt = f"{r.job.title or ''} {r.job.description or ''} {r.job.requirements or ''}".lower().strip()
        if j_txt:
            txts.add(j_txt[:320])
        cp = r.candidate_profile
        c_det = (
            f"{cp.profile.desired_title or ''} {cp.profile.professional_summary or ''}"
            if cp.profile
            else ""
        )
        c_sk = " ".join(s.skill_name for s in (cp.skills or []))
        c_ex = " ".join(
            f"{e.position_title or ''} {e.description or ''}"
            for e in (cp.work_experiences or [])
        )
        c_full = f"{c_det} {c_sk} {c_ex}".lower().strip()
        if c_full:
            txts.add(c_full[:320])
        jt = (r.job.title or "").lower().strip()
        jc = re.sub(r"\s+", " ", sen_pat.sub(" ", jt)).strip()
        if jt:
            txts.add(jt)
        if jc:
            txts.add(jc)
        for cl in late_interaction_scorer.extract_clauses_from_job(r.job):
            if cl and cl.strip():
                txts.add(cl.strip())
        for ps in late_interaction_scorer.extract_passages_from_profile(r.candidate_profile):
            if ps and ps.strip():
                txts.add(ps.strip())
        for ex in cp.work_experiences or []:
            pt = (ex.position_title or "").lower().strip()
            pc = re.sub(r"\s+", " ", sen_pat.sub(" ", pt)).strip()
            fe = f"{(ex.description or '').lower()} {(ex.achievements or '').lower()}".strip()
            if pt:
                txts.add(pt)
            if pc:
                txts.add(pc)
            if fe:
                txts.add(fe)
    return sorted((t for t in txts if len(t) > 0), key=len)


def load_and_warm_all_embeddings(
    reqs_1a: List[EvaluationRequest],
    reqs_1b: List[EvaluationRequest],
    edge_reqs: List[EvaluationRequest],
) -> Dict[str, Any]:
    t1a_npy = SCRATCH_DIR / "track1a_emb_cache.npy"
    t1a_keys = SCRATCH_DIR / "track1a_emb_keys.json"
    if not (t1a_npy.exists() and t1a_keys.exists()):
        raise FileNotFoundError(
            "Missing scratch/track1a_emb_cache.npy or track1a_emb_keys.json. Wait for task-756 to finish first."
        )

    k1a = json.loads(t1a_keys.read_text(encoding="utf-8"))
    v1a = np.load(t1a_npy)
    for kt, kv in zip(k1a, v1a):
        semantic_matcher._put_global_cache(kt, np.asarray(kv, dtype=np.float32))
    n_loaded_1a = len(k1a)
    del v1a, k1a
    gc.collect()

    # Check auxiliary scratch cache for Track 1B + Track 3
    aux_npy = SCRATCH_DIR / "track1b_t3_emb_cache.npy"
    aux_keys = SCRATCH_DIR / "track1b_t3_emb_keys.json"
    existing_aux: Dict[str, np.ndarray] = {}
    if aux_npy.exists() and aux_keys.exists():
        kaux = json.loads(aux_keys.read_text(encoding="utf-8"))
        vaux = np.load(aux_npy)
        for kt, kv in zip(kaux, vaux):
            arr_k = np.asarray(kv, dtype=np.float32)
            existing_aux[kt] = arr_k
            semantic_matcher._put_global_cache(kt, arr_k)
        del vaux, kaux
        gc.collect()

    needed_aux = _collect_all_cache_texts(reqs_1b + edge_reqs)
    missing = [
        t
        for t in needed_aux
        if semantic_matcher._cache_key(t) not in semantic_matcher._global_cache
    ]
    if missing:
        model = semantic_matcher._model
        assert model is not None
        print(f"  Encoding {len(missing)} remaining Track 1B + Track 3 unique texts...", flush=True)
        missing_sorted = sorted(missing, key=len)
        enc_map: Dict[str, np.ndarray] = dict(existing_aux)
        with torch.inference_mode():
            for st in range(0, len(missing_sorted), 256):
                batch = missing_sorted[st : st + 256]
                bs = 32 if len(batch[-1]) <= 150 else 16
                vecs = model.encode(
                    batch,
                    batch_size=bs,
                    convert_to_numpy=True,
                    normalize_embeddings=True,
                    show_progress_bar=False,
                )
                for txt, vec in zip(batch, vecs):
                    arr_v = np.asarray(vec, dtype=np.float32)
                    enc_map[txt] = arr_v
                    semantic_matcher._put_global_cache(txt, arr_v)
                del vecs
        save_k = list(enc_map.keys())
        save_v = np.stack([enc_map[k] for k in save_k]).astype(np.float32)
        aux_keys.write_text(json.dumps(save_k, ensure_ascii=False), encoding="utf-8")
        with open(aux_npy, "wb") as fv:
            np.save(fv, save_v)
        del enc_map, save_v, save_k
        gc.collect()
    del existing_aux

    return {
        "track1a_cache_loaded": n_loaded_1a,
        "aux_newly_encoded": len(missing),
        "total_global_cache_size": len(semantic_matcher._global_cache),
    }


def fit_devval_debiasing_transform(
    pair_meta: List[Dict[str, Any]],
    reqs_1a: List[EvaluationRequest],
    top_k: int = 3,
) -> Dict[str, Any]:
    """
    Strictly fits All-but-the-Top (mean subtraction + top-k PC removal) AND
    similarity floor calibration ONLY on DEV_CALIBRATION + DOUBLE_HOLDOUT_VAL.
    DOUBLE_HOLDOUT_TEST has 0 CV overlap and 0 JD overlap with Dev+Val.
    """
    devval_reqs = [
        reqs_1a[i]
        for i, p in enumerate(pair_meta)
        if p["holdout_split"] in ("DEV_CALIBRATION", "DOUBLE_HOLDOUT_VAL")
    ]
    devval_texts = _collect_all_cache_texts(devval_reqs)
    # Use embed_batch so cached lookups hit in microseconds; skip blanks
    vecs = semantic_matcher.embed_batch(devval_texts)
    vecs = np.asarray(vecs, dtype=np.float32)
    norms = np.linalg.norm(vecs, axis=1, keepdims=True)
    valid = norms[:, 0] > 1e-8
    vecs = vecs[valid]

    mu = np.mean(vecs, axis=0).astype(np.float32)
    centered = vecs - mu
    # Fit top-k dominant isotropic axes deterministically
    if len(centered) > 12000:
        idx = np.linspace(0, len(centered) - 1, 12000, dtype=int)
        svd_mat = centered[idx]
    else:
        svd_mat = centered
    _, _, vh = np.linalg.svd(svd_mat, full_matrices=False)
    pcs = vh[:top_k].astype(np.float32)  # shape (top_k, D)

    def _project(v: np.ndarray) -> np.ndarray:
        c = v - mu
        proj = c - (c @ pcs.T) @ pcs
        nrm = np.linalg.norm(proj)
        if nrm > 1e-8:
            return (proj / nrm).astype(np.float32)
        return v

    # Calibrate contrast floor on Dev+Val TIER_D negatives vs TIER_A positives
    neg_raw, neg_deb, pos_raw, pos_deb = [], [], [], []
    for i, p in enumerate(pair_meta):
        if p["holdout_split"] not in ("DEV_CALIBRATION", "DOUBLE_HOLDOUT_VAL"):
            continue
        tier = p["sampling_tier"]
        if tier not in ("TIER_A_SAME_IND_TOP", "TIER_D_CROSS_IND_NEG"):
            continue
        r = reqs_1a[i]
        jt = f"{r.job.title or ''} {r.job.description or ''} {r.job.requirements or ''}".lower()[:320]
        cp = r.candidate_profile
        c_det = f"{cp.profile.desired_title or ''} {cp.profile.professional_summary or ''}" if cp.profile else ""
        c_sk = " ".join(s.skill_name for s in (cp.skills or []))
        c_ex = " ".join(f"{e.position_title or ''} {e.description or ''}" for e in (cp.work_experiences or []))
        ct = f"{c_det} {c_sk} {c_ex}".lower()[:320]
        ej = semantic_matcher.embed_batch([jt])[0]
        ec = semantic_matcher.embed_batch([ct])[0]
        raw_c = float(np.dot(ej, ec))
        deb_c = float(np.dot(_project(ej), _project(ec)))
        if tier == "TIER_D_CROSS_IND_NEG":
            neg_raw.append(raw_c)
            neg_deb.append(deb_c)
        else:
            pos_raw.append(raw_c)
            pos_deb.append(deb_c)

    c_floor = float(np.clip(np.percentile(neg_deb, 65), 0.04, 0.25)) if neg_deb else 0.12
    return {
        "n_devval_texts": int(len(vecs)),
        "top_k": top_k,
        "mu": mu,
        "pcs": pcs,
        "c_floor": c_floor,
        "diagnostics": {
            "n_devval_tier_d": len(neg_raw),
            "n_devval_tier_a": len(pos_raw),
            "raw_tier_d_mean_cos": round(float(np.mean(neg_raw)), 4) if neg_raw else None,
            "raw_tier_a_mean_cos": round(float(np.mean(pos_raw)), 4) if pos_raw else None,
            "debiased_tier_d_mean_cos": round(float(np.mean(neg_deb)), 4) if neg_deb else None,
            "debiased_tier_a_mean_cos": round(float(np.mean(pos_deb)), 4) if pos_deb else None,
            "c_floor_calibrated": round(c_floor, 4),
        },
    }


# ---------------------------------------------------------------------------
# Multi-Industry Expanded Canonical Skills (Exp-3 / Exp-5)
# ---------------------------------------------------------------------------

EXTRA_CANONICAL_SKILLS: Dict[str, List[str]] = {
    "tax accounting": ["kế toán thuế", "tax compliance", "vat", "cit", "pit", "thuế gtgt", "thuế tndn", "khai báo thuế"],
    "financial accounting": ["kế toán tài chính", "báo cáo tài chính", "vas", "ifrs", "hạch toán", "sổ sách kế toán"],
    "auditing": ["kiểm toán", "internal audit", "kiểm toán nội bộ", "external audit"],
    "sap erp": ["sap", "sap fico", "sap mm", "misa", "fast accounting"],
    "seo": ["search engine optimization", "tối ưu hóa công cụ tìm kiếm", "on-page seo", "off-page seo"],
    "performance marketing": ["paid ads", "google ads", "facebook ads", "meta ads", "tiktok ads", "media buying", "sem", "ppc"],
    "content marketing": ["viết bài", "copywriting", "sáng tạo nội dung", "content creator"],
    "b2b sales": ["bán hàng doanh nghiệp", "enterprise sales", "key account management", "phát triển khách hàng b2b"],
    "business development": ["phát triển kinh doanh", "mở rộng thị trường", "partnership", "strategic alliances"],
    "talent acquisition": ["tuyển dụng", "headhunt", "sourcing", "phỏng vấn", "onboarding"],
    "c&b": ["compensation & benefits", "lương thưởng", "tính lương", "payroll", "bhxh", "pit"],
    "labor law": ["luật lao động", "quan hệ lao động", "hợp đồng lao động"],
    "clinical care": ["khám chữa bệnh", "điều trị lâm sàng", "bệnh án", "chăm sóc bệnh nhân", "patient care", "nursing"],
    "pharmacy": ["dược lâm sàng", "cấp phát thuốc", "gpp", "gmp", "kiểm nghiệm dược"],
    "haccp": ["an toàn thực phẩm", "vệ sinh an toàn thực phẩm", "iso 22000", "food safety"],
    "culinary": ["chế biến món ăn", "bếp á", "bếp âu", "kitchen operations", "food preparation"],
    "hotel operations": ["opera pms", "front office", "buồng phòng", "lễ tân khách sạn", "hospitality"],
    "autocad": ["cad", "solidworks", "bản vẽ kỹ thuật", "thiết kế cơ khí"],
    "cnc machining": ["gia công cnc", "vận hành máy cnc", "lập trình cnc", "phay cnc", "tiện cnc"],
    "iso 9001": ["qa/qc", "quản lý chất lượng", "kiểm soát chất lượng", "quality control", "six sigma", "5s"],
    "plc automation": ["plc", "scada", "siemens s7", "tự động hóa", "điện công nghiệp"],
    "supply chain": ["quản lý chuỗi cung ứng", "logistics", "xuất nhập khẩu", "incoterms", "khai báo hải quan", "customs clearance"],
    "wms": ["quản lý kho", "warehouse management", "inventory control", "kiểm kê kho"],
    "corporate law": ["pháp chế doanh nghiệp", "soạn thảo hợp đồng", "tư vấn pháp lý", "compliance"],
    "lesson planning": ["giáo án", "giảng dạy", "pedagogy", "classroom management", "tesol", "ielts teaching"],
}


# ---------------------------------------------------------------------------
# Sandboxed In-Memory Experiment Harness
# ---------------------------------------------------------------------------


@contextlib.contextmanager
def apply_experiment_patches(
    *,
    enable_rule_fixes: bool = False,
    enable_debiased_embed: bool = False,
    enable_domain_taxonomy: bool = False,
    enable_decisions_ac: bool = False,
    debias_params: Optional[Dict[str, Any]] = None,
):
    """
    Applies strictly sandboxed in-memory patches cleanly and restores every single
    original function/dict/config in finally:.
    """
    restores: List[Callable[[], None]] = []
    skill_kg._similarity_cache.clear()
    policy_counters = {
        "waiver_applied_count": 0,
        "unknown_edu_count": 0,
        "unknown_exp_dates_count": 0,
        "decision_b_capped_count": 0,
        "negated_skill_blocked_count": 0,
    }

    try:
        # 1. Enable CandidateCertificate extra fields in memory when rule fixes active
        if enable_rule_fixes:
            orig_cfg = dict(CandidateCertificate.model_config)
            CandidateCertificate.model_config = ConfigDict(extra="allow")
            CandidateCertificate.model_rebuild(force=True)
            CandidateProfilePayload.model_rebuild(force=True)
            EvaluationRequest.model_rebuild(force=True)

            def _restore_cert_model() -> None:
                CandidateCertificate.model_config = orig_cfg  # type: ignore
                CandidateCertificate.model_rebuild(force=True)
                CandidateProfilePayload.model_rebuild(force=True)
                EvaluationRequest.model_rebuild(force=True)

            restores.append(_restore_cert_model)

        # 2. Debiased Isotropic Embeddings (Exp-2 / Exp-5)
        if enable_debiased_embed and debias_params is not None:
            orig_sim = semantic_matcher.compute_similarity
            orig_best = semantic_matcher.compute_best_similarity
            orig_late = late_interaction_scorer.compute_clause_maxsim
            mu = debias_params["mu"]
            pcs = debias_params["pcs"]
            c_floor = float(debias_params["c_floor"])
            proj_cache: Dict[str, np.ndarray] = {}

            def _get_proj_vec(txt: str) -> np.ndarray:
                key = txt.strip()
                cached = proj_cache.get(key)
                if cached is not None:
                    return cached
                raw = semantic_matcher.embed_batch([txt])[0]
                c = raw - mu
                p = c - (c @ pcs.T) @ pcs
                nrm = np.linalg.norm(p)
                if nrm > 1e-8:
                    p = (p / nrm).astype(np.float32)
                else:
                    p = np.asarray(raw, dtype=np.float32)
                proj_cache[key] = p
                return p

            def _cal_cos(a: np.ndarray, b: np.ndarray) -> float:
                raw_cos = float(np.dot(a, b))
                return float(np.clip((raw_cos - c_floor) / max(1.0 - c_floor, 1e-6), 0.0, 1.0))

            def patched_sim(text_a: str, text_b: str) -> float:
                if not text_a or not text_b:
                    return 0.0
                return _cal_cos(_get_proj_vec(text_a), _get_proj_vec(text_b))

            def patched_best(target: str, candidates: List[str]) -> float:
                if not target or not candidates:
                    return 0.0
                vt = _get_proj_vec(target)
                return max((_cal_cos(vt, _get_proj_vec(c)) for c in candidates if c), default=0.0)

            def patched_late(jd_clauses: List[str], cand_passages: List[str]) -> Tuple[float, List[Any]]:
                if not jd_clauses or not cand_passages:
                    return 0.0, []
                q_vecs = np.stack([_get_proj_vec(c) for c in jd_clauses])
                d_vecs = np.stack([_get_proj_vec(p) for p in cand_passages])
                sim_mat = np.dot(q_vecs, d_vecs.T)
                cal_mat = np.clip((sim_mat - c_floor) / max(1.0 - c_floor, 1e-6), 0.0, 1.0)
                max_sims = np.max(cal_mat, axis=1)
                score = float(np.mean(max_sims))
                alignments = []
                for idx_q, clause in enumerate(jd_clauses):
                    best_j = int(np.argmax(cal_mat[idx_q]))
                    alignments.append(
                        {
                            "jd_clause": clause[:80],
                            "best_passage": cand_passages[best_j][:80],
                            "sim": round(float(max_sims[idx_q]), 4),
                        }
                    )
                return round(score, 4), alignments

            semantic_matcher.compute_similarity = patched_sim  # type: ignore
            semantic_matcher.compute_best_similarity = patched_best  # type: ignore
            late_interaction_scorer.compute_clause_maxsim = patched_late  # type: ignore

            def _restore_emb() -> None:
                semantic_matcher.compute_similarity = orig_sim  # type: ignore
                semantic_matcher.compute_best_similarity = orig_best  # type: ignore
                late_interaction_scorer.compute_clause_maxsim = orig_late  # type: ignore
                proj_cache.clear()

            restores.append(_restore_emb)

        # 3. Multi-Industry Taxonomy & Cross-Domain Guard (Exp-3 / Exp-5)
        if enable_domain_taxonomy:
            orig_canon = copy.deepcopy(norm_mod.CANONICAL_SKILLS)
            if isinstance(norm_mod.CANONICAL_SKILLS, dict):
                norm_mod.CANONICAL_SKILLS.update(EXTRA_CANONICAL_SKILLS)
            elif isinstance(norm_mod.CANONICAL_SKILLS, (set, list)):
                extra_flat = list(EXTRA_CANONICAL_SKILLS.keys()) + [
                    x for vs in EXTRA_CANONICAL_SKILLS.values() for x in vs
                ]
                if isinstance(norm_mod.CANONICAL_SKILLS, set):
                    norm_mod.CANONICAL_SKILLS.update(extra_flat)
                else:
                    norm_mod.CANONICAL_SKILLS.extend(extra_flat)

            orig_calc_dom = generic_matching_engine._calc_domain_compatibility

            def patched_calc_dom(job_sub: str, cand_sub: str) -> float:
                sc = float(orig_calc_dom(job_sub, cand_sub))
                if job_sub != "GENERAL_PROFESSIONAL" and cand_sub != "GENERAL_PROFESSIONAL":
                    jd_disc = GenericMatchingEngine.SUBDOMAIN_TO_ACADEMIC_DISCIPLINE.get(job_sub)
                    cd_disc = GenericMatchingEngine.SUBDOMAIN_TO_ACADEMIC_DISCIPLINE.get(cand_sub)
                    if jd_disc and cd_disc and jd_disc != cd_disc:
                        compat = GenericMatchingEngine.DISCIPLINE_COMPATIBILITY.get(jd_disc, set())
                        if cd_disc not in compat:
                            sc = min(sc, 0.25)
                return sc

            generic_matching_engine._calc_domain_compatibility = patched_calc_dom  # type: ignore

            def _restore_tax() -> None:
                if isinstance(norm_mod.CANONICAL_SKILLS, dict):
                    norm_mod.CANONICAL_SKILLS.clear()
                    norm_mod.CANONICAL_SKILLS.update(orig_canon)
                elif isinstance(norm_mod.CANONICAL_SKILLS, set):
                    norm_mod.CANONICAL_SKILLS.clear()
                    norm_mod.CANONICAL_SKILLS.update(orig_canon)
                elif isinstance(norm_mod.CANONICAL_SKILLS, list):
                    norm_mod.CANONICAL_SKILLS[:] = orig_canon
                generic_matching_engine._calc_domain_compatibility = orig_calc_dom  # type: ignore

            restores.append(_restore_tax)

        # 4. Rule Engine, Parser, Transferable & Certificate Bugfixes (Exp-1 / Exp-5)
        if enable_rule_fixes or enable_decisions_ac:
            orig_extract_deg = generic_matching_engine._extract_job_degree_req
            orig_match_edu = generic_matching_engine._match_education
            orig_match_certs = generic_matching_engine._match_certificates
            orig_match_skills = generic_matching_engine._match_skills
            orig_match_exp = generic_matching_engine._match_experience
            orig_check_trans = transferable_skills_engine.check_transferable
            orig_eval_best = transferable_skills_engine.evaluate_best_candidate_skill
            orig_calc_score = score_engine.calculate
            orig_audit_prof = fa_mod.anti_inflation_auditor.audit_profile
            orig_me_eval = matching_engine.evaluate
            orig_equiv = copy.deepcopy(getattr(GenericMatchingEngine, "EQUIVALENCES", {}))

            # Track active per-request context cleanly using request-scoped flag container
            active_flags: Dict[str, Any] = {}

            if enable_rule_fixes:
                # 4a. Clean cross-vendor false equivalences inside _match_certificates (EC-CL-04 / EC-CL-05)
                def _strip_cross_vendor_non_equiv_certs(cand_profile: Any, job_obj: Any) -> Any:
                    req_names = [
                        (getattr(rc, "certificate_name", None) or "").lower()
                        for rc in (getattr(job_obj, "required_certificates", None) or [])
                    ]
                    needs_aws = any("aws" in rn and "docker" not in rn for rn in req_names)
                    needs_docker = any("docker" in rn and "aws" not in rn for rn in req_names)
                    needs_pmp = any("pmp" in rn and "six sigma" not in rn for rn in req_names)
                    needs_six_sigma = any("six sigma" in rn and "pmp" not in rn for rn in req_names)
                    kept = []
                    for c in getattr(cand_profile, "certificates", None) or []:
                        cn = (getattr(c, "certificate_name", None) or "").lower()
                        if needs_aws and "docker" in cn and "aws" not in cn:
                            continue
                        if needs_docker and "aws" in cn and "docker" not in cn:
                            continue
                        if needs_pmp and "six sigma" in cn and "pmp" not in cn:
                            continue
                        if needs_six_sigma and "pmp" in cn and "six sigma" not in cn:
                            continue
                        kept.append(c)
                    if len(kept) != len(getattr(cand_profile, "certificates", None) or []):
                        return cand_profile.model_copy(update={"certificates": kept})
                    return cand_profile

                # 4b. Fix _extract_job_degree_req returning int across bachelor/master/phd English+VN variants (EC-ED-05 / EC-ED-06)
                def patched_extract_deg(job_obj: Any, *a: Any, **kw: Any) -> int:
                    orig_val = int(orig_extract_deg(job_obj, *a, **kw) or 0)
                    blob = " ".join(
                        filter(
                            None,
                            [
                                getattr(job_obj, "education_requirement", None),
                                getattr(job_obj, "requirements", None),
                                getattr(job_obj, "description", None),
                            ],
                        )
                    ).lower()
                    det = 0
                    if re.search(r"\b(?:phd|doctorate|tiến\s*sĩ)\b", blob):
                        det = 5
                    elif re.search(r"\b(?:master(?:'s)?|thạc\s*sĩ|mba|msc)\b", blob):
                        det = 4
                    elif re.search(r"\b(?:bachelor(?:'s)?|cử\s*nhân|đại\s*học|university\s+degree)\b", blob):
                        det = 3
                    elif re.search(r"\b(?:associate(?:'s)?|cao\s*đẳng)\b", blob):
                        det = 2
                    return max(orig_val, det)

                generic_matching_engine._extract_job_degree_req = patched_extract_deg  # type: ignore

                # 4c. Homologous peer credit & strict non-substitutable block (EC-SK-16)
                HOMOLOGOUS_PEERS = {
                    frozenset(("postgresql", "mysql")): 0.88,
                    frozenset(("postgresql", "mariadb")): 0.86,
                    frozenset(("mysql", "mariadb")): 0.90,
                    frozenset(("gitlab ci", "github actions")): 0.86,
                }
                NON_SUB_BLOCKS = {
                    ("docker", "kubernetes"): 0.35,
                    ("html", "javascript"): 0.30,
                    ("css", "javascript"): 0.30,
                    ("html/css", "javascript"): 0.30,
                    ("seo", "performance marketing"): 0.35,
                    ("financial accounting", "tax accounting"): 0.35,
                    ("ui design", "ux research"): 0.35,
                    ("sales", "business development"): 0.35,
                }

                def _canon_sk(s: str) -> str:
                    sl = (s or "").lower().strip()
                    if sl in ("postgres", "psql"):
                        return "postgresql"
                    return sl

                sig_check = inspect.signature(orig_check_trans)
                sig_eval_best = inspect.signature(orig_eval_best)

                def patched_check_trans(*a: Any, **kw: Any) -> Tuple[bool, float, Any, str]:
                    b = sig_check.bind(*a, **kw)
                    b.apply_defaults()
                    tgt_sk = b.arguments["target_skill"]
                    cand_sk = b.arguments["candidate_skill"]
                    r_c = _canon_sk(tgt_sk)
                    c_c = _canon_sk(cand_sk)
                    pair_f = frozenset((r_c, c_c))
                    if r_c != c_c and pair_f in HOMOLOGOUS_PEERS:
                        return True, HOMOLOGOUS_PEERS[pair_f], ts_mod.TransferDirection.PEER, "Same relational SQL family"
                    if (c_c, r_c) in NON_SUB_BLOCKS:
                        cap_val = NON_SUB_BLOCKS[(c_c, r_c)]
                        return False, cap_val, ts_mod.TransferDirection.GENERAL, "Related but non-substitutable role/tool"
                    return orig_check_trans(*b.args, **b.kwargs)

                def patched_eval_best(*a: Any, **kw: Any) -> Any:
                    b = sig_eval_best.bind(*a, **kw)
                    b.apply_defaults()
                    tgt_sk = b.arguments["target_skill"]
                    cand_skills = b.arguments.get("candidate_skills") or []
                    res = orig_eval_best(*b.args, **b.kwargs)
                    r_c = _canon_sk(tgt_sk)
                    if res is not None:
                        src_c = _canon_sk(getattr(res, "source_skill", ""))
                        if (src_c, r_c) in NON_SUB_BLOCKS and float(getattr(res, "credit", 0.0) or 0.0) > 0.35:
                            res.credit = NON_SUB_BLOCKS[(src_c, r_c)]
                            res.is_transferable = False
                            res.is_high_grade = False
                        for cs_obj in cand_skills:
                            cs = (cs_obj.get("skill_name") or cs_obj.get("name") or "") if isinstance(cs_obj, dict) else (getattr(cs_obj, "skill_name", "") or "")
                            c_c = _canon_sk(cs)
                            pair_f = frozenset((r_c, c_c))
                            if r_c != c_c and pair_f in HOMOLOGOUS_PEERS:
                                peer_cr = HOMOLOGOUS_PEERS[pair_f]
                                if float(getattr(res, "credit", 0.0) or 0.0) < peer_cr:
                                    res.credit = peer_cr
                                    res.source_skill = cs
                                    res.is_transferable = True
                                    res.is_high_grade = True
                                    res.direction = ts_mod.TransferDirection.PEER
                    return res

                transferable_skills_engine.check_transferable = patched_check_trans  # type: ignore
                transferable_skills_engine.evaluate_best_candidate_skill = patched_eval_best  # type: ignore

                # 4d. Skill Negation / Learning Exclusion + Passive/Claim-only Audit + Homologous Mandatory Peer (EC-SK-10/11/12/16)
                LEARNING_NEG_PAT = re.compile(
                    r"(?:đang\s*học|tự\s*học|muốn\s*học|sắp\s*học|tìm\s*hiểu|mới\s*bắt\s*đầu|chưa\s*biết|chưa\s*từng|không\s*biết|chưa\s*có\s*kinh\s*nghiệm|learning|studying|self[- ]?taught|beginner\s+course|want\s+to\s+learn|currently\s+taking)",
                    re.IGNORECASE,
                )
                PASSIVE_PAT = re.compile(
                    r"(?:biết\s*sơ\s*qua|nghe\s*nói|từng\s*đọc\s*qua|basic\s*awareness|familiar\s+with|exposure\s+only|high[\s-]level\s+overview)",
                    re.IGNORECASE,
                )

                def _clauses_with_skill(text: str, sk_low: str) -> List[str]:
                    if not text or sk_low not in text:
                        return []
                    return [
                        cl.strip()
                        for cl in re.split(r"[\n.;,()]+", text)
                        if sk_low in cl
                    ]

                def patched_match_skills(cand_profile: Any, job: Any, *args: Any, **kwargs: Any) -> Dict[str, Any]:
                    prof = getattr(cand_profile, "profile", None)
                    summary_low = (getattr(prof, "professional_summary", "") or "").lower()
                    desired_low = (getattr(prof, "desired_title", "") or "").lower()
                    exps_list = getattr(cand_profile, "work_experiences", None) or []
                    exp_texts = " ; ".join(
                        f"{getattr(e, 'position_title', '') or ''} {getattr(e, 'description', '') or ''} {getattr(e, 'achievements', '') or ''}"
                        for e in exps_list
                    ).lower()
                    proj_texts = " ; ".join(
                        f"{getattr(p, 'title', '') or ''} {getattr(p, 'description', '') or ''}"
                        for p in (getattr(cand_profile, "projects", None) or [])
                    ).lower()
                    evidence_corpus = f"{summary_low} ; {desired_low} ; {exp_texts} ; {proj_texts}"
                    work_proj_corpus = f"{exp_texts} ; {proj_texts}"

                    # Filter candidate skills that contain negation/learning phrase OR whose only text trace is negated/learning
                    kept_skills = []
                    for sk_obj in getattr(cand_profile, "skills", None) or []:
                        sn = (getattr(sk_obj, "skill_name", "") or "").strip()
                        sn_low = sn.lower()
                        if LEARNING_NEG_PAT.search(sn_low):
                            policy_counters["negated_skill_blocked_count"] += 1
                            continue
                        cls = _clauses_with_skill(evidence_corpus, sn_low)
                        if cls and all(LEARNING_NEG_PAT.search(cl) for cl in cls):
                            policy_counters["negated_skill_blocked_count"] += 1
                            continue
                        kept_skills.append(sk_obj)

                    def _scrub_learning(txt: Optional[str]) -> Optional[str]:
                        if not txt:
                            return txt
                        parts = re.split(r"([.;,\n]+)", txt)
                        out_p = []
                        for part in parts:
                            if LEARNING_NEG_PAT.search(part):
                                out_p.append(" ")
                            else:
                                out_p.append(part)
                        return "".join(out_p)

                    scrub_prof = cand_profile
                    if len(kept_skills) != len(getattr(cand_profile, "skills", None) or []) or LEARNING_NEG_PAT.search(evidence_corpus):
                        new_exps = [
                            e.model_copy(update={"description": _scrub_learning(e.description), "achievements": _scrub_learning(e.achievements)})
                            for e in exps_list
                        ]
                        new_profile_hdr = (
                            prof.model_copy(update={"professional_summary": _scrub_learning(prof.professional_summary)})
                            if prof is not None
                            else None
                        )
                        scrub_prof = cand_profile.model_copy(
                            update={"skills": kept_skills, "work_experiences": new_exps, "profile": new_profile_hdr}
                        )

                    res = orig_match_skills(scrub_prof, job, *args, **kwargs)
                    if isinstance(res, dict):
                        req_skills = {
                            (s.skill_name or "").lower(): bool(getattr(s, "is_mandatory", False))
                            for s in (getattr(job, "required_skills", None) or [])
                        }
                        # Promote homologous peer transfers >= 0.85 (e.g. PostgreSQL <-> MySQL = 0.88) out of missing_mandatory
                        cand_sk_list = [
                            (getattr(s, "skill_name", "") or "").strip()
                            for s in kept_skills
                        ]
                        cur_missing_m = list(res.get("missing_mandatory") or [])
                        cond_m = list(res.get("conditional_mandatory") or [])
                        promoted_names: Set[str] = set()
                        for matched_item in res.get("matched") or []:
                            if not isinstance(matched_item, dict):
                                continue
                            m_name = (matched_item.get("name") or "").strip()
                            if m_name in cur_missing_m or (m_name and matched_item.get("isMandatory")):
                                r_c = _canon_sk(m_name)
                                best_peer_cr = max(
                                    (
                                        HOMOLOGOUS_PEERS[frozenset((r_c, _canon_sk(cs)))]
                                        for cs in cand_sk_list
                                        if r_c != _canon_sk(cs) and frozenset((r_c, _canon_sk(cs))) in HOMOLOGOUS_PEERS
                                    ),
                                    default=0.0,
                                )
                                if best_peer_cr >= 0.85:
                                    matched_item["transfer_credit"] = round(best_peer_cr, 2)
                                    matched_item["is_conditional_pass"] = True
                                    matched_item["requires_interview_verification"] = True
                                    promoted_names.add(m_name)
                        if promoted_names:
                            cur_missing_m = [x for x in cur_missing_m if x not in promoted_names]
                            for pm in promoted_names:
                                if pm not in cond_m:
                                    cond_m.append(pm)
                            res["missing_mandatory"] = cur_missing_m
                            res["conditional_mandatory"] = cond_m
                            tot_m = max(1, sum(1 for v in req_skills.values() if v))
                            res["mandatory_ratio"] = round(max(0, tot_m - len(cur_missing_m)) / tot_m, 4)

                        weak_mandatory = []
                        unverified_names: Set[str] = set()
                        total_matched_items = 0
                        unevidenced_matched_items = 0
                        for container_key in ("matched", "evidence"):
                            for item in (res.get(container_key) or []):
                                if not isinstance(item, dict):
                                    continue
                                sk_name = (item.get("name") or item.get("skillName") or "").strip()
                                sk_l = sk_name.lower()
                                if not sk_l:
                                    continue
                                if container_key == "matched":
                                    total_matched_items += 1
                                cls_ev = _clauses_with_skill(evidence_corpus, sk_l)
                                is_passive = bool(cls_ev and all(PASSIVE_PAT.search(c) for c in cls_ev))
                                # Also check whether skill or its transfer source appears in work/project corpus when exps exist
                                src_sk = (item.get("source_skill") or "").lower().strip()
                                in_work_or_proj = bool(
                                    (sk_l in work_proj_corpus) or (src_sk and src_sk in work_proj_corpus)
                                )
                                if is_passive or (bool(exps_list) and not in_work_or_proj and "kinh nghiệm" not in (item.get("source") or "").lower()):
                                    item["requires_interview_verification"] = True
                                    if is_passive:
                                        item["is_conditional_pass"] = True
                                    if container_key == "matched":
                                        unevidenced_matched_items += 1
                                        unverified_names.add(sk_name)
                                    if is_passive and req_skills.get(sk_l, False):
                                        weak_mandatory.append(sk_name)
                        if weak_mandatory:
                            for wm in weak_mandatory:
                                if wm not in cur_missing_m:
                                    cur_missing_m.append(wm)
                            res["missing_mandatory"] = cur_missing_m
                            tot_m = max(1, sum(1 for v in req_skills.values() if v))
                            matched_m = max(0, tot_m - len(cur_missing_m))
                            res["mandatory_ratio"] = round(matched_m / tot_m, 4)
                            if "score" in res:
                                res["score"] = round(float(res["score"]) * 0.35, 4)
                        elif total_matched_items > 0 and unevidenced_matched_items > 0:
                            evidenced_frac = (total_matched_items - unevidenced_matched_items) / total_matched_items
                            discount = 0.62 + 0.38 * evidenced_frac
                            res["score"] = round(float(res.get("score", 0.0)) * discount, 4)
                    return res

                generic_matching_engine._match_skills = patched_match_skills  # type: ignore

                # 4e. Certificate Expiry & Cross-Vendor Fix (EC-CL-03 / EC-CL-04 / EC-CL-05)
                sig_certs = inspect.signature(orig_match_certs)

                def patched_match_certs(*a: Any, **kw: Any) -> Dict[str, Any]:
                    bound_c = sig_certs.bind(*a, **kw)
                    bound_c.apply_defaults()
                    cand_profile = _strip_cross_vendor_non_equiv_certs(
                        bound_c.arguments["cand_profile"], bound_c.arguments["job"]
                    )
                    job_obj = bound_c.arguments["job"]
                    eval_dt_arg = bound_c.arguments.get("eval_dt")
                    if eval_dt_arg is not None:
                        now_str = str(eval_dt_arg)[:10]
                    elif getattr(job_obj, "evaluation_date", None):
                        now_str = str(job_obj.evaluation_date)[:10]
                    else:
                        now_str = "2026-11-13"
                    active_certs = []
                    expired_names = []
                    for c in getattr(cand_profile, "certificates", None) or []:
                        exp_d = getattr(c, "expiry_date", None)
                        if exp_d is None and getattr(c, "model_extra", None):
                            exp_d = c.model_extra.get("expiry_date")
                        if exp_d and str(exp_d)[:10] < now_str:
                            expired_names.append(getattr(c, "certificate_name", ""))
                            continue
                        active_certs.append(c)
                    if expired_names:
                        cand_profile = cand_profile.model_copy(update={"certificates": active_certs})
                    bound_c.arguments["cand_profile"] = cand_profile
                    res = orig_match_certs(*bound_c.args, **bound_c.kwargs)
                    if expired_names and isinstance(res, dict):
                        res.setdefault("expired_certificates", []).extend(expired_names)
                    return res

                generic_matching_engine._match_certificates = patched_match_certs  # type: ignore

            # 4f. Experience Guard (Interval-union overlap fix + [0,1] scale + Recency decay + Decision C UNKNOWN dates)
            sig_exp = inspect.signature(orig_match_exp)

            def _merged_span_years(exps: List[Any], eval_ref: str = "2026-11-13") -> float:
                intervals: List[Tuple[int, int]] = []
                try:
                    ref_dt = dt_mod.date.fromisoformat(str(eval_ref)[:10])
                except Exception:
                    ref_dt = dt_mod.date(2026, 11, 13)
                for e in exps:
                    sd = getattr(e, "start_date", None)
                    if not sd:
                        continue
                    try:
                        s_dt = dt_mod.date.fromisoformat(str(sd)[:10])
                    except Exception:
                        continue
                    ed = getattr(e, "end_date", None)
                    if ed:
                        try:
                            e_dt = dt_mod.date.fromisoformat(str(ed)[:10])
                        except Exception:
                            e_dt = ref_dt
                    elif getattr(e, "is_current", False):
                        e_dt = ref_dt
                    else:
                        continue
                    if e_dt > s_dt:
                        intervals.append((s_dt.toordinal(), e_dt.toordinal()))
                if not intervals:
                    return 0.0
                intervals.sort()
                merged = [intervals[0]]
                for st, en in intervals[1:]:
                    if st <= merged[-1][1]:
                        merged[-1] = (merged[-1][0], max(merged[-1][1], en))
                    else:
                        merged.append((st, en))
                total_days = sum(en - st for st, en in merged)
                return round(total_days / 365.25, 2)

            def patched_match_exp(*a: Any, **kw: Any) -> Dict[str, Any]:
                bound_e = sig_exp.bind(*a, **kw)
                bound_e.apply_defaults()
                cand_profile = bound_e.arguments["cand_profile"]
                job_obj = bound_e.arguments["job"]
                domain_compat = float(bound_e.arguments.get("domain_compat", 1.0) or 1.0)
                res = orig_match_exp(*bound_e.args, **bound_e.kwargs)
                if isinstance(res, dict):
                    exps = getattr(cand_profile, "work_experiences", None) or []
                    has_any_date = any(getattr(e, "start_date", None) for e in exps)
                    res["experience_data_status"] = "UNKNOWN" if (exps and not has_any_date) else "KNOWN"
                    if enable_rule_fixes:
                        # Fix overlapping job double-counting (EC-EX-03)
                        merged_y = _merged_span_years(exps, getattr(job_obj, "evaluation_date", None) or "2026-11-13")
                        if has_any_date and merged_y > 0.0:
                            orig_rel = float(res.get("relevant_years", 0.0) or 0.0)
                            if orig_rel > merged_y + 0.1:
                                ratio_clamp = merged_y / max(orig_rel, 0.1)
                                res["relevant_years"] = min(orig_rel, merged_y)
                                res["total_years"] = min(float(res.get("total_years", 0.0) or 0.0), merged_y)
                                res["score"] = round(float(res.get("score", 0.0)) * (0.55 + 0.45 * ratio_clamp), 4)
                        rel_y = float(res.get("relevant_years", 0.0) or 0.0)
                        req_y = float(getattr(job_obj, "required_experience_years", 0) or 0)
                        if domain_compat < 0.45 or (req_y >= 2.0 and rel_y < 0.25 * req_y):
                            res["score"] = min(float(res.get("score", 0.0)), 0.25)
                        elif req_y >= 1.5 and rel_y < 0.52 * req_y:
                            res["score"] = min(float(res.get("score", 0.0)), 0.40)
                        # Apply intern penalty when Senior role + Intern title (EC-EX-05)
                        req_lvl = (getattr(job_obj, "experience_level", "") or "").upper()
                        best_t = (res.get("best_title") or "").lower()
                        if req_lvl in ("SENIOR", "LEAD", "PRINCIPAL") and any(w in best_t for w in ("intern", "trainee", "thực tập")):
                            res["score"] = min(float(res.get("score", 0.0)), 0.35)
                return res

            generic_matching_engine._match_experience = patched_match_exp  # type: ignore

            # 5. Education Wrapper: Wrong-Major Uniform Cap (Exp-1) & Decision C UNKNOWN (Exp-4) on [0, 1] scale
            def patched_match_edu(cand_profile: Any, job: Any, *a: Any, **kw: Any) -> Dict[str, Any]:
                res = orig_match_edu(cand_profile, job, *a, **kw)
                if not isinstance(res, dict):
                    return res
                edus = getattr(cand_profile, "educations", None) or []
                req_lvl = int(generic_matching_engine._extract_job_degree_req(job) or 0)
                res["req_degree_level"] = max(int(res.get("req_degree_level", 0) or 0), req_lvl)
                has_req = res["req_degree_level"] > 0
                majors_nonempty = [e for e in edus if (getattr(e, "major", None) or "").strip()]

                if enable_rule_fixes:
                    # Fix EC-ED-02: Wrong-major Master NEVER outscores wrong-major Bachelor ([0, 1] scale!)
                    major_passed = bool(res.get("major_passed", True))
                    if edus and majors_nonempty and not major_passed and (has_req or bool(res.get("failures"))):
                        res["score"] = min(float(res.get("score", 0.0)), 0.28)

                if enable_decisions_ac:
                    # Decision C: Empty educations OR empty major under explicit degree requirement -> UNKNOWN
                    if has_req and ((not edus) or (not majors_nonempty)):
                        res["education_status"] = "UNKNOWN"
                        res["missing_data_flag"] = True
                        res["score"] = 0.50
                        res["degree_passed"] = True
                        res["major_passed"] = True
                        res["failures"] = []
                        policy_counters["unknown_edu_count"] += 1
                    else:
                        res["education_status"] = "FAIL" if (not res.get("degree_passed", True) or not res.get("major_passed", True) or bool(res.get("failures"))) else "PASSED"
                return res

            generic_matching_engine._match_education = patched_match_edu  # type: ignore

            # 5b. Fraud Auditor Hook: Flag executive title vs debiased/weak scope mismatch (EC-EX-07)
            if enable_rule_fixes:
                def patched_audit_prof(cand_profile: Any, job_obj: Any = None, *a: Any, **kw: Any) -> Dict[str, Any]:
                    out = orig_audit_prof(cand_profile, job_obj, *a, **kw) if len(inspect.signature(orig_audit_prof).parameters) >= 2 else orig_audit_prof(cand_profile)
                    if isinstance(out, dict):
                        for ex in getattr(cand_profile, "work_experiences", None) or []:
                            pt = (getattr(ex, "position_title", "") or "").lower()
                            desc = (getattr(ex, "description", "") or "").lower()
                            is_exec = bool(re.search(r"\b(?:vp|vice president|chief|cto|ceo|cfo|coo|director|head of)\b", pt))
                            if is_exec and desc:
                                sim_exec = semantic_matcher.compute_similarity(fa_mod._EXEC_SCOPE_PROTOTYPE, desc)
                                short_or_personal = len(desc.split()) < 12 and any(k in desc for k in ("personal", "occasionally", "small", "hobby", "cá nhân", "nhỏ"))
                                if sim_exec < 0.38 or short_or_personal:
                                    msg = f"Rủi ro thổi phồng chức danh ({ex.position_title}): mô tả công việc không tương xứng quy mô cấp điều hành (sim={sim_exec:.2f})."
                                    if msg not in out.get("inflation_flags", []):
                                        out.setdefault("inflation_flags", []).append(msg)
                                        out.setdefault("inflation_flag_details", []).append({"type": "EXECUTIVE_SCOPE_MISMATCH", "severity": "HIGH", "reason": msg})
                                        out["evidence_confidence"] = min(float(out.get("evidence_confidence", 1.0)), 0.55)
                                        out["is_credible"] = False
                    return out

                fa_mod.anti_inflation_auditor.audit_profile = patched_audit_prof  # type: ignore

            # 6. ScoreEngine.calculate Wrapper (Decision B cap + Decision A Waiver + Relevant-Years Gate + Decision C UNKNOWN + Recency + Fraud penalty)
            sig_sc = inspect.signature(orig_calc_score)

            def patched_calc_score(*args: Any, **kwargs: Any) -> Dict[str, Any]:
                bound = sig_sc.bind(*args, **kwargs)
                bound.apply_defaults()
                match_metrics = bound.arguments.get("match_metrics") or {}
                request = bound.arguments.get("request")
                job = request.job if request is not None else None

                exp_m = match_metrics.get("experience") or {}
                edu_m = match_metrics.get("education") or {}
                sk_m = match_metrics.get("skills") or {}
                audit_m = match_metrics.get("audit") or {}
                dom_compat = float(match_metrics.get("domain_compatibility", 1.0) or 1.0)
                recency_val = float(match_metrics.get("temporal_recency_score", 1.0) or 1.0)

                if enable_rule_fixes and recency_val < 0.70 and isinstance(exp_m, dict):
                    exp_m["score"] = round(float(exp_m.get("score", 0.0)) * (0.55 + 0.45 * recency_val), 4)

                # Decision C: track missing exp dates
                if enable_decisions_ac and exp_m.get("experience_data_status") == "UNKNOWN":
                    policy_counters["unknown_exp_dates_count"] += 1

                # Decision A: Experience-based waiver for education failure when policy allows
                waiver_note = None
                if enable_decisions_ac and job is not None:
                    edu_failed = (not edu_m.get("degree_passed", True)) or (not edu_m.get("major_passed", True)) or bool(edu_m.get("failures"))
                    lvl_mode = getattr(job, "level_requirement_mode", "ADVISORY")
                    req_min_y = float(getattr(job, "required_experience_years", 0) or 0)
                    rel_y = float(exp_m.get("relevant_years", 0.0) or 0.0)
                    man_r = float(sk_m.get("mandatory_ratio", 1.0) or 0.0)
                    if (
                        edu_failed
                        and lvl_mode != "STRICT_DEGREE"
                        and rel_y >= max(req_min_y + 2.0, 3.0)
                        and man_r >= 0.80
                    ):
                        edu_m["degree_passed"] = True
                        edu_m["major_passed"] = True
                        edu_m["failures"] = []
                        edu_m["score"] = max(float(edu_m.get("score", 0.0)), 0.65)
                        edu_m["education_status"] = "WAIVED_BY_EXPERIENCE"
                        waiver_note = {
                            "type": "EDUCATION_WAIVED_BY_EXPERIENCE",
                            "relevant_years": rel_y,
                            "mandatory_skill_ratio": man_r,
                        }
                        policy_counters["waiver_applied_count"] += 1

                # Recalculate base score cleanly
                out = orig_calc_score(*bound.args, **bound.kwargs)
                if not isinstance(out, dict):
                    return out

                failures = list(out.get("mandatory_failures") or [])
                man_status = out.get("mandatory_status", "PASS")
                final_overall = float(out.get("overall_score", 0.0))
                req_min_y = float(getattr(job, "required_experience_years", 0) or 0) if job is not None else 0.0
                rel_y = float(exp_m.get("relevant_years", 0.0) or 0.0)
                lvl_mode = getattr(job, "level_requirement_mode", "ADVISORY") if job is not None else "ADVISORY"
                exp_unk = exp_m.get("experience_data_status") == "UNKNOWN"
                edu_unk = edu_m.get("education_status") == "UNKNOWN"

                if enable_rule_fixes:
                    # Relevant-years gate check (REQUIRED any shortfall, ADVISORY severe <=50% shortfall)
                    if not (enable_decisions_ac and exp_unk) and req_min_y > 0:
                        severe_shortfall = (req_min_y >= 2.0 and rel_y <= 0.51 * req_min_y)
                        strict_shortfall = (lvl_mode == "REQUIRED" and rel_y < req_min_y)
                        if severe_shortfall or strict_shortfall:
                            has_exp_f = any(isinstance(f, dict) and f.get("type") == "EXPERIENCE" for f in failures)
                            if not has_exp_f:
                                failures.append(
                                    {
                                        "type": "EXPERIENCE",
                                        "requirement": f"{req_min_y} năm kinh nghiệm liên quan",
                                        "candidateValue": f"{round(rel_y, 2)} năm",
                                        "status": "FAIL",
                                        "reason": "Kinh nghiệm thực tế liên quan chưa đáp ứng mức tối thiểu.",
                                    }
                                )
                            man_status = "FAIL"

                    # Fraud / Inflation deduction
                    inf_flags = audit_m.get("inflation_flags") or []
                    if inf_flags:
                        deduct = min(35.0, 22.0 + 6.0 * (len(inf_flags) - 1))
                        final_overall = max(0.0, round(final_overall - deduct, 2))

                    # Decision B Hard Cap Enforcement (monotonically preserving order below cap)
                    if man_status == "FAIL":
                        man_r = float(sk_m.get("mandatory_ratio", 0.0) or 0.0)
                        cap = 49.9 if (man_r < 0.50 or dom_compat < 0.45 or len(failures) >= 2) else 59.9
                        t = 0.70 * cap
                        if final_overall > t:
                            final_overall = round(t + ((final_overall - t) / (100.0 - t)) * (cap - t), 2)
                        final_overall = min(final_overall, cap)
                        out["mandatory_score_cap"] = cap
                        out["match_level"] = "LOW" if final_overall < 50.0 else "MEDIUM"
                        policy_counters["decision_b_capped_count"] += 1
                    else:
                        if inf_flags and final_overall >= 60.0:
                            final_overall = 58.0
                        out["match_level"] = (
                            "HIGH" if final_overall >= 75.0 else ("MEDIUM" if final_overall >= 50.0 else "LOW")
                        )

                if enable_decisions_ac and man_status != "FAIL":
                    if edu_unk or (exp_unk and req_min_y > 0):
                        man_status = "UNKNOWN"

                out["mandatory_status"] = man_status
                out["mandatory_failures"] = failures
                out["overall_score"] = round(final_overall, 2)
                active_flags["last_cap"] = out.get("mandatory_score_cap")
                active_flags["last_status"] = man_status
                active_flags["last_waiver"] = waiver_note
                return out

            score_engine.calculate = patched_calc_score  # type: ignore

            # 7. Ensure MatchingEngine.evaluate retains Decision B cap after optional LLM adjust
            sig_me = inspect.signature(orig_me_eval)

            def patched_me_eval(*args: Any, **kwargs: Any) -> Any:
                active_flags.clear()
                resp = orig_me_eval(*args, **kwargs)
                if enable_rule_fixes and resp.mandatory_status == "FAIL":
                    cap = active_flags.get("last_cap") or 59.9
                    if resp.overall_score > cap:
                        t = 0.70 * cap
                        resp.overall_score = round(
                            min(cap, t + ((resp.overall_score - t) / (100.0 - t)) * (cap - t)),
                            2,
                        )
                    resp.mandatory_score_cap = cap
                    resp.match_level = "LOW" if resp.overall_score < 50.0 else "MEDIUM"
                return resp

            matching_engine.evaluate = patched_me_eval  # type: ignore

            def _restore_rules() -> None:
                generic_matching_engine._extract_job_degree_req = orig_extract_deg  # type: ignore
                generic_matching_engine._match_education = orig_match_edu  # type: ignore
                generic_matching_engine._match_certificates = orig_match_certs  # type: ignore
                generic_matching_engine._match_skills = orig_match_skills  # type: ignore
                generic_matching_engine._match_experience = orig_match_exp  # type: ignore
                transferable_skills_engine.check_transferable = orig_check_trans  # type: ignore
                transferable_skills_engine.evaluate_best_candidate_skill = orig_eval_best  # type: ignore
                score_engine.calculate = orig_calc_score  # type: ignore
                fa_mod.anti_inflation_auditor.audit_profile = orig_audit_prof  # type: ignore
                matching_engine.evaluate = orig_me_eval  # type: ignore

            restores.append(_restore_rules)

        yield policy_counters

    finally:
        for fn in reversed(restores):
            fn()
        skill_kg._similarity_cache.clear()


# ---------------------------------------------------------------------------
# Experiment Runner
# ---------------------------------------------------------------------------


def run_config_evaluation(
    config_name: str,
    patch_kwargs: Dict[str, Any],
    reqs_1a: List[EvaluationRequest],
    pair_meta: List[Dict[str, Any]],
    test_idx: List[int],
    val_idx: List[int],
    ds1b: Dict[str, Any],
    reqs_1b: List[EvaluationRequest],
    build_edge_fn: Callable[[], List[Dict[str, Any]]],
) -> Dict[str, Any]:
    t0 = time.perf_counter()
    with apply_experiment_patches(**patch_kwargs) as counters:
        # 1. Track 1A DOUBLE_HOLDOUT_TEST (strict held-out CVs & JDs; Dev+Val only used for calibration)
        eval_indices = test_idx
        preds_map: Dict[int, Dict[str, Any]] = {}
        for idx in eval_indices:
            resp = matching_engine.evaluate(reqs_1a[idx])
            preds_map[idx] = {
                "pair_id": reqs_1a[idx].application_id,
                "overall_score": resp.overall_score,
                "match_level": resp.match_level,
                "mandatory_status": resp.mandatory_status,
                "mandatory_score_cap": getattr(resp, "mandatory_score_cap", None),
            }
        # Sparse list aligned with pair_meta indices for evaluate_track1a_slice
        preds_sparse = [
            preds_map.get(i, {"overall_score": 0.0, "mandatory_status": "FAIL"})
            for i in range(len(pair_meta))
        ]
        industries = sorted({pair_meta[i]["macro_industry"] for i in test_idx})
        test_overall = evaluate_track1a_slice(test_idx, pair_meta, preds_sparse, thr=75.0)
        test_it = evaluate_track1a_slice(
            [i for i in test_idx if pair_meta[i]["macro_industry"] == "IT & Software"],
            pair_meta,
            preds_sparse,
            thr=75.0,
        )
        test_non_it = evaluate_track1a_slice(
            [i for i in test_idx if pair_meta[i]["macro_industry"] != "IT & Software"],
            pair_meta,
            preds_sparse,
            thr=75.0,
        )
        test_by_ind = {
            ind: evaluate_track1a_slice(
                [i for i in test_idx if pair_meta[i]["macro_industry"] == ind],
                pair_meta,
                preds_sparse,
                thr=75.0,
            )
            for ind in industries
        }
        test_partial_no_edu = evaluate_track1a_slice(
            [i for i in test_idx if pair_meta[i].get("completeness_tier") == "PARTIAL_NO_EDU"],
            pair_meta,
            preds_sparse,
            thr=75.0,
        ) if any(pair_meta[i].get("completeness_tier") == "PARTIAL_NO_EDU" for i in test_idx) else None
        test_partial_no_dates = evaluate_track1a_slice(
            [i for i in test_idx if pair_meta[i].get("completeness_tier") == "PARTIAL_NO_DATES"],
            pair_meta,
            preds_sparse,
            thr=75.0,
        ) if any(pair_meta[i].get("completeness_tier") == "PARTIAL_NO_DATES" for i in test_idx) else None

        # 2. Track 1B Independent External LLM-Validated Benchmark
        items_1b = ds1b["items"]
        rels_1b = np.array([int(x["external_relevance_level"]) for x in items_1b], dtype=int)
        vals_1b = np.array([float(x["external_validator_score"]) for x in items_1b], dtype=float)
        jids_1b = [x["jd_id"] for x in items_1b]
        scores_1b = np.array([matching_engine.evaluate(r).overall_score for r in reqs_1b], dtype=float)
        ir_1b = compute_ir_metrics_grouped(jids_1b, scores_1b, rels_1b, rel_threshold=2)
        track1b_res = {
            "n": len(items_1b),
            "spearman_vs_rel": safe_corr(spearmanr, scores_1b, rels_1b),
            "pearson_vs_rel": safe_corr(pearsonr, scores_1b, rels_1b),
            "kendall_vs_rel": safe_corr(kendalltau, scores_1b, rels_1b),
            "spearman_vs_validator": safe_corr(spearmanr, scores_1b, vals_1b),
            "mean_by_rel_level": {
                str(lv): round(float(np.mean(scores_1b[rels_1b == lv])), 2) for lv in range(4)
            },
            **ir_1b,
        }

        # 3. Track 3 Adversarial Edge Cases (rebuild inside patch context so CandidateCertificate extra works cleanly)
        edge_cases = build_edge_fn()
        edge_rows = []
        fail_sev = collections.Counter()
        for ec in edge_cases:
            req_ec = EvaluationRequest.model_validate(ec["payload"])
            resp_ec = matching_engine.evaluate(req_ec)
            passed, msg = ec["assertion_fn"](resp_ec, ec["payload"])
            if not passed:
                fail_sev[ec["severity_if_fail"]] += 1
            edge_rows.append(
                {
                    "test_id": ec["test_id"],
                    "severity": ec["severity_if_fail"],
                    "passed": bool(passed),
                    "overall_score": resp_ec.overall_score,
                    "match_level": resp_ec.match_level,
                    "mandatory_status": resp_ec.mandatory_status,
                    "mandatory_score_cap": getattr(resp_ec, "mandatory_score_cap", None),
                    "detail": msg,
                }
            )
        passed_cnt = sum(1 for r in edge_rows if r["passed"])
        track3_res = {
            "total": len(edge_rows),
            "passed": passed_cnt,
            "failed": len(edge_rows) - passed_cnt,
            "failures_by_severity": dict(fail_sev),
            "failed_ids": [r["test_id"] for r in edge_rows if not r["passed"]],
            "passed_ids": [r["test_id"] for r in edge_rows if r["passed"]],
            "rows": edge_rows,
        }

    elapsed = round(time.perf_counter() - t0, 2)
    print(
        f"  [{config_name}] done in {elapsed:.1f}s | Test rho={test_overall['spearman_rho_vs_oracle_score']}, "
        f"NDCG@10={test_overall['ir_ranking']['ndcg_at_10']}, TierD={test_overall['tier_d_cross_ind_mean']}, "
        f"1B rho={track1b_res['spearman_vs_rel']}, Edge={passed_cnt}/{len(edge_rows)} ({dict(fail_sev)})",
        flush=True,
    )
    return {
        "config_name": config_name,
        "elapsed_seconds": elapsed,
        "policy_counters": dict(counters),
        "track1a_double_holdout_test": {
            "overall": test_overall,
            "it_only": test_it,
            "non_it_all": test_non_it,
            "it_minus_non_it_rho": round(
                (test_it["spearman_rho_vs_oracle_score"] or 0.0)
                - (test_non_it["spearman_rho_vs_oracle_score"] or 0.0),
                4,
            ),
            "by_industry": test_by_ind,
            "partial_no_edu": test_partial_no_edu,
            "partial_no_dates": test_partial_no_dates,
        },
        "track1b": track1b_res,
        "track3_edge_cases": track3_res,
    }


def main() -> None:
    _silence_logs()
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    SCRATCH_DIR.mkdir(parents=True, exist_ok=True)

    # Expand global cache ceiling BEFORE initializing semantic matcher so nothing evicts
    semantic_mod.MAX_EMBEDDING_CACHE_SIZE = 150000
    semantic_matcher.initialize()
    assert semantic_matcher._model is not None, "Embedder failed to initialize"
    torch.set_num_threads(int(os.environ.get("OMP_NUM_THREADS", "4")))
    try:
        torch.set_num_interop_threads(1)
    except Exception:
        pass

    print("Loading datasets for Phase 8 sandboxed improvement experiments...", flush=True)
    with open(DATASET_DIR / "real_public_benchmark.json", encoding="utf-8") as f:
        ds1a = json.load(f)
    with open(DATASET_DIR / "independent_test_structured.json", encoding="utf-8") as f:
        ds1b = json.load(f)

    eval_date = ds1a["metadata"]["evaluation_date"]
    pair_meta = ds1a["pairs"]
    reqs_1a = [
        EvaluationRequest.model_validate(
            {
                "application_id": p["pair_id"],
                "schema_version": 2,
                "evaluation_date": eval_date,
                "candidate_profile": ds1a["cvs"][p["candidate_id"]]["profile"],
                "job": ds1a["jds"][p["jd_id"]]["job_payload"],
                "weights": {"skills": 40.0, "experience": 30.0, "education": 15.0, "other": 15.0},
            }
        )
        for p in pair_meta
    ]
    reqs_1b = [EvaluationRequest.model_validate(x["evaluation_request"]) for x in ds1b["items"]]

    build_edge_fn = _load_edge_case_builder()
    edge_reqs = [EvaluationRequest.model_validate(c["payload"]) for c in build_edge_fn()]

    warm_info = load_and_warm_all_embeddings(reqs_1a, reqs_1b, edge_reqs)
    print(f"Embedding cache ready: {warm_info}", flush=True)

    debias_params = fit_devval_debiasing_transform(pair_meta, reqs_1a, top_k=3)
    print(f"Dev+Val debias calibration (zero Test/1B leakage): {debias_params['diagnostics']}", flush=True)

    test_idx = [i for i, p in enumerate(pair_meta) if p["holdout_split"] == "DOUBLE_HOLDOUT_TEST"]
    val_idx = [i for i, p in enumerate(pair_meta) if p["holdout_split"] == "DOUBLE_HOLDOUT_VAL"]

    configs = [
        ("BASELINE_V4", {}),
        ("Exp-1_Gate_DecisionB_And_Bugs", {"enable_rule_fixes": True}),
        (
            "Exp-2_Debiased_Embed_And_Calib",
            {"enable_debiased_embed": True, "debias_params": debias_params},
        ),
        ("Exp-3_MultiIndustry_Taxonomy", {"enable_domain_taxonomy": True}),
        ("Exp-4_DecisionA_Waiver_DecisionC_Unknown", {"enable_decisions_ac": True}),
        (
            "Exp-5_Combined_HCAME_V4_1",
            {
                "enable_rule_fixes": True,
                "enable_debiased_embed": True,
                "enable_domain_taxonomy": True,
                "enable_decisions_ac": True,
                "debias_params": debias_params,
            },
        ),
    ]

    results: Dict[str, Any] = {}
    print(f"Running {len(configs)} Phase 8 experiment configurations...", flush=True)
    for cname, pkw in configs:
        cp_file = SCRATCH_DIR / f"p8_{cname}.json"
        if cp_file.exists():
            results[cname] = json.loads(cp_file.read_text(encoding="utf-8"))
            print(f"  [{cname}] loaded from checkpoint {cp_file.name}", flush=True)
            continue
        res_c = run_config_evaluation(
            cname, pkw, reqs_1a, pair_meta, test_idx, val_idx, ds1b, reqs_1b, build_edge_fn
        )
        results[cname] = res_c
        tmp_cp = SCRATCH_DIR / f"p8_{cname}.tmp.json"
        tmp_cp.write_text(json.dumps(res_c, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp_cp, cp_file)

    # Summarize comparison deltas vs BASELINE_V4
    base = results["BASELINE_V4"]
    base_failed_t3 = set(base["track3_edge_cases"]["failed_ids"])
    comparison_table = []
    for cname, res in results.items():
        cur_failed_t3 = set(res["track3_edge_cases"]["failed_ids"])
        fixed_ids = sorted(base_failed_t3 - cur_failed_t3)
        regressed_ids = sorted(cur_failed_t3 - base_failed_t3)
        res["track3_delta_vs_baseline"] = {
            "fixed_ids": fixed_ids,
            "regressed_ids": regressed_ids,
        }
        t_ov = res["track1a_double_holdout_test"]["overall"]
        t1b = res["track1b"]
        comparison_table.append(
            {
                "config": cname,
                "test_spearman_rho": t_ov["spearman_rho_vs_oracle_score"],
                "test_auroc_gate": t_ov["auroc_vs_oracle_gate_pass"],
                "test_pr_auc_gate": t_ov["pr_auc_vs_oracle_gate_pass"],
                "test_ndcg_10": t_ov["ir_ranking"]["ndcg_at_10"],
                "test_mae": t_ov["mae"],
                "test_false_high_on_fail": t_ov["false_high_ge75_on_fail"],
                "test_tier_d_mean": t_ov["tier_d_cross_ind_mean"],
                "test_it_minus_non_it_rho": res["track1a_double_holdout_test"]["it_minus_non_it_rho"],
                "track1b_spearman": t1b["spearman_vs_rel"],
                "track1b_ndcg_10": t1b["ndcg_at_10"],
                "edge_passed": f"{res['track3_edge_cases']['passed']}/{res['track3_edge_cases']['total']}",
                "edge_p0_fails": res["track3_edge_cases"]["failures_by_severity"].get("P0", 0),
                "edge_regressed_count": len(regressed_ids),
            }
        )

    payload = {
        "metadata": {
            "generated_at": dt_mod.datetime.now(dt_mod.timezone.utc).isoformat(),
            "cache_info": warm_info,
            "devval_debias_calibration": debias_params["diagnostics"],
            "double_holdout_test_n": len(test_idx),
            "track1b_n": len(ds1b["items"]),
            "track3_n": base["track3_edge_cases"]["total"],
        },
        "comparison_summary": comparison_table,
        "experiments": results,
    }

    out_path = RESULTS_DIR / "improvement_experiments.json"
    out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Saved {out_path}", flush=True)


if __name__ == "__main__":
    main()
