# H-CAME V4 Comprehensive Audit & Multi-Industry Benchmark — Final Audit Report

**Audit Scope**: End-to-end forensic verification of CV–JD Matching in H-CAME V4 (`ai-service`, schema/frontend contracts, benchmarks, offline & live LLM execution).  
**Production Integrity**: Zero modifications applied to production code, frontend, backend, unit tests, or repository datasets (`0` files modified outside `audit_hcame_v4/`).  
**Baseline Test Health**: Existing `ai-service` pytest suite passes (`227 passed, 2 warnings in 59.89s`), yet fails to catch critical policy, cross-industry, calibration, and cross-layer contract failures documented below.

---

## 1. Executive Readiness Verdict

> [!CAUTION]
> **PRODUCTION READINESS VERDICT: NOT READY FOR MULTI-INDUSTRY PRODUCTION (V4 AS-DEPLOYED)**  
> H-CAME V4 as currently deployed (`score_engine.py`, `generic_matcher.py`, `semantic.py`, `fraud_auditor.py`, `llm_adjudicator.py`) contains **`8` P0 critical defects**, actively **degrades** continuous score correlation and ranking below a simple Rule-Only baseline (`B1_RULE_NO_EMBED` `rho = 0.6694` vs. `V4` `rho = 0.6045`, `B0_TFIDF` `rho = 0.7170`), misclassifies `5.82%` (`Test 6.96%`) of `FAIL` candidates as `HIGH >= 75` because Decision B caps are disabled (`mandatory_score_cap = None`), and fails `20 / 58` targeted edge cases.  
> **RECOMMENDED RELEASE PATH**: Ship **`V4.1` Hybrid Integration** (`Exp-1` rule/gate/schema/fraud fixes + `Exp-2` Dev+Val All-but-the-Top embedding debiasing `rho = 0.7085` + `Exp-3` balanced multi-industry taxonomy + decoupled lexical/re-calibrated internal relevance thresholds), gated behind re-verifying Track 1A before production cutover.

---

## 2. Prioritized Risk & Finding Register (`P0 / P1 / P2`)

### 2.1 `P0` Critical Severity (Blockers — Direct Wrong Hiring Gate / Safety Defects)

