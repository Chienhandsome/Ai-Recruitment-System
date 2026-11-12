import time
from typing import Dict, List

# pyrefly: ignore [missing-import]
from app.schemas.matching import EvaluationRequest, EvaluationResponse
from app.services.matching.generic_matcher import generic_matching_engine
from app.services.matching.score_engine import score_engine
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
                    # Bounded adjustment (-3.0 to +3.0) combining project impact and seniority depth multiplier
                    impact_adj = max(-3.0, min(3.0, float(llm_res.project_impact_score or 0.0) * 0.5))
                    depth_mult = max(0.95, min(1.05, float(llm_res.seniority_depth_multiplier or 1.0)))
                    depth_adj = (depth_mult - 1.0) * float(final_scores.get("experience_score", 0.0)) * 0.30
                    adj = max(-3.0, min(3.0, impact_adj + depth_adj))
                    if (
                        has_borderline_skills
                        and not llm_res.borderline_skill_confirmed
                        and final_scores["overall_score"] > 60.0
                    ):
                        adj -= 1.5

                    old_overall = float(final_scores["overall_score"])
                    new_overall = round(old_overall + adj, 2)

                    # Strictly preserve mandatory score cap and floor (Hard Gate protection)
                    cap = final_scores.get("mandatory_score_cap")
                    if cap is not None and new_overall > cap:
                        new_overall = cap
                    floor = final_scores.get("mandatory_score_floor")
                    if floor is not None and new_overall < floor:
                        new_overall = floor

                    new_overall = max(0.0, min(100.0, new_overall))
                    final_scores["overall_score"] = new_overall
                    final_scores["score_adjustment"] = round(
                        new_overall - float(final_scores.get("base_score", new_overall)), 2
                    )

                    # Synchronize score_breakdown earned_points and adjustment_points with new_overall
                    bd = final_scores.get("score_breakdown")
                    if isinstance(bd, dict) and old_overall > 0 and new_overall != old_overall:
                        base_sum = sum(
                            float(bd[k]["base_points"])
                            for k in ("skills", "experience", "education", "other")
                            if k in bd
                        )
                        if base_sum > 0:
                            scale = new_overall / base_sum
                            for k in ("skills", "experience", "education", "other"):
                                if k in bd:
                                    b_pt = float(bd[k]["base_points"])
                                    e_pt = round(b_pt * scale, 2)
                                    bd[k]["earned_points"] = e_pt
                                    bd[k]["adjustment_points"] = round(e_pt - b_pt, 2)
                            diff = round(
                                new_overall
                                - sum(
                                    float(bd[k]["earned_points"])
                                    for k in ("skills", "experience", "education", "other")
                                    if k in bd
                                ),
                                2,
                            )
                            if diff != 0.0 and "skills" in bd:
                                bd["skills"]["earned_points"] = round(
                                    float(bd["skills"]["earned_points"]) + diff, 2
                                )
                                bd["skills"]["adjustment_points"] = round(
                                    float(bd["skills"]["earned_points"])
                                    - float(bd["skills"]["base_points"]),
                                    2,
                                )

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

        return EvaluationResponse(
            overall_score=final_scores["overall_score"],
            match_level=final_scores["match_level"],
            skills_score=final_scores["skills_score"],
            experience_score=final_scores["experience_score"],
            education_score=final_scores["education_score"],
            other_score=final_scores["other_score"],
            mandatory_status=final_scores.get("mandatory_status", "PASS"),
            mandatory_failures=final_scores.get("mandatory_failures", []),
            score_breakdown=final_scores.get("score_breakdown"),
            pillar_explanations=explanations.get("pillar_explanations"),
            strengths=explanations["strengths"],
            gaps=explanations["gaps"],
            matched_skills=match_metrics["skills"]["matched"],
            missing_skills=match_metrics["skills"]["missing"],
            missing_required_skills=match_metrics["skills"]["missing_mandatory"],
            evidence=match_metrics["skills"]["evidence"],
            confidence_score=final_scores["confidence_score"],
            evidence_confidence=match_metrics.get("audit", {}).get(
                "evidence_confidence", 1.0
            ),
            domain_compatibility=final_scores["domain_compatibility"],
            mandatory_ratio=final_scores["mandatory_ratio"],
            base_score=final_scores["base_score"],
            mandatory_score_cap=final_scores["mandatory_score_cap"],
            score_adjustment=final_scores["score_adjustment"],
            temporal_recency_score=float(match_metrics.get("temporal_recency_score", 1.0)),
            inflation_flags=match_metrics.get("audit", {}).get("inflation_flags", []),
            career_velocity=match_metrics.get("career_velocity"),
            summary=explanations["summary"],
            experience_assessment=match_metrics["experience"].get("level_assessment"),
            llm_reasoning=final_scores.get("llm_reasoning"),
            llm_adjudication=final_scores.get("llm_adjudication"),
        )


# Singleton engine instance
matching_engine = MatchingEngine()

