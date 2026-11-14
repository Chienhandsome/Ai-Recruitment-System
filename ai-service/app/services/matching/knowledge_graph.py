"""
Dynamic Vector Space & ESCO Ontology Skill Knowledge Graph Engine (H-CAME V4).
Loads canonical ESCO/O*NET skill clusters, discrete technical entities, hierarchical
subdomain classification rules, and cross-domain compatibility mappings from
`app/data/esco_taxonomy_compact.json`, and combines structural gating with
PhoBERT vector-space similarity for unseen skill transferability.
"""

import json
import logging
import os
import re
from typing import Any, Dict, List, Optional, Set, Tuple

from app.services.matching.semantic import semantic_matcher
from app.utils.normalizer import normalize_skill_name

logger = logging.getLogger(__name__)

_MACRO_DOMAIN_TO_SUBDOMAIN: Dict[str, str] = {
    "IT": "IT_BACKEND_SYSTEMS",
    "Marketing": "MKT_AGENCY_SERVICES",
    "Finance": "FIN_TAX_ACCOUNTING",
    "Sales": "SALES_DISTRIBUTION_CHANNELS",
    "HR": "HR_GENERAL_OPERATIONS",
    "Logistics": "LOG_WAREHOUSE_WMS",
    "Construction": "REAL_CIVIL_CONSTRUCTION",
    "Manufacturing": "MFG_PLANT_OPERATIONS",
    "Healthcare": "MED_PHARMACEUTICAL",
    "Education": "EDU_ACADEMIC_ESL",
    "Hospitality": "HOSP_HOTEL_RESORT",
    "Legal": "LAW_CORPORATE_LEGAL",
    "CustomerService": "CS_CUSTOMER_CARE",
    "RealEstate": "REAL_ESTATE_BROKERAGE",
    "Design": "DESIGN_UI_UX",
}

_DISCRETE_VERSION_RE = re.compile(
    r"\b(?:java|python|c\+\+|c#|react|angular|vue|spring|dotnet|\.net)\s*\d*"
)


