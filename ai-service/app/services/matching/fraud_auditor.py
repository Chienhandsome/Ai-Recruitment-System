"""
Data-Driven Anti-Inflation & Evidence Credibility Verifier (H-CAME V4):
Leverages Open Wikidata Entity Timelines and Contextual Seniority Embeddings.
"""

from typing import List, Dict, Any, Tuple, Optional
from datetime import datetime, timezone
import logging
import os
import json
import re
from app.services.matching.semantic import semantic_matcher

logger = logging.getLogger(__name__)

_EXEC_TITLES = [
    "director", "head of", "chief", "giám đốc", "trưởng phòng", "phó giám đốc",
    "chỉ huy trưởng", "vice president", "vp", "evp", "svp", "cfo", "cto", "ceo", "cmo", "chro",
]
_LEADERSHIP_EVIDENCE_KWS = (
    "lead", "led", "leading", "manage", "managed", "managing", "manages", "direct", "directed",
    "oversee", "oversaw", "supervis", "strateg", "budget", "p&l", "roadmap", "architecture",
    "enterprise", "department", "organization", "division", "team", "stakeholder", "executive",
    "program", "portfolio", "operation", "company", "firm", "client",
    "quản lý", "điều hành", "lãnh đạo", "chiến lược", "ngân sách", "đội ngũ", "bộ phận", "hệ thống",
)
_TRIVIAL_SCOPE_MARKERS = (
    "personal", "hobby", "occasionally", "small website", "wordpress blog", "wordpress website",
    "reception desk", "typed daily customer invoices", "data entry", "homework", "cá nhân", "sở thích",
)
_EXEC_SCOPE_PROTOTYPE = (
    "led organization team budget P&L strategic roadmap department management "
    "quản lý đội ngũ điều hành ngân sách chiến lược trưởng bộ phận"
)


