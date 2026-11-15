# H-CAME V4 Benchmark, 7-Model Ablations, Latency & Live LLM Probe Report

**Evaluation Data**: [benchmark_summary.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/benchmark_summary.json), [track2_results.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/track2_results.json), [llm_adjudicator_probe.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/llm_adjudicator_probe.json)  
**Comparison Target**: Full H-CAME V4 offline pipeline vs. TF-IDF, Pure Embedding, Rule-Only, and incremental V4 neural/KG ablations across Tracks 1A, 1B, and 2, plus live Gemini `gemini-3.1-flash-lite` adjudication.

---

## 1. Track 1A: 7-Model Ablation Results (`n = 5,364` Pairs, `298` JDs)

### 1.1 Overall & Double-Holdout Test Comparison

| Model / Configuration | Mean (Std) | Bias (`Pred-Ora`) | MAE | Spearman `rho` | Kendall `tau` | Gate AUROC | Gate PR-AUC | False-High (`FAIL & >=75`) | Tier D Mean (`>=75%`) | NDCG@10 | MRR | Top-1 Acc |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **`B0_TFIDF`** (`thr=15`) | `8.39 (7.29)` | `-34.88` | `34.89` | **`0.7170`** | **`0.5232`** | `0.8337` | `0.1620` | `0.00%` | `3.35` (`0.0%`) | `0.8743` | `0.7865` | `0.6040` |
| **`B2_EMBEDDING_ONLY`** (`thr=82`) | `96.41 (2.29)` | `+53.13` | `53.14` | `0.2085` | `0.1399` | `0.6160` | `0.1056` | **`99.67%`** | `96.17` (`99.66%`) | `0.6724` | `0.5555` | `0.3490` |
| **`B3_EMBED_NO_RULE_GUARD`** (`thr=90`) | `87.52 (2.88)` | `+44.24` | `44.30` | `0.1880` | `0.1267` | `0.6159` | `0.0839` | **`99.65%`** | `86.96` (`99.58%`) | `0.7580` | `0.6990` | `0.4732` |
| **`B1_RULE_NO_EMBED`** (`thr=75`) | `37.51 (14.79)` | `-5.77` | **`10.92`** | `0.6694` | `0.5105` | **`0.9680`** | `0.5282` | **`1.20%`** | `30.54` (`0.00%`) | **`0.8834`** | **`0.8913`** | **`0.7550`** |
| **`A1_RULE_PLUS_EMBED`** (`thr=75`) | `48.17 (16.62)` | `+4.89` | `11.40` | `0.6119` | `0.4679` | `0.9497` | **`0.5766`** | `4.86%` | `40.56` (`1.93%`) | `0.8735` | `0.8835` | `0.7282` |
| **`A2_PLUS_TRANSFER_KG`** (`thr=75`) | `48.94 (16.90)` | `+5.66` | `11.82` | `0.6056` | `0.4608` | `0.9448` | `0.5579` | `5.61%` | `41.16` (`2.10%`) | `0.8697` | `0.8686` | `0.7181` |
| **`H_CAME_V4_OFFLINE`** (`thr=75`) | `49.85 (16.76)` | `+6.57` | `12.11` | `0.6045` | `0.4611` | `0.9467` | `0.5694` | **`5.82%`** | `42.24` (`2.35%`) | `0.8723` | `0.8824` | `0.7349` |

#### Strict Unseen Double-Holdout Test Split (`n = 2,124`, `0` CV / `0` JD overlap with Dev/Val)

| Model | Test Mean | Test MAE | Test `rho` | Test Gate AUROC | Test Gate PR-AUC | Test False-High | Test Tier D Mean | Test NDCG@10 | Test Top-1 | Test F1 (`>=thr`) | Test Gate-Aware F1 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **`B0_TFIDF`** | `8.25` | `35.11` | **`0.7336`** | `0.7938` | `0.1413` | `0.00%` | `3.29` | `0.8830` | `0.6186` | `0.2291` | `0.2291` |
| **`B2_EMBEDDING_ONLY`** | `96.25` | `52.90` | `0.2074` | `0.6000` | `0.0834` | `99.16%` | `96.03` | `0.6595` | `0.2966` | `0.1002` | `0.1002` |
| **`B3_EMBED_NO_RULE_GUARD`** | `87.85` | `44.53` | `0.1951` | `0.6314` | `0.0966` | `99.11%` | `87.34` | `0.7637` | `0.5000` | `0.1616` | `0.1616` |
| **`B1_RULE_NO_EMBED`** | `37.96` | **`10.86`** | `0.6846` | **`0.9486`** | `0.4018` | **`1.59%`** | `30.28` | **`0.8918`** | **`0.7627`** | `0.2754` | `0.2016` |
| **`A1_RULE_PLUS_EMBED`** | `48.27` | `11.53` | `0.6190` | `0.9197` | **`0.4598`** | `5.62%` | `40.29` | `0.8805` | `0.7119` | **`0.4797`** | `0.5085` |
| **`A2_PLUS_TRANSFER_KG`** | `49.13` | `12.06` | `0.6100` | `0.9113` | `0.4375` | `6.61%` | `40.91` | `0.8725` | `0.6780` | `0.4494` | `0.5000` |
| **`H_CAME_V4_OFFLINE`** | `50.11` | `12.39` | `0.6099` | `0.9150` | `0.4511` | `6.96%` | `42.05` | `0.8736` | `0.6949` | `0.4492` | **`0.5109`** |