1. **`P0-1` Mandatory Score Cap Disabled (`mandatory_score_cap = None`)**: [score_engine.py#L257](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/score_engine.py#L257) nullifies Decision B, allowing `247 / 297` (`83.2%`) of Track 1A False-Highs, `19 / 39` Track 2 mismatches, `EC-GT-02` (`90.56 HIGH`), and `EC-GT-11` (`100.0 HIGH`) to display `HIGH` on `FAIL` candidates, rendering [CandidateScoringWorkspace.tsx#L406](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/frontend/src/components/recruiter/CandidateScoringWorkspace.tsx#L406) warning UI dead code.
2. **`P0-2` Severe Bi-Encoder Anisotropy Hurts Ranking Over Rule-Only**: Raw `fine_tuned_embedder` collapses unrelated domain cosines to `0.81–0.94` (`B2_EMBEDDING_ONLY` `mean = 96.41, False-High = 99.67%, IT rho = 0.0159`), degrading `B1 -> V4` (`rho: 0.6694 -> 0.6045`, `False-High: 1.20% -> 5.82%`, `Tier D: 30.54 -> 42.24`). Fixed cleanly in `Exp-2` (`Test rho = 0.7085, NDCG@10 = 0.9007, Tier D = 29.62`) via Dev+Val `All-but-the-Top` PCA debiasing (`top_k=3`).
3. **`P0-3` Experience Gate Checks Total Years Instead of Relevant Years (`EC-EX-01/02/03`)**: `score_engine.py:188-201` accepts `5` total yrs with `1` yr relevant (`EC-EX-01` `80.63 HIGH, PASS`), skips gating in default `ADVISORY` mode (`EC-EX-02` Pastry Chef `79.55 HIGH`), and misses overlapping parallel jobs (`EC-EX-03` `91.00 HIGH`).
4. **`P0-4` Missing Major Treated as Automatic Pass (`EC-ED-06`)**: [generic_matcher.py#L2513](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/generic_matcher.py#L2513) evaluates `if not best_major: major_passed = True`.
5. **`P0-5` Certificate Expiration Dropped Silently (`EC-CL-03`)**: [schemas/matching.py#L62-L64](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/schemas/matching.py#L62-L64) (`CandidateCertificate`) lacks `expiry_date` / `issue_date`, so expired credentials `PASS` at `100.0`.
6. **`P0-6` False Cloud Certificate Equivalences (`EC-CL-04`)**: Loose vendor substring mapping treats `Docker Certified Associate` as equivalent to mandatory `AWS Solutions Architect` (`PASS`, `other = 95.0`).
7. **`P0-7` Cross-Layer Null/Flag Contract Drift**: `JobPosting.rejectOnMissingMandatory` is ignored in AI scoring; `mandatory_status` defaults to `'PASS'` when `None` across Python/TS/React; backend unit tests assert `mandatory_score_cap = 74` while live code returns `None`.
8. **`P0-8` Over-Claimed `100%` Legacy Repository Benchmark**: Live execution disproves [ABLATION_BENCHMARK_REPORT.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/tests/industry-wide/ABLATION_BENCHMARK_REPORT.md#L1-L33): Track 2 `200-CV` scores `161 / 200` (`80.5%`, `39` mismatches), `mock_15_vn_it` scores `12 / 15`.

### 2.2 `P1` High Severity (Fairness, Accuracy, AI Guardrails & UX Parity)

1. **`P1-1` Unstructured Text Blindspot (`Track 1B` & Summary-Only CVs)**: When `work_experiences=[]` & `educations=[]` (`380 / 380` Track 1B), `B1` (`0.0950`) & `V4` (`0.2253`) lose `45%` weight budget vs. `B0_TFIDF` (`0.7304`).
2. **`P1-2` Diagnostic-Only Neural & Fraud Modules**: `LateInteraction` (`mean-pooled clauses`, NOT true token-level ColBERT MaxSim), `Career Velocity`, and `Wikidata Anachronism Auditor` (`EC-GT-03` flags `2` HIGH RISK anachronisms at `78.02 HIGH, PASS`) have `0` effect on scores.
3. **`P1-3` Scope Inflation Blindspot (`EC-EX-07`)**: Anisotropic cosine (`~0.93`) fails to trigger `fraud_auditor.py` `_EXEC_SCOPE_PROTOTYPE` (`flags=[], overall = 98.42 HIGH`).
4. **`P1-4` Non-Substitutable Skill & Learning Bypass (`EC-SK-10/11/12/16`)**: `"Đang học Docker"` matches via transfer `0.82`; passive `"Biết sơ qua"` & evidence-less `skills[]` lists `PASS`; `0.95` homologous cluster `PostgreSQL -> MySQL` gets downgraded to `0.82` -> `FAIL`.
5. **`P1-5` Wrong-Major Postgraduate Bonus (`EC-ED-02`)**: `Master Philosophy` beats `Bachelor Philosophy` (`55.0` vs. `40.0`) on an `Accounting` JD.
6. **`P1-6` Broad PM Certificate Bucket (`EC-CL-05`)**: `Six Sigma Black Belt` passes mandatory `PMP`.
7. **`P1-7` Decision C (`UNKNOWN`) Unimplemented (`EC-EX-06`, `EC-ED-05`)**: Missing fields collapse to `0.0` or `NOT_APPLICABLE` instead of `UNKNOWN`.
8. **`P1-8` Live LLM Bypass, Non-Determinism & Quota Latch**: Step 1 `judge_skill_transfer` bypassed Step 2.5 `±3.0` clamp (`+10.47` pts on `HF-14631`); Run 1 vs. Run 2 flipped `HIGH 75.61` <-> `MEDIUM 74.61` at `temperature=0.0`; `3/25` live calls succeeded before `_quota_exhausted = True` locked the worker; prompts use raw unsanitized f-strings.
9. **`P1-9` Non-IT False-High & Entry-Level Bias**: `IT` False-High is `1.13%` vs. `HR = 11.64%`, `Edu = 10.30%`, `Restaurant Mgmt = 23.08%`, `Logistics Tier D >=75 = 8.00%`; `Entry / Associate` carries `+10.00` pt upward bias (`fH = 7.98%` vs. `Senior 2.79%`).
10. **`P1-10` Cold-Start Latency**: Uncached CPU inference averages `6,411.10 ms` (`p95 = 7,871.46 ms`), threatening synchronous request timeouts.
11. **`P1-11` Frontend Design System Drift**: [layout.tsx](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/frontend/src/app/layout.tsx#L1-L39) loads `Geist` instead of mandated `Inter` (`AGENTS.md`), and components contain `2,479` `slate-*`, `349` `emerald-*`, and `37` `purple-*` non-compliant classes.

### 2.3 `P2` Moderate Severity
- **`P2-1` Temporal Recency Marginalized (`EC-EX-10`)**: `8`-year career gap accurately computes `recency = 0.45`, yet emits `exp = 97.77`, `overall = 96.03 HIGH`.
- **`P2-2` Stacked Threshold Coupling (`Exp-5`)**: Unrecalibrated `>= 0.60` internal experience threshold after `Exp-2` PCA debiasing falsely penalizes freelance/short descriptions (`EC-EX-04`: `exp = 17.66`, `IT rho = 0.1445`).

---

## 3. Direct Answers to Core Audit Questions (`1–8`) & Extended Governance (`9–13`)

1. **Q1 — Which components are truly implemented vs. document-only/untested?**  
   Rule matching, language normalization, transferable lookup, basic `EXPERIENCE`/`EDUCATION`/`CERT` gates, and Gemini Step 2.5 ±3 clamp exist in code (`Implemented / Partially Implemented`), whereas **token-level ColBERT MaxSim**, **Decision B caps (`mandatory_score_cap = None`)**, **Decision A waivers**, **Decision C `UNKNOWN`**, **scoring impact from Fraud/Velocity**, and **`rejectOnMissingMandatory` enforcement** are `Document Only`, `Bypassed`, or `Diagnostic Only`. See [HCAME_V4_IMPLEMENTATION_AUDIT.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/reports/HCAME_V4_IMPLEMENTATION_AUDIT.md).
2. **Q2 — Are scoring formulas logically and business-accurate?**  
   Partially. Core weights (`40 / 30 / 15 / 15`) and `82% / 18%` skill split work only when structured fields are populated. Critical logic errors break business validity: disabled gate caps (`EC-GT-02/11`), wrong-major postgraduate bonus (`EC-ED-02`), zero penalty on `HIGH RISK` anachronisms (`EC-GT-03`), `38.0` experience cliff on non-IT phrasing, and `+10.47` upstream LLM clamp bypass. See [HCAME_V4_FORMULA_AND_RULE_AUDIT.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/reports/HCAME_V4_FORMULA_AND_RULE_AUDIT.md).
3. **Q3 — Does H-CAME V4 work well across multiple industries?**  
   **No.** Across `12` sectors (`5,364` Track 1A pairs), `V4` Spearman spans `0.4938` (`Engineering`) and `0.5174` (`IT`) to `0.7796` (`HR`), while Non-IT generalist roles suffer severe False-High rates (`HR = 11.64%`, `Education = 10.30%`, `Accounting = 8.46%`) and cross-industry leakage (`Logistics Tier D >=75 = 8.00%`, `Restaurant Mgmt Tier D = 64.21`).
4. **Q4 — Is the system biased toward certain sectors (especially IT)?**  
   **Yes structurally, with a paradoxical AI failure mode.** Lexicons (`CANONICAL_SKILLS = 51`, `48` Wikidata timelines) are overwhelmingly IT-centric, giving IT the highest Gate AUROC (`0.9750`) and lowest False-High (`1.13%` vs. `6.27%` Non-IT). However, dense IT jargon triggers severe Bi-Encoder cosine anisotropy (`B2 IT rho = 0.0159`), causing V4's neural step to hurt IT rank correlation (`B1 0.6593 -> V4 0.5174`) even more than Non-IT. Also exhibits **`+10.00`-pt upward bias on Entry JDs** (`False-High 7.98%` vs. `Senior 2.79%`).
5. **Q5 — Do scores reflect true CV–JD fit?**  
   Unreliably on absolute calibration (`MAE = 12.11`, `ECE = 0.3412` on full 1A): unrelated cross-industry `TIER_D` pairs average `42.24` (`92.10 HIGH` in worst case `HF-11172`), while qualified CVs without structured `work_experiences[]` (`Track 1B`) flatten to `23.46–32.00` (`rho = 0.2253`).
6. **Q6 — Do AI components improve over simple baselines?**  
   **No in V4 (`rho = 0.6045` vs. `B1 = 0.6694`, `B0_TFIDF = 0.7170`; Test `NDCG@10 = 0.8741` vs. `B1 = 0.8918`); YES once debiased (`Exp-2` achieves `Test rho = 0.7085`, `NDCG@10 = 0.9007`, `MAE = 10.09`, `Tier D = 29.62`, beating `B1` across every held-out metric).**
7. **Q7 — What bugs make unqualified CVs score too high or qualified CVs too low?**  
   False-High drivers: disabled Decision B (`83.2%` of Track 1A False-Highs), anisotropic embedding inflation (`16.8%` `PASS` across wrong industries), `ADVISORY` exp gate skip (`EC-EX-02/03`), missing-major pass (`EC-ED-06`), undropped expired certs (`EC-CL-03`), false vendor cert equivalence (`EC-CL-04`), unpenalized fraud (`EC-GT-03`). False-Low drivers: `_match_experience` `38.0` binary cliff, rigid literal JD-title major checks (`EC-ED-08`), empty structured-array blindspot (`Track 1B`).
8. **Q8 — Which components most urgently need improvement?**  
   `(1)` `All-but-the-Top` embedding debiasing (`Exp-2`), `(2)` Re-enabling Decision B caps + `Exp-1` relevant-experience/cert/negation/fraud fixes (`55/58` edge pass), `(3)` Decoupling internal `>= 0.60` relevance/major gates from post-PCA cosine shrinkage, `(4)` Balanced multi-industry skills (`Exp-3`), `(5)` Structured fallback parser for narrative-only CVs (`Track 1B`).
9. **Q9 — Evaluation of Preserved Decisions A, B, and C:**  
   All three business rules remain valid with targeted refinements recommended for user sign-off in [HCAME_V4_IMPROVEMENT_EXPERIMENTS.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/reports/HCAME_V4_IMPROVEMENT_EXPERIMENTS.md) §5: scope Decision A via `JobPosting.allowExperienceWaiver` (`False` for licensed/regulated roles); enforce Decision B cap on displayed score/badge with optional `raw_competency_score` tie-breaker; implement Decision C `UNKNOWN` (`0.35–0.45` conservative prior + UI verification flag).
10. **Q10 — Can `Exp-5` be shipped directly without adjustment?**  
    No: naively stacking `Exp-1` + `Exp-2` drops Test `IT rho` to `0.1445` (`passMean = 46.58`) because `Exp-2` debiasing pulls cosines under `Exp-1`'s fixed `0.60` relevance cutoff. Re-calibrating internal thresholds resolves this cleanly.
11. **Q11 — Are repository benchmark claims reproducible?**  
    No: `200-CV` scores `161/200` (`80.5%`), not `100%`, and `mock_15_vn_it` scores `12/15`.
12. **Q12 — Is live Gemini adjudication reliable & deterministic?**  
    No: `3/25` live calls succeeded before quota exhaustion (`429`), Step 1 transfers bypass the `±3.0` limit by `3.5x`, and `temperature = 0.0` yielded conflicting tiers (`75.61 HIGH` vs. `74.61 MEDIUM`).
13. **Q13 — Complete Phased Remediation Roadmap:**  
    - **Phase 1 (`P0` Safety — Week 1)**: Re-enable Decision B cap in `score_engine.py`, add `expiry_date` to `CandidateCertificate`, fix `not best_major` bug, enforce `relevant_years` & overlap interval merge in `ADVISORY`/`STRICT` modes, strip false Cloud/PM cert equivalences, align API/DB/UI `rejectOnMissingMandatory` contract.
    - **Phase 2 (`P1` AI Debiasing & Calibration — Week 2)**: Integrate Dev+Val `All-but-the-Top` PCA (`top_k=3`) + `c_floor` scaling (`Exp-2`) **while keeping internal `rel >= 0.60` / major checks decoupled onto lexical+calibrated rules**; isolate non-substitutable skills & negation/learning blocks (`Exp-1`); add prose fallback when `work_experiences=[]`; add fraud/recency score deductions; clamp LLM Step 1+Step 2.5 combined delta to `±3.0` with prompt sanitization & circuit-breaker telemetry.
    - **Phase 3 (Cross-Industry & Frontend — Week 3)**: Expand balanced O*NET/ESCO multi-industry skill & academic taxonomy (`Exp-3`); pre-warm / batch-cache job embeddings at JD creation to eliminate `6.4s` cold latency; swap `Geist` -> `Inter` in `layout.tsx` and remediate non-compliant Tailwind colors; run full regression across Track 1A/1B/2/3 before `V4.1` sign-off.

---

## 4. Index of Companion Audit Reports

1. [HCAME_V4_IMPLEMENTATION_AUDIT.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/reports/HCAME_V4_IMPLEMENTATION_AUDIT.md) — Code reality classification (`1–6`), dead/bypassed paths, cross-layer drift, UI typography/palette check.
2. [HCAME_V4_FORMULA_AND_RULE_AUDIT.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/reports/HCAME_V4_FORMULA_AND_RULE_AUDIT.md) — Exact formula inspection across Sections 3.1–3.8 & Decisions A/B/C.
3. [HCAME_V4_MULTINDUSTRY_DATASET_REPORT.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/reports/HCAME_V4_MULTINDUSTRY_DATASET_REPORT.md) — 4-Track benchmark schema, zero-leakage validation, `n=48` manual IAA (`kappa = 1.0, QWK = 0.9341`), Track 1B structure.
4. [HCAME_V4_BENCHMARK_AND_METRICS.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/reports/HCAME_V4_BENCHMARK_AND_METRICS.md) — 7-model ablation ladder, Track 1A/1B/2 metrics, cold/warm latency, live LLM probe (`3/25`).
5. [HCAME_V4_EDGE_CASE_AND_ERROR_ANALYSIS.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/reports/HCAME_V4_EDGE_CASE_AND_ERROR_ANALYSIS.md) — `58` adversarial Track 3 cases (`38/58`), Track 1A `297` False-High / `39` False-Low forensics, Track 2 mismatches.
6. [HCAME_V4_CROSS_INDUSTRY_GENERALIZATION.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/reports/HCAME_V4_CROSS_INDUSTRY_GENERALIZATION.md) — `12` macro sectors, `36` job families, IT parity analysis, seniority & partial-CV robustness.
7. [HCAME_V4_IMPROVEMENT_EXPERIMENTS.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/reports/HCAME_V4_IMPROVEMENT_EXPERIMENTS.md) — Sandboxed `BASELINE` vs. `Exp-1..5` results & Business Decision A/B/C options.
8. [HCAME_V4_FINAL_AUDIT_REPORT.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/reports/HCAME_V4_FINAL_AUDIT_REPORT.md) — Executive synthesis, risk register, answers `1–13`, and remediation roadmap.