class DataDrivenAntiInflationAuditor:
    """
    Validates candidate claims dynamically using Open Wikidata Timelines
    and Contextual Semantic Embeddings.
    """

    def __init__(self):
        self.timeline_db: Dict[str, int] = {}
        self._load_wikidata_timeline()

    def _load_wikidata_timeline(self):
        """Loads chronological release years from open data file."""
        data_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "data", "wikidata_entity_timeline.json")
        if os.path.exists(data_path):
            try:
                with open(data_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    self.timeline_db = {k.lower().strip(): int(v) for k, v in data.get("entities", {}).items()}
            except Exception:
                pass

    def audit_profile(self, candidate_profile: Any, job: Any) -> Dict[str, Any]:
        """
        Performs multi-point integrity audit on candidate profile using open timeline data.

        Returns:
            Dict containing:
                - evidence_confidence: float (0.5 to 1.0)
                - inflation_flags: List[str]
                - audit_summary: str
                - is_credible: bool
        """
        flags: List[str] = []
        flag_details: List[Dict[str, Any]] = []
        conf_penalty = 0.0

        work_exps = getattr(candidate_profile, "work_experiences", []) or []

        # 1. Multi-tier Anachronism Check: Dynamic Timeline Comparison from Wikidata DB
        for exp in work_exps:
            start_d = getattr(exp, "start_date", None)
            if start_d:
                try:
                    dt = datetime.fromisoformat(str(start_d).replace("Z", "+00:00"))
                    desc = (getattr(exp, "description", "") or "").lower()
                    achieve = (getattr(exp, "achievements", "") or "").lower()
                    full_text = f"{desc} {achieve}"

                    for entity_name, release_yr in self.timeline_db.items():
                        if self._entity_mentioned(entity_name, full_text) and dt.year < release_yr:
                            delta_yr = release_yr - dt.year
                            if delta_yr <= 1:
                                msg = f"Lưu ý mốc thời gian (INFO): Khai báo sử dụng '{entity_name}' từ năm {dt.year} (Công nghệ ra mắt năm {release_yr}, có thể do lỗi nhập liệu)."
                                flags.append(msg)
                                flag_details.append({"type": "anachronism", "severity": "INFO", "entity": entity_name, "claimed_year": dt.year, "release_year": release_yr, "message": msg})
                                conf_penalty += 0.04
                            elif delta_yr <= 3:
                                msg = f"Cần xác minh (WARNING): Khai báo sử dụng '{entity_name}' từ năm {dt.year} (Công nghệ ra mắt năm {release_yr})."
                                flags.append(msg)
                                flag_details.append({"type": "anachronism", "severity": "WARNING", "entity": entity_name, "claimed_year": dt.year, "release_year": release_yr, "message": msg})
                                conf_penalty += 0.10
                            else:
                                msg = f"Bất thường niên đại rõ rệt (HIGH RISK): Khai báo sử dụng '{entity_name}' từ năm {dt.year} (Công nghệ ra mắt năm {release_yr}, lệch {delta_yr} năm)."
                                flags.append(msg)
                                flag_details.append({"type": "anachronism", "severity": "HIGH", "entity": entity_name, "claimed_year": dt.year, "release_year": release_yr, "message": msg})
                                conf_penalty += 0.22
                except Exception as exc:
                    logger.debug("Anachronism audit skipped malformed date %r: %s", start_d, exc)

        # 2. Executive Scope & Responsibility Audit using Semantic Embedding Alignment
        for exp in work_exps:
            title = (getattr(exp, "position_title", "") or "").lower()
            desc = (getattr(exp, "description", "") or "").lower()
            achieve = (getattr(exp, "achievements", "") or "").lower()
            full_exp_text = f"{desc} {achieve}".strip()

            # Check if title indicates executive / directorial level with word boundaries
            is_exec_title = any(
                self._entity_mentioned(w, title) for w in _EXEC_TITLES
            )
            if is_exec_title:
                low_scope = len(full_exp_text) < 30
                has_leadership_kw = any(kw in full_exp_text for kw in _LEADERSHIP_EVIDENCE_KWS)
                has_trivial_marker = any(mk in full_exp_text for mk in _TRIVIAL_SCOPE_MARKERS)
                semantic_low = False
                if not low_scope and not has_leadership_kw:
                    exec_sim = float(semantic_matcher.compute_similarity(full_exp_text, _EXEC_SCOPE_PROTOTYPE))
                    if exec_sim < 0.35:
                        semantic_low = True
                if low_scope or (has_trivial_marker and not has_leadership_kw) or semantic_low:
                    is_severe_inflation = (has_trivial_marker and not has_leadership_kw) or (low_scope and len(full_exp_text) < 20)
                    msg = f"Cần lưu ý: Chức danh quản lý cấp cao '{title}' nhưng phần mô tả chưa thể hiện rõ quy mô đội ngũ, ngân sách hoặc trách nhiệm điều hành."
                    flags.append(msg)
                    flag_details.append({
                        "type": "executive_scope",
                        "severity": "HIGH" if is_severe_inflation else "WARNING",
                        "title": title,
                        "message": msg,
                    })
                    conf_penalty += 0.25 if is_severe_inflation else 0.08

        # 3. Concurrent Active Roles Check (With Freelance / Part-time Whitelisting)
        freelance_keywords = ["freelance", "part-time", "tự do", "tư vấn", "advisor", "cộng tác viên", "contractor"]
        official_current_roles = 0
        for exp in work_exps:
            if getattr(exp, "is_current", False):
                title_desc = f"{exp.position_title or ''} {exp.description or ''}".lower()
                if not any(kw in title_desc for kw in freelance_keywords):
                    official_current_roles += 1

        if official_current_roles >= 3:
            msg = f"Cần xác minh: Ứng viên đang khai báo đồng thời {official_current_roles} công việc toàn thời gian hiện tại (Concurrent Full-time Roles)."
            flags.append(msg)
            flag_details.append({"type": "concurrent_roles", "severity": "WARNING", "count": official_current_roles, "message": msg})
            conf_penalty += 0.05

        # Final confidence calculation
        final_confidence = max(0.50, min(1.0, round(1.0 - conf_penalty, 2)))
        is_credible = final_confidence >= 0.80

        if is_credible:
            if not flags:
                summary = "Hồ sơ có độ tin cậy cao, thông tin thời gian và quy mô kinh nghiệm nhất quán."
            else:
                summary = "Hồ sơ đạt độ tin cậy tốt; có một số chi tiết nhỏ cần trao đổi thêm trong phỏng vấn."
        else:
            summary = "Hồ sơ có một số điểm nghi vấn về mốc thời gian hoặc quy mô chức danh cần HR xác minh kỹ."

        return {
            "evidence_confidence": final_confidence,
            "inflation_flags": flags,
            "inflation_flag_details": flag_details,
            "audit_summary": summary,
            "is_credible": is_credible
        }

    _ENTITY_PATTERN_CACHE: Dict[str, re.Pattern] = {}

    @classmethod
    def _entity_mentioned(cls, entity_name: str, text: str) -> bool:
        if not entity_name or not text:
            return False
        ent_low = entity_name.lower()
        t_low = text.lower()
        if ent_low not in t_low:
            return False
        pat = cls._ENTITY_PATTERN_CACHE.get(ent_low)
        if pat is None:
            pat = re.compile(rf"(?<![a-zA-Z0-9À-ỹ\.]){re.escape(ent_low)}(?![a-zA-Z0-9À-ỹ])")
            cls._ENTITY_PATTERN_CACHE[ent_low] = pat
        return bool(pat.search(t_low))


# Singleton auditor instance
anti_inflation_auditor = DataDrivenAntiInflationAuditor()