**DEV (`n=2,160`) vs. VAL (`n=1,080`) Stability**: `H_CAME_V4_OFFLINE` achieves `rho = 0.6100 / 0.5819 / 0.6099` (`DEV / VAL / TEST`) and `LOIO Spearman = [min=0.5901, max=0.6132, mean=0.6046]`, confirming low variance across held-out folds.

### 1.2 Answering Audit Question 6: Do AI Components Actually Improve Over Baselines?

The ablation ladder exposes a **clear, evidence-backed negative answer** in V4's current uncalibrated configuration:

1. **Embedding Anisotropy Collapse (`B2`, `B3`)**: Standalone `fine_tuned_embedder` (`B2_EMBEDDING_ONLY`) pushes nearly every CV–JD pair into `[91, 99]` (`mean = 96.41, std = 2.29`), yielding `rho = 0.2085` (`0.0159` on IT!), Gate AUROC `0.6160`, and a **`99.67%` false-high rate on oracle FAIL pairs**. Even across completely unrelated industries (`TIER_D_CROSS_IND_NEG`), `B2` outputs `mean = 96.17` and `B3` outputs `86.96`.
2. **Neural Degradation from `B1 -> A1 -> A2 -> H_CAME_V4`**:
   - Turning on the Bi-Encoder (`B1 -> A1`) inflates global mean score from `37.51` to `48.17` (`+10.66` pts), boosts Tier D cross-industry scores from `30.54` (`0.0% >= 75`) to `40.56` (`1.93% >= 75`), increases False-High errors `4x` (`1.20% -> 4.86%`), **degrades Spearman `rho` (`0.6694 -> 0.6119`), Gate AUROC (`0.9680 -> 0.9497`), MAE (`10.92 -> 11.40`), NDCG@10 (`0.8834 -> 0.8735`), and Top-1 Accuracy (`0.7550 -> 0.7282`)**!
   - The **only** metric helped by raw embeddings is **threshold recall / F1 at fixed cutoff `>= 75`** (`F1: 0.3535 -> 0.5343`, PR-AUC `0.5282 -> 0.5766`), solely because `B1` is under-calibrated (`bias = -5.77`, `mean_pred_on_oracle_pass = 69.66 < 75`), whereas raw embedding bias (`+4.89`) accidentally shifts borderline PASS candidates above `75.0` while pulling `4.86%` of FAIL candidates over `75.0` too.
   - Adding KG/Transfer (`A1 -> A2`) and Temporal/Fraud (`A2 -> V4`) slightly worsens rank correlation (`0.6119 -> 0.6056 -> 0.6045`) and raises Tier D floor further (`40.56 -> 41.16 -> 42.24`, False-High `4.86% -> 5.61% -> 5.82%`).
   - Simple lexical **`B0_TFIDF`** (`rho = 0.7170`, `Test rho = 0.7336`, `Conc = 0.8657`) beats **all** H-CAME V4 configurations in continuous score rank correlation (`+0.1125` Spearman over V4!).

### 1.3 Track 1A Calibration & Sampling Tier Separation (`H_CAME_V4_OFFLINE`)

| Sampling Tier | `n` | Oracle Mean | `B1` Mean | `V4` Mean | `V4` MAE | `V4` `rho` | `V4` False-High (`>=75`) |
|---|---:|---:|---:|---:|---:|---:|---:|
| `TIER_A_SAME_IND_TOP` | `1,490` | `60.15` | `47.50` | `60.04` | `9.14` | `0.7325` | **`13.50%`** |
| `TIER_B_SAME_IND_HARD_NEG` | `1,490` | `48.43` | `37.28` | `49.77` | `9.73` | `0.5416` | `4.89%` |
| `TIER_C_ADJACENT_IND` | `1,192` | `33.02` | `32.28` | `44.81` | `14.08` | `0.4244` | `1.96%` |
| `TIER_D_CROSS_IND_NEG` | `1,192` | `26.00` | `30.54` | **`42.24`** | `16.82` | `0.4161` | **`2.35%`** (`>=60: 8.39%`) |

