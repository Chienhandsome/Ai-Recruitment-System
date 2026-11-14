# H-CAME V4 Adversarial Edge-Case & Systematic Error Forensics Report

**Sources Verified**: [edge_case_results.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/edge_case_results.json) (`58` Track 3 test cases), [benchmark_summary.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/benchmark_summary.json) (Track 1A Error Forensics over `5,364` pairs), [track2_results.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/track2_results.json) (`200`-CV & `15`-VN-IT Track 2 suites).

---

## 1. Track 3 Adversarial Suite Summary (`38 / 58` Passed, `20 / 58` Failed)

Across `58` deterministic adversarial test cases targeting Sections 3.1–3.8 of the audit charter:
- **Passed Audit Expectation**: `38 / 58` (`65.5%`), including `metamorphic_skill_order_invariant = True` (`EC-SK-01` forward vs. reversed skill list both yield `overall = 95.18`).
- **Failed Audit Expectation**: **`20 / 58` (`34.5%`)**: **`P0 = 8`**, **`P1 = 11`**, **`P2 = 1`**.

### 1.1 All `20` Track 3 Failures Ranked by Severity

#### P0 Critical Failures (`8` Cases — Direct Gate / Decision / Equivalence Bugs)

| Case ID | Audit Trap | Expected Policy / Output | Observed V4 Output | Exact Root Cause in Code |
|---|---|---|---|---|
| `EC-EX-01` | `5` yrs total exp (`1` yr relevant vs `4.0` yrs req) | `FAIL` mandatory exp gate | **`PASS`**, `overall=80.63 HIGH`, `exp=35.43` | `score_engine.py:188-201` checks `total_experience_years`, ignoring `relevant_years` (`1.0 < 4.0`). |
| `EC-EX-02` | `4` yrs Pastry Chef vs `3.0` yrs Backend JD | `FAIL` exp gate & low exp | **`NOT_APPLICABLE`**, `overall=79.55 HIGH`, `exp=31.84` | No mandatory exp gate invoked when `level_requirement_mode="ADVISORY"`; `total_years >= req` accepted cross-domain years! |
| `EC-EX-03` | `3` concurrent jobs over `2` yrs vs `4.0` yrs req | Merge overlaps -> `2.0 < 4.0` `FAIL` | **`NOT_APPLICABLE`**, `overall=91.00 HIGH`, `exp=69.99` | Experience gate bypass under default `ADVISORY` mode leaves `2.0 < 4.0` unflagged (`overall=91.0 HIGH`). |
| `EC-ED-06` | `Bachelor`, `major=None` vs CS major req | `UNKNOWN` or `FAIL` major | **`NOT_APPLICABLE`**, `edu=50.0`, `overall=62.50` | `generic_matcher.py:2513` sets `major_passed = True` when `best_major` is missing (`not best_major`)! |
| `EC-CL-03` | Expired mandatory cert (`expiry_date=2020-01-01`) | Reject expired cert -> `FAIL` | **`PASS`**, `other=100.0`, `overall=70.00` | `schemas/matching.py:62-64` (`CandidateCertificate`) lacks `expiry_date` / `issue_date`; Pydantic drops field silently. |
| `EC-CL-04` | `Docker Certified Associate` vs mandatory `AWS Solutions Architect` | Non-equivalent -> `FAIL` | **`PASS`**, `other=95.0`, `overall=69.25` | `generic_matcher.py:_match_certificates` `EQUIVALENCES` merges distinct cloud/container vendors via loose substring matching. |
| `EC-GT-02` | Weights `other=0`, missing mandatory `CPA` & `IELTS` (Decision B) | Gate cap prevents `HIGH` | **`FAIL`**, **`overall=90.56 HIGH`**, `cap=None` | `score_engine.py:257` disables `mandatory_score_cap = None`; zero weight on `other` erases mandatory gate impact. |
| `EC-GT-11` | Extreme weights `100/0/0/0`, `0.5` yr vs `5.0` yrs exp req | Exp gate `FAIL`, capped score | **`PASS`**, **`overall=100.0 HIGH`**, `exp=43.08` | Both `level_requirement_mode="ADVISORY"` exp gate skip AND `mandatory_score_cap=None` allow `100.0 HIGH`! |

#### P1 High-Severity Failures (`11` Cases — Policy, Semantic & Guardrail Failures)

