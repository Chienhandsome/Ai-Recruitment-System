import math
import re
from typing import Any, Dict, List

from app.schemas.matching import EvaluationRequest


def allocate_largest_remainder(values: List[float], target_total: float) -> List[float]:
    """Allocates 2-decimal rounded values summing strictly to target_total via Hamilton largest remainder."""
    if not values:
        return []
    target_cents = int(round(target_total * 100.0))
    scaled = [max(0.0, float(v)) * 100.0 for v in values]
    floors = [int(math.floor(s + 1e-9)) for s in scaled]
    remainders = [s - f for s, f in zip(scaled, floors)]
    eligible = [i for i, v in enumerate(values) if v > 0.0]
    if not eligible:
        eligible = list(range(len(values)))

    diff = target_cents - sum(floors)
    if diff > 0:
        order = sorted(eligible, key=lambda i: (-remainders[i], i))
        for k in range(diff):
            floors[order[k % len(order)]] += 1
    elif diff < 0:
        order = sorted(eligible, key=lambda i: (remainders[i], -i))
        for k in range(-diff):
            idx = order[k % len(order)]
            if floors[idx] > 0:
                floors[idx] -= 1
    return [round(f / 100.0, 2) for f in floors]


def distribute_pillar_points(
    base_points: List[float], max_points: List[float], target_total: float
) -> List[float]:
    """Spreads an adjusted overall score over the pillars without passing any max.

    A lower total shrinks every pillar proportionally. A higher total hands the
    extra points out by remaining headroom, so a full pillar gets nothing more.
    """
    base_total = sum(base_points)
    if base_total <= 0.0:
        return list(base_points)

    extra = target_total - base_total
    headroom = [max(0.0, cap - base) for base, cap in zip(base_points, max_points)]
    total_headroom = sum(headroom)
    if extra > 0.0 and total_headroom > 0.0:
        values = [
            base + extra * room / total_headroom
            for base, room in zip(base_points, headroom)
        ]
    else:
        values = [base * (target_total / base_total) for base in base_points]
    return allocate_largest_remainder(values, target_total)