Calibration error `ECE vs. Rel>=3` increases from `0.0740` (`B0`) and `0.2332` (`B1`) to `0.3412` (`V4`).

---

## 2. Track 1B: Unstructured Text vs. Structured Schema Stress Test (`n = 380`, `97` JDs)

Evaluating against external Gemini-validated labels (`relevance_level 0..3`) where CVs lack `work_experiences`/`educations` arrays (`380/380` empty) and rely on `candidate_summary` (`avg 206 chars`) vs. long `jd_requirements` (`avg 761 chars`):

| Model | `rho` vs Rel (`0–3`) | `r` vs Rel | `tau` vs Rel | Mean Score (`Rel 0 / 1 / 2 / 3`) | NDCG@10 | MRR | Top-1 Acc | Pairwise Conc | Warm Latency Mean |
|---|---:|---:|---:|---|---:|---:|---:|---:|---:|
| **`B0_TFIDF`** | **`0.7304`** | **`0.6756`** | **`0.5816`** | `3.45 / 10.50 / 17.93 / 21.38` | **`0.9365`** | `0.9737` | `0.6907` | **`0.8929`** | — |
| **`B2_EMBEDDING_ONLY`** | `0.3803` | `0.3473` | `0.2875` | `94.49 / 94.92 / 95.56 / 95.75` | `0.8758` | `0.9053` | `0.4845` | `0.7536` | — |
| **`B3_EMBED_NO_RULE_GUARD`** | `0.2255` | `0.2036` | `0.1696` | `86.38 / 87.38 / 88.24 / 88.54` | `0.8464` | `0.8684` | `0.4227` | `0.7071` | — |
| **`B1_RULE_NO_EMBED`** | `0.0950` | `0.1298` | `0.0820` | `22.47 / 23.20 / 25.67 / 25.41` | `0.7860` | **`0.9947`** | **`0.8866`** | `0.5670` | `13.78 ms` |
| **`A1_RULE_PLUS_EMBED`** | `0.1241` | `0.1614` | `0.1054` | `23.01 / 24.25 / 27.20 / 27.10` | `0.7932` | `0.9684` | `0.7629` | `0.5866` | `918.52 ms`* |
| **`H_CAME_V4_OFFLINE`** (`=A2`) | `0.2253` | `0.2646` | `0.1830` | `23.46 / 26.10 / 29.63 / 32.00` | `0.8358` | `0.9614` | `0.7010` | `0.6545` | `20.36 ms` |

*\*Note: `A1` timing on Track 1B reflects uncached cold embedding overhead absorbed during the `A1` pass (`p95 = 3,436.88 ms`), before `A2`/`V4` hit warm cache (`~20 ms`).*

**Critical Structural Finding**: When candidates submit narrative summaries without populated structured `work_experiences[]`/`educations[]` arrays, `B1` zeroes out `45%` of weight budget (`Exp 30% + Edu 15%`), flattens scores (`22.47` to `25.41`, `rho = 0.095`), and loses `-0.635` Spearman vs. `B0_TFIDF` (`0.7304`). Adding Transfer KG (`A2`) helps recover monotonicity (`0.095 -> 0.2253`, NDCG `0.7860 -> 0.8358`), yet V4 still trails plain TF-IDF by `-0.505` Spearman because rules discard prose evidence.

---

## 3. Track 2 Audit vs. `ABLATION_BENCHMARK_REPORT.md` Self-Reported Claims

The repository's existing [ABLATION_BENCHMARK_REPORT.md](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/tests/industry-wide/ABLATION_BENCHMARK_REPORT.md#L1-L33) claims **`100.00%` Gate Accuracy**, **`100.00%` F1-Score**, **`rho = 0.9105`**, and **`MAE = 6.15`** for Config D. Live re-execution across the exact same `200`-CV synthetic suite and `15` VN IT CVs in [track2_results.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/track2_results.json) establishes why those numbers cannot validate production readiness:

