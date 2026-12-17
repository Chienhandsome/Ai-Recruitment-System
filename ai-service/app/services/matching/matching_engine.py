import re
import time
from typing import Dict, List

# pyrefly: ignore [missing-import]
from app.schemas.matching import EvaluationRequest, EvaluationResponse
from app.services.matching.generic_matcher import generic_matching_engine
from app.services.matching.score_engine import (
    distribute_pillar_points,
    score_engine,
)
from app.services.matching.explainability_engine import explainability_engine
from app.services.matching.llm_adjudicator import llm_adjudicator

# pyrefly: ignore [missing-import]
from app.utils.logger import StepTimer, log_evaluation_step


class MatchingEngine:
    """
    Main Facade / Orchestrator for the AI Matching Pipeline.
    Coordinates Universal Evidence Matching -> Score Calculation -> LLM Semantic Adjudication -> Explainability Generation.
    """

    def evaluate(self, request: EvaluationRequest) -> EvaluationResponse:
        start_time = time.perf_counter()

        cand_profile = request.candidate_profile
        job = request.job

        # STEP 1: Generic Matching Engine (Raw Vector/Exact Metrics)
        with StepTimer("Generic Matching Engine"):
            match_metrics = generic_matching_engine.evaluate(cand_profile, job)

        # STEP 2: Score Engine (Apply HR Weights & Hard Gates)
        with StepTimer("Score Engine"):
            final_scores = score_engine.calculate(match_metrics, request)

        # STEP 2.5: LLM Adjudicator (Semantic Depth, Project Impact & Borderline Verification)
        with StepTimer("LLM Adjudicator"):
            try:
                llm_res = llm_adjudicator.adjudicate(
                    cand_profile=cand_profile,
                    job=job,
                    match_metrics=match_metrics,
                    final_scores=final_scores,
                )
                if llm_res:
                    has_borderline_skills = any(
                        m.get("requires_interview_verification")
                        or "Kỹ năng chuyển giao" in m.get("source", "")
                        for m in match_metrics.get("skills", {}).get("matched", [])
                    )
                    # Bounded adjustment (-3.0 to +3.0) combining project impact, seniority depth, and borderline check
                    impact_adj = float(llm_res.project_impact_score or 0.0) * 0.5
                    depth_mult = max(0.95, min(1.05, float(llm_res.seniority_depth_multiplier or 1.0)))
                    depth_adj = (depth_mult - 1.0) * float(final_scores.get("experience_score", 0.0)) * 0.30
                    borderline_penalty = (
                        1.5
                        if (
                            has_borderline_skills
                            and not llm_res.borderline_skill_confirmed
                            and final_scores["overall_score"] > 60.0
                        )
                        else 0.0
                    )
                    adj = max(-3.0, min(3.0, impact_adj + depth_adj - borderline_penalty))

                    old_overall = float(final_scores["overall_score"])
                    new_overall = max(0.0, min(100.0, round(old_overall + adj, 2)))
                    cap = final_scores.get("mandatory_score_cap")
                    if cap is not None:
                        new_overall = min(new_overall, float(cap))
                    final_scores["overall_score"] = new_overall
                    final_scores["score_adjustment"] = round(
                        new_overall - float(final_scores.get("base_score", new_overall)), 2
                    )

                    # Synchronize score_breakdown earned_points and adjustment_points
                    bd = final_scores.get("score_breakdown")
                    if isinstance(bd, dict) and old_overall > 0 and new_overall != old_overall:
                        keys = [k for k in ("skills", "experience", "education", "other") if k in bd]
                        base_sum = sum(float(bd[k]["base_points"]) for k in keys)
                        if base_sum > 0:
                            allocated = distribute_pillar_points(
                                [float(bd[k]["base_points"]) for k in keys],
                                [float(bd[k]["max_points"]) for k in keys],
                                new_overall,
                            )
                            for k, e_pt in zip(keys, allocated):
                                b_pt = float(bd[k]["base_points"])
                                bd[k]["earned_points"] = e_pt
                                bd[k]["adjustment_points"] = round(e_pt - b_pt, 2)

                    if final_scores.get("mandatory_status") == "FAIL" and cap is not None:
                        final_scores["match_level"] = "LOW" if new_overall < 50.0 else "MEDIUM"
                    else:
                        final_scores["match_level"] = (
                            "HIGH"
                            if new_overall >= 75.0
                            else ("MEDIUM" if new_overall >= 50.0 else "LOW")
                        )
                    final_scores["llm_reasoning"] = llm_res.concise_reasoning
                    final_scores["llm_adjudication"] = {
                        "project_impact_score": llm_res.project_impact_score,
                        "borderline_skill_confirmed": llm_res.borderline_skill_confirmed,
                        "seniority_depth_multiplier": llm_res.seniority_depth_multiplier,
                        "concise_reasoning": llm_res.concise_reasoning,
                    }
            except Exception as e:
                # LLM failure must never break core evaluation
                pass

        # STEP 3: Explainability Engine (Human-readable Strengths/Gaps)
        with StepTimer("Explainability Engine"):
            candidate_name = (
                cand_profile.profile.desired_title
                if cand_profile.profile
                else "Ứng viên"
            )
            explanations = explainability_engine.explain(
                metrics=match_metrics,
                scores=final_scores,
                candidate_name=candidate_name or "Ứng viên",
                job_title=job.title,
            )

        elapsed_ms = (time.perf_counter() - start_time) * 1000.0

        log_evaluation_step(
            "OverallEvaluationComplete",
            {
                "application_id": request.application_id,
                "overall_score": final_scores["overall_score"],
                "match_level": final_scores["match_level"],
                "execution_time_ms": round(elapsed_ms, 2),
            },
        )

        matched_skills, missing_required_skills = reconcile_skill_lists(
            match_metrics["skills"]["matched"],
            match_metrics["skills"]["missing_mandatory"],
        )

        reconciled_removed = removed_from_missing(
            match_metrics["skills"]["matched"],
            match_metrics["skills"]["missing_mandatory"],
        )
        gaps_out = reconcile_gaps(explanations["gaps"], reconciled_removed)
        pillar_explanations_out = reconcile_nested_text(
            explanations.get("pillar_explanations"), reconciled_removed
        )

        return EvaluationResponse(
            overall_score=final_scores["overall_score"],
            match_level=final_scores["match_level"],
            skills_score=final_scores["skills_score"],
            experience_score=final_scores["experience_score"],
            education_score=final_scores["education_score"],
            other_score=final_scores["other_score"],
            mandatory_status=final_scores.get("mandatory_status", "UNKNOWN"),
            mandatory_failures=final_scores.get("mandatory_failures", []),
            score_breakdown=final_scores.get("score_breakdown"),
            pillar_explanations=pillar_explanations_out,
            strengths=explanations["strengths"],
            gaps=gaps_out,
            matched_skills=matched_skills,
            missing_skills=match_metrics["skills"]["missing"],
            missing_required_skills=missing_required_skills,
            evidence=match_metrics["skills"]["evidence"],
            confidence_score=final_scores["confidence_score"],
            evidence_confidence=match_metrics.get("audit", {}).get(
                "evidence_confidence", 1.0
            ),
            domain_compatibility=final_scores["domain_compatibility"],
            mandatory_ratio=final_scores["mandatory_ratio"],
            base_score=final_scores["base_score"],
            raw_competency_score=final_scores.get("raw_competency_score"),
            mandatory_score_cap=final_scores["mandatory_score_cap"],
            mandatory_score_floor=final_scores.get("mandatory_score_floor"),
            score_adjustment=final_scores["score_adjustment"],
            experience_waiver_applied=final_scores.get("experience_waiver_applied"),
            missing_data_fields=final_scores.get("missing_data_fields", []),
            temporal_recency_score=float(match_metrics.get("temporal_recency_score", 1.0)),
            late_interaction_score=match_metrics.get("late_interaction_score"),
            late_interaction_alignments=match_metrics.get("late_interaction_alignments", []),
            inflation_flags=match_metrics.get("audit", {}).get("inflation_flags", []),
            inflation_flag_details=match_metrics.get("audit", {}).get("inflation_flag_details", []),
            career_velocity=match_metrics.get("career_velocity"),
            summary=explanations["summary"],
            experience_assessment=match_metrics["experience"].get("level_assessment"),
            llm_reasoning=final_scores.get("llm_reasoning"),
            llm_adjudication=final_scores.get("llm_adjudication"),
        )


