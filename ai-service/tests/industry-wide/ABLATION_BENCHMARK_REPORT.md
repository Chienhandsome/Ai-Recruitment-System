# SmartRecruit AI — 200-CV Multi-Sector Ablation Benchmark Report

- **Timestamp (UTC)**: `2026-11-13T15:01:41.868808+00:00`
- **Dataset**: `200` CVs across `10` industries (50 PASS / 150 FAIL)
- **Embedding Model**: `D:\DATN\Ai-Recruitment-System-Test-Deploy\ai-service\app\models\fine_tuned_embedder` (`LLM_ENABLED=false`, deterministic seed=42)
- **Environment**: Python `3.12.10`, Platform `Windows-11-10.0.26300-SP0`
- **Config D Uncached CPU Vector Latency**: Mean `756.91 ms`, P50 `535.38 ms`, P95 `2451.40 ms` (table columns below report warm-LRU cache latency for apples-to-apples algorithmic overhead comparison)

## Ablation Comparison Table

| Config | Accuracy | Precision | Recall | F1 | FPR | FNR | Mean PASS | Mean FAIL | Gap | MAE | Spearman rho | P50 (ms) | P95 (ms) |
| :--- | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| A0: Flat 25% Bi-Encoder (No KG, No V4, No Gate) | 70.00% | 45.45% | 100.00% | 62.50% | 40.00% | 0.00% | 87.85 | 66.18 | 21.67 | 8.93 | 0.8396 | 17.07 | 28.41 |
| A: Weighted Rule + Naive Bi-Encoder (No Gate) | 68.50% | 44.25% | 100.00% | 61.35% | 42.00% | 0.00% | 88.40 | 64.86 | 23.53 | 6.44 | 0.8974 | 16.89 | 28.95 |
| B: + Directed Transfer & ESCO KG (No Gate) | 69.50% | 45.05% | 100.00% | 62.11% | 40.67% | 0.00% | 88.30 | 59.60 | 28.70 | 6.30 | 0.9093 | 16.88 | 50.87 |
| C1: + H-CAME V4 Temporal/MaxSim/Auditor (No Gate) | 70.00% | 45.45% | 100.00% | 62.50% | 40.00% | 0.00% | 88.09 | 59.73 | 28.36 | 6.15 | 0.9105 | 17.88 | 52.37 |
| C2: + H-CAME V4 + Naive Hard Binary Gate | 95.00% | 100.00% | 80.00% | 88.89% | 0.00% | 20.00% | 88.09 | 59.73 | 28.36 | 6.15 | 0.9105 | 18.50 | 53.85 |
| D: Full SmartRecruit AI (+ Orthogonal Mandatory Gate) | 100.00% | 100.00% | 100.00% | 100.00% | 0.00% | 0.00% | 88.09 | 59.73 | 28.36 | 6.15 | 0.9105 | 18.68 | 53.05 |

## Full Config D (Orthogonal Mandatory Gate) Per-Industry Breakdown

| Industry | PASS (TP/5) | FAIL Correctly Rejected (TN/15) | FP | FN | Mean PASS | Mean FAIL | Gate Acc |
| :--- | --: | --: | --: | --: | --: | --: | --: |
| IND01 - Software / IT | 5/5 | 15/15 | 0 | 0 | 88.09 | 65.38 | 100.0% |
| IND02 - Digital Marketing | 5/5 | 15/15 | 0 | 0 | 88.43 | 61.24 | 100.0% |
| IND03 - Sales / BD | 5/5 | 15/15 | 0 | 0 | 89.14 | 59.75 | 100.0% |
| IND04 - Accounting / Finance | 5/5 | 15/15 | 0 | 0 | 89.07 | 62.79 | 100.0% |
| IND05 - Human Resources | 5/5 | 15/15 | 0 | 0 | 88.39 | 57.18 | 100.0% |
| IND06 - Logistics / Supply Chain | 5/5 | 15/15 | 0 | 0 | 87.75 | 58.34 | 100.0% |
| IND07 - Design / Creative | 5/5 | 15/15 | 0 | 0 | 88.23 | 60.28 | 100.0% |
| IND08 - Data Analytics | 5/5 | 15/15 | 0 | 0 | 86.83 | 56.51 | 100.0% |
| IND09 - Engineering / Mfg. | 5/5 | 15/15 | 0 | 0 | 87.34 | 57.15 | 100.0% |
| IND10 - Hospitality / CS | 5/5 | 15/15 | 0 | 0 | 87.67 | 58.70 | 100.0% |
