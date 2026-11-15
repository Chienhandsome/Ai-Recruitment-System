# H-CAME V4 Formula & Rule Audit Report

**Audit Target**: Mathematical & Logical Audit of H-CAME V4 Scoring Equations (Sections 3.1–3.8)  
**Basis**: Direct inspection of production source files in `ai-service/app/services/matching/` and `ai-service/app/utils/normalizer.py`.

---

## 1. End-to-End Pillar Aggregation & Weight Normalization ([score_engine.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/score_engine.py#L45-L356))

1. **Default Weights (`_resolve_weights`, L323–356)**: `Skills = 40.0`, `Experience = 30.0`, `Education = 15.0`, `Other = 15.0`. Custom weights in `[0.0, 100.0]` normalize strictly to `100.0` via Hamilton largest-remainder allocation (`allocate_largest_remainder`, L7–30). When `sum(weights) <= 0.0` (e.g. `0/0/0/0`), `overall_score = 0.0` (`L72-78`).
2. **Final Score & Tier Cutoffs (L89–96, L262–266)**:
   $$\text{BaseScore} = \text{clip}\left(\text{round}\left(\sum_{p \in \{\text{skills},\text{exp},\text{edu},\text{other}\}} s_p \cdot W_p,\; 2\right),\; 0,\; 100\right)$$
   - `HIGH` if `overall_score >= 75.0`; `MEDIUM` if `>= 50.0`; `LOW` if `< 50.0`.
   - **No Decision B Cap (`L257`)**: `mandatory_score_cap = None`, `mandatory_score_floor = None`. Even when a candidate fails mandatory requirements (`mandatory_status == "FAIL"`), `overall_score` remains uncapped (verified up to `100.0 HIGH` on `EC-GT-11`).
   - **No Anti-Inflation / Velocity Modification**: `evidence_confidence` (`fraud_auditor.py`) and `velocity_score` (`temporal_engine.py`) are excluded from `ScoreEngine.calculate`.

---

## 2. Pillar 1 — Skill Matching Formulas ([generic_matcher.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/generic_matcher.py#L366-L879), [transferable_skills.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/transferable_skills.py#L75-L680), [knowledge_graph.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/knowledge_graph.py#L131-L326))

### 2.1 Resolution Order per Required Skill
1. **Negation Guard (`L367-465`)**: Rejects skills matching regex (`không có kinh nghiệm/kỹ năng`, `chưa từng`, `no experience in`, `lack of`, etc.) or explicitly disclaimed in work/project prose (`score = 0.0`, added to `missing_mandatory`).
   - **Defect (`EC-SK-10`)**: Currently-learning qualifiers (`"Đang học Docker"`) are NOT matched by `negation_pattern` and proceed into skill transfer, receiving `transfer_credit = 0.82` via cluster inference!