def _skill_key(name) -> str:
    return re.sub(r"[^0-9a-z+#]+", "", str(name or "").lower())


def reconcile_skill_lists(matched, missing_mandatory):
    """Một kỹ năng chỉ xuất hiện ở một danh sách.

    Điểm/mandatory cap đã tính từ metrics thô nên việc lọc này chỉ ảnh hưởng
    cách hiển thị: skill đã có trong `matched` (kể cả khi chưa đạt điều kiện
    bắt buộc, vẫn mang cờ requires_interview_verification/years_gap) bị loại
    khỏi `missing_required_skills`; hai danh sách được dedupe theo khóa chuẩn hóa.
    """
    seen_matched = set()
    matched_out = []
    for item in matched or []:
        name = item.get("name") if isinstance(item, dict) else getattr(item, "name", item)
        key = _skill_key(name)
        if key in seen_matched:
            continue
        seen_matched.add(key)
        matched_out.append(item)

    seen_missing = set()
    missing_out = []
    for name in missing_mandatory or []:
        key = _skill_key(name)
        if key in seen_matched or key in seen_missing:
            continue
        seen_missing.add(key)
        missing_out.append(name)
    return matched_out, missing_out


def removed_from_missing(matched, missing_mandatory):
    """Tên skill vừa nằm ở matched vừa ở missing_mandatory (bị reconcile loại khỏi 'thiếu')."""
    matched_keys = {
        _skill_key(i.get("name") if isinstance(i, dict) else getattr(i, "name", i))
        for i in matched or []
    }
    out, seen = [], set()
    for name in missing_mandatory or []:
        key = _skill_key(name)
        if key in matched_keys and key not in seen:
            seen.add(key)
            out.append(name)
    return out


