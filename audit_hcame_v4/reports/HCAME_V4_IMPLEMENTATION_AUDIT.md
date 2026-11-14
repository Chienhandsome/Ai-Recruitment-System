# H-CAME V4 Implementation Audit Report

**Audit Target**: `ai-service` H-CAME V4 CV–JD Matching Pipeline & End-to-End Integration (`backend/`, `frontend/`, `ai-service/`)  
**Scope & Immutability**: Read-only code/data audit; **zero** production files outside `audit_hcame_v4/` were modified. All claims trace strictly to source files, schemas, artifacts, and executions verified in this audit session.

---

## 1. Executive Summary & Architectural State

H-CAME V4 is implemented in Python/FastAPI inside `ai-service` as a 4-pillar hybrid rule-plus-neural matching system (`Skills`, `Experience`, `Education`, `Other = Certificate & Language`) orchestrated by [matching_engine.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/matching_engine.py#L21-L166). While the service interfaces (`POST /api/v1/matching/evaluate` in [matching.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/api/routes/matching.py#L11-L27) and RabbitMQ worker [evaluation_worker.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/workers/evaluation_worker.py#L44-L100)) are wired end-to-end with the NestJS backend (`@nestjs/core ^11.0.1`, `@prisma/client ^6.4.0`), PostgreSQL (`Prisma`), and Next.js frontend (`next ^16.2.11`, `react 19.2.4`), the implementation suffers from **four systemic architectural defects**:

1. **Cross-Layer Contract Drift (Decision B & C)**: [score_engine.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/score_engine.py#L255-L260) disables score capping (`mandatory_score_cap = None`), whereas backend tests ([applications.consumer.spec.ts](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/backend/src/modules/applications/applications.consumer.spec.ts#L66)) expect `mandatory_score_cap: 74` and frontend UI ([CandidateScoringWorkspace.tsx](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/frontend/src/components/recruiter/CandidateScoringWorkspace.tsx#L406)) contains dormant cap-warning banners ([L1490-L1506](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/frontend/src/components/recruiter/CandidateScoringWorkspace.tsx#L1490-L1506)). Meanwhile `JobPosting.rejectOnMissingMandatory` ([schema.prisma](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/backend/prisma/schema.prisma#L520)) is ignored by [applications.consumer.ts](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/backend/src/modules/applications/applications.consumer.ts#L104-L130), which also defaults missing `mandatory_status` to `'PASS'` ([L125](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/backend/src/modules/applications/applications.consumer.ts#L125)), echoed by [CandidateEvaluationModal.tsx](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/frontend/src/components/recruiter/CandidateEvaluationModal.tsx#L783).
2. **Severe Embedding Anisotropy (Uncalibrated Cosine Collapse)**: The local Bi-Encoder ([fine_tuned_embedder](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/models/fine_tuned_embedder/README.md#L1-L186)) collapses arbitrary cross-industry pairs into high cosine similarities (`~0.81–0.94`), invalidating raw cosine thresholds across skill transfer, semantic education matching, late interaction, and executive scope fraud checks.
3. **Diagnostic-Only V4 Modules & Broken Guardrails**: `Career Velocity` ([temporal_engine.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/temporal_engine.py#L130-L205)) and `Anti-Inflation Auditor` ([fraud_auditor.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/fraud_auditor.py#L47-L152)) never influence final scores; `"ColBERT Late Interaction"` ([late_interaction.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/late_interaction.py#L19-L88)) is actually clause-level Bi-Encoder pooling; Experience-based Education Waiver (Decision A), Certificate Expiration, and Missing-Data `UNKNOWN` status (Decision C) are unimplemented.
4. **LLM Bypass of ±3.0 Score Bounds**: Although [matching_engine.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/matching_engine.py#L50-L70) clamps `adjudicate()` adjustments to `[-3.0, +3.0]`, Step 1 (`GenericMatchingEngine`) invokes [judge_skill_transfer()](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/transferable_skills.py#L533-L558) upstream inside skill scoring, shifting `base_score` by up to `+8.52` pts (`+10.47` pts total observed).

---

## 2. Repository Inventory & Matching Module Architecture

### 2.1 Active AI Service Modules vs. Legacy Artifacts
Within `ai-service/app/services/matching/`, there are **14 active Python files**:
- Orchestration & Scoring: `matching_engine.py` (171 lines), `generic_matcher.py` (2,929 lines), `score_engine.py` (358 lines)
- Skill & Taxonomy Engines: `transferable_skills.py` (683 lines), `knowledge_graph.py` (330 lines), supported by [normalizer.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/utils/normalizer.py#L1-L184)
- V4 Neural / Temporal / Fraud / Language Subsystems: `semantic.py` (279 lines), `late_interaction.py` (132 lines), `temporal_engine.py` (221 lines), `fraud_auditor.py` (172 lines), `experience_level_evaluator.py` (403 lines), `language_matcher.py` (551 lines), `llm_adjudicator.py` (309 lines)
- Explainability: `explainability_engine.py`, `summary_generator.py`, `__init__.py`

Two static JSON knowledge bases exist in `ai-service/app/data/`:
- [esco_taxonomy_compact.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/data/esco_taxonomy_compact.json): `15` domains, `52` subdomain_rules, `5` domain_compatibility blocks, `101` discrete_entities.
- [wikidata_entity_timeline.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/data/wikidata_entity_timeline.json): `48` hard-coded technology release years (e.g., `chatgpt: 2022`, `gpt-4: 2023`, `claude: 2023`).

Stale compiled `__pycache__/*.pyc` artifacts from removed v3 modules (`education_matcher`, `experience_matcher`, `project_matcher`, `skills_matcher`) remain on disk inside `ai-service/app/services/matching/__pycache__/`, confirming prior consolidation into the monolithic 2,929-line `generic_matcher.py`.

---

## 3. 6-Tier Component Maturity Classification Matrix

Per audit taxonomy (`Implemented`, `Partially Implemented`, `Document Only`, `Implemented but Untested`, `Tested but Not Validated`, `Experimentally Validated`):

| Component | Module / Location | Maturity Tier | Empirical Status & Exact Gaps |
| :--- | :--- | :--- | :--- |
| **Skill Exact & Alias Match** | `generic_matcher.py:428-532`, `normalizer.py:11-146` | **Tested but Not Validated** *(Validated in Track 3)* | Solid boundary checks for `ReactJS`/`Golang`/`CSKH` (`EC-SK-01` PASS) and token-collision guard `C`/`Java`/`Go` (`EC-SK-02` PASS). However, `CANONICAL_SKILLS` covers only **51** IT/office-centric terms (`normalizer.py:133-146`), creating severe IT recall bias. |
| **Fuzzy Skill Matching** | `normalizer.py:173-181` | **Tested but Not Validated** | Uses `rapidfuzz.fuzz.WRatio` (`score_cutoff=85.0`) only over the 51 `CANONICAL_SKILLS`; non-IT skills bypass fuzzy normalization entirely. |
| **Skill Negation & Currently-Learning Filter** | `generic_matcher.py:367-465` | **Partially Implemented** | Filters negation phrases in skills & descriptions (`EC-SK-02`), **fails** on `"Đang học Docker"` (`EC-SK-10` awarded `0.82` transferable credit!) and fails passive mentions like `"Biết sơ qua"` (`EC-SK-11` -> `91.2`, `PASS`). |
| **Unverified Claim vs. Usage Evidence** | `generic_matcher.py:479-532, 1120-1166` | **Partially Implemented** | Context search catches passive wording only if skill isn't already in `skills[]`; claims listed in `skills[]` with zero work experience receive `97.75` (`EC-SK-12` FAIL). |
| **Curated Directed Transferable Skills** | `transferable_skills.py:75-202, 592-680` | **Experimentally Validated** *(Rules)* / **Partially Implemented** *(Runtime)* | Directed pairs (e.g., `K8s -> Docker` `0.95` DOWNWARD vs `Docker -> K8s` `0.65` UPWARD, `EC-SK-03/04`) work when matched explicitly, **but** when cluster/rule misses, Step 3 vector fallback triggers raw cosine collapse or non-deterministic LLM calls (`EC-SK-16`). |
| **Dynamic Skill KG** | `knowledge_graph.py:131-326` | **Tested but Not Validated** | `get_transferability()` applies thresholds `0.85` (discrete) / `0.76` (general) on uncalibrated cosine scores when `domain_compat >= 0.70`, awarding up to `0.70 * cos` partial points to missing mandatory skills (`generic_matcher.py:813-821`). |
| **Experience Overlap Union & Relevance** | `generic_matcher.py:1203-1464`, `experience_level_evaluator.py:276-352` | **Partially Implemented** | `_calculate_total_years()` properly merges overlapping intervals (`EC-EX-03`), **but** mandatory experience gate in `score_engine.py:186-202` checks **`total_years` instead of `relevant_years`**, and `_calculate_skill_years()` sums raw role months without interval merging (`EC-EX-01, EC-EX-02` FAIL). |
| **Intern & Freelance Experience Caps** | `generic_matcher.py:1296-1297, 1389-1396` | **Partially Implemented** | Freelance `0.76` multiplier works (`EC-EX-04` PASS). Intern `0.40` cap on `exp_score` leaves `overall_score=82.0 HIGH` uncapped (`EC-EX-05` FAIL) because `score_engine.py` has no experience gate failure for intern-only Senior applicants. |
| **Temporal Recency Decay** | `temporal_engine.py:41-121` | **Tested but Not Validated** | Exponential decay `max(0.45, exp(-0.12 * delta_years))` reduces skill score only by `0.85 + 0.15 * w_rec` (max `-8.25%` skill penalty) and **does not decay stale work experience tenure** (`EC-EX-10`: 8-yr gap still scores `96.03 HIGH`). |
| **Career Velocity (`1.05x`/`1.10x`)** | `temporal_engine.py:130-205` | **Document Only** *(for Scoring)* / **Implemented** *(Metadata)* | Computes `velocity_score` (`1.05` STEADY_GROWTH / `1.10` FAST_TRACK) cleanly, **but it is never multiplied into `exp_score` or `overall_score`** (`generic_matcher.py:141,229` passes it strictly as explanation metadata). |
| **Education Degree & Major Matching** | `generic_matcher.py:2341-2550` | **Partially Implemented** | Distinguishes degree level & major compatibility (`EC-ED-01/03/07`), **but** (a) incompatible Master's outscores incompatible Bachelor's (`55.0` vs `40.0`, `EC-ED-02`), (b) `major=None` skips major check completely (`EC-ED-06` P0 bug!), and (c) **Experience-based Waiver (Decision A) is absent** (`Document Only`). |
| **Certificate & Language Matching** | `generic_matcher.py:2737-2926`, `language_matcher.py:261-551` | **Partially Implemented** | Strong language test-identity isolation (`EC-CL-01/02/07/09/10`), **but** Certificate expiration (`expiry_date`) is completely absent from `CandidateCertificate` schema (`schemas/matching.py:62-64`, `EC-CL-03` P0 fail), and `EQUIVALENCES` (`L2773-2791`) equates unrelated vendor certs (`Docker Certified Associate` == AWS Solutions Architect; `Six Sigma` == `PMP`, `EC-CL-04/05`). |
| **Bi-Encoder Semantic Matcher** | `semantic.py:19-279`, `models/fine_tuned_embedder` | **Implemented / Experimentally Invalidated** | Model loads (`keepitreal/vietnamese-sbert` + `CoSENTLoss`), `256`-token truncation (`L85`), caches vectors (`LRU=4096`), **but training scripts & raw `9,062`-pair dataset are missing from repo**, and uncalibrated embeddings hurt matching accuracy across all 5,364 real pairs (`rho` drops `0.6694 -> 0.6045`). |
| **ColBERT / Late Interaction** | `late_interaction.py:13-132` | **Misnamed / Partially Implemented** | Computes `(1/\|JD\|) * sum max cosine` over **mean-pooled 256-token Bi-Encoder sentence vectors** (`<=8` JD clauses x `<=15` CV passages), **NOT** ColBERT token-level late interaction. Due to cosine collapse, keyword-soup CVs score `0.838` (`EC-GT-12`). |
| **Cross-Encoder Reranker** | N/A | **Not Implemented** (`Missing`) | Zero cross-encoder modules or dependencies exist anywhere in `ai-service`. |
| **LLM Adjudicator** | `llm_adjudicator.py:91-309`, `matching_engine.py:35-101` | **Implemented but Unstable / Contract-Broken** | Live probe (`gemini-3.1-flash-lite`) succeeded on 3/25 calls before hitting `429` (`15 RPM` free-tier exhaustion) & `503` errors. Zero retry logic, permanently disables itself on single `429` (`_quota_exhausted = True`), unsanitized prompt injection risk, and Step 1 `judge_skill_transfer` breaks `±3.0` point clamp (`+10.47` pts observed). |
| **Wikidata Anti-Inflation Auditor** | `fraud_auditor.py:26-172`, `wikidata_entity_timeline.json` | **Partially Implemented / Defeated** | Detects anachronisms against **48 static entities** (not live Wikidata API; `EC-GT-03`), **but** confidence penalty never reduces `overall_score`, and executive title inflation check (`exec_sim < 0.35`, `L111`) is blinded by cosine collapse (`0.8588` raw cosine on WP blog, `EC-EX-07` FAIL). |
| **Mandatory Gate & Policy A/B/C** | `score_engine.py:116-260` | **Partially Implemented (Policy Drift)** | Orthogonal gate tracks `PASS` / `CONDITIONAL_PASS` / `FAIL` / `NOT_APPLICABLE`. **Decision A** (waiver) missing; **Decision B** (score cap) removed (`mandatory_score_cap = None`, driving 83.2% of Track 1A false-highs); **Decision C** (`UNKNOWN`) missing (`educations=[]` -> `FAIL`, missing work dates -> `0.0` yrs `NOT_APPLICABLE`, backend/frontend default `?? 'PASS'`). |

---

## 4. End-to-End Integration & Cross-Layer Contract Drift

1. **Decision B Score Cap Drift**:
   - `ai-service/app/services/matching/score_engine.py:257`: `mandatory_score_cap = None` (and [test_scoring_policy.py:39-50](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/tests/unit/test_scoring_policy.py#L39-L50) still retains the legacy function name `test_mandatory_gap_caps_score_and_breakdown` while asserting `None`).
   - `backend/src/modules/applications/applications.consumer.spec.ts:66,172`: Unit specs mock and assert `mandatory_score_cap: 74`.
   - `frontend/src/components/recruiter/CandidateScoringWorkspace.tsx:406,1490-1506`: Renders amber warning `"TỔNG ĐIỂM ĐƯỢC GIỚI HẠN DO THIẾU KỸ NĂNG BẮT BUỘC"` only when `mandatoryScoreCap != null && rawTotalPts > overallScore` — unreachable dead UI under current `ai-service`.
2. **Unused Job Policy Flag & Default PASS Bias (Decision C)**:
   - `backend/prisma/schema.prisma:520`: `JobPosting.rejectOnMissingMandatory Boolean @default(true)` is persisted in PostgreSQL, set via `jobs.service.ts:183,871`, yet never read in `applications.consumer.ts`.
   - `backend/src/modules/applications/applications.consumer.ts:125`: `mandatory_status: validatedResult.mandatory_status ?? 'PASS'`.
   - `frontend/src/components/recruiter/CandidateEvaluationModal.tsx:783`: `const mandatoryStatus = scoringDetails.mandatory_status || (aiResult?.mandatoryStatus as any) || "PASS"`.
   - `ai-service/app/services/matching/matching_engine.py:136`: `mandatory_status=final_scores.get("mandatory_status", "PASS")`.
3. **Database Column Naming Drift**:
   - `backend/src/modules/applications/applications.consumer.ts:109` stores AI Pillar 4 (`other_score`, containing Certificates & Languages) inside Prisma `AiMatchingResult.projectScore` ([schema.prisma](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/backend/prisma/schema.prisma#L904)) because Prisma lacks an `otherScore` column, while [CandidateEvaluationModal.tsx:779](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/frontend/src/components/recruiter/CandidateEvaluationModal.tsx#L779) reads `aiResult?.otherScore ?? aiResult?.projectScore`.
4. **Job Language Schema Synced in Recent Migration**:
   - Contrary to stale documentation (`SYSTEM_RESEARCH_AUDIT.md:86`), Prisma migration `20261113120000_add_job_languages_and_education_gpa` added `JobLanguage` ([schema.prisma:546,638-647](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/backend/prisma/schema.prisma#L638-L647)) and `Education.gpa`/`gpaScale` ([L819-820](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/backend/prisma/schema.prisma#L819-L820)), and [evaluation-payload.builder.ts:329](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/backend/src/modules/evaluation/evaluation-payload.builder.ts#L329) now forwards `required_languages` to `ai-service`.

---

## 5. Design System & Typography Audit (`.agents/AGENTS.md`)

Comparing `.agents/AGENTS.md` (Primary `#2563EB`, Secondary `#EFF6FF`, Tertiary `#3B82F6`, Neutral Dark `#1F2937`, Typography `Inter` / `font-sans`) across `frontend/src/`:
- **CSS Token Compliance**: [globals.css:10-20,59](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/frontend/src/app/globals.css#L10-L59) correctly defines `--primary: #2563eb`, `--secondary: #eff6ff`, `--tertiary: #3b82f6`, `--neutral: #1f2937`, and `--font-sans: 'Inter', ui-sans-serif, system-ui, sans-serif`.
- **Root Font Loading Mismatch**: [layout.tsx:2,7-15,30](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/frontend/src/app/layout.tsx#L2-L30) imports and applies `Geist` and `Geist_Mono` (`--font-geist-sans`, `--font-geist-mono`) via `next/font/google` and never loads `Inter`, overriding the `Inter` requirement in practice.
- **Off-Palette Color Drift in Components**: Repo-wide scan across `frontend/src/**/*.{tsx,ts,css}` found compliance tokens (`#2563EB`: `442`, `blue-`: `458`, `#1F2937`: `163`, `#EFF6FF`: `100`, `#3B82F6`: `11`, `font-sans`: `15`) alongside significant off-palette drift: `slate-` (`2,479`), `emerald-` (`349`), `purple-` (`37`), `indigo-` (`21`), and `violet-` (`12`) (e.g., [CandidateScoringWorkspace.tsx:431-434](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/frontend/src/components/recruiter/CandidateScoringWorkspace.tsx#L431-L434) styles Experience pillar cards in `emerald-*`).

---

## 6. Test Suite Verification Summary

Executing the existing `ai-service` pytest suite unmodified yielded:
- Command: `.\venv\Scripts\python.exe -m pytest tests --tb=short -q`
- Observed Result: **`227 passed, 2 warnings in 59.89s`**.
- Audit Interpretation: All 227 tests pass *relative to current code assumptions* (e.g., `test_scoring_policy.py` asserts `mandatory_score_cap is None` and ignores missing-data `UNKNOWN`, while `test_real_embedding_model.py` only tests 1 triad without calibration checks). Hence pytest validates code consistency, **not** multi-industry matching validity.