| Case ID | Audit Trap | Expected | Observed V4 | Root Cause |
|---|---|---|---|---|
| `EC-SK-10` | `"Chưa từng có kinh nghiệm Kubernetes"`, `"Đang học Docker"` | Both ~0 skill, hard missing | `FAIL`, `skills=24.05`, **`Docker` matched (`credit=0.82`)** | `NEGATION_PATTERNS` catches K8s, but `"Đang học Docker"` matches via `transferable_skills` fallback at `0.82` credit! |
| `EC-SK-11` | Passive `"Biết sơ qua"` PostgreSQL | Flag verification / no clean PASS | **`PASS`**, `skills=91.2`, **`overall=78.48 HIGH`**, `verify=False` | Context search regex fails to flag weak qualifier `"Biết sơ qua"`. |
| `EC-SK-12` | `Java`/`Kafka` in `skills[]` only, zero exp usage, `domain=0.15` | Penalize / flag unverified skills | **`PASS`**, `skills=97.75`, **`overall=78.42 HIGH`** | `skills[]` list claims bypass usage-evidence verification even with `domain_compatibility=0.15`. |
| `EC-SK-16` | `PostgreSQL -> MySQL` (`0.95` tier) & `React -> Vue.js` (`0.80` tier) | `CONDITIONAL_PASS` via `0.95` rule | **`FAIL`**, `MySQL credit=0.82`, `skills=82.54`, **`overall=87.46 HIGH`** | Dynamic similarity/penalty overwrites `0.95` cluster tier down to `0.82 < 0.85` threshold, tripping `FAIL` yet still scoring `87.46`. |
| `EC-EX-05` | Intern-only CV applying to Senior JD | Fail Senior exp gate | **`NOT_APPLICABLE`**, `exp=40.0`, **`overall=82.00 HIGH`** | Intern `0.40` cap reduces `exp=40.0` (as designed), but no gate fails & `overall` still hits `82.0 HIGH`! |
| `EC-EX-06` | Work exp with `start_date=None, end_date=None` (Decision C) | Emit `UNKNOWN` | **`NOT_APPLICABLE`**, `exp=52.98`, **`overall=85.89 HIGH`** | No `UNKNOWN` state exists (`score_engine.py` treats missing dates via neutral fallback/bypass). |
| `EC-EX-07` | `"VP of Engineering"` maintaining 1 WordPress blog | Fraud flags + score penalty | **`flags=[]`**, `exp=94.75`, **`overall=98.42 HIGH`** | `fraud_auditor.py:111` anisotropic cosine (`>= 0.35`) fails to flag scope inflation against `_EXEC_SCOPE_PROTOTYPE`. |
| `EC-ED-02` | `Master Philosophy` vs `Bachelor Accounting` | Wrong major `<=` Bachelor baseline (`40`) | `FAIL`, **`edu=55.0`** (`> 40.0` in `EC-ED-03`!) | Degree bonus (`+15`) is added unconditionally *after* major failure, rewarding higher irrelevant degrees over Bachelors (`55` vs `40`). |
| `EC-ED-05` | Empty `educations=[]` vs Bachelor CS required (Decision C) | Emit `UNKNOWN` | **`NOT_APPLICABLE`**, `edu=0.0`, `overall=55.0` | Missing education returns `NOT_APPLICABLE` (`edu=0.0`) rather than `UNKNOWN` when `ADVISORY`/unspecified gate path runs. |
| `EC-CL-05` | `Six Sigma Black Belt` vs mandatory `PMP` | Not equivalent -> `FAIL` | **`PASS`**, `other=95.0`, `overall=69.25` | Over-broad management cert bucket in `EQUIVALENCES` treats Six Sigma as PMP equivalent. |
| `EC-GT-03` | `PyTorch`/`React` claimed in `2008` | Anachronism flag reduces score | `2` HIGH RISK flags, `conf=0.56`, **`overall=78.02 HIGH, PASS`** | `fraud_auditor.py` only emits diagnostic `inflation_flags` and `evidence_confidence` — zero score penalty! |

#### P2 Moderate Failure (`1` Case)
- **`EC-EX-10` (8-yr career gap ending `2018`, zero recent work)**: `temporal_recency_score = 0.45` triggers accurately, yet **`experience_score = 97.77` and `overall = 96.03 HIGH` (`PASS`)** because `temporal_recency_score` has near-zero weight inside `_match_experience` score composition.