2. **Pass 1 — Exact & Alias Identity (`L428-532`, [normalizer.py:158-184](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/utils/normalizer.py#L158-L184))**:
   - Looks up `skill_id`, then `normalize_skill_name()` (`SKILL_ALIASES` dictionary -> RapidFuzz `fuzz.WRatio` with `score_cutoff=85.0` against only `51` `CANONICAL_SKILLS`).
   - Exact Score:
     $$s_{\text{exact}} = 1.0 \cdot \min\left(1.0,\; \frac{\text{lvl}_{\text{cand}}}{\text{lvl}_{\text{req}}}\right) \cdot m_{\text{rec}} \cdot m_{\text{years}}$$
     where level values map `BEGINNER=1, INTERMEDIATE=2, ADVANCED=3, EXPERT=4` (`L867-870`), recency multiplier `m_rec = 0.85 + 0.15 * w_rec` if dated history exists else `1.0` (`L476`), and skill-years multiplier when `cand_skill_years < req_min_years` is:
     - `0.35 + 0.70 * ratio` if `ratio < 0.25` (`L494`), else `0.65 + 0.35 * max(0.2, min(1.0, ratio))` (`L496`).
   - Mandatory gate fails on exact skill only if `req_min_years > 0` and `cand_skill_years < 0.3 * req_min_years` (`L524-527`).
   - **Defects**: (a) Skills in `skills[]` with zero work-experience usage still receive full base score `1.0` (`EC-SK-12`: `97.75`); (b) `_calculate_skill_years` sums months independently per experience without interval union across overlapping jobs.
3. **Pass 2a — Semantic Skill Matching (`L535-615`)**:
   - Thresholds: `mandatory_threshold = 0.78` (`0.85` if `_is_discrete_entity`), `transferable_threshold = 0.60`.
   - Domain gating (`L547-549`): `gated_sem = raw_sem * (0.35 + 0.65 * domain_compat)`, lifted to `max(gated_sem, raw_sem * 0.95)` whenever `raw_sem >= 0.80 and domain_compat >= 0.50`.
   - **Defect**: Because `fine_tuned_embedder` exhibits cosine collapse (`raw_sem ~ 0.80–0.94` for distinct terms), same-domain pairs (`domain_compat >= 0.50`) bypass semantic discrimination via the `0.95` lift unless blocked by `_is_discrete_entity` (which only covers 101 discrete entities + 25 cluster token sets).
4. **Pass 2b — Directed Transferable Skills (`transferable_skills.py:75-680`, `generic_matcher.py:617-733`)**:
   - Requires `source_years >= 1.0` (`L641`). Checks:
     1. Explicit directed rules (`_directed_rules`, e.g. `Kubernetes -> Docker = 0.95 DOWNWARD`, `Docker -> Kubernetes = 0.65 UPWARD`, `SAP -> MISA = 0.95`, `TMS -> WMS = 0.80`, `Google Ads <-> Meta Ads = 0.85`).
     2. Macro-family barrier (`L487-496`): blocks cross-macro-family transfer (`MARKETING` vs `TECH_FRONTEND`).
     3. Same-cluster fallback (`L499-506`): `_infer_hierarchy_and_direction` assigns `DOWNWARD=0.92`, `UPWARD=0.65`, `PEER=0.82`.
     4. Unseen skill fallback (`L526-568`): `raw_sim >= 0.68` invokes `llm_adjudicator.judge_skill_transfer` if `llm_enabled`; offline fallback triggers `credit = min(0.95, 0.5*raw_sim + 0.5*hierarchy_credit)` when `raw_sim >= 0.88`!
   - Gate qualification (`is_high_grade_transfer`, `L592-612`): yields `CONDITIONAL_PASS` iff `credit >= 0.85`, `direction != UPWARD`, and `transferred_years >= 0.80 * req_min_years`; otherwise fails mandatory gate.
   - **Exact Audit of Prompt Coefficients (`0.95`, `0.80`, `0.35`)**:
     - `0.95`: High-compatibility `DOWNWARD` directed transfer (`K8s -> Docker`, `SAP -> MISA`, `IFRS -> VAS`, `SolidWorks -> AutoCAD`, etc.) and peer equivalence upper cap.
     - `0.80`: Lateral supply-chain peer `("tms", "wms")`, also used as mandatory transferred-years threshold (`0.8 * req_min_years`), credibility threshold (`0.80`), and high-sem gate (`raw_sem >= 0.80`).
     - `0.35`: Skill-years penalty base when `ratio < 0.25` (`0.35 + 0.35 * 2 * ratio`), semantic domain floor `(0.35 + 0.65 * domain_compat)`, non-intern role penalty (`rel *= 0.35`), unspecified project-only cap (`0.35`), and executive scope cosine threshold (`< 0.35`).
5. **Pass 3 & Pass 4 — Context Search & KG Fallback (`L738-831`)**:
   - Context search checks non-negated aliases in work/projects; passive patterns (`xem/nhận báo cáo`, `agency thực hiện`) drop score from `0.95` to `0.72` and mark `(Cần phỏng vấn xác minh)`. **Defect (`EC-SK-11`)**: `"Biết sơ qua"` misses `is_passive` regex and passes at `91.2`.
   - Unmatched required skills call `skill_kg.get_transferability(..., domain_compat)` (`knowledge_graph.py:256-326`), returning `0.0` if `domain_compat < 0.70`, else cosine similarity `>= 0.85` (discrete) or `>= 0.76` (general), scaled by `0.70` (`domain_credit = round(kg_credit * 0.70, 2)`). When isotropic cosine exceeds `0.76`, missing non-IT skills still leak partial mandatory points!
6. **Mandatory / Optional Blend & Stuffing Penalty (`L833-865`)**:
   $$\text{RawSkill} = 0.82 \cdot \bar{s}_{\text{mandatory}} + 0.18 \cdot \bar{s}_{\text{optional}}$$
   scaled by `p_density = min(1.0, (|unique_valid_skills| / |skills|) * 1.2)` to penalize duplicate skill stuffing (`EC-SK-13` PASS). **No contextual weighting or re-calibration across industries exists for `82% / 18%`**.

---

## 3. Pillar 2 — Experience Matching Formulas ([generic_matcher.py:1203-1438](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/generic_matcher.py#L1203-L1438), [temporal_engine.py:41-205](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/temporal_engine.py#L41-L205))

1. **Duration & Overlap Merging (`L1439-1465`, [experience_level_evaluator.py:276-352](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/experience_level_evaluator.py#L276-L352))**:
   - `_calculate_total_years` parses `(start_date, end_date)` and calls `_merge_interval_days(intervals) / 365.25` to avoid double-counting overlapping jobs.
   - **Critical Missing-Data Defect (`EC-EX-06`)**: If `start_date` is missing (`None`), line `1449` substitutes `now`, yielding `0.0` years silently instead of emitting `UNKNOWN` (Decision C violation), whereas `ExperienceLevelEvaluator._calculate_total_years` skips `None` start dates (`L282`).
2. **Relevant Years & Domain Penalty (`L1272-1317`)**:
   - Role relevance `rel`: `1.0` if substring match, else `0.65 * core_rel + 0.35 * full_rel` using Bi-Encoder similarity (stripped of seniority tokens `intern/junior/senior/...`).
   - Intern role applying to non-intern job: `rel *= 0.35`.
   - Domain scaling:
     - `domain_compat < 0.40`: `rel *= (0.40 + 0.60 * domain_compat)`, `factor = min(0.15, rel * 0.20)`
     - `0.40 <= domain_compat < 0.65`: `rel *= (0.50 + 0.50 * domain_compat)`, `factor = min(1.0, rel * 0.85)`
     - `>= 0.65`: `factor = min(1.0, rel)`
   - `relevant_years = min(total_years, sum(tenure_i * factor_i))` — **note**: per-job `tenure_i` is NOT interval-merged before summing (`relevant_years` is capped only by merged `total_years`).
3. **Duration Score (`L1319-1349`)**:
   - For standard roles (`req_years > 0` and `relevant_years < req_years - 0.05`):
     $$\text{duration\_score} = 0.85 \min(1, \frac{\text{rel\_yrs}}{\text{req\_yrs}}) + 0.15 \min(1, \frac{\text{total\_yrs}}{\text{req\_yrs}})$$
     multiplied by `0.65` (floored at `0.18`) when `rel_ratio < 0.20`.
   - For `MANAGER/LEAD/DIRECTOR`, `mgmt_years` (`calculate_management_years`) dominates (`duration_score = 0.15` if `mgmt_ratio < 0.2`).
4. **Relevance & Pillar Synthesis (`L1350-1405`)**:
   - With `late_interaction_score`: `relevance_score = 0.45 * best_rel + 0.30 * late_score + 0.25 * (0.30 + 0.70 * domain_compat)` -> **directly injects uncalibrated Bi-Encoder MaxSim (`~0.80`) into experience scoring!**
   - `exp_score = 0.55 * duration_score + 0.45 * relevance_score`.
   - With projects: `0.85 * exp_score + 0.15 * project_score` (if experienced) or `0.70 * exp_score + 0.30 * project_score` (if `relevant_years < 2.0`). Project-only caps: Senior/Lead `<= 0.28`, Mid `<= 0.40`, Junior `<= 0.70`, unspecified `<= 0.35`.
   - Intern-only on non-intern role: `final_score = min(final_score, 0.40)` (`L1390-1391`).
   - Freelance-only on non-intern role: `final_score *= 0.76` (`L1394-1395`).
   - Cross-domain Senior cap/floor (`L1400-1405`): if `domain_compat < 0.40` and Senior+: clamped into `[0.32, 0.38]` (if `total_years >= max(2.0, 0.8*req_years)`) or `<= 0.30`. **Severe false-low hazard**: if domain classifier misroutes a true Senior CV to `< 0.40`, `experience_score` slams to `38.0`.
5. **Experience Mandatory Gate Bug ([score_engine.py:186-202](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/score_engine.py#L186-L202))**:
   - Checks `total_years` against `required_experience_years` (`EPSILON=0.05`) ONLY when `level_requirement_mode == "REQUIRED"`, **ignoring `relevant_years` and ignoring `ADVISORY` JDs** (`EC-EX-01, EC-EX-02, EC-EX-03` all FAIL!).
6. **Temporal Decay & Career Velocity ([temporal_engine.py:41-205](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/temporal_engine.py#L41-L205))**:
   - Skill recency: `w(t) = max(0.45, exp(-0.12 * delta_years))` for `delta_years > 1` (`0.85` if un-dated). Scales skill score weakly via `(0.85 + 0.15 * w_rec)` — zero decay on work experience tenure (`EC-EX-10`).
   - Career Velocity (`1.05` STEADY_GROWTH, `1.10` FAST_TRACK if `promotions >= 2 and span <= 4`): **purely diagnostic metadata; never multiplies `exp_score`**.

---

## 4. Pillar 3 — Education Matching Formulas ([generic_matcher.py:2138-2550](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/generic_matcher.py#L2138-L2550))

1. **Degree Hierarchy (`L1466-1495`)**: `Doctorate=5, Master=4, Bachelor/Engineer=3, Associate/Vocational=2, HighSchool=1` (`100`% ratio `degree_score = min(1.0, best_cand / req_degree)`).
2. **Major Tiers (`L2444-2477`)**: `EXACT` (`1.00`), `ADJACENT` via discipline graph (`0.85`) or raw cosine `>= 0.78` -> `0.80` (`L2462-2464`) or unmapped `>= 0.60` (`L2470-2471`), `INCOMPATIBLE` (`0.20`). Passes major check if `best_sim >= 0.55`.
3. **Education Synthesis (`L2487-2510`)**:
   - Compatible/Adjacent with GPA: `0.35 * degree_score + 0.45 * best_sim + 0.20 * gpa_score (+ 0.03 honors)` (`L2495-2501`).
   - Without GPA: `0.40 * degree_score + 0.60 * best_sim` (`L2504`).
   - **Defect 1 — Over-Credentialed Wrong Major (`L2488-2492`, `EC-ED-02`)**: When `best_major_tier == "INCOMPATIBLE"`, Master's (`degree >= 4`) gets `0.55 * degree_score = 55.0` vs Bachelor's `0.40 * degree_score = 40.0`!
   - **Defect 2 — `major=None` Gate Bypass (`L2438-2439, L2526`, `EC-ED-06`)**: If CV lists `degree="Bachelor"` with `major=None`, `best_major` stays `None` and `L2526` (`if job_has_edu_req and best_major and not major_passed`) skips major failure entirely!
   - **Defect 3 — Missing Education (`L2364-2390`, `EC-ED-05`)**: When `educations=[]` and `req_degree_level==0` (only keyword `"bachelor"` or `"chuyên ngành"`), emits `FAIL` or `NOT_APPLICABLE`, never `UNKNOWN` (Decision C).
   - **Defect 4 — Experience Waiver Absent (`Decision A`, `EC-ED-04`)**: Zero code exists to waive degree/major mismatches using extensive verified relevant experience.

---

## 5. Pillar 4 — Certificate & Language Formulas ([generic_matcher.py:2737-2926](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/generic_matcher.py#L2737-L2926), [language_matcher.py:161-551](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/language_matcher.py#L161-L551))

1. **Certificate Matching (`_match_certificates`)**:
   - When `req_certs` is empty -> `score = 1.0`.
   - Exact option match (`1.0`), `EQUIVALENCES` (`0.95`), same cert domain (`0.15`, `FAIL`), semantic `best_sim >= 0.82` (`0.15`, `FAIL`).
   - **Critical Defects**:
     - `CandidateCertificate` schema ([matching.py:62-64](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/schemas/matching.py#L62-L64)) lacks any `expiry_date` / `issue_date` field -> expired certificates always pass (`EC-CL-03` P0 fail).
     - `EQUIVALENCES` (`L2773-2791`) contains invalid cross-vendor substitutions: equates `docker certified associate` to `AWS Certified Solutions Architect` (`L2781`), `pmp` to `six sigma` (`L2785`), and `google data analytics` to `power bi` / `tableau` (`L2787`) at credit `0.95` (`EC-CL-04/05`).
2. **Language Matching (`language_matcher.py`)**:
   - Strict language-code isolation (`cand.lang_code == job_req.lang_code`, `L391`) prevents Japanese (`JLPT N1`) matching English (`EC-CL-02`).
   - Standardized tiers `1..6` map IELTS/TOEIC/TOEFL/JLPT/HSK/TOPIK/CEFR/Qualitative scales (`L276-308` & `L28-95`).
   - **Cross-scale edge**: Both `TOEIC 800` (`tier=4`) vs `IELTS 6.5` (falls into `tier=4`, `>=5.5`, `L281-294`) and `"Fluent English"` (`tier=5`, `QUALITATIVE`) pass `IELTS 6.5` without checking whether an *official exam certificate* vs self-reported fluency was mandated (`EC-CL-10`), and an unspecified IELTS score defaults to `0.0` FAIL (`L414`) rather than `UNKNOWN`.
3. **Pillar 4 Blend (`generic_matcher.py:175-193`)**: `0.50 * lang + 0.50 * cert` (or `0.70 / 0.30` when no cand certs, optional cert req, and `lang >= 0.85`).

---

## 6. Neural Embedding, Late Interaction, Anti-Inflation & LLM Adjudicator Audit

1. **Bi-Encoder Model & Training Provenance ([semantic.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/semantic.py#L36-L155), [fine_tuned_embedder/README.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/models/fine_tuned_embedder/README.md#L1-L186))**:
   - Base: `keepitreal/vietnamese-sbert` (`PhoBERT`, `768`-dim mean pooling, `max_seq_length = 256`), fine-tuned with `CoSENTLoss` on `9,062` synthetic `[CONTEXT] ... [CONTENT] ...` examples (`README.md:7-186`).
   - **Provenance & Reproducibility Gap**: Neither the `9,062`-pair training dataset nor the training/split scripts exist in the repository. Only two summary eval CSVs remain: `InDomain_Val` (`epoch 1->3: pearson=0.9797->0.9854, spearman=0.5624->0.5535`) and `similarity_evaluation_results.csv` (`epoch 1->4: pearson=0.6475->0.7211, spearman=0.6522->0.7256`).
   - **Self-Reported Anisotropy Smoking Gun (`README.md:171-185`)**: The model card's own 3-sentence demo prints cosine `0.8127` between `CNC Manufacturing` and `Google Search Ads`, `0.8104` between `CNC` and `Sales Manager`, and `0.9388` between `Google Ads` and `Sales Manager`.
2. **ColBERT / Late Interaction ([late_interaction.py:19-105](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/late_interaction.py#L19-L105))**:
   - Takes `<= 8` JD clauses and `<= 15` CV passages, embeds each via `semantic_matcher.embed_batch()` (single 768-dim mean-pooled vector per clause/passage), and averages row maxima. It does **not** perform ColBERT token-level MaxSim and inherits full Bi-Encoder anisotropy (keyword-soup ICU CV scores `0.838`, `EC-GT-12`).
3. **Wikidata Anti-Inflation Auditor ([fraud_auditor.py:36-168](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/fraud_auditor.py#L36-L168))**:
   - Loads `48` static technology years from `wikidata_entity_timeline.json` (no live Wikidata queries). Detects anachronisms (`EC-GT-03`), **but** executive scope check (`exec_sim < 0.35`, `L111`) fails completely in production because raw cosine against `_EXEC_SCOPE_PROTOTYPE` reaches `0.8588` on a 1-person WordPress blog (`EC-EX-07`), and `evidence_confidence` has zero score impact.
4. **LLM Adjudicator ([llm_adjudicator.py:114-253](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/llm_adjudicator.py#L114-L253), [matching_engine.py:38-99](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/matching_engine.py#L38-L99))**:
   - Triggers in Step 2.5 when `45.0 <= base_score <= 82.0` or `has_borderline_skills`. Post-clamp:
     $$\Delta_{\text{Step2.5}} = \text{clip}\left(0.5 \cdot \text{impact} + (\text{clip}(\text{depth},0.95,1.05)-1.0)\cdot 0.30 \cdot \text{exp\_score} - 1.5\mathbb{I}_{\text{unconfirmed}}, -3.0, +3.0\right)$$
   - **Bypasses & Fragility**: Step 1 `judge_skill_transfer` alters `base_score` outside the `[-3.0, +3.0]` bound (`+8.52` observed on `HF-14631__KAG-25846894` -> `+10.47` total delta); `temperature=0.0` is undermined by transient API `503`/`429` errors with zero retries (`_quota_exhausted = True` permanently disables adjudication on first `429`); raw JD/CV strings are embedded unsanitized inside user prompt lines `261-305`.