class ScoreEngine:
    """
    Deterministic Weighted Compatibility Scoring Engine.
    Enforces:
    1. Exactly 4 Primary Criteria: Skills, Experience, Education, Certification & Language (Other).
    2. FinalScore = sum(Score_i * Weight_i) where weights sum to 100%.
    3. Strict separation of Weight and Mandatory Gate:
       - Weight = 0% contributes 0 points to FinalScore, but mandatory requirements still fail if unmet.
       - FinalScore is NEVER capped or artificially reduced by mandatory status.
       - Mandatory status (PASS, FAIL, NOT_APPLICABLE) and detailed failures are tracked independently.
    """

    @staticmethod
    def _is_regulated_role(job: Any, match_metrics: Dict[str, Any]) -> bool:
        """Identify regulated professions where degree/license waivers require explicit JD opt-in."""
        job_subdom = str(match_metrics.get("job_subdomain", "") or "").upper()
        if any(
            job_subdom.startswith(prefix)
            for prefix in ("HEALTHCARE", "FINANCE_ACCOUNTING", "FINANCE_AUDIT", "LEGAL")
        ):
            return True
        blob = " ".join(
            [
                str(getattr(job, "title", "") or ""),
                str(getattr(job, "category_name", "") or ""),
                str(getattr(job, "requirements", "") or ""),
            ]
        ).lower()
        return bool(
            re.search(
                r"\b(?:doctor|physician|nurse|pharmacist|lawyer|attorney|auditor|chief\s+accountant|cpa|bác\s*sĩ|y\s*tá|điều\s*dưỡng|dược\s*sĩ|luật\s*sư|kiểm\s*toán\s*viên|kế\s*toán\s*trưởng|chứng\s*chỉ\s*hành\s*nghề|bar\s+license|medical\s+license)\b",
                blob,
            )
        )

    def calculate(
        self, match_metrics: Dict[str, Any], request: EvaluationRequest
    ) -> Dict[str, Any]:
        weights = self._resolve_weights(request)
        job = request.job

        skills_m = match_metrics.get("skills") or {}
        exp_m = match_metrics.get("experience") or {}
        edu_m = dict(match_metrics.get("education") or {})
        other_m = match_metrics.get("other") or {}
        audit_m = match_metrics.get("audit") or {}

        # Decision A: Scope-controlled experience-based education waiver
        experience_waiver_applied = False
        if job is not None:
            explicit_waiver = getattr(job, "allow_experience_waiver", None)
            allow_waiver = (
                bool(explicit_waiver)
                if explicit_waiver is not None
                else (not self._is_regulated_role(job, match_metrics))
            )
            edu_failed = (
                (edu_m.get("degree_passed") is False)
                or (edu_m.get("major_passed") is False)
                or bool(edu_m.get("failures"))
            )
            lvl_mode = getattr(job, "level_requirement_mode", "ADVISORY")
            req_min_y = float(getattr(job, "required_experience_years", 0.0) or 0.0)
            rel_y = float(exp_m.get("relevant_years", 0.0) or 0.0)
            man_r = float(
                skills_m.get("mandatory_ratio", 1.0)
                if skills_m.get("mandatory_ratio") is not None
                else 1.0
            )
            if (
                allow_waiver
                and edu_failed
                and lvl_mode != "STRICT_DEGREE"
                and exp_m.get("experience_data_status") != "UNKNOWN"
                and rel_y >= max(req_min_y + 2.0, 3.0)
                and man_r >= 0.80
            ):
                edu_m["degree_passed"] = True
                edu_m["major_passed"] = True
                edu_m["failures"] = []
                edu_m["score"] = max(float(edu_m.get("score", 0.0)), 0.65)
                edu_m["education_status"] = "WAIVED_BY_EXPERIENCE"
                experience_waiver_applied = True

        skills_raw = float(skills_m["score"])
        exp_raw = float(exp_m["score"])
        edu_raw = float(edu_m["score"])
        other_raw = float(other_m["score"])

        mandatory_ratio = match_metrics["skills"].get("mandatory_ratio", 1.0)
        domain_compat = float(match_metrics.get("domain_compatibility", 1.0))

        # Scale component raw scores to 0-100
        skills_score = round(skills_raw * 100.0, 2)
        exp_score = round(exp_raw * 100.0, 2)
        edu_score = round(edu_raw * 100.0, 2)
        other_score = round(other_raw * 100.0, 2)

        total_weight = (
            weights["skills"]
            + weights["experience"]
            + weights["education"]
            + weights["other"]
        )

        # Case W04: All zero weights (0 / 0 / 0 / 0)
        if total_weight <= 0.0:
            final_overall = 0.0
            max_skills = 0.0
            max_exp = 0.0
            max_edu = 0.0
            max_other = 0.0
            base_points = [0.0, 0.0, 0.0, 0.0]
        else:
            # Normalize weights so they strictly sum to 100%
            raw_max = [
                (weights["skills"] / float(total_weight)) * 100.0,
                (weights["experience"] / float(total_weight)) * 100.0,
                (weights["education"] / float(total_weight)) * 100.0,
                (weights["other"] / float(total_weight)) * 100.0,
            ]
            max_skills, max_exp, max_edu, max_other = allocate_largest_remainder(raw_max, 100.0)

            raw_points = [
                skills_raw * max_skills,
                exp_raw * max_exp,
                edu_raw * max_edu,
                other_raw * max_other,
            ]
            final_overall = max(0.0, min(100.0, round(sum(raw_points), 2)))
            base_points = allocate_largest_remainder(raw_points, final_overall)

        earned_skills, earned_exp, earned_edu, earned_other = base_points
        adj_skills, adj_exp, adj_edu, adj_other = 0.0, 0.0, 0.0, 0.0

        # Confidence score based on profile richness
        profile = request.candidate_profile
        data_pts = (
            len(profile.skills)
            + len(profile.work_experiences)
            + len(profile.projects)
            + len(profile.educations)
            + len(profile.certificates)
        )
        conf = (
            0.3
            if data_pts < 3
            else (0.6 if data_pts < 7 else (0.85 if data_pts < 12 else 1.0))
        )

        # --- INDEPENDENT MANDATORY GATE EVALUATION ACROSS ALL 4 PILLARS ---
        mandatory_failures: List[Dict[str, Any]] = []

        # 1. Skills mandatory evaluation
        skills_metrics = match_metrics.get("skills", {})
        missing_mandatory_skills = skills_metrics.get("missing_mandatory", [])
        conditional_mandatory_skills = skills_metrics.get("conditional_mandatory", [])
        matched_skills_list = skills_metrics.get("matched", [])
        for skill_name in missing_mandatory_skills:
            # Check if this missing mandatory skill was evaluated via transferable skills or context
            matched_item = next(
                (m for m in matched_skills_list if m.get("name") == skill_name),
                None,
            )
            if matched_item and "Kỹ năng chuyển giao" in matched_item.get("source", ""):
                source_skill = (
                    matched_item.get("source_skill")
                    or matched_item.get("source", "").replace("Kỹ năng chuyển giao:", "").strip()
                )
                direction = matched_item.get("transfer_direction", "UNKNOWN")
                credit = float(matched_item.get("transfer_credit", 0.0))
                pct = int(credit * 100)
                expl = matched_item.get("transfer_explanation", "")
                src_years = float(matched_item.get("source_years", 0.0))
                trans_years = float(matched_item.get("actual_years", 0.0))
                req_years = float(matched_item.get("req_years", 0.0))
                years_gap = matched_item.get("years_gap")

                if direction == "UPWARD":
                    cand_val = f"Nền tảng '{source_skill}' ({src_years:.1f} năm) - Chuyển giao cơ sở lên chuyên sâu (UPWARD {pct}%)"
                    reason = (
                        f"Kỹ năng bắt buộc '{skill_name}' đòi hỏi kiến trúc/năng lực chuyên sâu. "
                        f"Ứng viên mới có kỹ năng nền tảng cơ sở '{source_skill}'"
                        + (f" ({expl})" if expl else "")
                        + f", mức độ tương thích {pct}% không đủ điều kiện thay thế độc lập cho tiêu chuẩn tiên quyết."
                    )
                elif credit < 0.70:
                    cand_val = f"Kỹ năng liên quan '{source_skill}' (Tương thích {pct}%)"
                    reason = (
                        f"Mức độ tương thích chuyển giao từ '{source_skill}' sang '{skill_name}' ({pct}%) "
                        f"chưa đạt ngưỡng an toàn tối thiểu (70%) để thông qua kỹ năng bắt buộc."
                    )
                elif years_gap and years_gap.get("penalty_msg"):
                    cand_val = f"Kế thừa {trans_years:.1f} năm từ '{source_skill}' (Yêu cầu: {req_years:.1f} năm)"
                    reason = (
                        f"Kỹ năng bắt buộc '{skill_name}' yêu cầu tối thiểu {req_years:.1f} năm kinh nghiệm, "
                        f"nhưng thâm niên kế thừa từ '{source_skill}' chỉ đạt {trans_years:.1f} năm."
                    )
                else:
                    cand_val = f"Chuyển giao '{source_skill}' ({pct}%) - Chưa đạt chuẩn bắt buộc"
                    reason = f"Kỹ năng '{source_skill}' chưa đủ độ chín để thay thế hoàn toàn cho kỹ năng bắt buộc '{skill_name}'."
            elif matched_item and "(Chuyển giao)" in matched_item.get("source", ""):
                ctx_src = matched_item.get("source", "").replace("(Chuyển giao)", "").strip()
                cand_val = f"Ghi nhận gián tiếp qua {ctx_src} (chưa đạt ngưỡng bắt buộc)"
                reason = (
                    f"Kỹ năng bắt buộc '{skill_name}' mới chỉ được ghi nhận qua ngữ cảnh {ctx_src}, "
                    f"mức độ tương thích chưa đủ ngưỡng bắt buộc."
                )
            elif matched_item and "(Cần phỏng vấn xác minh)" in matched_item.get("source", ""):
                cand_val = "Ghi nhận gián tiếp trong dự án / bên thứ ba"
                reason = f"Kỹ năng bắt buộc '{skill_name}' mới chỉ xuất hiện qua mô tả gián tiếp, chưa có bằng chứng thâm niên thực chiến độc lập."
            elif matched_item and matched_item.get("years_gap") and matched_item["years_gap"].get("penalty_msg"):
                yg = matched_item["years_gap"]
                cand_val = f"Thực tế {yg.get('actual_years', 0.0):.1f} năm (Yêu cầu: {yg.get('req_years', 0.0):.1f} năm)"
                reason = yg["penalty_msg"]
            elif matched_item and matched_item.get("requires_interview_verification"):
                cand_val = f"Đề cập thụ động / chưa có minh chứng thực thi ({matched_item.get('source', 'skills_list')})"
                reason = f"Kỹ năng bắt buộc '{skill_name}' mới chỉ được đề cập thụ động, chưa có minh chứng thực thi độc lập."
            else:
                cand_val = "Chưa có bằng chứng trong hồ sơ"
                reason = f"Hồ sơ ứng viên hoàn toàn chưa có thông tin hay kỹ năng tương đương để đáp ứng kỹ năng bắt buộc '{skill_name}'."

            mandatory_failures.append(
                {
                    "type": "SKILL",
                    "requirement": skill_name,
                    "candidateValue": cand_val,
                    "status": "FAIL",
                    "reason": reason,
                }
            )

        # 2. Experience mandatory evaluation (Decision C UNKNOWN vs REQUIRED/ADVISORY shortfall)
        missing_data_fields: List[str] = []
        exp_data_status = exp_m.get("experience_data_status", "KNOWN")
        if exp_data_status == "UNKNOWN":
            missing_data_fields.append("experience_dates")
        elif job:
            req_years = float(getattr(job, "required_experience_years", 0.0) or 0.0)
            has_exp_metric = ("relevant_years" in exp_m) or ("total_years" in exp_m)
            cand_years = (
                float(exp_m["relevant_years"])
                if exp_m.get("relevant_years") is not None
                else float(exp_m.get("total_years", 0.0) or 0.0)
            )
            lvl_mode = getattr(job, "level_requirement_mode", "ADVISORY")
            EPSILON_YEARS = 0.05
            if lvl_mode == "REQUIRED" and req_years > 0.0 and (req_years - cand_years) > EPSILON_YEARS:
                mandatory_failures.append(
                    {
                        "type": "EXPERIENCE",
                        "requirement": f">= {req_years:.1f} năm kinh nghiệm liên quan",
                        "candidateValue": f"{cand_years:.1f} năm",
                        "status": "FAIL",
                        "reason": f"Yêu cầu bắt buộc tối thiểu {req_years:.1f} năm kinh nghiệm liên quan, ứng viên đạt {cand_years:.1f} năm.",
                    }
                )
            elif (
                lvl_mode == "ADVISORY"
                and req_years >= 2.0
                and has_exp_metric
                and cand_years <= (0.50 * req_years)
            ):
                mandatory_failures.append(
                    {
                        "type": "EXPERIENCE",
                        "requirement": f"Kinh nghiệm liên quan >= {req_years * 0.5:.1f} năm (JD yêu cầu {req_years:.1f} năm)",
                        "candidateValue": f"{cand_years:.1f} năm liên quan",
                        "status": "FAIL",
                        "reason": f"Thiếu nghiêm trọng kinh nghiệm liên quan ({cand_years:.1f} năm so với yêu cầu {req_years:.1f} năm).",
                    }
                )

        # 3. Education mandatory evaluation (with Decision A waiver & Decision C UNKNOWN tracking)
        edu_failures = edu_m.get("failures", [])
        mandatory_failures.extend(edu_failures)
        if edu_m.get("education_status") == "UNKNOWN":
            missing_data_fields.append("education")

        # 4. Language & Certificate mandatory evaluation (Pillar 4)
        other_metrics = other_m
        if isinstance(other_metrics, dict):
            lang_info = other_metrics.get("language", {})
            if isinstance(lang_info, dict):
                lang_failures = lang_info.get("failures", [])
                mandatory_failures.extend(lang_failures)
                if lang_info.get("language_status") == "UNKNOWN":
                    missing_data_fields.append("language_proficiency")
            cert_failures = other_metrics.get("certificates", {}).get("failures", [])
            mandatory_failures.extend(cert_failures)
            direct_failures = other_metrics.get("failures", [])
            mandatory_failures.extend(direct_failures)

        # Sanitize mandatory_failures: keep only valid failure objects
        mandatory_failures = [
            f
            for f in mandatory_failures
            if isinstance(f, dict)
            and bool(f.get("requirement"))
            and f.get("status") == "FAIL"
        ]

        # Determine mandatory_status
        has_any_mandatory = (
            any(
                getattr(s, "is_mandatory", True)
                for s in getattr(job, "required_skills", []) or []
            )
            or any(
                getattr(c, "is_mandatory", True)
                for c in getattr(job, "required_certificates", []) or []
            )
            or any(
                getattr(l, "is_mandatory", False)
                for l in getattr(job, "required_languages", []) or []
            )
            or getattr(job, "level_requirement_mode", "ADVISORY") == "REQUIRED"
            or (float(getattr(job, "required_experience_years", 0.0) or 0.0) >= 2.0 and exp_data_status != "NONE")
            or bool(edu_m.get("req_degree_level", 0) > 0)
            or (edu_m.get("education_status") in ("PASS", "FAIL", "UNKNOWN", "WAIVED_BY_EXPERIENCE"))
            or len(mandatory_failures) > 0
            or len(missing_data_fields) > 0
        )

        if mandatory_failures:
            mandatory_status = "FAIL"
        elif missing_data_fields:
            mandatory_status = "UNKNOWN"
        elif conditional_mandatory_skills or experience_waiver_applied:
            mandatory_status = "CONDITIONAL_PASS"
        elif has_any_mandatory:
            mandatory_status = "PASS"
        else:
            mandatory_status = "NOT_APPLICABLE"

        # Preserve uncapped dual-channel competency score before audit/gate caps
        raw_competency_score = round(final_overall, 2)
        base_overall = raw_competency_score
        mandatory_score_cap = None
        mandatory_score_floor = None
        score_adjustment = 0.0

        # Credibility penalty when anti-inflation auditor detects anachronism or fabrication
        if (
            isinstance(audit_m, dict)
            and audit_m.get("inflation_flags")
            and audit_m.get("is_credible") is False
            and total_weight > 0.0
        ):
            ev_conf = float(audit_m.get("evidence_confidence", 0.72) or 0.72)
            has_high_exec = any(
                isinstance(d, dict) and d.get("type") == "executive_scope" and d.get("severity") == "HIGH"
                for d in (audit_m.get("inflation_flag_details") or [])
            )
            audit_mult = min(0.58, max(0.50, ev_conf * 0.75)) if has_high_exec else min(0.74, max(0.60, ev_conf))
            final_overall = max(0.0, min(100.0, round(final_overall * audit_mult, 2)))

        # Decision B: Enforce mandatory score cap when mandatory gate fails and policy enables rejection
        if mandatory_status == "FAIL" and (
            job is None or getattr(job, "reject_on_missing_mandatory", True)
        ):
            is_severe_gap = (
                (float(mandatory_ratio) < 0.70)
                or (len(mandatory_failures) >= 2)
                or any(f.get("type") in ("SKILL", "EXPERIENCE") for f in mandatory_failures)
            )
            mandatory_score_cap = 49.9 if is_severe_gap else 59.9
            if final_overall > mandatory_score_cap:
                final_overall = mandatory_score_cap

        if total_weight > 0.0 and raw_competency_score > 0.0 and final_overall != raw_competency_score:
            scaled_pts = [p * (final_overall / raw_competency_score) for p in base_points]
            earned_skills, earned_exp, earned_edu, earned_other = allocate_largest_remainder(
                scaled_pts, final_overall
            )
            adj_skills = round(earned_skills - base_points[0], 2)
            adj_exp = round(earned_exp - base_points[1], 2)
            adj_edu = round(earned_edu - base_points[2], 2)
            adj_other = round(earned_other - base_points[3], 2)
            score_adjustment = round(final_overall - raw_competency_score, 2)

        if mandatory_status == "FAIL" and mandatory_score_cap is not None:
            match_level = "LOW" if final_overall < 50.0 else "MEDIUM"
        else:
            match_level = (
                "HIGH"
                if final_overall >= 75.0
                else ("MEDIUM" if final_overall >= 50.0 else "LOW")
            )

        score_breakdown = {
            "skills": {
                "earned_points": earned_skills,
                "base_points": base_points[0],
                "adjustment_points": adj_skills,
                "max_points": max_skills,
                "weight_pct": max_skills,
                "normalized_score": skills_score,
            },
            "experience": {
                "earned_points": earned_exp,
                "base_points": base_points[1],
                "adjustment_points": adj_exp,
                "max_points": max_exp,
                "weight_pct": max_exp,
                "normalized_score": exp_score,
            },
            "education": {
                "earned_points": earned_edu,
                "base_points": base_points[2],
                "adjustment_points": adj_edu,
                "max_points": max_edu,
                "weight_pct": max_edu,
                "normalized_score": edu_score,
            },
            "other": {
                "earned_points": earned_other,
                "base_points": base_points[3],
                "adjustment_points": adj_other,
                "max_points": max_other,
                "weight_pct": max_other,
                "normalized_score": other_score,
            },
        }

        return {
            "overall_score": final_overall,
            "skills_score": skills_score,
            "experience_score": exp_score,
            "education_score": edu_score,
            "other_score": other_score,
            "score_breakdown": score_breakdown,
            "match_level": match_level,
            "confidence_score": conf,
            "domain_compatibility": round(domain_compat, 3),
            "mandatory_ratio": round(mandatory_ratio, 3),
            "mandatory_status": mandatory_status,
            "mandatory_failures": mandatory_failures,
            "conditional_mandatory_skills": conditional_mandatory_skills,
            "base_score": base_overall,
            "raw_competency_score": raw_competency_score,
            "mandatory_score_cap": mandatory_score_cap,
            "mandatory_score_floor": mandatory_score_floor,
            "score_adjustment": score_adjustment,
            "experience_waiver_applied": experience_waiver_applied,
            "missing_data_fields": missing_data_fields,
        }

    def _resolve_weights(self, request: EvaluationRequest) -> Dict[str, float]:
        raw_weights = None
        if request.weights:
            raw_weights = {
                "skills": float(request.weights.skills),
                "experience": float(request.weights.experience),
                "education": float(request.weights.education),
                "other": float(request.weights.other),
            }
        elif request.job and request.job.ai_weights_config:
            cfg = request.job.ai_weights_config
            raw_weights = {
                "skills": float(cfg.skills),
                "experience": float(cfg.experience),
                "education": float(cfg.education),
                "other": float(cfg.other),
            }
        else:
            return {
                "skills": 40.0,
                "experience": 30.0,
                "education": 15.0,
                "other": 15.0,
            }

        # Strict validation
        for name, val in raw_weights.items():
            if math.isnan(val) or val < 0.0 or val > 100.0:
                raise ValueError(
                    f"Invalid weight for '{name}': {val}. Weights must be numbers between 0 and 100."
                )

        return raw_weights


score_engine = ScoreEngine()