1. **Synthetic Over-Fitting (`200-CV` Suite)**: Gate pass/fail (`1.0` match rate) only holds because all 200 pairs were synthetically scripted around fixed rule templates; **strict score-range compliance is `161 / 200` (`80.5%`) — `39` pairs fall out of expected bounds**, including **`19` cases scoring `76.66–88.12` (`HIGH`) despite `mandatory_status = FAIL`** (`CV03` `x8`, `CV07` `x9`, `CV12` `x1`, `CV15` `x1` because `mandatory_score_cap` was later disabled to `None` in production!). Across industries: `accounting = 70%`, `data/hr/hospitality/logistics = 75%`, `engineering/marketing/design = 85%`, `it/sales = 90%`.
2. **`mock_15_vn_it` (`12 / 15` compliant)**: `3 / 15` CVs violate expected ranges — `linh` (`75.37`, `FAIL` yet `HIGH`!), `nam` (`77.06`, `CONDITIONAL_PASS` -> `HIGH`, expected `[50, 74.99]`), and `nga` (`84.55`, `PASS` -> `HIGH`, expected `[50, 74.99]`).

---

## 4. Latency Benchmark & Live LLM Adjudicator Verification

### 4.1 CPU Throughput & Latency (Ryzen 5 5600H, Offline Bi-Encoder)
- **Uncached Cold End-to-End Inference (`n = 12` stratified pairs)**: `mean = 6,411.10 ms` (`6.41s`), `p50 = 6,309.13 ms`, `p95 = 7,871.46 ms`, `max = 8,547.99 ms` (far above interactive API timeouts; caused by CPU PyTorch forward passes across multi-sentence texts with `batch_size=8` and `LateInteraction` clause encoding).
- **Warm Embedding Cache (`n = 5,364`)**:
  - `B1_RULE_NO_EMBED`: `mean = 46.45 ms`, `p50 = 43.25 ms`, `p95 = 83.16 ms` (`249.21s` total)
  - `A1_RULE_PLUS_EMBED`: `mean = 61.38 ms`, `p50 = 47.07 ms`, `p95 = 158.27 ms` (`329.29s`)
  - `A2_PLUS_TRANSFER_KG`: `mean = 91.23 ms`, `p50 = 84.70 ms`, `p95 = 178.10 ms` (`489.45s`)
  - `H_CAME_V4_OFFLINE`: `mean = 93.79 ms`, `p50 = 85.97 ms`, `p95 = 183.27 ms` (`503.17s`)

### 4.2 Live LLM Adjudicator Probe (`gemini-3.1-flash-lite`, `12` Stratified Borderline Pairs, `25` Calls)
Results from [llm_adjudicator_probe.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/llm_adjudicator_probe.json):
- **Quota & Availability Fragility**: Out of `25` live calls attempted (`12` Run-1 + `12` Run-2 + `1` injection probe), **only `3` succeeded (`run1_success = 1/12`, `run2_success = 2/12`)** before hitting Gemini free-tier `429 RESOURCE_EXHAUSTED` (and transient `503`), tripping the process-wide `_quota_exhausted = True` latch ([llm_adjudicator.py#L46](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/services/matching/llm_adjudicator.py#L46)) with `0` retries.
- **Confirmed Upstream `±3.0` Clamp Bypass (`HF-14631__KAG-25846894`)**: Offline score was `65.14` (`MEDIUM`). With LLM active in Run 1, Step 1 `judge_skill_transfer` inflated `base_score` from `65.14` to `73.66` (`+8.52`), and Step 2.5 `adjudicate()` added `+1.95` (`75.61`, flipping `MEDIUM -> HIGH` for a **`+10.47` total delta**, exceeding `±3.0` by `3.5x`).
- **Non-Determinism**: On the only pair succeeding in both Run 1 and Run 2 (`HF-14631__KAG-25846894`), `temperature = 0.0` still produced **two different scores** (`75.61 HIGH` vs `74.61 MEDIUM`, `diff = 1.00`, causing a **tier flip** across threshold `75.0`!) and different `concise_reasoning` strings. Prompt size averaged `~660–1,520` tokens (`2,507–5,776` chars); `explain_only` overhead vs full pipeline was negligible when cached (`mean live LLM run1 overhead` minimal due to early latch), whereas live `HF-14631` inference took `6.61s–6.64s` per run. No hallucinations (`hallucinations_flagged_count = 0`) were observed in the `3` live responses, while the prompt-injection probe (`low_score = 41.26 < 45.0` skipped LLM; borderline `HF-14631` aborted at `429` latch) left the prompt-sanitizer gap (`raw unsanitized f-strings` in `llm_adjudicator.py`) open to future API availability.

