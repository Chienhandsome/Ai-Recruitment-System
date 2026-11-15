import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from app.schemas.matching import CandidateProfilePayload, JobPayload
from app.services.matching.experience_level_evaluator import experience_level_evaluator
from app.services.matching.semantic import semantic_matcher
from app.services.matching.knowledge_graph import skill_kg
from app.services.matching.temporal_engine import temporal_engine
from app.services.matching.late_interaction import late_interaction_scorer
from app.services.matching.fraud_auditor import anti_inflation_auditor
from app.services.matching.language_matcher import language_matcher
from app.services.matching.transferable_skills import transferable_skills_engine
from app.utils.normalizer import normalize_skill_name


def _is_negated_mention(text: str, match_start: int, match_end: int) -> bool:
    if not text:
        return False
    # Check 85 chars before match within the same sentence/clause
    raw_prefix = text[max(0, match_start - 85) : match_start].lower()
    prefix = re.split(r"[.!?\n;]+", raw_prefix)[-1]
    # Check 65 chars after match within the same sentence/clause
    raw_suffix = text[match_end : min(len(text), match_end + 65)].lower()
    suffix = re.split(r"[.!?\n;]+", raw_suffix)[0]

    neg_prefix = re.compile(
        r"\b(?:chưa\s+(?:từng\s+)?(?:làm|dùng|biết|học|tiếp\s*xúc)|"
        r"chưa\s+(?:có|từng|biết)|"
        r"không\s+(?:có|biết|rành|chuyên|thành\s*thạo|thạo|dùng|làm)|"
        r"no\s+(?:[a-zA-Z0-9_-]+\s+){0,3}(?:experience|programming|coding|exposure|knowledge|background)?(?:\s+(?:or|in|with|of|to))?|"
        r"zero\s+(?:[a-zA-Z0-9_-]+\s+){0,3}(?:experience|exposure|knowledge)?(?:\s+(?:to|in|with|of))?|"
        r"not\s+(?:proficient|familiar|experienced|trained|involved)(?:\s+(?:with|in))?|"
        r"never\s+(?:[a-zA-Z0-9_-]+\s+){0,3}|"
        r"lack(?:ing|s)?(?:\s+[a-zA-Z0-9_-]+){0,4}(?:\s+(?:in|with|of))?|"
        r"non-technical\s+in|"
        r"without(?:\s+[a-zA-Z0-9_-]+){0,3})\b",
        re.IGNORECASE,
    )
    if neg_prefix.search(prefix):
        return True

    neg_suffix = re.compile(
        r"^(?:\s+(?:scripting|programming|skill|tool|framework|experience|knowledge|compliance))?\s*"
        r"(?:is\s+lacking|experience\s+is\s+none|chưa\s+có|không\s+có|chưa\s+từng\s+làm|"
        r"(?:is\s+|are\s+|was\s+|were\s+)?(?:handled|managed|performed|conducted|done|executed)\s+(?:exclusively|strictly|entirely|solely)?\s*by\b|"
        r"do\s+(?:bộ\s+phận|phòng\s+ban|đơn\s+vị|bên)\s+khác)\b",
        re.IGNORECASE,
    )
    if neg_suffix.search(suffix):
        return True

    return False


def _find_non_negated_alias(text: str, aliases: List[str]) -> bool:
    """Return True if at least one non-negated mention of any alias exists in text."""
    if not text or not aliases:
        return False
    text_lower = text.lower()
    for alias in aliases:
        if not alias:
            continue
        for m in re.finditer(rf"\b{re.escape(alias.lower())}\b", text_lower):
            if not _is_negated_mention(text, m.start(), m.end()):
                return True
    return False


def _is_explicitly_disclaimed(text: str, aliases: List[str]) -> bool:
    """Return True if the text explicitly disclaims/negates the skill."""
    if not text or not aliases:
        return False
    text_lower = text.lower()
    for alias in aliases:
        if not alias:
            continue
        for m in re.finditer(rf"\b{re.escape(alias.lower())}\b", text_lower):
            if _is_negated_mention(text, m.start(), m.end()):
                return True
    return False


