from typing import Dict, Any, List
from app.services.matching.summary_generator import SummaryGenerator


class ExplainabilityEngine:
    """
    Translates numeric match metrics, domain compatibility, and final scores
    into deep, human-like HR Strengths, Gaps, Structured Pillar Point Breakdowns, and Diagnostic Summaries.
    Explains the exact quantitative rationale behind every single point awarded or deducted.
    """

    def explain(
        self,
        metrics: Dict[str, Any],
        scores: Dict[str, Any],
        candidate_name: str,
        job_title: str
    ) -> Dict[str, Any]:
        strengths = []
        gaps = []

        skills_plus = []
        skills_minus = []

        exp_plus = []
        exp_minus = []

        edu_plus = []
        edu_minus = []

        other_plus = []
        other_minus = []

        domain_compat = metrics.get("domain_compatibility", 1.0)
        job_subdomain = metrics.get("job_subdomain", "GENERAL")
        cand_subdomain = metrics.get("cand_subdomain", "GENERAL")

        # -------------------------------------------------------------------------
        # 1. Bối Cảnh Mô Hình Doanh Nghiệp (Domain & Business-Model Context)
        # -------------------------------------------------------------------------
        if domain_compat >= 0.85:
            msg = f"Mô hình kinh nghiệm làm việc rất tương đồng với yêu cầu thực tế của vị trí ({job_title})."
            strengths.append(msg)
            exp_plus.append(msg)
        elif domain_compat >= 0.55:
            msg = "Có tư duy và kỹ năng chuyển giao tốt (Transferable Skills) giữa các phân khúc nghiệp vụ liên quan."
            strengths.append(msg)
            skills_plus.append(msg)
            gap_msg = "Có sự khác biệt nhất định về phân khúc mô hình kinh doanh so với vị trí tuyển dụng."
            gaps.append(gap_msg)
            exp_minus.append(gap_msg)
        else:
            gap_msg = "Mô hình kinh nghiệm trước đây không tương thích với mô hình hoạt động cốt lõi của vị trí tuyển dụng."
            gaps.append(gap_msg)
            exp_minus.append(gap_msg)

        # -------------------------------------------------------------------------
        # 2. Giải Trình Kỹ Năng & Thâm Niên Từng Kỹ Năng (Skills & Skill Years)
        # -------------------------------------------------------------------------
        sm = metrics.get("skills", {})
        matched_skills = sm.get("matched", [])
        missing_skills = sm.get("missing", [])
        skill_shortage_count = 0
        requires_verification_skills = []

        for m in matched_skills:
            src = m.get("source", "")
            name = m.get("name", "")
            actual_yrs = m.get("actual_years", 0.0)
            req_yrs = m.get("req_years", 0.0)
            years_gap = m.get("years_gap")

            if "Kỹ năng chuyển giao" in src:
                src_skill = m.get("source_skill") or src.replace("Kỹ năng chuyển giao:", "").strip()
                trans_yrs = float(m.get("actual_years", 0.0) or 0.0)
                src_yrs = float(m.get("source_years", 0.0) or 0.0)
                is_cond_pass = bool(m.get("is_conditional_pass"))
                is_mand = bool(m.get("isMandatory"))
                dir_code = m.get("transfer_direction", "PEER")
                credit = float(m.get("transfer_credit", 0.0) or 0.0)
                pct_credit = int(credit * 100)
                expl = m.get("transfer_explanation") or ""

                dir_map = {
                    "DOWNWARD": "chuyển giao công nghệ phức tạp hơn sang cơ bản (Downward)",
                    "PEER": "chuyển giao tương đương ngang hàng (Peer)",
                    "UPWARD": "chuyển giao từ nền tảng cơ sở lên chuyên sâu (Upward)",
                }
                dir_desc = dir_map.get(dir_code, "chuyển giao tương thích")

                if is_cond_pass:
                    pos_msg = (
                        f"Kỹ năng bắt buộc '{name}' được thông qua có điều kiện (CONDITIONAL PASS) qua Kỹ năng Chuyển giao Năng lực cấp cao: "
                        f"Ứng viên có nền tảng '{src_skill}' ({src_yrs:.1f} năm thâm niên, {dir_desc}, "
                        f"độ tương thích {pct_credit}%, kế thừa {trans_yrs:.1f} năm thâm niên)"
                        + (f". {expl}." if expl else ".")
                    )
                    strengths.append(pos_msg)
                    skills_plus.append(pos_msg)

                    # Prompt interview ramp-up verification note for HR
                    ramp_note = (
                        f"Lưu ý phỏng vấn (Chuyển giao năng lực): Ứng viên đáp ứng tiêu chí bắt buộc '{name}' qua nền tảng '{src_skill}' -> "
                        f"Cần phỏng vấn kiểm tra tốc độ thích ứng công nghệ mới (Ramp-up period) và các nghiệp vụ/cú pháp đặc thù của '{name}'."
                    )
                    gaps.append(ramp_note)
                    skills_minus.append(ramp_note)
                elif is_mand:
                    pos_msg = (
                        f"Kỹ năng chuyển giao hỗ trợ: Có nền tảng '{src_skill}' ({src_yrs:.1f} năm) hỗ trợ một phần cho '{name}' "
                        f"({dir_desc}, tương thích {pct_credit}%)"
                        + (f". {expl}." if expl else ".")
                    )
                    strengths.append(pos_msg)
                    skills_plus.append(pos_msg)

                    fail_note = (
                        f"Chưa đạt yêu cầu kỹ năng bắt buộc '{name}': Ứng viên mới có kỹ năng nền tảng cơ sở '{src_skill}' "
                        f"({dir_desc}, tương thích {pct_credit}%), không đủ điều kiện thay thế độc lập cho yêu cầu chuyên sâu của JD"
                        + (f" ({expl})" if expl else "")
                        + " -> Đã vi phạm tiêu chí tiên quyết (Mandatory Fail)."
                    )
                    gaps.append(fail_note)
                    skills_minus.append(fail_note)
                else:
                    if trans_yrs > 0:
                        pos_msg = (
                            f"Sở hữu kỹ năng chuyển giao bổ trợ '{name}': Kế thừa {trans_yrs:.1f} năm thâm niên từ nền tảng '{src_skill}' "
                            f"({dir_desc}, tương thích {pct_credit}%)"
                            + (f". {expl}." if expl else ".")
                        )
                    else:
                        pos_msg = (
                            f"Có kỹ năng chuyển giao năng lực bổ trợ: '{name}' (chuyển giao từ nền tảng '{src_skill}', "
                            f"{dir_desc}, tương thích {pct_credit}%)"
                            + (f". {expl}." if expl else ".")
                        )
                    strengths.append(pos_msg)
                    skills_plus.append(pos_msg)

                # Add years gap note for transferable skill if any
                if years_gap and isinstance(years_gap, dict) and years_gap.get("penalty_msg"):
                    skill_shortage_count += 1
                    pen_msg = years_gap["penalty_msg"]
                    gaps.append(pen_msg)
                    skills_minus.append(pen_msg)

            elif years_gap and isinstance(years_gap, dict) and years_gap.get("penalty_msg"):
                skill_shortage_count += 1
                pen_msg = years_gap["penalty_msg"]
                gaps.append(pen_msg)
                skills_minus.append(pen_msg)
                pos_msg = f"Sở hữu kỹ năng '{name}' ({actual_yrs:.1f} năm kinh nghiệm thực chiến)."
                strengths.append(pos_msg)
                skills_plus.append(pos_msg)
            elif years_gap and isinstance(years_gap, dict) and years_gap.get("bonus_msg"):
                bonus_msg = years_gap["bonus_msg"]
                strengths.append(bonus_msg)
                skills_plus.append(bonus_msg)
            elif m.get("requires_interview_verification") or "Ngữ cảnh gián tiếp" in src:
                requires_verification_skills.append(name)
                pos_msg = f"Kỹ năng '{name}' ghi nhận qua ngữ cảnh gián tiếp ({src})."
                strengths.append(pos_msg)
                skills_plus.append(pos_msg)
                verif_note = f"Lưu ý phỏng vấn: Kỹ năng '{name}' ghi nhận qua ngữ cảnh gián tiếp/bên thứ ba ({src}) -> Cần phỏng vấn xác minh năng lực thực chiến độc lập."
                gaps.append(verif_note)
                skills_minus.append(verif_note)
            elif "Kỹ năng tương đương" in src:
                msg = f"AI nhận diện kỹ năng '{name}' qua {src} (Đạt chuẩn chuyên môn)."
                strengths.append(msg)
                skills_plus.append(msg)
            elif "skills_list" in src:
                if m.get("isMandatory"):
                    msg = f"Thành thạo kỹ năng bắt buộc cốt lõi: '{name}' (Khai báo đạt chuẩn năng lực)."
                else:
                    msg = f"Sở hữu kỹ năng bổ trợ: '{name}'."
                strengths.append(msg)
                skills_plus.append(msg)
            else:
                msg = f"Kỹ năng '{name}' được chứng minh qua {src}."
                strengths.append(msg)
                skills_plus.append(msg)

        missing_names_seen = set()
        for m in missing_skills:
            name = m.get("name", "")
            missing_names_seen.add(name)
            if m.get("isMandatory"):
                # Check if this missing mandatory skill was evaluated via transferable skill in matched
                matched_trans = next(
                    (item for item in matched_skills if item.get("name") == name and "Kỹ năng chuyển giao" in item.get("source", "")),
                    None,
                )
                if matched_trans:
                    src_sk = matched_trans.get("source_skill") or matched_trans.get("source", "").replace("Kỹ năng chuyển giao:", "").strip()
                    dir_c = matched_trans.get("transfer_direction", "UNKNOWN")
                    cr = float(matched_trans.get("transfer_credit", 0.0) or 0.0)
                    pct_cr = int(cr * 100)
                    expl_t = matched_trans.get("transfer_explanation", "")
                    if dir_c == "UPWARD":
                        msg = (
                            f"Chưa đạt yêu cầu kỹ năng bắt buộc '{name}': Ứng viên mới có kỹ năng nền tảng cơ sở '{src_sk}' "
                            f"(Chuyển giao bậc thấp UPWARD, tương thích {pct_cr}%), không đủ điều kiện thay thế tiêu chuẩn chuyên sâu của JD"
                            + (f" ({expl_t})" if expl_t else "")
                            + ". Cần đào tạo nâng cao."
                        )
                    else:
                        msg = (
                            f"Chưa đạt yêu cầu kỹ năng bắt buộc '{name}': Kỹ năng chuyển giao từ '{src_sk}' (tương thích {pct_cr}%) "
                            f"chưa đạt ngưỡng tối thiểu theo tiêu chuẩn tiên quyết của JD. Đã trừ điểm điều kiện bắt buộc."
                        )
                elif m.get("transfer_credit", 0.0) > 0:
                    msg = f"Chưa tìm thấy bằng chứng trực tiếp về kỹ năng bắt buộc '{name}' (Mới chỉ ghi nhận năng lực chuyển giao phân khúc một phần, đã trừ điểm tiêu chí bắt buộc)."
                else:
                    msg = f"Chưa tìm thấy thông tin hoặc bằng chứng xác thực về kỹ năng bắt buộc: '{name}' trong hồ sơ khai báo (Đã trừ điểm tiêu chí tiên quyết)."
                gaps.append(msg)
                skills_minus.append(msg)
            else:
                msg = f"Chưa ghi nhận bằng chứng về kỹ năng bổ trợ: '{name}' trong hồ sơ khai báo."
                gaps.append(msg)
                skills_minus.append(msg)

        # Ensure any mandatory skill that failed gate while partially in matched_skills is also explained in skills_minus
        for mand_name in sm.get("missing_mandatory", []):
            if mand_name in missing_names_seen:
                continue
            matched_item = next((item for item in matched_skills if item.get("name") == mand_name), None)
            if not matched_item:
                msg = f"Chưa tìm thấy thông tin hoặc bằng chứng xác thực về kỹ năng bắt buộc: '{mand_name}' trong hồ sơ khai báo (Đã trừ điểm tiêu chí tiên quyết)."
                gaps.append(msg)
                skills_minus.append(msg)
                continue
            src = matched_item.get("source", "")
            if "Kỹ năng chuyển giao" in src:
                src_sk = matched_item.get("source_skill") or src.replace("Kỹ năng chuyển giao:", "").strip()
                dir_c = matched_item.get("transfer_direction", "UNKNOWN")
                cr = float(matched_item.get("transfer_credit", 0.0) or 0.0)
                pct_cr = int(cr * 100)
                if dir_c == "UPWARD":
                    msg = f"Chưa đạt yêu cầu kỹ năng bắt buộc '{mand_name}': Nền tảng '{src_sk}' (UPWARD {pct_cr}%) không đủ thay thế độc lập cho tiêu chuẩn bắt buộc."
                else:
                    msg = f"Chưa đạt yêu cầu kỹ năng bắt buộc '{mand_name}': Kỹ năng chuyển giao từ '{src_sk}' (tương thích {pct_cr}%) chưa đạt ngưỡng tối thiểu bắt buộc."
                gaps.append(msg)
                skills_minus.append(msg)
            elif "(Chuyển giao)" in src:
                ctx_src = src.replace("(Chuyển giao)", "").strip()
                msg = f"Chưa đạt chuẩn kỹ năng bắt buộc '{mand_name}': Mới chỉ ghi nhận gián tiếp qua {ctx_src}, chưa đủ bằng chứng thực chiến trực tiếp đạt ngưỡng bắt buộc."
                gaps.append(msg)
                skills_minus.append(msg)

        # -------------------------------------------------------------------------
        # 3. Giải Trình Kinh Nghiệm & Thâm Niên (Experience & Seniority)
        # -------------------------------------------------------------------------
        em = metrics.get("experience", {})
        total_yrs = em.get("total_years", 0.0)
        rel_yrs = em.get("relevant_years", total_yrs)
        req_yrs = em.get("req_years", 0.0)
        level_assessment = em.get("level_assessment") or {}
        fit_status = level_assessment.get("fit_status")

        if fit_status == "NON_RELEVANT_DOMAIN":
            gap_msg = f"Kinh nghiệm làm việc trước đây thuộc phân khúc ngành nghề khác, không tương thích với chuyên môn của vị trí {job_title}."
            gaps.append(gap_msg)
            exp_minus.append(gap_msg)

        if req_yrs > 0:
            if rel_yrs >= req_yrs - 0.05:
                msg = f"Thâm niên kinh nghiệm đúng ngành ({rel_yrs:.1f} năm) đáp ứng hoặc vượt yêu cầu của JD ({req_yrs:.1f} năm) -> Đạt điểm thâm niên tối đa."
                strengths.append(msg)
                exp_plus.append(msg)
            elif total_yrs >= req_yrs and rel_yrs < (req_yrs * 0.5):
                gap_val = round(req_yrs - rel_yrs, 1)
                msg = f"Tổng thâm niên tích lũy là {total_yrs:.1f} năm, tuy nhiên số năm kinh nghiệm chuyên môn liên quan trực tiếp đến {job_title} chỉ đạt {rel_yrs:.1f} năm (thiếu {gap_val} năm chuyên ngành) -> Bị trừ điểm kinh nghiệm phù hợp."
                gaps.append(msg)
                exp_minus.append(msg)
            elif total_yrs == 0:
                msg = f"Ứng viên chưa có kinh nghiệm làm việc thực tế tại doanh nghiệp (yêu cầu {req_yrs:.1f} năm) -> Điểm kinh nghiệm bị giới hạn tối đa."
                gaps.append(msg)
                exp_minus.append(msg)
            else:
                gap_val = round(req_yrs - rel_yrs, 1)
                msg = f"Thâm niên kinh nghiệm liên quan ({rel_yrs:.1f} năm) chưa đạt số năm yêu cầu tối thiểu ({req_yrs:.1f} năm, thiếu {gap_val} năm) -> Bị trừ điểm thâm niên tương ứng."
                gaps.append(msg)
                exp_minus.append(msg)

        if em.get("title_sim", 0.0) >= 0.75 and em.get("best_title"):
            msg = f"Đã từng đảm nhiệm vị trí cấp bậc tương đương hoặc tương đồng ({em['best_title']}) -> Cộng điểm tương quan cấp bậc."
            strengths.append(msg)
            exp_plus.append(msg)
        elif em.get("best_title") and any(k in em.get("best_title", "").lower() for k in ["intern", "fresher", "thực tập"]):
            msg = f"Vị trí công việc gần nhất ({em['best_title']}) ở cấp độ sơ cấp, chưa đạt cấp bậc theo yêu cầu của vị trí tuyển dụng -> Bị trừ điểm cấp bậc."
            gaps.append(msg)
            exp_minus.append(msg)

        # Dự án thực tế
        pm = em.get("project_metrics", {})
        if pm and pm.get("project_count", 0) > 0:
            if pm.get("skill_app_ratio", 0.0) > 0.5 or pm.get("role_sim", 0.0) > 0.7:
                msg = f"Có năng lực thực tiễn được chứng minh qua {pm['project_count']} dự án chuyên môn liên quan -> Cộng điểm năng lực thực thi dự án."
                strengths.append(msg)
                exp_plus.append(msg)

        # Career Velocity & Audit Diagnostics (V4)
        vel = metrics.get("career_velocity", {})
        if vel.get("velocity_label") == "FAST_TRACK":
            msg = f"Ứng viên có tốc độ học hỏi và thăng tiến nghề nghiệp nhanh ({vel.get('promotion_count', 0)} lần thăng tiến - chỉ số tham khảo quỹ đạo nghề nghiệp)."
            strengths.append(msg)
            exp_plus.append(msg)
        elif vel.get("velocity_label") == "STEADY_GROWTH":
            msg = f"Quỹ đạo phát triển nghề nghiệp tăng trưởng đều đặn qua các vị trí công việc."
            exp_plus.append(msg)

        audit = metrics.get("audit", {})
        for flag in audit.get("inflation_flags", []):
            gaps.append(flag)
            exp_minus.append(flag)

        # -------------------------------------------------------------------------
        # 4. Giải Trình Học Vấn (Education: Major, GPA & Honors)
        # -------------------------------------------------------------------------
        edm = metrics.get("education", {})
        gpa_info = edm.get("gpa_info") or {}
        major_tier = edm.get("best_major_tier", "INCOMPATIBLE")

        if edm.get("has_degree"):
            degree_name = edm.get("best_degree") or "Đại học"
            major_name = edm.get("best_major") or "Chuyên ngành"

            if not edm.get("degree_passed", True):
                msg = f"Cấp bậc văn bằng ({degree_name}) chưa đạt yêu cầu tối thiểu của vị trí tuyển dụng -> Bị trừ điểm cấp bậc học vấn."
                gaps.append(msg)
                edu_minus.append(msg)

            # Major relevance explanation
            if not edm.get("major_passed", True) or major_tier == "INCOMPATIBLE":
                msg = f"Chuyên ngành tốt nghiệp ({major_name}) không thuộc khối chuyên ngành phù hợp với vị trí {job_title} (Trái ngành) -> Không đạt chuẩn chuyên môn học vấn."
                gaps.append(msg)
                edu_minus.append(msg)
            elif major_tier == "EXACT":
                msg = f"Chuyên ngành đào tạo ({major_name}) hoàn toàn đúng chuyên ngành của vị trí tuyển dụng -> Đạt điểm tối đa chuyên ngành."
                strengths.append(msg)
                edu_plus.append(msg)
            elif major_tier == "ADJACENT":
                msg = f"Chuyên ngành đào tạo ({major_name}) thuộc khối ngành gần/kỹ thuật liên quan, có thể bổ trợ tốt cho vị trí tuyển dụng."
                strengths.append(msg)
                edu_plus.append(msg)
            elif major_tier == "OPEN":
                msg = f"Chuyên ngành đào tạo ({major_name}) đáp ứng tốt tiêu chuẩn học vấn của phân khúc ngành kinh doanh/thương mại mở."
                strengths.append(msg)
                edu_plus.append(msg)

            # GPA & Honors explanation
            if gpa_info.get("has_gpa"):
                gpa_disp = gpa_info.get("gpa_display")
                honors = gpa_info.get("honors_title")
                parts = []
                if gpa_disp:
                    parts.append(f"GPA {gpa_disp}")
                if honors:
                    parts.append(f"Tốt nghiệp loại {honors}")
                desc_str = " - ".join(parts) if parts else "Đạt kết quả học tập tốt"

                if gpa_info.get("is_honors"):
                    msg = f"Thành tích học tập danh dự: {desc_str} -> Được cộng điểm thưởng học tập xuất sắc/giỏi."
                    strengths.append(msg)
                    edu_plus.append(msg)
                elif gpa_info.get("gpa_score", 0.0) >= 0.75:
                    msg = f"Kết quả học tập: {desc_str} -> Đạt chuẩn học lực khá/tốt."
                    strengths.append(msg)
                    edu_plus.append(msg)
        else:
            if edm.get("req_degree_level", 0) == 0 and edm.get("score", 0.0) >= 0.99:
                msg = "Vị trí tuyển dụng không bắt buộc trình độ văn bằng chuyên ngành đặc thù -> Đạt chuẩn tiêu chí học vấn."
                strengths.append(msg)
                edu_plus.append(msg)
            else:
                msg = "Chưa tìm thấy thông tin văn bằng / học vấn chính thức trong hồ sơ khai báo -> Bị trừ điểm tiêu chí học vấn."
                gaps.append(msg)
                edu_minus.append(msg)

        # -------------------------------------------------------------------------
        # 6. Cấu Trúc Bảng Điểm Từng Trụ Cột (Score Breakdown Extraction)
        # -------------------------------------------------------------------------
        bd = scores.get("score_breakdown", {})
        skills_bd = bd.get("skills", {})
        exp_bd = bd.get("experience", {})
        edu_bd = bd.get("education", {})
        other_bd = bd.get("other", {})

        s_earned = skills_bd.get("earned_points", round(scores.get("skills_score", 0.0) * 0.4, 2))
        s_max = skills_bd.get("max_points", 40.0)

        e_earned = exp_bd.get("earned_points", round(scores.get("experience_score", 0.0) * 0.3, 2))
        e_max = exp_bd.get("max_points", 30.0)

        ed_earned = edu_bd.get("earned_points", round(scores.get("education_score", 0.0) * 0.15, 2))
        ed_max = edu_bd.get("max_points", 15.0)

        o_earned = other_bd.get("earned_points", round(scores.get("other_score", 0.0) * 0.15, 2))
        o_max = other_bd.get("max_points", 15.0)

        # -------------------------------------------------------------------------
        # 5. Giải Trình Ngoại Ngữ & Chứng Chỉ (Languages & Certificates - Pillar 4)
        # -------------------------------------------------------------------------
        om = metrics.get("other", {})
        cert_metrics = om.get("certificates", {})
        lang_metrics = om.get("language", {})

        cert_matched = cert_metrics.get("matched", [])
        cert_missing = cert_metrics.get("missing", [])
        cert_failures = cert_metrics.get("failures", [])

        has_cert_req = om.get("has_cert_req", bool(cert_missing or cert_matched))
        has_lang_req = lang_metrics.get("has_requirements", False)
        lang_evals = lang_metrics.get("evaluations", [])

        # 5A. Chứng chỉ chuyên môn (Certificates)
        for cert in cert_matched:
            msg = f"Sở hữu chứng chỉ chuyên môn đạt chuẩn: '{cert}' -> Cộng điểm tiêu chí bổ trợ."
            strengths.append(msg)
            other_plus.append(msg)

        for cert in cert_missing:
            msg = f"Hồ sơ chưa có chứng chỉ chuyên môn theo yêu cầu của JD: '{cert}' -> Bị trừ điểm tiêu chí chứng chỉ."
            gaps.append(msg)
            other_minus.append(msg)

        # 5B. Ngoại ngữ (Languages)
        for ev in lang_evals:
            req_text = ev.get("requirement", "Ngoại ngữ")
            cand_v = ev.get("candidate_value")
            st = ev.get("status", "FAIL")
            is_mand = ev.get("is_mandatory", False)
            mand_tag = " (Yêu cầu bắt buộc)" if is_mand else ""

            if st == "PASS":
                msg = f"Đáp ứng năng lực ngoại ngữ: '{req_text}'{mand_tag} (Ghi nhận: {cand_v or 'Đạt chuẩn'}) -> Cộng điểm tiêu chí ngoại ngữ."
                strengths.append(msg)
                other_plus.append(msg)
            elif st == "FAIL":
                msg = f"Trình độ ngoại ngữ chưa đạt yêu cầu của JD: '{req_text}'{mand_tag} (Ghi nhận: {cand_v or 'Chưa đạt chuẩn'}) -> Bị trừ điểm ngoại ngữ."
                gaps.append(msg)
                other_minus.append(msg)
            elif st == "MISSING":
                msg = f"Hồ sơ chưa có thông tin hoặc chứng chỉ ngoại ngữ đáp ứng yêu cầu: '{req_text}'{mand_tag} -> Bị trừ điểm ngoại ngữ."
                gaps.append(msg)
                other_minus.append(msg)

        # 5C. Xử lý trường hợp: Ứng viên không có gì (Không có chứng chỉ & không có ngoại ngữ)
        cand_cert_cnt = om.get("cand_cert_count", 0)
        cand_lang_cnt = om.get("cand_lang_count", 0)
        has_no_cert_or_lang = (cand_cert_cnt == 0 and not cert_matched) and (cand_lang_cnt == 0 and not any(ev.get("status") == "PASS" for ev in lang_evals))

        # Pre-cap competency ratio for 'other' so Mandatory Gate score scaling doesn't invert explanations
        o_base_ratio = (
            float(other_bd["normalized_score"]) / 100.0
            if "normalized_score" in other_bd
            else (o_earned / o_max if o_max > 0 else 0.0)
        )

        if has_no_cert_or_lang:
            if has_cert_req or has_lang_req or o_base_ratio <= 0.01:
                missing_items = []
                if cert_missing:
                    missing_items.append(f"chứng chỉ ({', '.join(cert_missing)})")
                elif has_cert_req:
                    missing_items.append("chứng chỉ chuyên môn")

                missing_lang_reqs = [ev.get("requirement") for ev in lang_evals if ev.get("status") in ("FAIL", "MISSING")]
                if missing_lang_reqs:
                    missing_items.append(f"ngoại ngữ ({', '.join(missing_lang_reqs)})")
                elif has_lang_req:
                    missing_items.append("năng lực ngoại ngữ")

                if missing_items:
                    not_meet_msg = f"Ứng viên không có gì trong hồ sơ khai báo về {' và '.join(missing_items)} -> Không đủ đáp ứng tiêu chí ngoại ngữ & chứng chỉ theo yêu cầu tuyển dụng."
                else:
                    not_meet_msg = "Ứng viên không có chứng chỉ chuyên môn và chưa đáp ứng trình độ ngoại ngữ theo yêu cầu tuyển dụng -> Không đủ đáp ứng tiêu chí ngoại ngữ & chứng chỉ."

                if not any("không đủ đáp ứng" in m.lower() for m in other_minus):
                    gaps.append(not_meet_msg)
                    other_minus.append(not_meet_msg)

                if not other_plus:
                    other_plus.append("Chưa ghi nhận điểm cộng về chứng chỉ hoặc ngoại ngữ.")
            else:
                if not other_plus:
                    other_plus.append("Vị trí tuyển dụng không bắt buộc chứng chỉ hay ngoại ngữ đặc thù; ứng viên đáp ứng tiêu chuẩn chung.")
                if not other_minus:
                    other_minus.append("Hồ sơ chưa khai báo chứng chỉ chuyên môn hoặc năng lực ngoại ngữ bổ trợ.")

        # Fallback an toàn nếu cả 2 danh sách vẫn rỗng
        if not other_plus and not other_minus:
            if o_base_ratio >= 0.7:
                other_plus.append("Đáp ứng tiêu chuẩn chung về chứng chỉ và kỹ năng bổ sung.")
                other_minus.append("Không có điểm trừ về chứng chỉ hay ngoại ngữ.")
            else:
                other_plus.append("Chưa ghi nhận điểm cộng về chứng chỉ hoặc ngoại ngữ.")
                other_minus.append("Hồ sơ chưa đáp ứng đầy đủ tiêu chuẩn chứng chỉ hoặc ngoại ngữ theo yêu cầu.")

        # Generate custom explanatory summaries per pillar
        cond_mand = sm.get("conditional_mandatory", [])
        miss_mand = sm.get("missing_mandatory", [])
        miss_mand_set = set(miss_mand)
        total_req_skills = len(matched_skills) + len(missing_skills)
        fully_met_count = sum(1 for m in matched_skills if m.get("name") not in miss_mand_set)
        if fully_met_count < len(matched_skills):
            partial_cnt = len(matched_skills) - fully_met_count
            skills_summary = (
                f"Đạt {s_earned:.1f} / {s_max:.1f} điểm: Đáp ứng đạt chuẩn {fully_met_count}/{total_req_skills} kỹ năng chuyên môn "
                f"(có {partial_cnt} kỹ năng mới ở mức chuyển giao/gián tiếp chưa đạt ngưỡng bắt buộc)"
            )
        else:
            skills_summary = f"Đạt {s_earned:.1f} / {s_max:.1f} điểm: Đã đáp ứng {len(matched_skills)}/{total_req_skills} kỹ năng chuyên môn"
        if skill_shortage_count > 0:
            skills_summary += f" (có {skill_shortage_count} kỹ năng bị trừ điểm do chưa đủ số năm kinh nghiệm theo JD)."
        else:
            skills_summary += "."

        if cond_mand:
            skills_summary += f" [THÔNG QUA CÓ ĐIỀU KIỆN]: Kỹ năng bắt buộc ({', '.join(cond_mand)}) được chấp thuận nhờ năng lực chuyển giao tương thích cấp cao."
        elif miss_mand:
            skills_summary += f" [CẢNH BÁO BẮT BUỘC]: Thiếu hụt hoặc chưa đạt tiêu chuẩn kỹ năng tiên quyết ({', '.join(miss_mand)})."

        exp_summary = f"Đạt {e_earned:.1f} / {e_max:.1f} điểm: Đánh giá dựa trên {total_yrs:.1f} năm thâm niên (Yêu cầu: {req_yrs:.1f} năm), cấp bậc vị trí và dự án thực chiến."
        edu_summary = f"Đạt {ed_earned:.1f} / {ed_max:.1f} điểm: Đánh giá dựa trên cấp bậc văn bằng ({edm.get('best_degree') or 'Chưa khai báo'}) và mức độ phù hợp chuyên ngành ({edm.get('best_major') or 'Chưa khai báo'})."

        if o_base_ratio <= 0.01 or o_base_ratio < 0.25:
            other_summary = f"Đạt {o_earned:.1f} / {o_max:.1f} điểm: Ứng viên không có chứng chỉ chuyên môn và không đáp ứng trình độ ngoại ngữ theo yêu cầu tuyển dụng (Không đủ đáp ứng)."
        elif o_base_ratio >= 0.8:
            if cert_matched or any(ev.get("status") == "PASS" for ev in lang_evals):
                other_summary = f"Đạt {o_earned:.1f} / {o_max:.1f} điểm: Đáp ứng tốt các tiêu chí chứng chỉ chuyên môn và năng lực ngoại ngữ của vị trí tuyển dụng."
            else:
                other_summary = f"Đạt {o_earned:.1f} / {o_max:.1f} điểm: Vị trí không bắt buộc chứng chỉ/ngoại ngữ đặc thù; hồ sơ đạt yêu cầu chung."
        else:
            other_summary = f"Đạt {o_earned:.1f} / {o_max:.1f} điểm: Đáp ứng một phần tiêu chí ngoại ngữ hoặc chứng chỉ chuyên môn bổ trợ."

        pillar_explanations = {
            "skills": {
                "earned_points": s_earned,
                "max_points": s_max,
                "plus_reasons": skills_plus or ["Đáp ứng các kỹ năng cơ bản của công việc."],
                "minus_reasons": skills_minus or ["Không có điểm trừ đáng kể về kỹ năng."],
                "summary": skills_summary,
            },
            "experience": {
                "earned_points": e_earned,
                "max_points": e_max,
                "plus_reasons": exp_plus or ["Có kinh nghiệm làm việc liên quan."],
                "minus_reasons": exp_minus or ["Không có điểm trừ đáng kể về kinh nghiệm."],
                "summary": exp_summary,
            },
            "education": {
                "earned_points": ed_earned,
                "max_points": ed_max,
                "plus_reasons": edu_plus or ["Đạt yêu cầu về trình độ học vấn."],
                "minus_reasons": edu_minus or ["Không có điểm trừ về học vấn."],
                "summary": edu_summary,
            },
            "other": {
                "earned_points": o_earned,
                "max_points": o_max,
                "plus_reasons": other_plus or (
                    ["Đáp ứng chứng chỉ yêu cầu."] if o_earned >= o_max * 0.7
                    else ["Chưa ghi nhận điểm cộng về chứng chỉ hoặc ngoại ngữ."]
                ),
                "minus_reasons": other_minus or (
                    ["Hồ sơ chưa đáp ứng tiêu chuẩn ngoại ngữ hoặc chứng chỉ theo yêu cầu."] if o_earned <= 0.05
                    else ["Không có điểm trừ về chứng chỉ hay ngoại ngữ."]
                ),
                "summary": other_summary,
            },
        }

        # -------------------------------------------------------------------------
        # 6.5. Đánh Giá Chiều Sâu Dự Án từ LLM Adjudicator (nếu có)
        # -------------------------------------------------------------------------
        llm_reasoning = scores.get("llm_reasoning")
        llm_adj = scores.get("llm_adjudication") or {}
        if llm_reasoning:
            impact_score = llm_adj.get("project_impact_score", 0.0)
            if impact_score >= 0.0:
                strengths.append(f"Thẩm định chiều sâu dự án (AI Depth Analysis): {llm_reasoning}")
            else:
                gaps.append(f"Đánh giá chiều sâu dự án (AI Depth Analysis): {llm_reasoning}")

        # -------------------------------------------------------------------------
        # 7. Tổng Hợp Báo Cáo Chẩn Đoán (Executive Diagnostic Summary)
        # -------------------------------------------------------------------------
        mandatory_status = scores.get("mandatory_status", "PASS")
        mandatory_failures = scores.get("mandatory_failures", [])

        summary = SummaryGenerator.generate_summary(
            candidate_name=candidate_name,
            job_title=job_title,
            overall_score=scores.get("overall_score", 0.0),
            match_level=scores.get("match_level", "LOW"),
            skills_score=scores.get("skills_score", 0.0),
            experience_score=scores.get("experience_score", 0.0),
            education_score=scores.get("education_score", 0.0),
            other_score=scores.get("other_score", 0.0),
            domain_compatibility=domain_compat,
            job_subdomain=job_subdomain,
            cand_subdomain=cand_subdomain,
            missing_required_skills=sm.get("missing_mandatory", []),
            strengths=strengths,
            gaps=gaps,
            mandatory_status=mandatory_status,
            mandatory_failures=mandatory_failures,
            requires_verification_skills=requires_verification_skills,
            conditional_mandatory_skills=cond_mand,
        )

        return {
            "strengths": strengths,
            "gaps": gaps,
            "summary": summary,
            "pillar_explanations": pillar_explanations,
        }


explainability_engine = ExplainabilityEngine()