### 1.2 Notable Passing Tests Revealing Hidden Defect Patterns (`38` Passed)

Several tests passed their primary binary trap check yet exposed severe secondary defects in sub-metrics:

| Case ID | Test Passed? | Hidden Defect Exposed in Observed Output |
|---|---|---|
| `EC-SK-03` (`Docker` -> mandatory `Kubernetes`) | Yes (`FAIL`, `credit=0.65`) | Despite `mandatory_status=FAIL`, **no cap applied** -> emits **`overall=77.28 (HIGH)`**! |
| `EC-SK-05` (`HTML/CSS` -> `JS`), `EC-SK-06` (`SEO` -> `Perf Mktg`), `EC-SK-07` (`Fin` -> `Tax Acc`) | Yes (`FAIL`, `skills=0.0`) | Zero cap allows **`overall = 52.29 / 55.61 / 53.40 (MEDIUM)`** with missing core mandatory skill. |
| `EC-SK-04` (`K8s -> Docker`), `EC-CL-09` (`Certified Public Accountant -> CPA`) | Yes (`PASS` / `CONDITIONAL_PASS`) | Function properly; confirms downward rules (`0.95`) and alias resolution work when triggered. |
| `EC-EX-08` (Career progression), `EC-SK-14` (`temporal_recency=0.45`) | Yes (`velocity=1.05`) | Confirms `career_velocity` (`1.05`/`1.10`) is computed cleanly; exact impact on `exp_score` stays capped/marginal. |
| `EC-ED-08` (`Associate CS` vs `Bachelor CS`) | Yes (`FAIL`, `edu=40.0`) | Fails on the **wrong reason**: falsely fails **Major** (`"Computer Science != Software Developer"`) via weak keyword affinity instead of degree hierarchy! |
| `EC-GT-12` (Keyword-soup CV vs `ICU Nurse` JD) | Yes (`FAIL`, `overall=7.79`) | **`late_interaction_score = 0.838`** (high!) due to Bi-Encoder anisotropy on long unstructured CV clauses. |
| `EC-CL-01` (`IELTS 6.0` vs `6.5`), `EC-CL-02` (`JLPT N1` vs `English`), `EC-CL-07` (`TOEIC 800 -> B2`), `EC-GT-09` (JD language negation) | Yes (`FAIL` / `PASS`) | Confirms [language_matcher.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/language_matcher.py) handles cross-language isolation (`0.0`), CEFR mapping (`100.0`), and negated JD language traps (`PASS`). |

---

## 2. Track 1A Systematic Error Forensics (`5,364` Pairs)

### 2.1 False-High Errors (`297` Oracle-FAIL Pairs Scoring `>= 75.0 HIGH`)

Across `5,094` oracle `FAIL` pairs (`5.82%` false-high rate):
1. **Unenforced Gate Cap (`247 / 297 = 83.2%`)**: H-CAME V4 itself marked `mandatory_status = "FAIL"`, yet emitted `match_level = "HIGH"` (`>= 75.0`) because `score_engine.py:257` sets `mandatory_score_cap = None` (violating Decision B). Representative examples: `HF-16469__KAG-22807104` (`Healthcare` vs `Education`, oracle=`34.0`, `pred=86.77 HIGH`, `pred_gate=FAIL`), `HF-3116__KAG-30965258` (`Healthcare` vs `Design`, `oracle=34.0`, `pred=84.59 HIGH`, `FAIL`), `HF-14028__KAG-14667659` (`Hospitality` vs `Marketing`, `pred=84.16 HIGH`, `FAIL`).
2. **Gate + Anisotropy Miss (`50 / 297 = 16.8%`)**: Completely unrelated `TIER_C` / `TIER_D` cross-industry pairs falsely received **`mandatory_status = "PASS"` AND `overall >= 83–92 (HIGH)`**, caused by uncalibrated Bi-Encoder inflation of JD–CV semantic skill fallback (`~0.80–0.96` skills score) and experience similarity (`~78–93`):
   - `HF-11172__KAG-90280583` (`Hospitality` JD vs `Engineering` CV, `TIER_D`): `oracle=34.0 (DOMAIN_MISMATCH)`, **`pred=92.10 HIGH (PASS)`** (`skills=96.67, exp=80.61, edu=95.0`).
   - `HF-16469__KAG-72136463` (`Healthcare` vs `Finance`, `TIER_C`): `oracle=34.0`, **`pred=89.31 HIGH (PASS)`** (`skills=94.75, exp=93.85`).
   - `HF-6723__KAG-65864767` (`Logistics` vs `Finance`, `TIER_D`): **`pred=88.66 HIGH (PASS)`** (`skills=80.16, exp=93.16`).
   - `HF-15514__KAG-26942552` (`Healthcare` vs `Design`, `TIER_D`): **`pred=88.62 HIGH (PASS)`** (`skills=80.16, exp=93.02`).
   - `HF-6723__KAG-11605833` (`Logistics` vs `Healthcare`, `TIER_D`): **`pred=84.00 HIGH (PASS)`** (`skills=97.75`).