class GenericMatchingEngine:
    """
    Unified Cognitive Matching Architecture (H-CAME V4):
    Integrates 4 Unified Pillars:
    1. Dynamic Skill & Ontology Knowledge Graph (Cross-skill Transferability)
    2. Temporal Dynamics (Skill Recency Time-Decay e^-lambda*t & Career Velocity)
    3. Dual-Stream Late Interaction (ColBERT-style MaxSim Token Matching)
    4. Multi-Agent Anti-Inflation & Evidence Credibility Verification
    """

    def evaluate(
        self, cand_profile: CandidateProfilePayload, job: JobPayload
    ) -> Dict[str, Any]:
        semantic_matcher.prefetch(self._collect_semantic_texts(cand_profile, job))
        try:
            job_title_subdom = self._detect_subdomain(job.title or "")
            if job_title_subdom != "GENERAL_PROFESSIONAL":
                job_subdomain = job_title_subdom
            else:
                job_subdomain = self._detect_subdomain(
                    f"{job.title} {job.description or ''} {job.requirements or ''}"
                )

            prof = cand_profile.profile
            desired_title = (prof.desired_title or "").strip() if prof else ""
            exp_titles = " ".join(
                [
                    exp.position_title
                    for exp in (cand_profile.work_experiences or [])
                    if exp.position_title
                ]
            )
            cand_role_titles = f"{desired_title} {exp_titles}".strip()
            cand_subdomain = "GENERAL_PROFESSIONAL"
            if cand_role_titles:
                cand_subdomain = self._detect_subdomain(cand_role_titles)

            if cand_subdomain == "GENERAL_PROFESSIONAL":
                cand_summary = (prof.professional_summary or "") if prof else ""
                cand_exp_texts = " ".join(
                    [
                        f"{exp.position_title} {exp.company_name} {exp.description or ''}"
                        for exp in (cand_profile.work_experiences or [])
                    ]
                )
                cand_subdomain = self._detect_subdomain(
                    f"{cand_role_titles} {cand_summary} {cand_exp_texts}"
                )

            domain_compat = self._calc_domain_compatibility(
                job_subdomain, cand_subdomain
            )

            eval_dt = self._parse_eval_date(getattr(job, "evaluation_date", None))

            # V4 Audit & Temporal Diagnostics
            audit_res = anti_inflation_auditor.audit_profile(cand_profile, job)
            career_vel_res = temporal_engine.calculate_career_velocity(
                cand_profile.work_experiences, eval_date=eval_dt
            )

            # V4 Late Interaction token alignment (computed before experience scoring)
            jd_clauses = late_interaction_scorer.extract_clauses_from_job(job)
            cand_passages = late_interaction_scorer.extract_passages_from_profile(
                cand_profile
            )
            late_score, late_alignments = late_interaction_scorer.compute_clause_maxsim(
                jd_clauses, cand_passages
            )

            skills_res = self._match_skills(
                cand_profile,
                job,
                domain_compat,
                job_subdomain,
                cand_subdomain,
                eval_dt=eval_dt,
            )
            exp_res = self._match_experience(
                cand_profile,
                job,
                domain_compat,
                job_subdomain,
                late_interaction_score=late_score,
                eval_dt=eval_dt,
            )
            edu_res = self._match_education(cand_profile, job, job_subdomain)
            cert_res = self._match_certificates(cand_profile, job, eval_dt=eval_dt)
            lang_res = language_matcher.match(cand_profile, job)

            # Combine Pillar 4: Certification & Language
            has_lang_req = lang_res.get("has_requirements", False)
            has_cert_req = bool(job.required_certificates)

            if has_lang_req and has_cert_req:
                has_cand_certs = bool(getattr(cand_profile, "certificates", None))
                has_mand_cert = any(
                    getattr(c, "is_mandatory", True) for c in job.required_certificates
                )
                if not has_cand_certs and not has_mand_cert and lang_res["score"] >= 0.85:
                    other_score = 0.70 * lang_res["score"] + 0.30 * cert_res["score"]
                else:
                    other_score = 0.50 * lang_res["score"] + 0.50 * cert_res["score"]
            elif has_lang_req:
                other_score = lang_res["score"]
            elif has_cert_req:
                other_score = cert_res["score"]
            else:
                other_score = 1.0

            other_res = {
                "score": round(other_score, 4),
                "certificates": cert_res,
                "language": lang_res,
                "has_cert_req": has_cert_req,
                "has_lang_req": has_lang_req,
                "cand_cert_count": len(getattr(cand_profile, "certificates", []) or []),
                "cand_lang_count": len(getattr(cand_profile, "languages", []) or []),
            }

            # Calculate real temporal recency score across matched skills
            matched_skills_list = skills_res.get("matched", [])
            if matched_skills_list:
                recency_vals = [
                    temporal_engine.calculate_skill_recency(
                        m["name"],
                        cand_profile.work_experiences or [],
                        cand_profile.projects or [],
                        eval_date=eval_dt,
                    )[0]
                    for m in matched_skills_list
                ]
                temporal_recency_score = round(sum(recency_vals) / len(recency_vals), 4)
            else:
                temporal_recency_score = 1.0

            return {
                "skills": skills_res,
                "experience": exp_res,
                "education": edu_res,
                "other": other_res,
                "job_subdomain": job_subdomain,
                "cand_subdomain": cand_subdomain,
                "domain_compatibility": domain_compat,
                "audit": audit_res,
                "career_velocity": career_vel_res,
                "late_interaction_score": late_score,
                "late_interaction_alignments": late_alignments,
                "temporal_recency_score": temporal_recency_score,
            }
        finally:
            semantic_matcher.clear_cache()

    @staticmethod
    def _to_utc(dt: datetime) -> datetime:
        if dt.tzinfo is None:
            return dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)

    @classmethod
    def _parse_eval_date(cls, eval_date: Any) -> datetime:
        if isinstance(eval_date, datetime):
            return cls._to_utc(eval_date)
        if isinstance(eval_date, str) and eval_date.strip():
            try:
                parsed = datetime.fromisoformat(eval_date.strip().replace("Z", "+00:00"))
                return cls._to_utc(parsed)
            except Exception:
                pass
        return datetime.now(timezone.utc)

    @staticmethod
    def _merge_interval_days(intervals: List[Tuple[datetime, datetime]]) -> float:
        if not intervals:
            return 0.0
        ordered = sorted(intervals, key=lambda x: x[0])
        merged: List[Tuple[datetime, datetime]] = []
        for s, e in ordered:
            if not merged:
                merged.append((s, e))
            else:
                ls, le = merged[-1]
                if s <= le:
                    merged[-1] = (ls, max(le, e))
                else:
                    merged.append((s, e))
        return float(sum(max(0, (e - s).days) for s, e in merged))

    def _has_any_kw(self, text: str, keywords: List[str]) -> bool:
        return skill_kg._has_any_kw((text or "").lower(), keywords)

    def _detect_subdomain(self, text: str) -> str:
        return skill_kg.classify_domain(text)

    def _calc_domain_compatibility(self, job_dom: str, cand_dom: str) -> float:
        sc = float(skill_kg.compute_domain_compatibility(job_dom, cand_dom))
        if (
            job_dom
            and cand_dom
            and "GENERAL" not in job_dom
            and "GENERAL" not in cand_dom
        ):
            jd_disc = self.SUBDOMAIN_TO_ACADEMIC_DISCIPLINE.get(job_dom)
            cd_disc = self.SUBDOMAIN_TO_ACADEMIC_DISCIPLINE.get(cand_dom)
            if jd_disc and cd_disc and jd_disc != cd_disc:
                compat = self.DISCIPLINE_COMPATIBILITY.get(jd_disc, set())
                if cd_disc not in compat:
                    sc = min(sc, 0.25)
        return sc

    @staticmethod
    def _raw_semantic_sim(text1: str, text2: str) -> float:
        """Short-phrase semantic similarity without document-level PCA debiasing shrinkage."""
        try:
            return float(semantic_matcher.compute_similarity(text1, text2, debias=False))
        except TypeError:
            return float(semantic_matcher.compute_similarity(text1, text2))

    def _collect_semantic_texts(
        self, cand_profile: CandidateProfilePayload, job: JobPayload
    ) -> List[str]:
        texts: List[str] = []

        def add(*values: str | None) -> None:
            texts.extend(value for value in values if value and value.strip())

        job_full_text = (
            f"{job.title}. {job.description or ''}. {job.requirements or ''}"
        )
        add(job.title, job_full_text)

        for skill in job.required_skills:
            add(skill.skill_name.strip())

        for skill in cand_profile.skills:
            add(skill.skill_name.strip())
            norm_cand = normalize_skill_name(skill.skill_name).strip()
            if norm_cand:
                add(norm_cand)

        for exp in cand_profile.work_experiences:
            exp_text = (
                f"{exp.position_title} {exp.description or ''} {exp.achievements or ''}"
            )
            add(exp.position_title, exp_text)

        for education in cand_profile.educations:
            add(education.major)

        for project in cand_profile.projects:
            proj_text = f"{project.project_name} {project.description or ''} {' '.join(project.technologies)}"
            add(proj_text)

        for certificate in job.required_certificates:
            add(certificate.certificate_name)
        for certificate in cand_profile.certificates:
            add(certificate.certificate_name)

        for clause in late_interaction_scorer.extract_clauses_from_job(job):
            add(clause)
        for passage in late_interaction_scorer.extract_passages_from_profile(cand_profile):
            add(passage)

        return texts

    def _is_entry_level(self, job: JobPayload) -> bool:
        if not job:
            return False
        exp_lvl = (job.experience_level or "").lower()
        emp_type = (job.employment_type or "").lower()
        j_title = (job.title or "").lower()
        return any(
            kw in (exp_lvl or j_title)
            for kw in ["intern", "fresher", "tập sự", "thực tập"]
        ) or any(kw in emp_type for kw in ["internship"])

    def _match_skills(
        self,
        cand_profile: CandidateProfilePayload,
        job: JobPayload,
        domain_compat: float = 1.0,
        job_subdom: str | None = None,
        cand_subdom: str | None = None,
        eval_dt: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        eval_dt = self._parse_eval_date(eval_dt or getattr(job, "evaluation_date", None))
        has_dated_history = bool(cand_profile.work_experiences or cand_profile.projects)
        job_req_skills = job.required_skills
        if not job_req_skills:
            return {
                "score": 1.0,
                "matched": [],
                "missing": [],
                "missing_mandatory": [],
                "conditional_mandatory": [],
                "evidence": [],
                "mandatory_ratio": 1.0,
            }

        job_subdom = job_subdom or self._detect_subdomain(
            f"{job.title} {job.description or ''} {job.requirements or ''}"
        )

        # Negation & currently-learning filter: exclude skills candidate lacks or is only studying
        negation_pattern = re.compile(
            r"(?:không\s+có\s+(?:kinh\s+nghiệm|kỹ\s+năng|kiến\s+thức)|chưa\s+(?:từng|bao\s+giờ|có)|chưa\s+thành\s+thạo|no\s+experience\s+in|not\s+experienced\s+with|never\s+used|haven't\s+used|lack\s+of|đang\s*học|tự\s*học|muốn\s*học|sắp\s*học|tìm\s*hiểu|mới\s*bắt\s*đầu|chưa\s*biết|learning|studying|self[- ]?taught|want\s+to\s+learn|currently\s+taking)\b",
            re.IGNORECASE,
        )
        learning_neg_pat = re.compile(
            r"(?:đang\s*học|tự\s*học|muốn\s*học|sắp\s*học|tìm\s*hiểu|mới\s*bắt\s*đầu|chưa\s*biết|chưa\s*từng|không\s*biết|chưa\s*có\s*kinh\s*nghiệm|learning|studying|self[- ]?taught|beginner\s+course|want\s+to\s+learn|currently\s+taking)",
            re.IGNORECASE,
        )
        passive_mention_pat = re.compile(
            r"(?:biết\s*sơ\s*qua|nghe\s*nói|từng\s*đọc\s*qua|basic\s*awareness|familiar\s+with|exposure\s+only|high[\s-]level\s+overview)",
            re.IGNORECASE,
        )
        non_sub_pairs = {
            ("html", "javascript"),
            ("css", "javascript"),
            ("html/css", "javascript"),
            ("seo", "performance marketing"),
            ("financial accounting", "tax accounting"),
            ("ui design", "ux research"),
            ("sales", "business development"),
            ("retail sales", "business development"),
        }

        prof_hdr = getattr(cand_profile, "profile", None)
        exps_list = cand_profile.work_experiences or []
        projs_list = getattr(cand_profile, "projects", None) or []
        work_proj_corpus = " ; ".join(
            [
                f"{getattr(e, 'position_title', '') or ''} {getattr(e, 'description', '') or ''} {getattr(e, 'achievements', '') or ''}"
                for e in exps_list
            ]
            + [
                f"{getattr(p, 'project_name', '') or ''} {getattr(p, 'description', '') or ''} {' '.join(getattr(p, 'technologies', []) or [])}"
                for p in projs_list
            ]
        ).lower()
        evidence_corpus = (
            f"{getattr(prof_hdr, 'desired_title', '') or ''} ; "
            f"{getattr(prof_hdr, 'professional_summary', '') or ''} ; "
            f"{work_proj_corpus}"
        ).lower()

        def _skill_aliases(req_skill_name: str, norm_name: str) -> List[str]:
            aliases = [a.lower().strip() for a in [norm_name, req_skill_name] if a]
            for a in list(aliases):
                if "(" in a:
                    for p in a.split("("):
                        p_c = p.strip().rstrip(")")
                        if len(p_c) > 2 and p_c not in aliases:
                            aliases.append(p_c)
                if "/" in a or "&" in a:
                    for sub in re.split(r"&|/|,", a):
                        sub_c = sub.strip()
                        if len(sub_c) > 2 and sub_c not in aliases:
                            aliases.append(sub_c)
            return aliases

        def _clauses_matching_aliases(corpus: str, aliases: List[str]) -> List[str]:
            if not corpus or not aliases:
                return []
            clauses = []
            for cl in re.split(r"[\n.;,()]+", corpus):
                cl_s = cl.strip()
                if not cl_s:
                    continue
                if any(
                    re.search(
                        rf"(?<![a-zA-Z0-9À-ỹ]){re.escape(al)}(?![a-zA-Z0-9À-ỹ])",
                        cl_s,
                    )
                    for al in aliases
                ):
                    clauses.append(cl_s)
            return clauses

        valid_cand_skills = [
            cs
            for cs in cand_profile.skills
            if cs and cs.skill_name and not negation_pattern.search(cs.skill_name.strip())
        ]

        cand_skill_id_map = {
            str(cs.skill_id): cs for cs in valid_cand_skills if cs.skill_id
        }
        cand_skill_map = {self._skill_match_key(cs): cs for cs in valid_cand_skills}
        cand_norm_names = set(cand_skill_map.keys())
        used_cand_skills: Set[str] = set()

        # Ngưỡng động (Đồng nghĩa thực sự vs Chuyển giao)
        mandatory_threshold = 0.78
        transferable_threshold = 0.60

        mandatory_scores = []
        optional_scores = []
        mandatory_credits = []
        matched = []
        missing = []
        missing_mandatory = []
        conditional_mandatory = []
        evidence_list = []

        job_context = f"[CONTEXT] Domain: {job_subdom} | Environment: {job.work_mode or 'Professional'}"

        # Helper to check if a skill is explicitly disclaimed anywhere in candidate profile
        def _is_skill_disclaimed(req_skill_name: str, norm_name: str) -> bool:
            aliases = [a.lower().strip() for a in [norm_name, req_skill_name] if a]
            for a in list(aliases):
                if "(" in a:
                    for p in a.split("("):
                        p_c = p.strip().rstrip(")")
                        if len(p_c) > 2 and p_c not in aliases:
                            aliases.append(p_c)
                if "/" in a or "&" in a:
                    for sub in re.split(r"&|/|,", a):
                        sub_c = sub.strip()
                        if len(sub_c) > 2 and sub_c not in aliases:
                            aliases.append(sub_c)
            prof_obj = getattr(cand_profile, "profile", None)
            header_txt = f"{getattr(prof_obj, 'desired_title', '') or ''}.\n{getattr(prof_obj, 'professional_summary', '') or ''}"
            if _is_explicitly_disclaimed(header_txt, aliases):
                return True
            for exp_item in cand_profile.work_experiences or []:
                exp_txt = f"{exp_item.position_title or ''}.\n{exp_item.description or ''}.\n{exp_item.achievements or ''}"
                if _is_explicitly_disclaimed(exp_txt, aliases):
                    return True
            for proj_item in getattr(cand_profile, "projects", []) or []:
                proj_txt = f"{proj_item.project_name or ''}.\n{proj_item.description or ''}"
                if _is_explicitly_disclaimed(proj_txt, aliases):
                    return True
            cls = _clauses_matching_aliases(evidence_corpus, aliases)
            if cls and all(learning_neg_pat.search(c) for c in cls):
                return True
            return False

        # PASS 1: Identify all exact skill matches first so requirements with exact matches claim their skills
        exact_matched_reqs: Dict[int, Any] = {}
        # Prioritize mandatory requirements for exact matching claims
        sorted_req_indices = sorted(
            range(len(job_req_skills)),
            key=lambda i: (not job_req_skills[i].is_mandatory),
        )
        for idx in sorted_req_indices:
            req = job_req_skills[idx]
            norm_req_name = self._skill_match_key(req)
            if _is_skill_disclaimed(req.skill_name, norm_req_name):
                continue
            cand_s = cand_skill_id_map.get(str(req.skill_id)) if req.skill_id else None
            if cand_s is None:
                cand_s = cand_skill_map.get(norm_req_name)
            if cand_s is not None and self._skill_match_key(cand_s) not in used_cand_skills:
                used_cand_skills.add(self._skill_match_key(cand_s))
                exact_matched_reqs[idx] = cand_s

        for idx, req in enumerate(job_req_skills):
            norm_req_name = self._skill_match_key(req)
            is_man = req.is_mandatory
            req_min_years = float(getattr(req, "minimum_years", 0.0) or 0.0)

            # 0. Nếu ứng viên phủ định rõ ràng kỹ năng này trong hồ sơ -> 0 điểm tuyệt đối
            if _is_skill_disclaimed(req.skill_name, norm_req_name):
                if is_man:
                    mandatory_scores.append(0.0)
                    missing_mandatory.append(req.skill_name)
                    mandatory_credits.append(0.0)
                else:
                    optional_scores.append(0.0)
                missing.append(
                    {
                        "name": req.skill_name,
                        "isMandatory": is_man,
                        "transfer_credit": 0.0,
                        "req_years": req_min_years,
                    }
                )
                continue

            cand_skill_years = self._calculate_skill_years(req.skill_name, cand_profile, eval_dt=eval_dt)
            w_rec, _ = temporal_engine.calculate_skill_recency(
                req.skill_name,
                cand_profile.work_experiences or [],
                cand_profile.projects or [],
                eval_date=eval_dt,
            )
            recency_mult = (0.85 + 0.15 * w_rec) if has_dated_history else 1.0

            # 1. Khớp chính xác danh sách kỹ năng
            if idx in exact_matched_reqs:
                cand_s = exact_matched_reqs[idx]
                level_mult = min(
                    1.0,
                    self._get_level_val(cand_s.proficiency_level)
                    / float(self._get_level_val(req.minimum_level)),
                )
                score = 1.0 * level_mult * recency_mult

                # Check skill experience years requirement
                years_gap_info = None
                if req_min_years > 0:
                    if cand_skill_years < req_min_years:
                        ratio = cand_skill_years / req_min_years
                        if ratio < 0.25:
                            penalty_mult = 0.35 + 0.35 * max(0.0, ratio * 2.0)
                        else:
                            penalty_mult = 0.65 + 0.35 * max(0.2, min(1.0, ratio))
                        score *= penalty_mult
                        years_gap_info = {
                            "req_years": req_min_years,
                            "actual_years": cand_skill_years,
                            "ratio": round(ratio, 2),
                            "penalty_msg": f"Kỹ năng '{req.skill_name}': Thâm niên thực tế ({cand_skill_years:.1f} năm) chưa đủ số năm yêu cầu của JD ({req_min_years:.1f} năm). Đã trừ điểm thâm niên kỹ năng tương ứng.",
                        }
                    else:
                        years_gap_info = {
                            "req_years": req_min_years,
                            "actual_years": cand_skill_years,
                            "bonus_msg": f"Kỹ năng '{req.skill_name}': Thâm niên thực tế ({cand_skill_years:.1f} năm) đáp ứng đủ yêu cầu ({req_min_years:.1f} năm).",
                        }

                aliases_here = _skill_aliases(req.skill_name, norm_req_name)
                cls_ev = _clauses_matching_aliases(evidence_corpus, aliases_here)
                is_passive = bool(cls_ev and all(passive_mention_pat.search(c) for c in cls_ev))
                in_work_or_proj = bool(_clauses_matching_aliases(work_proj_corpus, aliases_here))
                needs_verify = bool(is_passive or (bool(exps_list) and not in_work_or_proj))
                if is_passive:
                    score *= 0.35
                elif bool(exps_list) and not in_work_or_proj:
                    score *= 0.62

                matched.append(
                    {
                        "name": req.skill_name,
                        "isMandatory": is_man,
                        "source": "skills_list",
                        "actual_years": cand_skill_years,
                        "req_years": req_min_years,
                        "recency_factor": w_rec,
                        "years_gap": years_gap_info,
                        **({"requires_interview_verification": True} if needs_verify else {}),
                        **({"is_conditional_pass": True} if is_passive else {}),
                    }
                )
                if is_passive or (bool(exps_list) and not in_work_or_proj):
                    evidence_list.append(
                        {
                            "skillName": req.skill_name,
                            "evidenceText": (
                                f"[Cần phỏng vấn xác minh] Kỹ năng '{req.skill_name}' chỉ được đề cập thụ động hoặc chưa có minh chứng thực thi trong kinh nghiệm/dự án."
                            ),
                            "source": "skills_list",
                            "requires_interview_verification": True,
                        }
                    )
                if is_man:
                    mandatory_scores.append(score)
                    if is_passive:
                        mandatory_credits.append(0.35)
                        missing_mandatory.append(req.skill_name)
                    elif req_min_years > 0 and cand_skill_years < req_min_years * 0.3:
                        mand_credit = max(0.2, (cand_skill_years / req_min_years))
                        mandatory_credits.append(mand_credit)
                        missing_mandatory.append(req.skill_name)
                    else:
                        mandatory_credits.append(1.0)
                else:
                    optional_scores.append(score)
                continue

            # 2. Khớp Ngữ nghĩa AI Đa ngành & Chuyển giao Năng lực (Transferable Skills)
            ai_matched = False
            best_sem_score = 0.0
            best_cs_match = None
            req_is_discrete = self._is_discrete_entity(req.skill_name)
            sem_threshold_here = max(mandatory_threshold, 0.85 if req_is_discrete else mandatory_threshold)
            for cs in valid_cand_skills:
                if self._skill_match_key(cs) in used_cand_skills:
                    continue
                cs_key_l = self._skill_match_key(cs).lower().strip()
                req_key_l = norm_req_name.lower().strip()
                if (
                    (cs.skill_name.lower().strip(), req.skill_name.lower().strip()) in non_sub_pairs
                    or (cs_key_l, req_key_l) in non_sub_pairs
                ):
                    continue
                # Kiểm tra tương đương trực tiếp qua semantic embedding
                raw_sem = semantic_matcher.compute_similarity(
                    req.skill_name.strip(), cs.skill_name.strip()
                )
                gated_sem = raw_sem * (0.35 + 0.65 * domain_compat)
                if raw_sem >= 0.80 and domain_compat >= 0.5:
                    gated_sem = max(gated_sem, raw_sem * 0.95)
                if gated_sem >= sem_threshold_here and gated_sem > best_sem_score:
                    best_sem_score = gated_sem
                    best_cs_match = cs

            if best_sem_score >= sem_threshold_here and best_cs_match:
                used_cand_skills.add(self._skill_match_key(best_cs_match))
                w_rec_match, _ = temporal_engine.calculate_skill_recency(
                    best_cs_match.skill_name,
                    cand_profile.work_experiences or [],
                    cand_profile.projects or [],
                    eval_date=eval_dt,
                )
                recency_mult_match = (0.85 + 0.15 * max(w_rec, w_rec_match)) if has_dated_history else 1.0
                level_multiplier = min(
                    1.0,
                    self._get_level_val(best_cs_match.proficiency_level)
                    / float(self._get_level_val(req.minimum_level)),
                )
                final_skill_score = best_sem_score * level_multiplier * recency_mult_match

                # Check skill experience years requirement
                years_gap_info = None
                effective_years = max(
                    cand_skill_years,
                    self._calculate_skill_years(best_cs_match.skill_name, cand_profile, eval_dt=eval_dt),
                )
                if req_min_years > 0:
                    if effective_years < req_min_years:
                        ratio = effective_years / req_min_years
                        penalty_mult = 0.65 + 0.35 * max(0.2, min(1.0, ratio))
                        final_skill_score *= penalty_mult
                        years_gap_info = {
                            "req_years": req_min_years,
                            "actual_years": effective_years,
                            "ratio": round(ratio, 2),
                            "penalty_msg": f"Kỹ năng '{req.skill_name}': Thâm niên thực tế ({effective_years:.1f} năm) chưa đủ số năm yêu cầu của JD ({req_min_years:.1f} năm). Đã trừ điểm thâm niên kỹ năng tương ứng.",
                        }

                matched.append(
                    {
                        "name": req.skill_name,
                        "isMandatory": is_man,
                        "source": f"Kỹ năng tương đương: {best_cs_match.skill_name}",
                        "actual_years": effective_years,
                        "req_years": req_min_years,
                        "years_gap": years_gap_info,
                    }
                )
                evidence_list.append(
                    {
                        "skillName": req.skill_name,
                        "evidenceText": f"AI nhận diện kỹ năng '{best_cs_match.skill_name}' tương đương '{req.skill_name}' (Độ khớp: {best_sem_score * 100:.1f}%)",
                        "source": "semantic_embedding",
                    }
                )
                if is_man:
                    mandatory_scores.append(final_skill_score)
                    if req_min_years > 0 and effective_years < req_min_years * 0.3:
                        mand_credit = max(0.2, (effective_years / req_min_years))
                        mandatory_credits.append(mand_credit)
                        missing_mandatory.append(req.skill_name)
                    else:
                        mandatory_credits.append(1.0)
                else:
                    optional_scores.append(final_skill_score)
                ai_matched = True
            else:
                # Kiểm tra năng lực chuyển giao có hướng (Directed Transferable Skills & Experience Inheritance)
                available_transfer_skills = [
                    cs for cs in valid_cand_skills
                    if self._skill_match_key(cs) not in used_cand_skills
                ]
                best_trans = transferable_skills_engine.evaluate_best_candidate_skill(
                    target_skill=req.skill_name,
                    target_min_years=req_min_years,
                    target_min_level=req.minimum_level,
                    candidate_skills=available_transfer_skills,
                    get_level_val_fn=self._get_level_val,
                    calc_skill_years_fn=lambda s_name, cp: self._calculate_skill_years(s_name, cp, eval_dt=eval_dt),
                    cand_profile=cand_profile,
                    domain_context=job_subdom,
                )
                if best_trans is not None and best_trans.is_transferable:
                    matching_cs = next(
                        (cs for cs in cand_profile.skills if cs.skill_name == best_trans.source_skill),
                        None,
                    )
                    if matching_cs is not None:
                        used_cand_skills.add(self._skill_match_key(matching_cs))
                    w_rec_trans, _ = temporal_engine.calculate_skill_recency(
                        best_trans.source_skill,
                        cand_profile.work_experiences or [],
                        cand_profile.projects or [],
                        eval_date=eval_dt,
                    )
                    recency_mult_trans = (0.85 + 0.15 * w_rec_trans) if has_dated_history else 1.0
                    cs_level = matching_cs.proficiency_level if matching_cs else "BEGINNER"
                    level_multiplier = min(
                        1.0,
                        self._get_level_val(cs_level)
                        / float(self._get_level_val(req.minimum_level)),
                    )
                    final_skill_score = best_trans.credit * level_multiplier * recency_mult_trans

                    # Experience inheritance & years gap evaluation
                    years_gap_info = None
                    if req_min_years > 0:
                        if best_trans.transferred_years < req_min_years:
                            ratio = (
                                best_trans.transferred_years / req_min_years
                                if req_min_years > 0
                                else 1.0
                            )
                            if ratio < 0.25:
                                penalty_mult = 0.35 + 0.35 * max(0.0, ratio * 2.0)
                            else:
                                penalty_mult = 0.65 + 0.35 * max(0.2, min(1.0, ratio))
                            final_skill_score *= penalty_mult
                            years_gap_info = {
                                "req_years": req_min_years,
                                "actual_years": best_trans.transferred_years,
                                "source_years": best_trans.source_years,
                                "ratio": round(ratio, 2),
                                "penalty_msg": (
                                    f"Kỹ năng chuyển giao '{req.skill_name}': Thâm niên kế thừa từ '{best_trans.source_skill}' "
                                    f"({best_trans.transferred_years:.1f} năm) chưa đủ yêu cầu của JD ({req_min_years:.1f} năm). "
                                    f"Đã trừ điểm thâm niên kỹ năng tương ứng."
                                ),
                            }
                        else:
                            years_gap_info = {
                                "req_years": req_min_years,
                                "actual_years": best_trans.transferred_years,
                                "source_years": best_trans.source_years,
                                "bonus_msg": (
                                    f"Kỹ năng chuyển giao '{req.skill_name}': Thâm niên kế thừa từ '{best_trans.source_skill}' "
                                    f"({best_trans.transferred_years:.1f} năm) đáp ứng tốt yêu cầu ({req_min_years:.1f} năm)."
                                ),
                            }

                    matched.append(
                        {
                            "name": req.skill_name,
                            "isMandatory": is_man,
                            "source": f"Kỹ năng chuyển giao: {best_trans.source_skill}",
                            "source_skill": best_trans.source_skill,
                            "actual_years": best_trans.transferred_years,
                            "source_years": best_trans.source_years,
                            "req_years": req_min_years,
                            "recency_factor": w_rec_trans,
                            "years_gap": years_gap_info,
                            "transfer_direction": best_trans.direction.value,
                            "transfer_credit": best_trans.credit,
                            "transfer_explanation": best_trans.explanation,
                            "is_conditional_pass": best_trans.is_high_grade if is_man else False,
                        }
                    )

                    pct_credit = int(best_trans.credit * 100)
                    evidence_list.append(
                        {
                            "skillName": req.skill_name,
                            "evidenceText": (
                                f"Kỹ năng '{best_trans.source_skill}' ({best_trans.source_years:.1f} năm) "
                                f"có thể chuyển giao sang '{req.skill_name}' "
                                f"({best_trans.explanation} - Tương thích: {pct_credit}%, Kế thừa: {best_trans.transferred_years:.1f} năm thâm niên)"
                            ),
                            "source": "transferable_skill",
                            "source_skill": best_trans.source_skill,
                            "transferred_years": best_trans.transferred_years,
                            "transfer_credit": best_trans.credit,
                        }
                    )
                    if is_man:
                        mandatory_scores.append(final_skill_score)
                        mandatory_credits.append(best_trans.credit)
                        if best_trans.is_high_grade:
                            conditional_mandatory.append(req.skill_name)
                        else:
                            missing_mandatory.append(req.skill_name)
                    else:
                        optional_scores.append(final_skill_score)
                    ai_matched = True

            if ai_matched:
                continue

            # 3. Tìm kiếm trong Bối cảnh (Kinh nghiệm làm việc & Dự án thực tế)
            ctx_score, ctx_text, ctx_source = self._search_in_context(
                norm_req_name,
                req.skill_name,
                cand_profile,
                job,
                domain_compat,
                job_subdom,
            )
            if ctx_score >= mandatory_threshold:
                aliases_ctx = _skill_aliases(req.skill_name, norm_req_name)
                cls_ctx = _clauses_matching_aliases(evidence_corpus, aliases_ctx)
                is_passive_ctx = bool(cls_ctx and all(passive_mention_pat.search(c) for c in cls_ctx))
                is_unverified = is_passive_ctx or ("(Cần phỏng vấn xác minh)" in ctx_source)
                eff_ctx_score = ctx_score * 0.35 if is_passive_ctx else ctx_score
                matched.append(
                    {
                        "name": req.skill_name,
                        "isMandatory": is_man,
                        "source": ctx_source,
                        "actual_years": cand_skill_years,
                        "req_years": req_min_years,
                        "requires_interview_verification": is_unverified,
                        **({"is_conditional_pass": True} if is_passive_ctx else {}),
                    }
                )
                evidence_list.append(
                    {
                        "skillName": req.skill_name,
                        "evidenceText": (
                            f"[Cần phỏng vấn xác minh] {ctx_text}"
                            if is_unverified
                            else ctx_text
                        ),
                        "source": ctx_source,
                        "requires_interview_verification": is_unverified,
                    }
                )
                if is_man:
                    mandatory_scores.append(eff_ctx_score)
                    mandatory_credits.append(
                        0.35 if is_passive_ctx else (0.75 if is_unverified else 0.95)
                    )
                    if is_unverified or (req_min_years > 0 and cand_skill_years < req_min_years * 0.3):
                        missing_mandatory.append(req.skill_name)
                else:
                    optional_scores.append(eff_ctx_score)
            elif ctx_score >= transferable_threshold:
                aliases_ctx = _skill_aliases(req.skill_name, norm_req_name)
                cls_ctx = _clauses_matching_aliases(evidence_corpus, aliases_ctx)
                is_passive_ctx = bool(cls_ctx and all(passive_mention_pat.search(c) for c in cls_ctx))
                is_unverified = is_passive_ctx or ("(Cần phỏng vấn xác minh)" in ctx_source)
                eff_ctx_score = (ctx_score * 0.35) if is_passive_ctx else (ctx_score * 0.85)
                matched.append(
                    {
                        "name": req.skill_name,
                        "isMandatory": is_man,
                        "source": f"{ctx_source} (Chuyển giao)",
                        "actual_years": cand_skill_years,
                        "req_years": req_min_years,
                        "requires_interview_verification": is_unverified,
                        **({"is_conditional_pass": True} if is_passive_ctx else {}),
                    }
                )
                evidence_list.append(
                    {
                        "skillName": req.skill_name,
                        "evidenceText": (
                            f"[Cần phỏng vấn xác minh] {ctx_text}"
                            if is_unverified
                            else ctx_text
                        ),
                        "source": ctx_source,
                        "requires_interview_verification": is_unverified,
                    }
                )
                if is_man:
                    mandatory_scores.append(eff_ctx_score)
                    mandatory_credits.append(0.35 if is_passive_ctx else 0.50 * ctx_score)
                    missing_mandatory.append(req.skill_name)
                else:
                    optional_scores.append(eff_ctx_score)
            else:
                avail_kg_skills = [
                    cs.skill_name
                    for cs in valid_cand_skills
                    if self._skill_match_key(cs) not in used_cand_skills
                    and (cs.skill_name.lower().strip(), req.skill_name.lower().strip()) not in non_sub_pairs
                    and (self._skill_match_key(cs).lower().strip(), norm_req_name.lower().strip()) not in non_sub_pairs
                ]
                kg_credit, kg_src, kg_expl = skill_kg.get_transferability(
                    req.skill_name, avail_kg_skills, domain_compat=domain_compat
                )
                domain_credit = round(kg_credit * 0.70, 2) if kg_credit > 0.0 else 0.0
                if is_man:
                    mandatory_scores.append(domain_credit)
                    missing_mandatory.append(req.skill_name)
                    mandatory_credits.append(0.20 * domain_credit)
                else:
                    optional_scores.append(max(0.0, domain_credit))
                missing.append(
                    {
                        "name": req.skill_name,
                        "isMandatory": is_man,
                        "transfer_credit": domain_credit,
                        "req_years": req_min_years,
                        **({"transfer_source": kg_src, "transfer_explanation": kg_expl} if kg_src else {}),
                    }
                )

        if mandatory_scores and optional_scores:
            raw_score = 0.82 * (
                sum(mandatory_scores) / len(mandatory_scores)
            ) + 0.18 * (sum(optional_scores) / len(optional_scores))
        elif mandatory_scores:
            raw_score = sum(mandatory_scores) / len(mandatory_scores)
        elif optional_scores:
            raw_score = sum(optional_scores) / len(optional_scores)
        else:
            raw_score = 1.0

        p_density = 1.0
        if cand_profile.skills:
            p_density = min(
                1.0, (len(cand_norm_names) / float(len(cand_profile.skills))) * 1.2
            )

        total_man = sum(1 for r in job_req_skills if r.is_mandatory)
        man_ratio = (
            (sum(mandatory_credits) / float(total_man)) if total_man > 0 else 1.0
        )
        man_ratio = max(0.0, min(1.0, man_ratio))

        return {
            "score": raw_score * p_density,
            "matched": matched,
            "missing": missing,
            "missing_mandatory": missing_mandatory,
            "conditional_mandatory": conditional_mandatory,
            "mandatory_ratio": man_ratio,
            "evidence": evidence_list,
            "p_density": p_density,
        }

    def _get_level_val(self, lvl: str) -> int:
        return {"BEGINNER": 1, "INTERMEDIATE": 2, "ADVANCED": 3, "EXPERT": 4}.get(
            (lvl or "BEGINNER").upper(), 1
        )

    def _is_transferable_skill(self, skill_a: str, skill_b: str) -> Tuple[bool, float]:
        """
        Determines whether candidate skill_b can transfer to target skill_a
        and returns (is_transferable, credit_score).
        """
        is_trans, credit, _, _ = transferable_skills_engine.check_transferable(skill_a, skill_b)
        return is_trans, credit

    def _calculate_skill_years(
        self,
        skill_name: str,
        cand_profile: CandidateProfilePayload,
        eval_dt: Optional[datetime] = None,
    ) -> float:
        """Calculates cumulative years candidate has explicitly worked with this specific technology or skill."""
        now_dt = self._parse_eval_date(eval_dt)
        s_clean = skill_name.lower().strip()
        total_months = 0.0

        # Strict explicit technology aliases mapping & related skill families
        strict_tech_aliases: Dict[str, List[str]] = {
            "react": ["react", "reactjs", "react.js", "react-native"],
            "next.js": ["next.js", "nextjs", "next js"],
            "node.js": [
                "node.js",
                "nodejs",
                "node js",
                "express",
                "expressjs",
                "nestjs",
            ],
            "postgresql": ["postgresql", "postgres", "psql"],
            "typescript": ["typescript", "ts"],
            "tailwind css": ["tailwind", "tailwindcss", "tailwind css"],
            "docker": ["docker", "dockerfile", "docker-compose", "containerization"],
            "java": ["java", "spring", "spring boot", "springboot", "hibernate", "jvm"],
            "spring boot": ["spring boot", "springboot", "spring", "java"],
            "python": ["python", "django", "fastapi", "flask", "pandas", "numpy"],
            "performance marketing": [
                "performance marketing",
                "google ads",
                "meta ads",
                "facebook ads",
                "tiktok ads",
                "paid ads",
                "sem",
                "ppc",
                "growth marketing",
            ],
            "google ads": ["google ads", "adwords", "performance marketing", "sem", "ppc"],
            "meta ads": ["meta ads", "facebook ads", "fb ads", "performance marketing"],
            "ui/ux": ["ui/ux", "ui/ux design", "ui design", "ux design", "figma", "user experience"],
            "figma": ["figma", "ui/ux", "ui design", "ux design"],
            "data analytics": ["data analytics", "data analysis", "power bi", "tableau", "sql"],
            "front office": ["front office", "lễ tân", "front desk", "tiền sảnh", "guest service", "guest experience"],
            "guest relations": ["guest relations", "quan hệ khách hàng", "chăm sóc khách hàng", "guest experience", "customer service"],
            "opera pms": ["opera pms", "opera", "pms", "property management system"],
            "customer service": ["customer service", "chăm sóc khách hàng", "cskh", "dịch vụ khách hàng"],
            "reservation systems": ["reservation systems", "hệ thống đặt phòng", "booking system", "opera pms", "reservation"],
        }
        target_aliases = list(strict_tech_aliases.get(s_clean, [s_clean]))

        # Expand target aliases if skill contains composite parts (e.g. Vietnamese (English) or A & B)
        if "(" in s_clean:
            parts = [p.strip().rstrip(")") for p in s_clean.split("(") if p.strip()]
            for p in parts:
                if p not in target_aliases:
                    target_aliases.append(p)
                for sub in re.split(r"&|/|,", p):
                    sub_strip = sub.strip()
                    if len(sub_strip) > 3 and sub_strip not in target_aliases:
                        target_aliases.append(sub_strip)
        elif "&" in s_clean or "/" in s_clean:
            for sub in re.split(r"&|/|,", s_clean):
                sub_strip = sub.strip()
                if len(sub_strip) > 3 and sub_strip not in target_aliases:
                    target_aliases.append(sub_strip)

        def contains_alias(text: str) -> bool:
            return _find_non_negated_alias(text, target_aliases)

        intervals: List[Tuple[datetime, datetime]] = []

        # Also check candidate header / professional summary
        prof = getattr(cand_profile, "profile", None)
        prof_header = f"{getattr(prof, 'professional_summary', '') or ''} {getattr(prof, 'desired_title', '') or ''}".lower()
        has_in_header = contains_alias(prof_header)

        for exp in getattr(cand_profile, "work_experiences", []) or []:
            exp_text = f"{exp.position_title or ''} {exp.description or ''} {exp.achievements or ''}"
            if contains_alias(exp_text) or (has_in_header and len(getattr(cand_profile, "work_experiences", [])) == 1):
                start_d = getattr(exp, "start_date", None)
                end_d = getattr(exp, "end_date", None)
                if start_d:
                    try:
                        dt_start = self._to_utc(datetime.fromisoformat(
                            str(start_d).replace("Z", "+00:00")
                        ))
                        if getattr(exp, "is_current", False) or not end_d:
                            dt_end = now_dt
                        else:
                            dt_end = self._to_utc(datetime.fromisoformat(
                                str(end_d).replace("Z", "+00:00")
                            ))
                        if dt_start <= dt_end:
                            intervals.append((dt_start, dt_end))
                    except Exception:
                        pass

        for proj in getattr(cand_profile, "projects", []) or []:
            proj_techs = [
                t.lower().strip() for t in (getattr(proj, "technologies", []) or [])
            ]
            proj_text = f"{proj.project_name or ''} {proj.description or ''}"
            has_in_techs = any(
                any(
                    re.search(rf"\b{re.escape(alias)}\b", t) for alias in target_aliases
                )
                for t in proj_techs
            )
            if has_in_techs or contains_alias(proj_text):
                if getattr(proj, "start_date", None) and getattr(
                    proj, "end_date", None
                ):
                    try:
                        dt_start = self._to_utc(datetime.fromisoformat(
                            str(proj.start_date).replace("Z", "+00:00")
                        ))
                        dt_end = self._to_utc(datetime.fromisoformat(
                            str(proj.end_date).replace("Z", "+00:00")
                        ))
                        if dt_start <= dt_end:
                            intervals.append((dt_start, dt_end))
                    except Exception:
                        pass
                else:
                    if not intervals:
                        total_months += 3.0

        if intervals:
            total_days = self._merge_interval_days(intervals)
            total_months += max(1.0, total_days / 30.44)

        # If total_months is 0 but candidate explicitly listed skill in profile.skills:
        if total_months == 0:
            for cs in getattr(cand_profile, "skills", []) or []:
                cs_name = cs.skill_name.lower().strip()
                if any(
                    alias == cs_name or skill_kg._token_boundary_contains(alias, cs_name) or skill_kg._token_boundary_contains(cs_name, alias)
                    for alias in target_aliases
                ):
                    work_exps = getattr(cand_profile, "work_experiences", None) or []
                    if work_exps:
                        exp_intervals: List[Tuple[datetime, datetime]] = []
                        for exp in work_exps:
                            start_d = getattr(exp, "start_date", None)
                            end_d = getattr(exp, "end_date", None)
                            if start_d:
                                try:
                                    dt_s = self._to_utc(datetime.fromisoformat(str(start_d).replace("Z", "+00:00")))
                                    dt_e = now_dt if (getattr(exp, "is_current", False) or not end_d) else self._to_utc(datetime.fromisoformat(str(end_d).replace("Z", "+00:00")))
                                    if dt_s <= dt_e:
                                        exp_intervals.append((dt_s, dt_e))
                                except Exception:
                                    pass
                        tot_exp_days = self._merge_interval_days(exp_intervals)
                        if tot_exp_days > 0:
                            total_months = max(18.0, (tot_exp_days / 30.44) * 0.75)
                        else:
                            # Work experience has no verifiable dates (e.g. CV18 inflation/ambiguous profile)
                            total_months = 0.0
                    else:
                        lvl = (
                            getattr(cs, "proficiency_level", None) or "BEGINNER"
                        ).upper()
                        if lvl == "EXPERT":
                            total_months = 24.0
                        elif lvl == "ADVANCED":
                            total_months = 18.0
                        elif lvl == "INTERMEDIATE":
                            total_months = 12.0
                        else:
                            total_months = 6.0
                    break

        return round(total_months / 12.0, 1)

    def _skill_match_key(self, skill) -> str:
        """Return a stable key, normalizing alias slugs while preserving DB normalized_name parity."""
        canonical_name = getattr(skill, "normalized_name", None)
        if canonical_name and canonical_name.strip():
            return normalize_skill_name(canonical_name).strip().casefold()
        return normalize_skill_name(skill.skill_name).strip().casefold()

    def _is_discrete_entity(self, skill_name: str) -> bool:
        return skill_kg.is_discrete_entity(skill_name)

    def _search_in_context(
        self,
        norm_req,
        req_name,
        profile,
        job: JobPayload = None,
        domain_compat: float = 1.0,
        job_subdom: str = "GENERAL",
    ):
        best_score, best_text, best_source = 0.0, "", ""
        multiplier = 0.2 + 0.8 * domain_compat
        target_aliases = [norm_req, req_name] if norm_req else [req_name]
        alias_clean = [a.lower().strip() for a in target_aliases if a]
        for a in list(alias_clean):
            if "(" in a:
                for p in a.split("("):
                    p_c = p.strip().rstrip(")")
                    if len(p_c) > 3 and p_c not in alias_clean:
                        alias_clean.append(p_c)
            if "/" in a or "&" in a:
                for sub in re.split(r"&|/|,", a):
                    sub_c = sub.strip()
                    if len(sub_c) > 3 and sub_c not in alias_clean:
                        alias_clean.append(sub_c)

        # Check if the candidate explicitly disclaims/negates this skill anywhere in their profile
        prof = getattr(profile, "profile", None)
        prof_header = f"{getattr(prof, 'professional_summary', '') or ''} {getattr(prof, 'desired_title', '') or ''}"
        is_disclaimed = _is_explicitly_disclaimed(prof_header, alias_clean)
        if not is_disclaimed:
            for exp in profile.work_experiences:
                exp_text = f"{exp.position_title or ''} {exp.description or ''} {exp.achievements or ''}"
                if _is_explicitly_disclaimed(exp_text, alias_clean):
                    is_disclaimed = True
                    break
        if not is_disclaimed:
            for proj in getattr(profile, "projects", []) or []:
                proj_text = f"{proj.project_name or ''} {proj.description or ''}"
                if _is_explicitly_disclaimed(proj_text, alias_clean):
                    is_disclaimed = True
                    break

        if is_disclaimed:
            return 0.0, "", ""

        for exp in profile.work_experiences:
            exp_text = f"{exp.position_title or ''} {exp.description or ''} {exp.achievements or ''}"
            exp_text_lower = exp_text.lower()

            has_direct_kw = _find_non_negated_alias(exp_text, alias_clean)
            if has_direct_kw:
                # Detect if the context mention is passive / observation / receipt from third-party
                is_passive = any(
                    re.search(p, exp_text_lower)
                    for p in [
                        r"\b(?:xem|đọc|nhận|theo dõi|review|view|monitor)\b(?:(?!\b(?:trực tiếp|triển khai)\b).){0,35}?\b(?:báo cáo|kết quả|report|reports|dashboard|traffic|số liệu)\b",
                        r"\b(?:báo cáo|report|reports|dashboard)\b(?:(?!\b(?:trực tiếp)\b).){0,25}?\b(?:do|từ|from)\b",
                        r"\b(?:agency|đội ngũ|team|đối tác|bên thứ ba)\b(?:(?!\b(?:trực tiếp)\b).){0,25}?\b(?:gửi|cung cấp|thực hiện|triển khai|sent)\b",
                        r"\b(?:hỗ trợ|tham khảo|quan sát)\b",
                    ]
                )
                if is_passive:
                    score_val = 0.72 * multiplier
                    source_desc = f"Ngữ cảnh gián tiếp: {exp.position_title} (Cần phỏng vấn xác minh)"
                else:
                    score_val = 0.95 * multiplier
                    source_desc = f"Kinh nghiệm: {exp.position_title}"

                if score_val > best_score:
                    best_score, best_text, best_source = (
                        score_val,
                        exp_text,
                        source_desc,
                    )

        for proj in profile.projects:
            proj_text = f"{proj.project_name or ''} {proj.description or ''} {' '.join(proj.technologies or [])}"
            proj_text_lower = proj_text.lower()

            has_direct_kw = _find_non_negated_alias(proj_text, alias_clean)
            if has_direct_kw:
                is_passive = any(
                    re.search(p, proj_text_lower)
                    for p in [
                        r"\b(?:xem|đọc|nhận|theo dõi|review|view|monitor)\b(?:(?!\b(?:trực tiếp|triển khai)\b).){0,35}?\b(?:báo cáo|kết quả|report|reports|dashboard|traffic|số liệu)\b",
                        r"\b(?:báo cáo|report|reports|dashboard)\b(?:(?!\b(?:trực tiếp)\b).){0,25}?\b(?:do|từ|from)\b",
                        r"\b(?:agency|đội ngũ|team|đối tác|bên thứ ba)\b(?:(?!\b(?:trực tiếp)\b).){0,25}?\b(?:gửi|cung cấp|thực hiện|triển khai|sent)\b",
                        r"\b(?:hỗ trợ|tham khảo|quan sát)\b",
                    ]
                )
                if is_passive:
                    score_val = 0.72 * multiplier
                    source_desc = f"Dự án gián tiếp: {proj.project_name} (Cần phỏng vấn xác minh)"
                else:
                    score_val = 0.95 * multiplier
                    source_desc = f"Dự án: {proj.project_name}"

                if score_val > best_score:
                    best_score, best_text, best_source = (
                        score_val,
                        proj_text,
                        source_desc,
                    )

        is_entry_level = self._is_entry_level(job)
        if "Dự án" in best_source and not is_entry_level:
            best_score *= 0.85

        return best_score, best_text, best_source

    def _calc_single_tenure(self, exp, eval_dt: Optional[datetime] = None) -> float:
        if not exp:
            return 0.0
        now = self._parse_eval_date(eval_dt)
        try:
            start = (
                self._to_utc(datetime.strptime(str(exp.start_date).split("T")[0], "%Y-%m-%d"))
                if exp.start_date
                else now
            )
        except Exception:
            start = now
        try:
            end = (
                self._to_utc(datetime.strptime(str(exp.end_date).split("T")[0], "%Y-%m-%d"))
                if exp.end_date and not exp.is_current
                else now
            )
        except Exception:
            end = now
        if start > end:
            start, end = end, start
        return max(0.0, (end - start).days / 365.25)

    def _match_experience(
        self,
        cand_profile: CandidateProfilePayload,
        job: JobPayload,
        domain_compat: float,
        job_subdomain: Optional[str] = None,
        late_interaction_score: Optional[float] = None,
        eval_dt: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        eval_dt = self._parse_eval_date(eval_dt or getattr(job, "evaluation_date", None))
        experiences = cand_profile.work_experiences or []
        req_years = float(job.required_experience_years or 0.0)
        req_level = (job.experience_level or "").upper()
        j_title_lower = (job.title or "").lower().strip()
        is_job_intern = "intern" in j_title_lower or "thực tập" in j_title_lower

        level_assessment = None
        if job.experience_level:
            level_assessment = experience_level_evaluator.evaluate(
                experiences,
                job.experience_level,
                job.level_requirement_mode,
                job.evaluation_date,
            )

        total_years = self._calculate_total_years(experiences, eval_dt=eval_dt)
        has_any_start_date = any(bool(getattr(e, "start_date", None)) for e in experiences)
        experience_data_status = (
            "UNKNOWN"
            if (experiences and not has_any_start_date)
            else ("KNOWN" if experiences else "NONE")
        )

        # Detect all-intern or all-freelance profiles
        all_intern = bool(experiences) and all(
            "intern" in (e.position_title or "").lower()
            or "thực tập" in (e.position_title or "").lower()
            for e in experiences
        )
        prof_text_lower = (
            f"{(cand_profile.profile.desired_title or '') if cand_profile.profile else ''} "
            f"{(cand_profile.profile.professional_summary or '') if cand_profile.profile else ''}"
        ).lower()
        all_freelance = bool(experiences) and (
            all(
                any(
                    k in f"{e.position_title or ''} {e.company_name or ''} {e.description or ''}".lower()
                    for k in [
                        "freelance",
                        "freelancer",
                        "tự do",
                        "part-time",
                        "part time",
                        "bán thời gian",
                        "independent ",
                        "self-employed",
                        "contracted by",
                    ]
                )
                for e in experiences
            )
            or (len(experiences) == 1 and "freelance" in prof_text_lower)
        )

        # 1. Calculate Relevant Experience Years (Overlap-Merged Weighted Tenure)
        relevant_years = 0.0
        candidate_titles = []
        best_rel = 0.0
        weighted_intervals: List[Tuple[datetime, datetime, float]] = []
        latest_end_dt: Optional[datetime] = None
        req_skill_tokens = [
            normalize_skill_name(r.skill_name).lower()
            for r in (job.required_skills or [])
            if getattr(r, "skill_name", None)
        ]

        seniority_pattern = re.compile(
            r"(?:^|\s)(?:intern|internship|thực tập sinh|thực tập|fresher|junior|jr\.?|middle|mid|senior|sr\.?|lead|principal|staff|nhân viên|chuyên viên|trưởng nhóm|quản lý)(?=\s|$)",
            re.IGNORECASE,
        )
        j_core = re.sub(r"\s+", " ", seniority_pattern.sub(" ", j_title_lower)).strip()

        for exp in experiences:
            p_title = (exp.position_title or "").strip()
            if not p_title:
                continue
            candidate_titles.append(p_title)
            p_title_lower = p_title.lower()

            role_text = f"{p_title} {getattr(exp, 'description', '') or ''} {getattr(exp, 'achievements', '') or ''}"
            role_text_low = role_text.lower()
            role_subdom = self._detect_subdomain(role_text)
            role_dom_compat = (
                self._calc_domain_compatibility(
                    job_subdomain or "GENERAL_PROFESSIONAL", role_subdom
                )
                if (job_subdomain and role_subdom != "GENERAL_PROFESSIONAL")
                else domain_compat
            )
            eff_dom_compat = min(domain_compat, role_dom_compat) if role_subdom != "GENERAL_PROFESSIONAL" else domain_compat

            if req_skill_tokens:
                skill_hits = sum(
                    1
                    for sk in req_skill_tokens
                    if sk and sk in role_text_low
                )
                role_skill_ratio = skill_hits / float(len(req_skill_tokens))
            else:
                role_skill_ratio = 0.0

            # Base title relevance without document-level PCA shrinkage on short job titles
            if p_title_lower in j_title_lower or j_title_lower in p_title_lower:
                rel = 1.0
            else:
                full_rel = self._raw_semantic_sim(job.title, p_title)
                p_core = re.sub(r"\s+", " ", seniority_pattern.sub(" ", p_title_lower)).strip()
                if j_core and p_core and (j_core != j_title_lower or p_core != p_title_lower):
                    core_rel = (
                        1.0
                        if (p_core in j_core or j_core in p_core)
                        else self._raw_semantic_sim(j_core, p_core)
                    )
                    rel = 0.65 * core_rel + 0.35 * full_rel
                else:
                    rel = full_rel

                # Suppress pure anisotropy noise on ungrounded cross-domain role titles when debiasing is active
                if (
                    role_subdom != job_subdomain
                    and role_skill_ratio < 0.15
                    and rel < 0.78
                ):
                    try:
                        has_deb = bool(getattr(semantic_matcher, "_has_active_debias", lambda: False)())
                        if has_deb:
                            deb_t = float(semantic_matcher.compute_similarity(job.title, p_title))
                            if deb_t < 0.08:
                                rel = min(rel * 0.25, 0.18)
                    except Exception:
                        pass

                # Ground role relevance in verified per-role subdomain & skill overlap
                if eff_dom_compat >= 0.70 and role_skill_ratio >= 0.25:
                    rel = max(rel, min(0.92, 0.58 + 0.34 * role_skill_ratio))
                elif (
                    job_subdomain
                    and job_subdomain != "GENERAL_PROFESSIONAL"
                    and role_subdom == job_subdomain
                    and role_dom_compat >= 0.85
                ):
                    rel = max(rel, 0.75)

            # Intern penalty if applying to non-intern job
            if ("intern" in p_title_lower or "thực tập" in p_title_lower) and not is_job_intern:
                rel *= 0.35

            # Weight tenure & effective role relevance by per-role domain compatibility
            if eff_dom_compat < 0.40 or (role_subdom != job_subdomain and role_skill_ratio < 0.15 and rel < 0.30):
                if eff_dom_compat < 0.40:
                    rel *= 0.40 + 0.60 * eff_dom_compat
                factor = min(0.15, rel * 0.20)
            elif eff_dom_compat < 0.65:
                rel *= 0.50 + 0.50 * eff_dom_compat
                factor = min(1.0, rel * 0.85)
            else:
                factor = 1.0 if rel >= 0.60 else min(1.0, rel)

            if getattr(exp, "start_date", None):
                try:
                    s_dt = self._to_utc(datetime.strptime(str(exp.start_date).split("T")[0], "%Y-%m-%d"))
                    if getattr(exp, "end_date", None) and not getattr(exp, "is_current", False):
                        e_dt = self._to_utc(datetime.strptime(str(exp.end_date).split("T")[0], "%Y-%m-%d"))
                    else:
                        e_dt = eval_dt
                    if s_dt > e_dt:
                        s_dt, e_dt = e_dt, s_dt
                    if e_dt > s_dt:
                        weighted_intervals.append((s_dt, e_dt, factor))
                        if latest_end_dt is None or e_dt > latest_end_dt:
                            latest_end_dt = e_dt
                except Exception:
                    tenure = self._calc_single_tenure(exp, eval_dt=eval_dt)
                    relevant_years += tenure * factor
            best_rel = max(best_rel, rel)

        if weighted_intervals:
            pts = sorted({s for s, _, _ in weighted_intervals} | {e for _, e, _ in weighted_intervals})
            union_rel_days = 0.0
            for idx_p in range(len(pts) - 1):
                a_dt, b_dt = pts[idx_p], pts[idx_p + 1]
                if b_dt <= a_dt:
                    continue
                active_max = max(
                    (f for s, e, f in weighted_intervals if s <= a_dt and e >= b_dt),
                    default=0.0,
                )
                union_rel_days += (b_dt - a_dt).days * active_max
            relevant_years = union_rel_days / 365.25

        relevant_years = min(total_years, relevant_years)

        # 2. Duration Score Computation
        if req_level in {"MANAGER", "LEAD", "DIRECTOR"} and req_years > 0.0:
            mgmt_years = experience_level_evaluator.calculate_management_years(
                experiences, job.evaluation_date
            )
            total_duration_ratio = (relevant_years / req_years) if req_years > 0.0 else 1.0
            mgmt_duration_ratio = (mgmt_years / req_years) if req_years > 0.0 else 1.0

            if mgmt_duration_ratio < 0.2:
                duration_score = 0.15
            elif mgmt_duration_ratio < 0.5:
                duration_score = 0.45 * mgmt_duration_ratio + 0.25 * min(1.0, total_duration_ratio)
            else:
                duration_score = 0.6 * min(1.0, mgmt_duration_ratio) + 0.4 * min(1.0, total_duration_ratio)
            duration_score = max(0.1, min(1.0, duration_score))
        else:
            EPSILON_YEARS = 0.05
            if experience_data_status == "UNKNOWN":
                duration_score = 0.38
            elif req_years == 0.0:
                if experiences:
                    duration_score = min(1.0, max(0.15, best_rel * (0.40 + 0.60 * domain_compat)))
                else:
                    duration_score = 0.0
            elif relevant_years >= (req_years - EPSILON_YEARS):
                duration_score = 1.0
            else:
                rel_ratio = relevant_years / req_years
                gen_ratio = total_years / req_years
                # Primary weight on relevant years (85%), small credit for general workplace tenure (15%)
                duration_score = 0.85 * min(1.0, rel_ratio) + 0.15 * min(1.0, gen_ratio)
                if rel_ratio < 0.20:
                    duration_score = max(0.18, duration_score * 0.65)

        if late_interaction_score is not None:
            relevance_score = (
                0.45 * best_rel
                + 0.30 * late_interaction_score
                + 0.25 * (0.30 + 0.70 * domain_compat)
            )
        else:
            relevance_score = 0.60 * best_rel + 0.40 * (0.30 + 0.70 * domain_compat)
        exp_score = (
            0.55 * duration_score + 0.45 * relevance_score
            if experiences
            else 0.0
        )

        # 3. Project Evaluation & Strict Seniority Gating
        project_metrics = self._eval_projects(cand_profile, job)
        project_score = project_metrics.get("score", 0.0)

        if experiences and cand_profile.projects:
            if relevant_years >= 2.0 or (req_years > 0 and relevant_years >= (req_years - 0.05)):
                final_score = 0.85 * exp_score + 0.15 * project_score
            else:
                final_score = 0.70 * exp_score + 0.30 * project_score
        elif experiences:
            final_score = exp_score
        elif cand_profile.projects:
            # Candidate has ZERO work experience (only student/academic projects)
            if req_level in {"SENIOR", "LEAD", "PRINCIPAL", "MANAGER", "DIRECTOR"}:
                # Hard cap for Senior/Lead roles: academic projects cannot substitute for commercial tenure
                final_score = min(0.28, project_score * 0.28)
            elif req_level in {"MID", "MIDDLE"}:
                final_score = min(0.40, project_score * 0.40)
            elif req_level in {"FRESHER", "JUNIOR", "INTERN"} or req_years <= 1.0:
                final_score = min(0.70, project_score * 0.70)
            else:
                final_score = min(0.35, project_score * 0.35)
        else:
            final_score = 0.0

        # Internship-only cap when applying to non-intern roles
        if all_intern and not is_job_intern:
            final_score = min(final_score, 0.40)

        # Freelance-only adjustment when applying to full-time enterprise roles
        if all_freelance and not is_job_intern:
            final_score *= 0.76

        # Career gap / outdated tenure decay when candidate has no current role
        if (
            latest_end_dt is not None
            and not any(getattr(e, "is_current", False) for e in experiences)
        ):
            gap_years = max(0.0, (eval_dt - latest_end_dt).days / 365.25)
            if gap_years > 2.5:
                final_score *= max(0.65, 1.0 - 0.04 * (gap_years - 2.5))

        # Cross-Domain Seniority Protection:
        # If candidate has years of experience, but domain compatibility is low (< 0.40)
        # and applying to a Senior/Lead position (e.g. 5.58 years in Marketing applying to Senior Software Engineer)
        if domain_compat < 0.40 and req_level in {"SENIOR", "LEAD", "PRINCIPAL", "MANAGER", "DIRECTOR"}:
            if total_years >= max(2.0, req_years * 0.8):
                # General professional workplace maturity floor/cap for verified multi-year cross-domain professionals
                final_score = max(0.32, min(final_score, 0.38))
            else:
                final_score = min(final_score, 0.30)
            if level_assessment is not None:
                level_assessment["fit_status"] = "NON_RELEVANT_DOMAIN"
                level_assessment["reason"] = (
                    f"Kinh nghiệm làm việc tích lũy thuộc phân khúc ngành nghề khác, không tương thích "
                    f"với yêu cầu thâm niên chuyên môn của vị trí {req_level}."
                )

        if level_assessment is not None:
            level_assessment = {
                **level_assessment,
                "duration_score": round(duration_score * 100.0, 2),
                "relevance_score": round(relevance_score * 100.0, 2),
                "relevant_years": round(relevant_years, 2),
            }

        return {
            "score": round(max(0.0, min(1.0, final_score)), 4),
            "total_years": round(total_years, 2),
            "relevant_years": round(relevant_years, 2),
            "experience_data_status": experience_data_status,
            "req_years": req_years,
            "duration_score": round(duration_score, 4),
            "title_sim": round(best_rel, 3),
            "domain_compat": round(domain_compat, 3),
            "best_title": candidate_titles[0] if candidate_titles else None,
            "project_metrics": project_metrics,
            "level_assessment": level_assessment,
            "late_interaction_score": (
                round(late_interaction_score, 4)
                if late_interaction_score is not None
                else None
            ),
        }

    def _calculate_total_years(self, experiences, eval_dt: Optional[datetime] = None) -> float:
        if not experiences:
            return 0.0
        now = self._parse_eval_date(eval_dt)
        intervals: List[Tuple[datetime, datetime]] = []
        for exp in experiences:
            try:
                start = (
                    self._to_utc(datetime.strptime(str(exp.start_date).split("T")[0], "%Y-%m-%d"))
                    if exp.start_date
                    else now
                )
            except Exception:
                start = now
            try:
                end = (
                    self._to_utc(datetime.strptime(str(exp.end_date).split("T")[0], "%Y-%m-%d"))
                    if exp.end_date and not exp.is_current
                    else now
                )
            except Exception:
                end = now
            if start > end:
                start, end = end, start
            intervals.append((start, end))
        return self._merge_interval_days(intervals) / 365.25

    DEGREE_HIERARCHY: Dict[str, int] = {
        "doctorate": 5,
        "tiến sĩ": 5,
        "tiến sỹ": 5,
        "phd": 5,
        "dr": 5,
        "master": 4,
        "thạc sĩ": 4,
        "thạc sỹ": 4,
        "cao học": 4,
        "mba": 4,
        "bachelor": 3,
        "cử nhân": 3,
        "đại học": 3,
        "kỹ sư": 3,
        "engineer": 3,
        "associate": 2,
        "cao đẳng": 2,
        "trung cấp": 2,
        "trung cấp nghề": 2,
        "sơ cấp nghề": 2,
        "chứng chỉ nghề": 2,
        "nghiệp vụ buồng phòng": 2,
        "nghiệp vụ khách sạn": 2,
        "nghiệp vụ lễ tân": 2,
        "nghề": 2,
        "vocational": 2,
        "high school": 1,
        "cấp 3": 1,
        "thpt": 1,
        "trung học phổ thông": 1,
    }

    SUBDOMAIN_TO_ACADEMIC_DISCIPLINE: Dict[str, str] = {
        # IT & Software
        "IT_FULLSTACK_DEV": "IT_COMPUTER_SCIENCE",
        "IT_FRONTEND_WEB": "IT_COMPUTER_SCIENCE",
        "IT_BACKEND_SYSTEMS": "IT_COMPUTER_SCIENCE",
        "IT_MOBILE_APP": "IT_COMPUTER_SCIENCE",
        "IT_DEVOPS_CLOUD": "IT_COMPUTER_SCIENCE",
        "IT_AI_DATA_SCIENCE": "DATA_ANALYTICS",
        "IT_EMBEDDED_FIRMWARE": "ENGINEERING_TECHNICAL",
        # Design & Creative
        "DESIGN_UI_UX": "DESIGN_CREATIVE",
        "DESIGN_3D_GAME_ART": "DESIGN_CREATIVE",
        "DESIGN_GRAPHIC_BRANDING": "DESIGN_CREATIVE",
        # Finance & Accounting
        "FIN_TAX_ACCOUNTING": "ACCOUNTING_FINANCE",
        "FIN_AUDIT_INTERNAL_CONTROL": "ACCOUNTING_FINANCE",
        "FIN_INVESTMENT_BANKING": "ACCOUNTING_FINANCE",
        "FIN_RETAIL_BANKING": "ACCOUNTING_FINANCE",
        # Marketing & Communications
        "MKT_MOBILE_GAMING_UA": "MARKETING_COMMUNICATION",
        "MKT_B2B_SAAS": "MARKETING_COMMUNICATION",
        "MKT_AGENCY_SERVICES": "MARKETING_COMMUNICATION",
        "MKT_ECOMMERCE_D2C": "MARKETING_COMMUNICATION",
        "MKT_SOCIAL_CONTENT": "MARKETING_COMMUNICATION",
        # Sales & Commercial
        "SALES_DISTRIBUTION_CHANNELS": "SALES_COMMERCE",
        "SALES_FMCG_CONSUMER": "SALES_COMMERCE",
        "SALES_B2B_ENTERPRISE": "SALES_COMMERCE",
        "SALES_PHARMA_HEALTHCARE": "HEALTHCARE_MEDICINE",
        # Human Resources
        "HR_RECRUITMENT_TALENT": "HUMAN_RESOURCES",
        "HR_COMPENSATION_BENEFITS": "HUMAN_RESOURCES",
        "HR_GENERAL_OPERATIONS": "HUMAN_RESOURCES",
        # Legal & Compliance
        "LAW_CORPORATE_LEGAL": "LAW_LEGAL",
        "LAW_INTELLECTUAL_PROPERTY": "LAW_LEGAL",
        "LAW_REGULATORY_COMPLIANCE": "LAW_LEGAL",
        # Manufacturing & Engineering
        "MFG_AUTOMATION_PLC": "ENGINEERING_TECHNICAL",
        "MFG_QUALITY_CONTROL": "ENGINEERING_TECHNICAL",
        "MFG_PLANT_OPERATIONS": "ENGINEERING_TECHNICAL",
        # Hospitality & Tourism
        "HOSP_HOTEL_RESORT": "HOSPITALITY_TOURISM",
        "HOSP_FB_RESTAURANT": "HOSPITALITY_TOURISM",
        # Real Estate & Construction
        "REAL_ESTATE_BROKERAGE": "SALES_COMMERCE",
        "REAL_PROPERTY_BROKERAGE": "SALES_COMMERCE",
        "REAL_CIVIL_CONSTRUCTION": "ENGINEERING_TECHNICAL",
        # Agriculture & Veterinary
        "AGRI_CROP_FARMING": "AGRICULTURE_VET",
        "AGRI_LIVESTOCK_VET": "AGRICULTURE_VET",
        # Customer Service & Helpdesk
        "CS_CUSTOMER_CARE": "SALES_COMMERCE",
        "CS_TECH_HELPDESK": "IT_COMPUTER_SCIENCE",
        # Education & Teaching
        "EDU_ACADEMIC_ESL": "HUMANITIES_SOCIAL",
        "EDU_EARLY_CHILDHOOD_K12": "HUMANITIES_SOCIAL",
        "EDU_CORPORATE_TRAINING": "HUMAN_RESOURCES",
        # Healthcare & Medicine
        "MED_CLINICAL_DOCTOR": "HEALTHCARE_MEDICINE",
        "MED_PHARMACEUTICAL": "HEALTHCARE_MEDICINE",
        "MED_NURSING_CARE": "HEALTHCARE_MEDICINE",
        # Logistics & Supply Chain
        "LOG_WAREHOUSE_WMS": "LOGISTICS_SUPPLY_CHAIN",
        "LOG_CUSTOMS_FORWARDING": "LOGISTICS_SUPPLY_CHAIN",
        "LOG_FLEET_TRANSPORT": "LOGISTICS_SUPPLY_CHAIN",
    }

    ACADEMIC_DISCIPLINES: Dict[str, Dict[str, Any]] = {
        "MARKETING_COMMUNICATION": {
            "name": "Marketing & Truyền thông & Quản trị Kinh doanh",
            "keywords": [
                "marketing",
                "truyền thông",
                "quản trị kinh doanh",
                "thương mại điện tử",
                "kinh doanh quốc tế",
                "pr",
                "quan hệ công chúng",
                "digital marketing",
                "quảng cáo",
                "kinh tế",
                "báo chí",
                "truyền thông đa phương tiện",
                "thương mại",
                "quản trị thương mại",
                "marketing management",
                "quản trị marketing",
                "truyền thông marketing",
                "e-commerce",
                "business administration",
                "advertising",
                "mass communication",
                "media studies",
                "brand",
                "marketing specialist",
                "seo",
                "content creator",
                "copywriter",
            ],
        },
        "SALES_COMMERCE": {
            "name": "Kinh doanh & Bán hàng & Thương mại",
            "keywords": [
                "quản trị kinh doanh",
                "kinh doanh",
                "bán hàng",
                "thương mại",
                "thương mại quốc tế",
                "kinh tế quốc tế",
                "international economics",
                "phát triển thị trường",
                "kinh tế phát triển",
                "kinh tế học",
                "kinh tế",
                "economics",
                "business",
                "sales",
                "commerce",
                "business development",
                "international trade",
                "commercial",
                "sales executive",
                "account executive",
                "bán lẻ",
                "retail",
            ],
        },
        "ACCOUNTING_FINANCE": {
            "name": "Tài chính & Kế toán & Kiểm toán",
            "keywords": [
                "kế toán",
                "kiểm toán",
                "tài chính",
                "ngân hàng",
                "thuế",
                "tài chính doanh nghiệp",
                "kế toán doanh nghiệp",
                "đầu tư tài chính",
                "kế toán tài chính",
                "kiểm toán viên",
                "chuyên ngành kế toán",
                "accounting",
                "finance",
                "audit",
                "banking",
                "taxation",
                "corporate finance",
                "accountancy",
                "kế toán tổng hợp",
                "financial analyst",
            ],
        },
        "IT_COMPUTER_SCIENCE": {
            "name": "Công nghệ thông tin & Khoa học máy tính",
            "keywords": [
                "công nghệ thông tin",
                "khoa học máy tính",
                "kỹ thuật phần mềm",
                "hệ thống thông tin",
                "an toàn thông tin",
                "khoa học dữ liệu",
                "cntt",
                "mạng máy tính",
                "trí tuệ nhân tạo",
                "tin học",
                "informatics",
                "computer science",
                "software engineering",
                "information technology",
                "information systems",
                "cybersecurity",
                "artificial intelligence",
                "computer engineering",
                "fullstack",
                "frontend",
                "backend",
                "software developer",
                "devops",
                "lập trình viên",
                "lập trình",
                "web developer",
                "mobile developer",
                "reactjs",
                "nodejs",
                "python developer",
                "java developer",
                ".net developer",
                "c# developer",
                "software",
            ],
        },
        "DATA_ANALYTICS": {
            "name": "Khoa học Dữ liệu & Phân tích & Toán tin",
            "keywords": [
                "khoa học dữ liệu",
                "phân tích dữ liệu",
                "toán tin",
                "toán ứng dụng",
                "toán học",
                "thống kê",
                "kinh tế lượng",
                "kinh tế",
                "economics",
                "quantitative economics",
                "mathematics",
                "math",
                "hệ thống thông tin quản lý",
                "data science",
                "data analytics",
                "statistics",
                "applied mathematics",
                "econometrics",
                "business analytics",
                "mis",
                "informatics",
            ],
        },
        "ENGINEERING_TECHNICAL": {
            "name": "Kỹ thuật & Công nghệ kỹ thuật",
            "keywords": [
                "kỹ thuật",
                "cơ khí",
                "điện",
                "điện tử",
                "viễn thông",
                "tự động hóa",
                "điều khiển và tự động hóa",
                "control and automation",
                "chế tạo máy",
                "cơ điện tử",
                "luyện kim",
                "khoa học vật liệu",
                "vật liệu",
                "metallurgy",
                "metallurgical material science",
                "material science",
                "materials engineering",
                "nuclear engineering",
                "mechanical",
                "mechanical engineering",
                "electrical",
                "electrical engineering",
                "electrical power engineering",
                "electronics",
                "telecommunications",
                "automation",
                "mechatronics",
                "industrial engineering",
            ],
        },
        "CIVIL_CONSTRUCTION": {
            "name": "Kỹ thuật Xây dựng & Cầu đường & Kiến trúc & Địa chất",
            "keywords": [
                "xây dựng",
                "cầu đường",
                "kiến trúc",
                "civil engineering",
                "civil bridge",
                "road engineering",
                "structural engineering",
                "architecture",
                "địa chất dầu khí",
                "petroleum geology",
            ],
        },
        "DESIGN_CREATIVE": {
            "name": "Thiết kế & Đồ họa & Mỹ thuật",
            "keywords": [
                "thiết kế",
                "đồ họa",
                "mỹ thuật",
                "tạo dáng công nghiệp",
                "đa phương tiện",
                "multimedia",
                "multimedia arts",
                "digital art",
                "media arts",
                "thiết kế đồ họa",
                "thiết kế nội thất",
                "thiết kế thời trang",
                "mỹ thuật ứng dụng",
                "truyền thông thị giác",
                "design",
                "graphic design",
                "industrial design",
                "multimedia design",
                "ui/ux",
                "animation",
                "visual communication",
            ],
        },
        "LOGISTICS_SUPPLY_CHAIN": {
            "name": "Logistics & Quản lý Chuỗi cung ứng",
            "keywords": [
                "logistics",
                "chuỗi cung ứng",
                "quản lý chuỗi cung ứng",
                "kinh doanh quốc tế",
                "ngoại thương",
                "xuất nhập khẩu",
                "vận tải",
                "kinh tế vận tải",
                "hàng hải",
                "supply chain",
                "international trade",
                "international business",
                "freight",
                "maritime",
                "transportation",
            ],
        },
        "HUMAN_RESOURCES": {
            "name": "Quản trị Nhân sự & Nhân lực",
            "keywords": [
                "quản trị nhân sự",
                "nhân sự",
                "quản lý nguồn nhân lực",
                "tâm lý học",
                "tâm lý",
                "psychology",
                "industrial psychology",
                "lao động xã hội",
                "kinh tế lao động",
                "human resources",
                "hr",
                "human resource management",
                "personnel management",
                "organizational psychology",
            ],
        },
        "HOSPITALITY_TOURISM": {
            "name": "Quản trị Khách sạn & Du lịch",
            "keywords": [
                "quản trị khách sạn",
                "quản trị du lịch",
                "khách sạn",
                "du lịch",
                "nhà hàng",
                "lữ hành",
                "dịch vụ du lịch",
                "khách sạn du lịch",
                "quản trị dịch vụ du lịch",
                "lễ tân",
                "buồng phòng",
                "front office",
                "guest relations",
                "housekeeping",
                "hotel management",
                "tourism",
                "hospitality",
                "hospitality management",
                "restaurant management",
                "hotel administration",
            ],
        },
        "HEALTHCARE_MEDICINE": {
            "name": "Y tế & Dược & Sức khỏe",
            "keywords": [
                "y khoa",
                "y đa khoa",
                "dược",
                "dược học",
                "điều dưỡng",
                "y tế công cộng",
                "nha khoa",
                "răng hàm mặt",
                "y sinh",
                "medicine",
                "pharmacy",
                "nursing",
                "public health",
                "dentistry",
                "biomedical",
            ],
        },
        "LAW_LEGAL": {
            "name": "Luật & Pháp lý",
            "keywords": [
                "luật",
                "luật kinh tế",
                "luật quốc tế",
                "luật dân sự",
                "pháp lý",
                "tội phạm học",
                "hình sự",
                "criminology",
                "criminal law",
                "law",
                "legal",
                "economic law",
                "international law",
                "jurisprudence",
            ],
        },
        "HUMANITIES_SOCIAL": {
            "name": "Khoa học Xã hội & Nhân văn & Ngôn ngữ",
            "keywords": [
                "ngôn ngữ anh",
                "ngôn ngữ trung",
                "ngôn ngữ nhật",
                "ngôn ngữ hàn",
                "phiên dịch",
                "english linguistics",
                "translation",
                "sư phạm",
                "triết học",
                "triết học mác-lênin",
                "triết học mác - lênin",
                "marxist-leninist philosophy",
                "khảo cổ",
                "khảo cổ học",
                "archaeology",
                "ancient civilizations",
                "văn minh cổ đại",
                "lịch sử",
                "văn học",
                "văn học việt nam",
                "classical vietnamese literature",
                "văn học cổ điển",
                "xã hội học",
                "ngôn ngữ học",
                "giáo dục học",
                "tôn giáo học",
                "theology",
                "cultural studies",
                "nghiên cứu văn hóa",
                "pedagogy",
                "philosophy",
                "history",
                "literature",
                "linguistics",
                "sociology",
                "foreign languages",
                "dialectical philosophy",
            ],
        },
        "NATURAL_SCIENCES": {
            "name": "Khoa học Tự nhiên & Vật lý & Hóa học & Thiên văn",
            "keywords": [
                "khoa học tự nhiên",
                "vật lý",
                "hóa học",
                "hóa hữu cơ",
                "organic chemistry",
                "sinh học",
                "thiên văn",
                "địa chất",
                "vật lý lý thuyết",
                "radiation physics",
                "physics",
                "chemistry",
                "astronomy",
                "astrophysics",
                "theoretical astrophysics",
                "geology",
                "natural sciences",
            ],
        },
        "AGRICULTURE_VET": {
            "name": "Nông nghiệp & Lâm nghiệp & Thú y & Cây trồng",
            "keywords": [
                "nông nghiệp",
                "lâm nghiệp",
                "thú y",
                "trồng trọt",
                "chăn nuôi",
                "bảo vệ thực vật",
                "thủy sản",
                "nông học",
                "khoa học cây trồng",
                "agronomy",
                "veterinary",
                "veterinary medicine",
                "agriculture",
                "forestry",
                "crop science",
                "horticulture",
            ],
        },
        "ART_MUSIC": {
            "name": "Nghệ thuật & Âm nhạc & Mỹ thuật biểu diễn & Điện ảnh",
            "keywords": [
                "âm nhạc",
                "thanh nhạc",
                "hội họa",
                "oil painting",
                "sân khấu",
                "điện ảnh",
                "múa",
                "diễn xuất",
                "đạo diễn",
                "film directing",
                "music",
                "vocal",
                "vocal performance",
                "painting",
                "performing arts",
                "theatre",
                "fine arts",
                "visual arts",
            ],
        },
    }

    DISCIPLINE_COMPATIBILITY: Dict[str, Set[str]] = {
        "IT_COMPUTER_SCIENCE": {"IT_COMPUTER_SCIENCE", "DATA_ANALYTICS", "ENGINEERING_TECHNICAL"},
        "DATA_ANALYTICS": {"DATA_ANALYTICS", "IT_COMPUTER_SCIENCE", "SALES_COMMERCE", "ACCOUNTING_FINANCE"},
        "MARKETING_COMMUNICATION": {"MARKETING_COMMUNICATION", "SALES_COMMERCE"},
        "SALES_COMMERCE": {"SALES_COMMERCE", "MARKETING_COMMUNICATION", "LOGISTICS_SUPPLY_CHAIN", "ACCOUNTING_FINANCE"},
        "ACCOUNTING_FINANCE": {"ACCOUNTING_FINANCE", "SALES_COMMERCE"},
        "HUMAN_RESOURCES": {"HUMAN_RESOURCES", "SALES_COMMERCE", "MARKETING_COMMUNICATION", "LAW_LEGAL"},
        "LOGISTICS_SUPPLY_CHAIN": {"LOGISTICS_SUPPLY_CHAIN", "SALES_COMMERCE", "ENGINEERING_TECHNICAL", "ACCOUNTING_FINANCE"},
        "DESIGN_CREATIVE": {"DESIGN_CREATIVE", "MARKETING_COMMUNICATION", "IT_COMPUTER_SCIENCE", "ART_MUSIC"},
        "ENGINEERING_TECHNICAL": {"ENGINEERING_TECHNICAL", "IT_COMPUTER_SCIENCE"},
        "CIVIL_CONSTRUCTION": {"CIVIL_CONSTRUCTION", "ENGINEERING_TECHNICAL"},
        "HOSPITALITY_TOURISM": {"HOSPITALITY_TOURISM", "MARKETING_COMMUNICATION", "SALES_COMMERCE"},
        "HEALTHCARE_MEDICINE": {"HEALTHCARE_MEDICINE"},
        "LAW_LEGAL": {"LAW_LEGAL"},
        "HUMANITIES_SOCIAL": {"HUMANITIES_SOCIAL"},
        "NATURAL_SCIENCES": {"NATURAL_SCIENCES"},
        "AGRICULTURE_VET": {"AGRICULTURE_VET"},
        "ART_MUSIC": {"ART_MUSIC", "DESIGN_CREATIVE"},
    }

    _BOUNDARY_KW_CACHE: Dict[str, re.Pattern] = {}

    @classmethod
    def _boundary_kw_in(cls, kw: str, text_low: str) -> bool:
        if not kw or not text_low:
            return False
        kw_low = kw.lower()
        if kw_low not in text_low:
            return False
        pat = cls._BOUNDARY_KW_CACHE.get(kw_low)
        if pat is None:
            pat = re.compile(rf"(?<![a-zA-Z0-9À-ỹ]){re.escape(kw_low)}(?![a-zA-Z0-9À-ỹ])")
            cls._BOUNDARY_KW_CACHE[kw_low] = pat
        return bool(pat.search(text_low))

    def _parse_degree_level(self, text: str) -> int:
        if not text:
            return 0
        t = text.lower()
        for kw, lvl in self.DEGREE_HIERARCHY.items():
            if self._boundary_kw_in(kw, t):
                return lvl
        return 0

    def _extract_job_field(self, job: JobPayload) -> str:
        reqs = f"{job.requirements or ''}"
        m_sec = re.search(
            r"(?:^|[\n\r\-•])\s*(?:education|học\s*vấn|bằng\s*cấp|trình\s*độ|degree\s+required|degree)\s*:\s*([^\n\r]+(?:\n[^\n\r]+)?)",
            reqs,
            re.IGNORECASE,
        )
        edu_text = m_sec.group(1) if m_sec else f"{job.requirements or ''} {job.description or ''}"
        match = re.search(
            r"(?:chuyên\s*ngành|ngành|major\s*(?:in|of)?|degree\s+in|bachelor(?:'s)?\s+(?:degree\s+)?in|master(?:'s)?\s+(?:degree\s+)?in|tốt\s*nghiệp\s*(?:đại\s*học|cao\s*đẳng|thạc\s*sĩ)?\s*(?:ngành|chuyên\s*ngành)?\s*|cử\s*nhân|kỹ\s*sư|thạc\s*sĩ)\s*([A-Za-zÀ-ỹ\s,&/]{3,100})",
            edu_text,
            re.IGNORECASE,
        )
        if match:
            field = match.group(1).strip().rstrip(".,;")
            field = re.split(
                r"\b(hoặc|và|trở lên|liên quan|or\s+related|or\s+equivalent)\b", field, flags=re.IGNORECASE
            )[0].strip().rstrip(",")
            field = re.sub(
                r"^(?:đại\s*học|cao\s*đẳng|thạc\s*sĩ|cử\s*nhân|kỹ\s*sư|chuyên\s*ngành|ngành)\s*",
                "",
                field,
                flags=re.IGNORECASE,
            ).strip()
            if len(field) >= 3:
                return field
        return (job.title or "").strip()

    def _detect_job_disciplines(
        self, job: JobPayload, job_subdomain: Optional[str] = None
    ) -> Tuple[str, List[str]]:
        """
        Extract the primary job field string and identify all matched academic disciplines.
        Prioritizes detected job_subdomain, Education requirements section, and job title.
        """
        reqs = f"{job.requirements or ''}"
        m_sec = re.search(
            r"(?:^|[\n\r\-•])\s*(?:education|học\s*vấn|bằng\s*cấp|trình\s*độ|degree\s+required|degree)\s*:\s*([^\n\r]+(?:\n[^\n\r]+)?)",
            reqs,
            re.IGNORECASE,
        )
        edu_text = m_sec.group(1).lower() if m_sec else ""
        target_text = f"{job.title or ''} {edu_text}".lower()

        matched_disciplines = []

        # 1. Primary discipline from detected job_subdomain
        if job_subdomain and job_subdomain in self.SUBDOMAIN_TO_ACADEMIC_DISCIPLINE:
            matched_disciplines.append(self.SUBDOMAIN_TO_ACADEMIC_DISCIPLINE[job_subdomain])

        # 2. Check title and education section
        for disc_key, disc_info in self.ACADEMIC_DISCIPLINES.items():
            if any(
                self._boundary_kw_in(kw, target_text)
                for kw in disc_info["keywords"]
            ):
                if disc_key not in matched_disciplines:
                    matched_disciplines.append(disc_key)

        # 3. Fallback to full requirements if still empty
        if not matched_disciplines:
            reqs_low = reqs.lower()
            for disc_key, disc_info in self.ACADEMIC_DISCIPLINES.items():
                if any(
                    self._boundary_kw_in(kw, reqs_low)
                    for kw in disc_info["keywords"]
                ):
                    if disc_key not in matched_disciplines:
                        matched_disciplines.append(disc_key)

        job_field = self._extract_job_field(job)
        return job_field, matched_disciplines

    def _detect_major_disciplines(self, major_name: str) -> Set[str]:
        if not major_name:
            return set()
        m_lower = major_name.lower().strip()
        found: Set[str] = set()
        for disc_key, disc_info in self.ACADEMIC_DISCIPLINES.items():
            if any(
                self._boundary_kw_in(kw, m_lower)
                for kw in disc_info["keywords"]
            ):
                found.add(disc_key)
        return found

    def _detect_major_discipline(self, major_name: str) -> Optional[str]:
        found = self._detect_major_disciplines(major_name)
        return next(iter(found), None)

    def _extract_job_degree_req(self, job: JobPayload) -> int:
        reqs = f"{job.requirements or ''}"
        desc = f"{job.description or ''}"
        full_text = f"{reqs} {desc}"

        # 1. Isolate the education section from requirements or full text
        edu_section = ""
        m_sec = re.search(
            r"(?:^|[\n\r\-•])\s*(?:education|học\s*vấn|bằng\s*cấp|trình\s*độ|degree\s+required|degree)\s*:\s*([^\n\r]+(?:\n[^\n\r]+)?)",
            reqs,
            re.IGNORECASE,
        )
        if m_sec:
            edu_section = m_sec.group(1).lower()
        else:
            edu_section = reqs.lower()

        text_to_check = edu_section if edu_section else full_text.lower()

        # Level 5: Doctorate / PhD
        if re.search(r"\b(?:doctorate|tiến\s*sĩ|tiến\s*sỹ|ph\.?d)\b", text_to_check):
            return 5

        # Check if text specifies "Bachelor's degree or above" / "Đại học trở lên"
        # If so, minimum required degree is Level 3 (Bachelor), NOT Level 4!
        if re.search(r"\b(?:bachelor(?:'s)?(?:\s+degree)?|cử\s*nhân|đại\s*học|kỹ\s*sư)\s+(?:trở\s+lên|or\s+above)\b", text_to_check):
            return 3

        # Level 4: Master's Degree (academic noun, ignore lone verb 'master' or 'scrum master')
        if (
            re.search(r"\b(?:thạc\s*sĩ|thạc\s*sỹ|cao\s*học|mba|msc)\b", text_to_check)
            or re.search(r"\bmaster(?:'s)?\s+(?:degree|bằng|in\b)\b", text_to_check)
            or re.search(r"\b(?:degree|bằng|qualification)[\s:]+\bmaster\b", text_to_check)
        ):
            return 4

        # Level 3: Bachelor's Degree / Đại học / Cử nhân / Kỹ sư / University degree
        if re.search(
            r"\b(?:bachelor(?:'s)?(?:\s+degree)?|cử\s*nhân|đại\s*học|kỹ\s*sư|engineer|university\s+degree)\b",
            text_to_check,
        ):
            return 3

        # Level 2: Associate / Cao đẳng / Trung cấp / Nghề
        if re.search(
            r"(?<![a-zA-Z0-9À-ỹ])(?:associate(?:'s)?(?:\s+degree)?|cao\s*đẳng|trung\s*cấp(?:\s*nghề)?|sơ\s*cấp(?:\s*nghề)?|chứng\s*chỉ\s*nghề|nghiệp\s*vụ\s*(?:buồng\s*phòng|khách\s*sạn|lễ\s*tân)|vocational)(?![a-zA-Z0-9À-ỹ])",
            text_to_check,
        ):
            return 2

        # Level 1: High School / Cấp 3 / THPT
        if re.search(r"\b(?:thpt|cấp\s*3|trung\s*học\s*phổ\s*thông|high\s*school)\b", text_to_check):
            return 1

        return 0

    def _extract_gpa_and_honors(self, edu) -> Dict[str, Any]:
        """
        Trích xuất điểm trung bình tích lũy (GPA) và danh hiệu học tập (Honors).
        Hỗ trợ cả thang điểm 4.0, thang điểm 10.0, và các cụm từ vinh danh tiếng Việt / tiếng Anh.
        """
        gpa_val = getattr(edu, "gpa", None)
        gpa_scale = getattr(edu, "gpa_scale", None) or 4.0
        honors = getattr(edu, "academic_honors", None)

        text_sources = " ".join(
            [
                str(getattr(edu, "description", "") or ""),
                str(getattr(edu, "degree", "") or ""),
                str(getattr(edu, "source_text", "") or ""),
            ]
        ).strip().lower()

        # Extract GPA from text if not provided structured
        if gpa_val is None and text_sources:
            m_gpa = re.search(
                r"(?:gpa|cpa|điểm\s*trung\s*bình|dtb)[\s:]*([0-9]+(?:[.,][0-9]+)?)\s*(?:/\s*([0-9]+(?:\.[0-9]+)?))?",
                text_sources,
                re.IGNORECASE,
            )
            if not m_gpa:
                m_gpa = re.search(
                    r"\b([0-9]\.[0-9]{1,2})\s*/\s*([0-9](?:\.[0-9])?)\b",
                    text_sources,
                )

            if m_gpa:
                try:
                    num_str = m_gpa.group(1).replace(",", ".")
                    gpa_val = float(num_str)
                    if m_gpa.group(2):
                        gpa_scale = float(m_gpa.group(2))
                    else:
                        gpa_scale = 10.0 if gpa_val > 4.0 else 4.0
                except (ValueError, TypeError):
                    gpa_val = None

        # Extract honors from text
        is_honors = False
        honors_title = honors or ""
        if not honors_title and text_sources:
            if any(
                k in text_sources
                for k in [
                    "xuất sắc",
                    "thủ khoa",
                    "summa cum laude",
                    "valedictorian",
                    "high distinction",
                ]
            ):
                honors_title = "Xuất sắc"
                is_honors = True
            elif any(
                k in text_sources
                for k in [
                    "loại giỏi",
                    "tốt nghiệp giỏi",
                    "bằng giỏi",
                    "magna cum laude",
                    "distinction",
                    "dean's list",
                    "first class honours",
                ]
            ):
                honors_title = "Giỏi"
                is_honors = True
            elif any(
                k in text_sources
                for k in [
                    "loại khá",
                    "bằng khá",
                    "cum laude",
                    "second class honours",
                ]
            ):
                honors_title = "Khá"

        has_gpa = gpa_val is not None and gpa_val > 0.0
        gpa_score = 0.75
        gpa_display = None

        if has_gpa:
            gpa_display = f"{gpa_val:.2f}/{gpa_scale:.1f}"
            if gpa_scale <= 4.5:
                # 4.0 scale
                if gpa_val >= 3.6:
                    gpa_score = 1.00
                    if not honors_title:
                        honors_title = "Xuất sắc"
                    is_honors = True
                elif gpa_val >= 3.2:
                    gpa_score = 0.90 + 0.10 * ((gpa_val - 3.2) / 0.4)
                    if not honors_title:
                        honors_title = "Giỏi"
                    is_honors = True
                elif gpa_val >= 2.5:
                    gpa_score = 0.78 + 0.12 * ((gpa_val - 2.5) / 0.7)
                elif gpa_val >= 2.0:
                    gpa_score = 0.65
                else:
                    gpa_score = 0.50
            else:
                # 10.0 scale
                if gpa_val >= 9.0:
                    gpa_score = 1.00
                    if not honors_title:
                        honors_title = "Xuất sắc"
                    is_honors = True
                elif gpa_val >= 8.0:
                    gpa_score = 0.90 + 0.10 * ((gpa_val - 8.0) / 1.0)
                    if not honors_title:
                        honors_title = "Giỏi"
                    is_honors = True
                elif gpa_val >= 7.0:
                    gpa_score = 0.78 + 0.12 * ((gpa_val - 7.0) / 1.0)
                elif gpa_val >= 5.0:
                    gpa_score = 0.65
                else:
                    gpa_score = 0.50
        elif honors_title:
            if "xuất sắc" in honors_title.lower() or "thủ khoa" in honors_title.lower():
                gpa_score = 1.00
                is_honors = True
                has_gpa = True
            elif "giỏi" in honors_title.lower():
                gpa_score = 0.92
                is_honors = True
                has_gpa = True
            elif "khá" in honors_title.lower():
                gpa_score = 0.80
                has_gpa = True

        return {
            "has_gpa": has_gpa,
            "gpa_val": gpa_val,
            "gpa_scale": gpa_scale,
            "gpa_display": gpa_display,
            "gpa_score": round(min(1.0, max(0.0, gpa_score)), 3),
            "honors_title": honors_title,
            "is_honors": is_honors,
        }

    def _match_education(
        self,
        cand_profile: CandidateProfilePayload,
        job: JobPayload,
        job_subdomain: Optional[str] = None,
    ) -> Dict[str, Any]:
        educations = cand_profile.educations
        req_degree_level = self._extract_job_degree_req(job)
        job_has_edu_req = req_degree_level > 0 or any(
            k in f"{job.requirements or ''} {job.description or ''}".lower()
            for k in [
                "tốt nghiệp",
                "chuyên ngành",
                "bằng cấp",
                "đại học",
                "cao đẳng",
                "bachelor",
                "master",
                "degree",
                "education",
            ]
        )

        if not educations:
            if job_has_edu_req:
                # Decision C: Missing CV education data when JD requires education -> UNKNOWN (conservative prior 0.40)
                return {
                    "score": 0.40,
                    "has_degree": False,
                    "degree_level": 0,
                    "req_degree_level": req_degree_level,
                    "degree_passed": None,
                    "major_passed": None,
                    "education_status": "UNKNOWN",
                    "missing_data": True,
                    "best_major": None,
                    "best_sim": 0.0,
                    "failures": [],
                }
            return {
                "score": 1.0,
                "has_degree": False,
                "degree_level": 0,
                "req_degree_level": 0,
                "degree_passed": True,
                "major_passed": True,
                "education_status": "NOT_APPLICABLE",
                "best_major": None,
                "best_sim": 0.0,
                "failures": [],
            }

        # 1. Degree Level Assessment
        cand_degree_levels = [
            self._parse_degree_level(f"{e.degree or ''} {e.description or ''}")
            for e in educations
        ]
        best_cand_degree = max(cand_degree_levels + [0])

        if req_degree_level > 0:
            if best_cand_degree >= req_degree_level:
                degree_score = 1.0
                degree_passed = True
            else:
                degree_score = max(0.0, best_cand_degree / float(req_degree_level))
                degree_passed = False
        else:
            degree_score = 1.0
            degree_passed = True

        # 2. Major Relevance Assessment (4 Tiers: EXACT, ADJACENT, OPEN, INCOMPATIBLE)
        job_field, matched_job_disciplines = self._detect_job_disciplines(
            job, job_subdomain
        )
        primary_job_disc = matched_job_disciplines[0] if matched_job_disciplines else None
        compat_job_discs: Set[str] = set()
        if primary_job_disc:
            compat_job_discs = set(self.DISCIPLINE_COMPATIBILITY.get(primary_job_disc, {primary_job_disc}))
            compat_job_discs.add(primary_job_disc)

        best_sim = 0.0
        best_major = None
        best_major_tier = "INCOMPATIBLE"
        best_edu_obj = educations[0] if educations else None

        for edu in educations:
            m = edu.major
            if not m:
                continue
            m_lower = m.lower().strip()
            jf_lower = job_field.lower().strip()
            m_discs = self._detect_major_disciplines(m)

            # Direct string match
            if len(jf_lower) >= 4 and (m_lower in jf_lower or jf_lower in m_lower):
                sim = 1.00
                tier = "EXACT"
            # Academic discipline match across all matched job disciplines
            elif matched_job_disciplines and m_discs:
                if any(jd in m_discs for jd in matched_job_disciplines):
                    sim = 1.00
                    tier = "EXACT"
                elif any(md in compat_job_discs for md in m_discs):
                    sim = 0.85
                    tier = "ADJACENT"
                else:
                    sim = 0.20
                    tier = "INCOMPATIBLE"
            elif matched_job_disciplines and not m_discs:
                raw_sim = max(
                    self._raw_semantic_sim(
                        self.ACADEMIC_DISCIPLINES.get(jd, {}).get("name", job_field), m
                    )
                    for jd in matched_job_disciplines
                )
                if raw_sim >= 0.78:
                    sim = 0.80
                    tier = "ADJACENT"
                else:
                    sim = 0.20
                    tier = "INCOMPATIBLE"
            else:
                raw_sim = self._raw_semantic_sim(job_field, m)
                sim = raw_sim if raw_sim >= 0.60 else 0.25
                tier = "ADJACENT" if sim >= 0.70 else "INCOMPATIBLE"

            if sim > best_sim:
                best_sim = sim
                best_major = m
                best_major_tier = tier
                best_edu_obj = edu

        # 3. GPA & Academic Honors Evaluation
        gpa_info = (
            self._extract_gpa_and_honors(best_edu_obj)
            if best_edu_obj
            else {"has_gpa": False, "gpa_score": 0.75}
        )

        # 4. Multi-Pillar Education Score Synthesis
        missing_edu_major = bool(job_has_edu_req and not best_major)
        if best_major:
            if best_major_tier == "INCOMPATIBLE":
                # Wrong-major penalty applied uniformly regardless of Master's/PhD vs Bachelor's
                edu_score = min(0.28, 0.25 * degree_score)
            elif gpa_info["has_gpa"]:
                # Degree (35%) + Major Relevance (45%) + GPA / Academic Achievement (20%)
                edu_score = (
                    0.35 * degree_score
                    + 0.45 * best_sim
                    + 0.20 * gpa_info["gpa_score"]
                )
                if gpa_info.get("is_honors"):
                    edu_score += 0.03
            else:
                # Neutral without GPA: Degree (40%) + Major Relevance (60%)
                edu_score = 0.40 * degree_score + 0.60 * best_sim
        else:
            # Missing major info when JD asks for education -> conservative UNKNOWN prior
            edu_score = min(0.42, 0.42 * degree_score) if job_has_edu_req else (0.50 * degree_score)

        if not degree_passed and req_degree_level > 0:
            edu_score = min(edu_score, 0.65)

        # Missing major cannot pass an explicit education requirement
        major_passed = (
            False
            if missing_edu_major
            else (best_sim >= 0.55 if (job_has_edu_req and best_major) else True)
        )

        failures = []
        if req_degree_level > 0 and not degree_passed:
            failures.append(
                {
                    "type": "EDUCATION",
                    "requirement": f"Trình độ học vấn tối thiểu: bậc {req_degree_level}",
                    "candidateValue": f"Bậc {best_cand_degree}",
                    "status": "FAIL",
                    "reason": f"Bằng cấp của ứng viên (bậc {best_cand_degree}) chưa đạt mức tối thiểu của công việc (bậc {req_degree_level}).",
                }
            )

        if job_has_edu_req and best_major and not major_passed:
            failures.append(
                {
                    "type": "EDUCATION",
                    "requirement": f"Chuyên ngành đào tạo phù hợp: {job_field}",
                    "candidateValue": best_major or "Chưa rõ",
                    "status": "FAIL",
                    "reason": f"Chuyên ngành đào tạo ({best_major}) không thuộc khối chuyên môn phù hợp với vị trí {job.title} ({job_field}).",
                }
            )

        education_status = (
            "FAIL"
            if failures
            else (
                "UNKNOWN"
                if missing_edu_major
                else ("PASS" if job_has_edu_req else "NOT_APPLICABLE")
            )
        )

        return {
            "score": round(max(0.0, min(1.0, edu_score)), 2),
            "has_degree": best_cand_degree > 0,
            "degree_level": best_cand_degree,
            "req_degree_level": req_degree_level,
            "degree_passed": degree_passed,
            "major_passed": major_passed,
            "education_status": education_status,
            "missing_data": missing_edu_major,
            "best_major": best_major,
            "best_major_tier": best_major_tier,
            "best_sim": round(best_sim, 3),
            "gpa_info": gpa_info,
            "failures": failures,
        }

    def _eval_projects(
        self, cand_profile: CandidateProfilePayload, job: JobPayload
    ) -> Dict[str, Any]:
        projects = cand_profile.projects
        if not projects:
            return {"score": 0.0, "project_count": 0}

        job_req_skills = [req.skill_name for req in job.required_skills]
        all_text = ""
        project_descs = []
        best_role_sim = 0.0
        j_title_lower = job.title.lower()

        for proj in projects:
            desc = f"{proj.project_name} ({proj.project_role}): {proj.description}"
            project_descs.append(desc)
            all_text += f" {desc} {' '.join(proj.technologies)} "

            r_lower = (proj.project_role or "").lower()
            if r_lower:
                if r_lower in j_title_lower or j_title_lower in r_lower:
                    best_role_sim = 1.0
                else:
                    best_role_sim = max(
                        best_role_sim,
                        semantic_matcher.compute_similarity(
                            job.title, proj.project_role
                        ),
                    )
            else:
                best_role_sim = max(
                    best_role_sim, semantic_matcher.compute_similarity(job.title, desc)
                )

        all_text = all_text.lower()
        matched_skills = 0
        if job_req_skills:
            for s in job_req_skills:
                if normalize_skill_name(s).lower() in all_text or s.lower() in all_text:
                    matched_skills += 1
            skill_app = matched_skills / float(len(job_req_skills))
        else:
            skill_app = 1.0

        job_full_text = (
            f"{job.title}. {job.description or ''}. {job.requirements or ''}"
        )
        semantic_sim = semantic_matcher.compute_best_similarity(
            job_full_text, project_descs
        )

        raw = 0.4 * skill_app + 0.4 * semantic_sim + 0.2 * best_role_sim
        if len(projects) > 1 and raw > 0.5:
            raw = min(1.0, raw * 1.1)

        return {
            "score": raw,
            "project_count": len(projects),
            "skill_app_ratio": skill_app,
            "semantic_sim": semantic_sim,
            "role_sim": best_role_sim,
        }

    CERTIFICATE_DOMAINS: Dict[str, List[str]] = {
        "FINANCE_ACCOUNTING": [
            "cpa",
            "acca",
            "cfa",
            "kế toán",
            "ke toan",
            "kiểm toán",
            "kiem toan",
            "thuế",
            "thue",
            "cma",
            "cia",
            "chief accountant",
            "kế toán trưởng",
            "audit",
        ],
        "PROJECT_MANAGEMENT": [
            "pmp",
            "prince2",
            "scrum",
            "agile",
            "csm",
            "pmi",
            "itil",
            "product owner",
            "psm",
            "google project management",
        ],
        "CLOUD_PLATFORM": [
            "aws",
            "azure",
            "gcp",
            "google cloud",
            "oracle certified",
            "google it support",
        ],
        "DEVOPS_CONTAINER": [
            "kubernetes",
            "cka",
            "ckad",
            "terraform",
            "docker certified",
        ],
        "SECURITY_NETWORK": [
            "cissp",
            "ceh",
            "comptia",
            "ccna",
        ],
        "MARKETING_ADVERTISING": [
            "digital marketing",
            "google ads",
            "facebook ads",
            "meta certified",
            "seo",
            "content marketing",
            "hubspot inbound marketing",
            "google digital garage",
            "google analytics",
        ],
        "SALES_CRM": [
            "certified sales professional",
            "csp",
            "salesforce certified",
            "hubspot inbound sales",
            "challenger sales",
        ],
        "DATA_ANALYTICS": [
            "data analytics",
            "power bi",
            "tableau",
            "data analyst",
            "data science",
        ],
        "HUMAN_RESOURCES": [
            "shrm",
            "phr",
            "sphr",
            "chrp",
            "hrci",
            "nhân sự",
            "human resources",
        ],
        "LOGISTICS_SUPPLY_CHAIN": [
            "cscp",
            "cpim",
            "apics",
            "fiata",
            "cltd",
            "supply chain",
        ],
        "DESIGN_UX": [
            "google ux design",
            "nielsen norman",
            "nn/g",
            "ux certification",
            "adobe certified",
        ],
        "MANUFACTURING_QUALITY": [
            "six sigma",
            "lean six sigma",
            "green belt",
            "black belt",
            "iso 9001",
            "asq",
        ],
        "HOSPITALITY_SERVICE": [
            "certified hospitality supervisor",
            "chs",
            "vtos",
            "ahlei",
            "servsafe",
            "hospitality",
        ],
    }

    def _detect_cert_domain(self, text: str) -> Optional[str]:
        t = text.lower()
        for dom, kw_list in self.CERTIFICATE_DOMAINS.items():
            if any(
                re.search(rf"(?<![a-zA-Z0-9À-ỹ]){re.escape(kw)}(?![a-zA-Z0-9À-ỹ])", t)
                for kw in kw_list
            ):
                return dom
        return None

    def _match_certificates(
        self,
        cand_profile: CandidateProfilePayload,
        job: JobPayload,
        eval_dt: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        eval_dt = self._parse_eval_date(eval_dt or getattr(job, "evaluation_date", None))
        eval_d = eval_dt.date()
        req_certs = job.required_certificates
        cand_certs = cand_profile.certificates

        if not req_certs:
            return {
                "score": 1.0,
                "matched": [],
                "missing": [],
                "expired_certificates": [],
                "failures": [],
            }

        active_cert_names: List[str] = []
        expired_certs: List[str] = []
        for c in cand_certs or []:
            if not c.certificate_name:
                continue
            c_name = c.certificate_name.strip()
            exp_raw = getattr(c, "expiry_date", None)
            is_expired = False
            if exp_raw:
                try:
                    exp_d = datetime.strptime(str(exp_raw).strip().split("T")[0], "%Y-%m-%d").date()
                    if exp_d < eval_d:
                        is_expired = True
                except Exception:
                    pass
            if is_expired:
                expired_certs.append(c_name)
            else:
                active_cert_names.append(c_name)

        if not active_cert_names:
            missing_names = [req.certificate_name for req in req_certs]
            exp_note = (
                f" (Chứng chỉ đã hết hạn: {', '.join(expired_certs)})"
                if expired_certs
                else ""
            )
            failures = [
                {
                    "type": "CERTIFICATE",
                    "requirement": req.certificate_name,
                    "candidateValue": f"Đã hết hạn ({', '.join(expired_certs)})" if expired_certs else "Không có chứng chỉ",
                    "status": "FAIL",
                    "reason": f"Ứng viên thiếu chứng chỉ bắt buộc còn hiệu lực: {req.certificate_name}.{exp_note}",
                }
                for req in req_certs
                if getattr(req, "is_mandatory", True)
            ]
            return {
                "score": 0.0,
                "matched": [],
                "missing": missing_names,
                "expired_certificates": expired_certs,
                "failures": failures,
            }

        matched = []
        missing = []
        failures = []
        cand_cert_names = active_cert_names

        EQUIVALENCES: Dict[str, List[str]] = {
            "cpa": ["cpa", "acca", "certified public accountant", "chief accountant"],
            "pmp": ["pmp", "project management professional", "prince2"],
            "aws certified solutions architect": [
                "aws certified solutions architect",
                "aws solutions architect",
                "aws certified solutions architect - associate",
                "aws certified solutions architect - professional",
            ],
            "shrm": ["shrm-cp", "shrm-scp", "phr", "sphr", "hrci"],
            "cscp": ["cscp", "cpim", "apics", "fiata"],
            "six sigma": ["six sigma green belt", "six sigma black belt", "lean six sigma"],
            "google ux": ["google ux design", "nielsen norman", "nn/g"],
            "google data analytics": ["google data analytics", "google data analytics professional certificate"],
            "google ads": ["google ads", "meta certified media buying", "facebook blueprint"],
            "chs": ["certified hospitality supervisor", "chs", "vtos"],
            "csp": ["certified sales professional", "csp", "salesforce certified"],
        }

        score_sum = 0.0
        for req in req_certs:
            req_name = req.certificate_name.strip()
            req_lower = req_name.lower()
            is_mand = getattr(req, "is_mandatory", True)
            req_dom = self._detect_cert_domain(req_name)
            req_options = [
                opt.strip()
                for opt in re.split(r"/|\bor\b|\bhoặc\b", req_lower)
                if len(opt.strip()) >= 3
            ] or [req_lower]

            # 1. Exact match (including slash-separated options)
            is_exact = False
            for c in cand_cert_names:
                c_low = c.lower()
                if req_lower == c_low:
                    is_exact = True
                    break
                for opt in req_options:
                    if len(opt) >= 3 and (
                        re.search(rf"(?<![a-zA-Z0-9À-ỹ]){re.escape(opt)}(?![a-zA-Z0-9À-ỹ])", c_low)
                        or (len(c_low) >= 3 and re.search(rf"(?<![a-zA-Z0-9À-ỹ]){re.escape(c_low)}(?![a-zA-Z0-9À-ỹ])", opt))
                    ):
                        is_exact = True
                        break
                if is_exact:
                    break

            if is_exact:
                matched.append(req_name)
                score_sum += 1.0
                continue

            # 2. Equivalent check
            is_equiv = False
            for canonical, equiv_list in EQUIVALENCES.items():
                if any(eq in req_lower for eq in equiv_list):
                    if any(
                        any(
                            re.search(rf"(?<![a-zA-Z0-9À-ỹ]){re.escape(eq)}(?![a-zA-Z0-9À-ỹ])", c.lower())
                            for eq in equiv_list
                        )
                        for c in cand_cert_names
                    ):
                        is_equiv = True
                        break
            if is_equiv:
                matched.append(f"{req_name} (Equivalent)")
                score_sum += 0.95
                continue

            # 3. Domain validation check (Non-equivalent certificate in same or different domain)
            has_domain_mismatch = False
            has_domain_match = False
            for c in cand_cert_names:
                c_dom = self._detect_cert_domain(c)
                if req_dom and c_dom:
                    if req_dom == c_dom:
                        has_domain_match = True
                    else:
                        has_domain_mismatch = True

            if has_domain_match:
                score_sum += 0.15
                matched.append(f"{req_name} (Related)")
                if is_mand:
                    failures.append(
                        {
                            "type": "CERTIFICATE",
                            "requirement": req_name,
                            "candidateValue": "Chứng chỉ cùng lĩnh vực (Chưa đạt mức tương đương)",
                            "status": "FAIL",
                            "reason": f"Ứng viên có chứng chỉ cùng lĩnh vực nhưng chưa đạt cấp độ hoặc tính tương đương bắt buộc của '{req_name}'.",
                        }
                    )
                continue

            if has_domain_mismatch and not has_domain_match:
                missing.append(req_name)
                if is_mand:
                    failures.append(
                        {
                            "type": "CERTIFICATE",
                            "requirement": req_name,
                            "candidateValue": "Chứng chỉ không cùng lĩnh vực chuyên môn (Không tương đương)",
                            "status": "FAIL",
                            "reason": f"Ứng viên không có chứng chỉ thuộc lĩnh vực '{req_name}'.",
                        }
                    )
                continue

            # 4. Semantic similarity fallback
            best_sim = max(
                (
                    semantic_matcher.compute_similarity(req_name, c)
                    for c in cand_cert_names
                ),
                default=0.0,
            )

            if best_sim >= 0.82:
                score_sum += 0.15
                matched.append(f"{req_name} (Related: {best_sim:.2f})")
                if is_mand:
                    failures.append(
                        {
                            "type": "CERTIFICATE",
                            "requirement": req_name,
                            "candidateValue": f"Chứng chỉ liên quan ({cand_cert_names[0] if cand_cert_names else 'N/A'})",
                            "status": "FAIL",
                            "reason": f"Chứng chỉ liên quan nhưng không phải là chứng chỉ tương đương trực tiếp của '{req_name}'.",
                        }
                    )
            else:
                missing.append(req_name)
                if is_mand:
                    failures.append(
                        {
                            "type": "CERTIFICATE",
                            "requirement": req_name,
                            "candidateValue": "Không có chứng chỉ phù hợp",
                            "status": "FAIL",
                            "reason": f"Ứng viên thiếu chứng chỉ bắt buộc '{req_name}'.",
                        }
                    )

        final_score = score_sum / len(req_certs) if req_certs else 1.0
        return {
            "score": round(final_score, 2),
            "matched": matched,
            "missing": missing,
            "expired_certificates": expired_certs,
            "failures": failures,
        }


generic_matching_engine = GenericMatchingEngine()