_QUOTED = re.compile(r"'([^']+)'")


def _mentions_removed(text, removed_keys) -> bool:
    return any(_skill_key(tok) in removed_keys for tok in _QUOTED.findall(text or ""))


def reconcile_gaps(gaps, removed):
    """Bỏ câu "khoảng trống" gọi skill đã khớp là thiếu/chưa đạt ngưỡng; thay bằng ghi chú cần xác minh."""
    if not removed:
        return list(gaps or [])
    keys = {_skill_key(n) for n in removed}
    kept = [g for g in (gaps or []) if not (isinstance(g, str) and _mentions_removed(g, keys))]
    for name in removed:
        kept.append(
            f"Kỹ năng '{name}' đã khớp với JD nhưng mức độ/thâm niên cần được xác minh thêm khi phỏng vấn."
        )
    return kept


def reconcile_nested_text(value, removed):
    """Áp dụng cùng quy tắc cho các danh sách chuỗi lồng trong pillar_explanations."""
    if not removed or value is None:
        return value
    keys = {_skill_key(n) for n in removed}
    if isinstance(value, list):
        return [
            reconcile_nested_text(v, removed)
            for v in value
            if not (isinstance(v, str) and _mentions_removed(v, keys))
        ]
    if isinstance(value, dict):
        return {k: reconcile_nested_text(v, removed) for k, v in value.items()}
    return value


# Singleton engine instance
matching_engine = MatchingEngine()

