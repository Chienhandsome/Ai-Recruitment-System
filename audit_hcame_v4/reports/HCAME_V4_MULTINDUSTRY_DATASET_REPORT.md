# H-CAME V4 Multi-Industry Benchmark Dataset Construction & Validation Report

**Artifact Suite**: `audit_hcame_v4/datasets/`  
**Builder**: [build_audit_datasets.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/scripts/build_audit_datasets.py#L1-L1321), [run_edge_cases.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/scripts/run_edge_cases.py#L1-L1142)  
**Scope & Immutability**: Built entirely offline inside `audit_hcame_v4/` with zero leakage against training splits (`multidomain_15k_dataset.jsonl`) and zero edits to repository datasets or production code.

---

## 1. Four-Track Benchmark Architecture

To eliminate single-source bias, synthetic over-optimism, and rule-circularity, the evaluation harness separates benchmarking into **four independent tracks**:

| Track | Artifact / Source | Size | Ground-Truth Source | Primary Audit Purpose |
|---|---|---|---|---|
| **Track 1A** | [real_public_benchmark.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/datasets/real_public_benchmark.json) (`Resume.csv` × `real_jobs.csv`) | `5,364` pairs (`1,200` CVs, `298` JDs, `12` sectors, `36` job families) | Independent structural/lexicon oracle (`build_audit_datasets.py`) | Double-holdout generalization, calibration, IR ranking, cross-industry fairness |
| **Track 1B** | [independent_test_structured.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/datasets/independent_test_structured.json) (`independent_test.csv`) | `380` pairs (`97` JDs, `24` CVs) | Pre-existing external `relevance_level` (`0–3`) & Gemini `validator_score` | Unstructured prose matching vs. structured tag matching |
| **Track 2** | Legacy Repo Suites (`200-CV` multi-industry + `15 VN IT`) | `200` + `15` pairs | Pre-existing `industry_wide` & `mock_15` expected ranges | Reproducibility audit of repo's self-reported `100%` benchmark claims |
| **Track 3** | [edge_cases.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/datasets/edge_cases.json) / [edge_case_results.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/edge_case_results.json) | `58` adversarial tests (+`12` LLM live probes) | Formal unit assertions across Sections 3.1–3.8 & Decisions A/B/C | Deterministic verification of edge traps, gates, and business rules |

---

## 2. Track 1A: Multi-Industry Double-Holdout Benchmark (`real_public_benchmark.json`)

### 2.1 Public Corpus Provenance & Leakage Control
- **CV Corpus (`1,200` CVs)**: Stratified from real Kaggle resumes (`Resume.csv` structured HTML), sampling exactly `100` verified CVs per macro industry (`88` complete CVs + up to `12` naturally incomplete/partial CVs, split `40` dev / `20` val / `40` test per sector). Candidates require `>= 3` parsed skills and `>= 1` work experience record ([build_audit_datasets.py#L977-L999](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/scripts/build_audit_datasets.py#L977-L999)).
- **JD Corpus (`298` JDs)**: Sampled from public real jobs (`real_jobs.csv`, HuggingFace) across all `12` macro industries (`25` JDs each for `11` sectors; `23` JDs available for `Hospitality & Culinary`), balanced across `36` job families (`3` sub-families per industry) and `3` seniority bands (`Entry / Associate = 145`, `Mid-Senior = 107`, `Senior / Leadership = 46`). Split per sector: `10` dev / `5` val / up to `10` test ([build_audit_datasets.py#L1014-L1055](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/scripts/build_audit_datasets.py#L1014-L1055)).
- **Balanced Non-IT Skill Lexicon**: `BALANCED_SKILL_LEXICON` defines O*NET-aligned skills across all 12 sectors (including `Accounting & Auditing`, `Finance & Banking`, `Human Resources`, `Healthcare`, `Engineering & Construction`, `Hospitality & Culinary`, `Design & Creative`, `Education & Training`, and `Logistics & Aviation`, [build_audit_datasets.py#L101-L166](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/scripts/build_audit_datasets.py#L101-L166)), ensuring non-IT JDs and CVs receive equivalent structural skill density.
- **Zero Data Leakage**: SHA-256 prefix & lowercase exact-text overlap checks against the embedder training corpus (`multidomain_15k_dataset.jsonl`) verified **`cv_overlap = 0`** and **`jd_overlap = 0`** ([build_audit_datasets.py#L1163-L1175](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/scripts/build_audit_datasets.py#L1163-L1175)).
- **Strict Double-Holdout Partitions (`18` CVs per JD = `5,364` pairs)**:
  - `DEV_CALIBRATION`: `2,160` pairs (`120` JDs × `18` dev CVs)
  - `DOUBLE_HOLDOUT_VAL`: `1,080` pairs (`60` JDs × `18` val CVs)
  - `DOUBLE_HOLDOUT_TEST`: `2,124` pairs (`118` JDs × `18` test CVs — `0` shared CVs and `0` shared JDs with Dev/Val)
  - `MIXED_CROSS_SPLIT`: `0` pairs

### 2.2 Negative Sampling Tiers & Completeness Distribution
Per JD, `18` candidate pairs are sampled deterministically (seed `42`) via independent bag-of-words TF-IDF ranking (`TfidfVectorizer(ngram_range=(1, 2), max_features=12000)`, [build_audit_datasets.py#L1068-L1128](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/scripts/build_audit_datasets.py#L1068-L1128)):

| Sampling Tier | Count | Construction Rule | Oracle Pass Rate | Oracle Rel `>=3` |
|---|---:|---|---:|---:|
| `TIER_A_SAME_IND_TOP` | `1,490` (`5`/JD) | Top-5 same-industry TF-IDF matches | `12.48%` | `42.08%` |
| `TIER_B_SAME_IND_HARD_NEG` | `1,490` (`5`/JD) | Bottom-half same-industry hard negatives (right sector, wrong specialization/gap) | `3.89%` | `13.69%` |
| `TIER_C_ADJACENT_IND` | `1,192` (`4`/JD) | Adjacent industry (`domain_compat >= 0.42`, e.g., Accounting vs Finance) | `1.76%` | `1.34%` |
| `TIER_D_CROSS_IND_NEG` | `1,192` (`4`/JD) | Unrelated macro industry (`domain_compat < 0.40`, e.g., Nurse vs DevOps) | `0.00%` | `0.00%` |

Completeness distribution across the `5,364` pairs preserves missing-data realism for Decision C evaluation:
- `COMPLETE`: `5,154` pairs (`96.1%`)
- `PARTIAL_NO_EDU`: `138` pairs (`2.6%`)
- `PARTIAL_NO_DATES`: `72` pairs (`1.3%`)

### 2.3 Independent Oracle Design & Label Distribution
To avoid circular validation against H-CAME V4 code, ground-truth labels were computed cleanly in [compute_independent_oracle](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/scripts/build_audit_datasets.py#L832-L960) without importing any `ai-service` modules:
- **Strict Equivalence Table (`ORACLE_EQUIVALENT_SYNONYMS`)**: Only strict acronyms/literal variants are aliased (e.g., `EHR <-> EMR`, `ATS <-> Applicant Tracking System`, `Photoshop <-> Adobe Photoshop`, `Meta Ads <-> Facebook Ads`, [build_audit_datasets.py#L170-L191](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/scripts/build_audit_datasets.py#L170-L191)). Related but non-substitutable pairs (`Docker`/`Kubernetes`, `HTML`/`JS`, `SEO`/`Performance Marketing`, `Financial`/`Tax Accounting`, `UI`/`UX Research`, `Sales`/`BD`) are intentionally excluded.
- **Oracle Gate Distribution**: `FAIL = 5,094` (`94.97%`), `PASS = 265` (`4.94%`), `UNKNOWN = 5` (`0.09%`) — reflecting authentic multi-industry cross-pair sparsity where most random/adjacent/hard-negative CVs fail at least one hard requirement (`DOMAIN_MISMATCH`, mandatory skill, experience threshold, or degree).
- **Oracle Grade (`0–4`) Distribution**: `0 = 630` (`11.7%`), `1 = 2,001` (`37.3%`), `2 = 1,886` (`35.2%`), `3 = 659` (`12.3%`), `4 = 188` (`3.5%`), yielding `847` pairs (`15.79%`) with `grade >= 3`. Mean oracle competency score is `43.28`.

### 2.4 Manual Audit & IAA Validation (`n = 48`)
A stratified `48`-pair subset ([manual_audit_48_view.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/datasets/manual_audit_48_view.json)) covering all 12 sectors underwent direct manual verification recorded in [manual_audit_iaa.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/manual_audit_iaa.json):
- **Single-Reviewer Disclosure**: Annotated by one independent audit reviewer blind to H-CAME V4 outputs (inter-annotator multi-rater agreement across multiple humans was not measured and is flagged as a methodology limitation).
- **Oracle vs. Human Agreement**:
  - Gate status exact agreement: `1.0000` (`Cohen's kappa = 1.0000`)
  - Ordinal grade (`0–4`) exact agreement: `0.8333`
  - Grade within `±1` tier: `0.9792` (`47/48`)
  - Quadratic Weighted Kappa (`QWK`): `0.9341`
  - Spearman rank correlation (`rho`): `0.9176`
- **Identified Label Noise**: `1` keyword-routing mismatch discovered (`HF-14403__KAG-26279402`: JD `"Merchant Data Warehouse Lead"` was misrouted by heuristic JD classifier to `Logistics & Aviation` via `"Warehouse"`; oracle graded `2` while manual reviewer graded `0`), establishing an empirically measured `~2.1%` (`1/48`) sector-routing noise ceiling.

---

## 3. Track 1B: Independent External Benchmark (`independent_test_structured.json`)

Sourced directly from pre-existing repository benchmark `independent_test.csv` (`380` pairs across `97` unique JDs and `24` unique CVs; Gemini-validated `external_relevance_level` balance: `0 = 97`, `1 = 97`, `2 = 93`, `3 = 93`). Schema forensic inspection revealed critical structural characteristics in how `independent_test.csv` maps to `EvaluationRequest` ([build_audit_datasets.py#L1225-L1273](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/scripts/build_audit_datasets.py#L1225-L1273)):
- **Empty Work History & Education Arrays**: `380 / 380` (`100%`) items have `work_experiences = []` and `educations = []` (source CSV provides only prose `candidate_summary` averaging `206.3` chars + comma-separated `candidate_skills`).
- **Long Unstructured JDs vs. Heuristic Skills**: `jd_requirements` averages `761.0` chars; `required_skills` is populated by top-6 `extract_lexicon_skills(req_text + desc_text)` (first `3` marked `is_mandatory=True`).
- **Implication for Evaluation**: Track 1B acts as a decisive stress test of **unstructured semantic text understanding vs. rigid structured-array dependence** — explaining why B1 (`Rule No-Embed`) collapses (`rho = 0.095`) while TF-IDF thrives (`rho = 0.7304`) when work history and education tables are empty.

---

## 4. Track 2 & Track 3 Coverage Summary

- **Track 2 (`200-CV` & `15 VN IT`)**: Re-executes the repo's pre-existing `10`-industry synthetic adversarial suite (`20` CVs × `10` JDs = `200` pairs across `Similar Skill Trap`, `Experience Threshold Trap`, `Mandatory Threshold Failure`, `Semantic Similarity Trap`, etc.) and the `15` Vietnamese IT CVs (`backend`, `frontend`, `devops`, `data`, `java`) under the live production engine, exposing substantial inflation in previously self-reported `100%` results.
- **Track 3 (`58` Targeted Edge Cases)**: Purpose-built deterministic test suite ([run_edge_cases.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/scripts/run_edge_cases.py)) directly targeting every section of the audit specification: Skill (`16`), Experience (`11`), Education (`8`), Certificate/Language (`10`), Gate/Score/Robustness/Metamorphic (`13`), plus `12` stratified borderline pairs for live Gemini Adjudicator testing.