### 2.2 False-Low Errors (`39` Oracle-PASS Pairs Scoring `< 68.0`)

Out of `265` oracle `PASS` pairs, `39` (`14.7%`) are pushed below `68.0` by two recurring bugs:
1. **Hardcoded `experience_score = 38.0` Cliff**: When keyword/title checks under-match non-IT job titles (`Staff Accountant`, `Supply Chain Manager`, `Front Office`) against JD phrasing, `_match_experience` hits a binary `38.0` floor (e.g., `HF-10749__KAG-19818707`: `skills=96.11`, `oracle=88.63` -> `pred=55.84`, `exp=38.0, edu=40.0`; `HF-15098__KAG-15765660`: `oracle=81.09` -> `pred=60.35`, `exp=38.0`; `HF-8235__KAG-27637576`: `oracle=79.01` -> `pred=46.12`, `exp=38.0, edu=40.0`).
2. **Rigid Major & Certificate String Misses (`education_score = 40.0 / 20.0`, `CERTIFICATE` Gate)**: Valid domain degrees misaligned on literal JD job title words fail `EDUCATION` (`HF-6863__KAG-25328428` `Healthcare`: `skills=86.96, exp=92.13, edu=20.0` -> `pred=65.42 FAIL`; `HF-2727__KAG-16924102`: `skills=88.95, edu=0.0 -> pred=66.35 FAIL`), while non-standard CPA/accounting phrasings fail `SKILL` / `CERTIFICATE` (`HF-8494__KAG-17306905`: `oracle=82.81` -> `pred=26.40`).

---

## 3. Track 2 Failure Breakdown (`39 / 200` + `3 / 15` Out-of-Range Cases)

1. **`200`-CV Multi-Industry Suite (`39` out-of-range, [track2_results.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/track2_results.json))**:
   - **Uncapped Score Inflation on FAIL (`20` cases exceeding `max_score`)**: `CV07 Experience Threshold Trap` (`9` sectors scoring `79.59–88.09 HIGH` vs `[60, 75]`), `CV03 Mandatory Threshold Failure` (`8` sectors scoring `82.82–88.12 HIGH` vs `[65, 80]`), `CV12 Overlapping Dates` (`76.66 HIGH`), `CV15 Language Threshold Trap` (`85.61 HIGH`), `CV04` IT (`73.0` vs `[40, 65]`), `CV08` IT (`58.45` vs `[30, 55]`), `CV17` Accounting (`62.25` vs `[30, 55]`). **100% caused by `mandatory_score_cap = None` and anisotropic boosting**.
   - **Rigid Rule Under-Scoring (`17` cases below `min_score`)**: `CV17 Semantic Similarity Trap` (`5` non-IT sectors scoring `26.33–28.03` below `[30, 55]`), `CV08` (`4` sectors `24.65–28.31`), `CV20` (`4` sectors `26.58–36.31`), `CV19` (`2` sectors `26.81–28.41`), `CV04` HR (`28.48`), `CV09` Accounting (`34.69`).
2. **`mock_15_vn_it` (`3 / 15` out-of-range)**: `linh` (`backend`: `75.37`, `FAIL` yet `HIGH`!), `nam` (`frontend`: `77.06`, `CONDITIONAL_PASS -> HIGH` vs `[50, 74.99]`), `nga` (`devops`: `84.55`, `PASS -> HIGH` vs `[50, 74.99]`).