class DynamicSkillKnowledgeGraph:
    """
    Hybrid ESCO Ontology + Vector Space Knowledge Graph Engine.
    """

    def __init__(self) -> None:
        self.domains: Dict[str, Dict[str, Any]] = {}
        self.canonical_index: Set[str] = set()
        self.discrete_entities: Set[str] = set()
        self.subdomain_rules: List[Dict[str, Any]] = []
        self.domain_compatibility: Dict[str, Any] = {}
        self.parent_to_children: Dict[str, Set[str]] = {}
        self.child_to_parents: Dict[str, Set[str]] = {}
        self._similarity_cache: Dict[Tuple[str, str], float] = {}
        self._macro_prototypes: Dict[str, str] = {}
        self._load_open_taxonomy()

    def _load_open_taxonomy(self) -> None:
        """Loads ontology clusters, subdomain rules, and compatibility matrix from ESCO JSON."""
        data_path = os.path.join(
            os.path.dirname(os.path.dirname(os.path.dirname(__file__))),
            "data",
            "esco_taxonomy_compact.json",
        )
        if not os.path.exists(data_path):
            logger.warning("ESCO taxonomy JSON not found at %s", data_path)
            return

        try:
            with open(data_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            self.domains = data.get("domains", {})
            self.subdomain_rules = data.get("subdomain_rules", [])
            self.domain_compatibility = data.get("domain_compatibility", {})
            self.discrete_entities = {
                str(x).lower().strip() for x in data.get("discrete_entities", []) if x
            }
            raw_hier = data.get("subsumption_hierarchy", {})
            for parent, children in raw_hier.items():
                p_clean = str(parent).lower().strip()
                p_norm = normalize_skill_name(parent).lower().strip()
                for c in children or []:
                    c_clean = str(c).lower().strip()
                    c_norm = normalize_skill_name(c).lower().strip()
                    for pk in {p_clean, p_norm}:
                        for ck in {c_clean, c_norm}:
                            if pk and ck and pk != ck:
                                self.parent_to_children.setdefault(pk, set()).add(ck)
                                self.child_to_parents.setdefault(ck, set()).add(pk)

            for dom, info in self.domains.items():
                skills = [str(s).lower().strip() for s in info.get("canonical_skills", []) if s]
                self.canonical_index.update(skills)
                name = info.get("name", dom)
                self._macro_prototypes[dom] = f"{name}: {', '.join(skills[:18])}"
        except Exception as exc:
            logger.warning("Failed to load ESCO taxonomy JSON: %s", exc)

    _KW_BOUNDARY_CACHE: Dict[str, re.Pattern] = {}
    _TOKEN_BOUNDARY_CACHE: Dict[str, re.Pattern] = {}
    _RAW_REGEX_CACHE: Dict[str, re.Pattern] = {}

    @classmethod
    def _has_any_kw(cls, text: str, keywords: List[str]) -> bool:
        if not text:
            return False
        t_low = text.lower()
        for kw in keywords:
            if not kw:
                continue
            kw_low = kw.lower()
            if kw_low not in t_low:
                continue
            pat = cls._KW_BOUNDARY_CACHE.get(kw_low)
            if pat is None:
                pat = re.compile(
                    rf"(?<![a-zA-Z0-9À-ỹ]){re.escape(kw_low)}(?![a-zA-Z0-9À-ỹ])"
                )
                cls._KW_BOUNDARY_CACHE[kw_low] = pat
            if pat.search(t_low):
                return True
        return False

    @classmethod
    def _token_boundary_contains(cls, needle: str, haystack: str) -> bool:
        if not needle or not haystack:
            return False
        n_low = needle.lower()
        h_low = haystack.lower()
        if n_low not in h_low:
            return False
        pat = cls._TOKEN_BOUNDARY_CACHE.get(n_low)
        if pat is None:
            pat = re.compile(
                rf"(?<![a-zA-Z0-9À-ỹ\+]){re.escape(n_low)}(?![a-zA-Z0-9À-ỹ\+#])"
            )
            cls._TOKEN_BOUNDARY_CACHE[n_low] = pat
        return bool(pat.search(h_low))

    def classify_domain(self, text: str) -> str:
        """
        Classifies job or candidate text into a hierarchical industry subdomain using
        ESCO JSON rules, falling back to high-confidence semantic sector matching when unseen.
        """
        t = (text or "").lower()
        if not t.strip():
            return "GENERAL_PROFESSIONAL"

        for rule in self.subdomain_rules:
            parent_kws = rule.get("require_any_parent")
            if parent_kws and not self._has_any_kw(t, parent_kws):
                continue

            if rule.get("is_parent_fallback"):
                return rule["subdomain"]

            matched = False
            kws = rule.get("keywords") or []
            if kws and self._has_any_kw(t, kws):
                matched = True

            if not matched:
                groups = rule.get("require_all_groups") or []
                if groups and all(self._has_any_kw(t, grp) for grp in groups):
                    matched = True

            if not matched:
                patterns = rule.get("regex_patterns") or []
                for pat in patterns:
                    compiled = self._RAW_REGEX_CACHE.get(pat)
                    if compiled is None:
                        compiled = re.compile(pat)
                        self._RAW_REGEX_CACHE[pat] = compiled
                    if compiled.search(t):
                        matched = True
                        break

            if matched:
                return rule["subdomain"]

        # Semantic fallback over macro-domain ESCO prototypes for unseen paraphrases
        if self._macro_prototypes:
            best_dom = None
            best_sim = 0.0
            snippet = t[:320]
            for dom, proto in self._macro_prototypes.items():
                sim = float(semantic_matcher.compute_similarity(snippet, proto))
                if sim > best_sim:
                    best_sim = sim
                    best_dom = dom
            if best_dom and best_sim >= 0.78:
                return _MACRO_DOMAIN_TO_SUBDOMAIN.get(best_dom, "GENERAL_PROFESSIONAL")

        return "GENERAL_PROFESSIONAL"

    def compute_domain_compatibility(self, job_dom: str, cand_dom: str) -> float:
        """
        Computes symmetric domain compatibility coefficient across ESCO sectors and subdomains.
        """
        if not job_dom or not cand_dom:
            return float(self.domain_compatibility.get("general_compatibility", 0.85))
        if job_dom == cand_dom:
            return 1.0
        if "GENERAL" in job_dom or "GENERAL" in cand_dom:
            return float(self.domain_compatibility.get("general_compatibility", 0.85))

        job_family = job_dom.split("_")[0]
        cand_family = cand_dom.split("_")[0]

        if job_family != cand_family:
            for rule in self.domain_compatibility.get("cross_family_rules", []):
                a = rule["a"]
                b = rule["b"]
                b_list = b if isinstance(b, list) else [b]
                forward = a in job_dom and any(item in cand_dom for item in b_list)
                reverse = any(item in job_dom for item in b_list) and a in cand_dom
                if forward or reverse:
                    return float(rule["score"])
            return float(self.domain_compatibility.get("cross_family_default", 0.15))

        intra_cfg = self.domain_compatibility.get("intra_family_rules", {}).get(job_family)
        if intra_cfg:
            for rule in intra_cfg.get("ordered_rules", []):
                if "and_any_has" in rule:
                    key_a = rule["any_has"]
                    key_b = rule["and_any_has"]
                    if (key_a in job_dom or key_a in cand_dom) and (
                        key_b in job_dom or key_b in cand_dom
                    ):
                        return float(rule["score"])
                elif "any_has" in rule:
                    key_a = rule["any_has"]
                    if key_a in job_dom or key_a in cand_dom:
                        return float(rule["score"])
                elif "pair" in rule:
                    p1, p2 = rule["pair"]
                    if (p1 in job_dom and p2 in cand_dom) or (
                        p2 in job_dom and p1 in cand_dom
                    ):
                        return float(rule["score"])
            return float(intra_cfg.get("default", 0.65))

        return float(self.domain_compatibility.get("intra_family_default", 0.65))

    def is_discrete_entity(self, skill_name: str) -> bool:
        """
        Determines whether a skill represents a discrete tool, software, language, framework,
        database, ERP/PMS/CRM product, or regulatory standard where generic prose inference must be gated.
        """
        s = (skill_name or "").lower().strip()
        if not s:
            return False

        from app.services.matching.transferable_skills import transferable_skills_engine

        for _, cluster_tokens in transferable_skills_engine._clusters:
            if any(transferable_skills_engine._token_boundary_matches(tok, s) for tok in cluster_tokens):
                return True

        if s in self.discrete_entities or s in self.canonical_index:
            return True

        if _DISCRETE_VERSION_RE.search(s):
            return True

        return False

    def get_subsumption_match(
        self,
        required_skill: str,
        candidate_skill: str,
    ) -> Tuple[bool, float, str]:
        """
        Checks ESCO Is-A / Parent-Child subsumption (Candidate Child -> Required Parent).
        Returns (matched, credit, explanation). Up to 2 hierarchy hops (0.95 direct, 0.88 2-hop).
        """
        if not required_skill or not candidate_skill or not self.child_to_parents:
            return (False, 0.0, "")
        req_keys = {required_skill.lower().strip(), normalize_skill_name(required_skill).lower().strip()}
        cand_keys = {candidate_skill.lower().strip(), normalize_skill_name(candidate_skill).lower().strip()}

        # Direct 1-hop parent check
        for ck in cand_keys:
            parents = self.child_to_parents.get(ck, set())
            if parents & req_keys:
                return (
                    True,
                    0.95,
                    f"Kỹ năng '{candidate_skill}' là công nghệ/công cụ chuyên biệt bao hàm '{required_skill}' (Kế thừa phân cấp ESCO)",
                )
            # 2-hop ancestor check (e.g. PyTorch -> Deep Learning -> Machine Learning)
            for p1 in parents:
                if self.child_to_parents.get(p1, set()) & req_keys:
                    return (
                        True,
                        0.88,
                        f"Kỹ năng '{candidate_skill}' thuộc nhánh chuyên sâu của '{required_skill}' (Kế thừa phân cấp ESCO bậc 2)",
                    )
        return (False, 0.0, "")

    def get_transferability(
        self,
        required_skill: str,
        candidate_skills: List[str],
        domain_compat: float = 1.0,
    ) -> Tuple[float, Optional[str], str]:
        """
        Computes skill match or semantic transferability with strict token-boundary matching,
        ESCO subsumption, discrete-entity protection, and cross-domain gating.
        """
        if not required_skill or not candidate_skills:
            return (0.0, None, f"Chưa có kỹ năng '{required_skill}' trong hồ sơ.")

        req_clean = required_skill.lower().strip()
        req_norm = normalize_skill_name(required_skill).lower().strip()

        # 1. Exact Canonical / Normalized Match & ESCO Is-A Subsumption
        for cand_s in candidate_skills:
            c_clean = cand_s.lower().strip()
            c_norm = normalize_skill_name(cand_s).lower().strip()
            if c_clean == req_clean or c_norm == req_norm:
                return (1.0, cand_s, f"Khớp chính xác kỹ năng '{required_skill}' (Exact Canonical Match).")
            if (len(req_clean) > 3 and self._token_boundary_contains(req_clean, c_clean)) or (
                len(c_clean) > 3 and self._token_boundary_contains(c_clean, req_clean)
            ):
                return (0.95, cand_s, f"Khớp chuỗi định danh tương đương: '{cand_s}'.")
            sub_ok, sub_credit, sub_expl = self.get_subsumption_match(required_skill, cand_s)
            if sub_ok:
                return (sub_credit, cand_s, sub_expl)

        # 2. Cross-Domain Gate: disallow blind embedding transfer across incompatible industries
        if domain_compat < 0.70:
            return (
                0.0,
                None,
                f"Không chuyển giao kỹ năng ngoài ngành '{required_skill}' (Domain compat: {domain_compat:.2f}).",
            )

        # 3. Continuous Semantic Vector Similarity (raw skill strings without inflating shared context prefixes)
        req_discrete = self.is_discrete_entity(required_skill)
        best_sim = 0.0
        best_skill = None

        for cand_s in candidate_skills:
            c_clean = cand_s.lower().strip()
            if req_discrete and self.is_discrete_entity(cand_s):
                # Distinct discrete tools not linked by curated transferable_skills rules require very high embedding affinity
                threshold_here = 0.85
            elif req_discrete:
                threshold_here = 0.85
            else:
                threshold_here = 0.76

            cache_key = (req_clean, c_clean) if req_clean < c_clean else (c_clean, req_clean)
            if cache_key in self._similarity_cache:
                sim = self._similarity_cache[cache_key]
            else:
                sim = float(semantic_matcher.compute_similarity(required_skill.strip(), cand_s.strip()))
                self._similarity_cache[cache_key] = sim

            if sim >= threshold_here and sim > best_sim:
                best_sim = sim
                best_skill = cand_s

        if best_skill is not None and best_sim > 0.0:
            credit = round(best_sim, 2)
            pct = int(credit * 100)
            return (
                credit,
                best_skill,
                f"Chuyển giao năng lực từ '{best_skill}' sang '{required_skill}' (Độ tương đồng Vector: {pct}%).",
            )

        return (0.0, None, f"Chưa có kỹ năng '{required_skill}' hoặc kỹ năng chuyển giao liên quan.")


# Singleton dynamic knowledge graph instance
skill_kg = DynamicSkillKnowledgeGraph()
