# H-CAME V4 Cross-Industry Generalization, Domain Bias & Robustness Report

**Evaluation Data**: [benchmark_summary.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/benchmark_summary.json) (`5,364` Track 1A pairs spanning `12` macro industries, `36` job families, `3` seniority bands, and `3` CV completeness strata), [track2_results.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/audit_hcame_v4/results/track2_results.json), [esco_taxonomy_compact.json](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/data/esco_taxonomy_compact.json), [normalizer.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/utils/normalizer.py#L1-L184).

---

## 1. Track 1A Performance Across All `12` Macro Industries (`H_CAME_V4_OFFLINE` vs. `B1_RULE_NO_EMBED`)

| Macro Industry | `n` | `V4` Mean | `V4` MAE | `V4` `rho` | `B1` `rho` | `rho` Delta (`V4-B1`) | `V4` Gate AUROC | `V4` False-High | `B1` False-High | `V4` Tier D Mean (`>=75%`) | `V4` NDCG@10 | `V4` Top-1 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Accounting & Auditing** | `450` | `50.56` | `12.59` | `0.7106` | `0.7597` | `-0.0491` | **`0.8717`** | **`8.46%`** | `2.24%` | `37.78` (`2.0%`) | `0.9036` | `0.7200` |
| **Design & Creative** | `450` | `47.23` | **`9.58`** | `0.6342` | `0.5792` | **`+0.0550`** | `0.9474` | `6.64%` | `1.83%` | `37.60` (`0.0%`) | `0.8988` | `0.8000` |
| **Education & Training** | `450` | `55.32` | **`15.27`** | `0.6558` | `0.7687` | **`-0.1129`** | `0.9622` | **`10.30%`** | `6.56%` | `43.12` (`0.0%`) | `0.8929` | `0.8000` |
| **Engineering & Construction** | `450` | `48.49` | `12.23` | `0.4938` | `0.4633` | `+0.0305` | `0.9772` | `1.83%` | `0.00%` | `43.32` (`0.0%`) | `0.8161` | `0.6400` |
| **Finance & Banking** | `450` | `47.53` | `10.23` | `0.5763` | `0.6658` | `-0.0895` | `0.9680` | `4.08%` | `0.68%` | `42.92` (`3.0%`) | `0.8524` | `0.7200` |
| **Healthcare** | `450` | `42.09` | `12.64` | `0.5383` | `0.5506` | `-0.0123` | `0.9591` | `4.32%` | `0.00%` | `36.25` (`2.0%`) | `0.8460` | `0.7600` |
| **Hospitality & Culinary** | `414` | **`56.43`** | `11.50` | `0.6735` | `0.6346` | `+0.0389` | `0.9408` | `6.01%` | `0.27%` | **`48.67`** (**`7.61%`**) | `0.8941` | `0.8696` |
| **Human Resources** | `450` | **`57.27`** | **`14.55`** | **`0.7796`** | `0.8490` | `-0.0694` | `0.9577` | **`11.64%`** | `1.19%` | `46.50` (`5.0%`) | `0.9167` | `0.8000` |
| **IT & Software** | `450` | `44.57` | `10.85` | **`0.5174`** | `0.6593` | **`-0.1419`** | `0.9750` | **`1.13%`** | `0.23%` | `40.76` (`0.0%`) | `0.8657` | `0.7600` |
| **Logistics & Aviation** | `450` | `50.51` | `12.52` | `0.5691` | `0.5759` | `-0.0068` | `0.9738` | `5.20%` | `0.47%` | **`47.99`** (**`8.00%`**) | `0.8337` | `0.5600` |
| **Marketing & Digital Media** | `450` | `47.18` | `10.93` | `0.5788` | `0.7015` | **`-0.1227`** | `0.9771` | `2.98%` | `0.00%` | `40.18` (`0.0%`) | `0.8574` | `0.6400` |
| **Sales & Business Dev** | `450` | `51.51` | `12.38` | `0.6460` | `0.6833` | `-0.0373` | `0.9588` | **`7.96%`** | `0.94%` | `42.34` (`1.0%`) | `0.8919` | `0.7600` |

### 1.1 IT vs. Non-IT Parity Audit (Nuanced Empirical Finding!)
Auditing Audit Question **4** ("Is H-CAME V4 biased toward IT?") reveals a critical distinction between **structural knowledge engineering bias** and **observed empirical score behavior**:

1. **Code & Taxonomy Structural IT Bias**:
   - `CANONICAL_SKILLS` ([normalizer.py](file:///d:/DATN/Ai-Recruitment-System-Test-Deploy/ai-service/app/utils/normalizer.py)) contains `51` IT-dominated canonical skills; `wikidata_entity_timeline.json` tracks `48` overwhelmingly software/AI tools; `esco_taxonomy_compact.json` gives granular software/data sub-rules while collapsing broad physical/clinical/operational roles.
   - As a result, **`IT & Software` enjoys the highest Gate AUROC (`0.9750`), highest B1 Top-1 Accuracy (`0.8800`), and lowest False-High error rate (`1.13%` vs. `6.27%` Non-IT mean; `fpr_diff = -0.0514`, `bias_diff = -2.06`)**.
2. **Paradoxical Spearman Degradation on IT When Neural Modules Turn On**:
   - Because IT CVs and JDs share dense technical buzzwords that exacerbate Bi-Encoder cosine anisotropy (`B2_EMBEDDING_ONLY` collapses to `rho = 0.0159` on IT!), activating V4's neural components actually **hurts IT ranking more (`B1 rho = 0.6593 -> V4 rho = 0.5174`, `-0.1419`; Top-1 `0.8800 -> 0.7600`)** than Non-IT (`0.6713 -> 0.6115`, `-0.0598`). Meanwhile, soft-skill sectors like `Human Resources` (`rho = 0.7796`), `Accounting` (`0.7106`), and `Hospitality` (`0.6735`) preserve higher continuous score correlations because their lexical/rule differentiation remains stronger — **at the cost of catastrophic False-High inflation (`11.64%` HR, `10.30%` Education, `8.46%` Accounting) and cross-industry leakage (`Logistics Tier D >=75: 8.00%`, `Hospitality Tier D >=75: 7.61%`)**!

---

## 2. Granular Generalization Across All `36` Job Families (`H_CAME_V4_OFFLINE`)

| Macro Industry | Job Family | `n` | Mean | MAE | `rho` | Gate AUROC | False-High | Tier D Mean | NDCG@10 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Accounting & Auditing | General Ledger & Staff Accounting | `198` | `59.70` | `13.52` | `0.8208` | `0.9456` | **`16.37%`** | `43.53` | `0.9366` |
| Accounting & Auditing | Senior / Controller Accounting | `198` | `43.77` | `12.15` | `0.6802` | `0.8187` | `2.82%` | `33.46` | `0.8639` |
| Accounting & Auditing | Tax & Audit | `54` | `41.93` | `10.79` | `0.7108` | — | `1.85%` | `32.58` | `0.9280` |
| Design & Creative | Creative Direction & Spatial Design | `198` | `45.00` | `9.17` | `0.5696` | `0.9678` | `2.11%` | `38.75` | `0.8677` |
| Design & Creative | Graphic & Visual Design | `198` | `49.74` | `9.72` | `0.6807` | `0.9626` | **`11.34%`** | `37.59` | `0.9205` |
| Design & Creative | UI/UX & Digital Product Design | `54` | `46.20` | `10.60` | `0.7707` | `1.0000` | `5.66%` | `33.38` | `0.9330` |
| Education & Training | Corporate Training & Instructional Design | `18` | `55.16` | `9.77` | `0.6877` | `1.0000` | `5.88%` | `45.22` | `0.9710` |
| Education & Training | ESL & Online Instruction | `90` | `44.44` | `10.10` | `0.7125` | — | `0.00%` | `33.50` | `0.8787` |
| Education & Training | K-12 & Academic Teaching | `342` | `58.19` | `16.92` | `0.7081` | `0.9487` | **`13.44%`** | `45.54` | `0.8926` |
| Engineering & Construction | Civil & Construction | `198` | `48.03` | `11.41` | `0.4715` | — | `1.01%` | `43.79` | `0.8312` |
| Engineering & Construction | Electrical & Controls | `144` | `51.70` | `12.15` | `0.5505` | `0.9727` | `2.26%` | `44.77` | `0.8711` |
| Engineering & Construction | Mechanical & Manufacturing | `108` | `45.07` | `13.82` | `0.4620` | `0.9841` | `2.86%` | `40.53` | **`0.7152`** |
| Finance & Banking | Banking & Credit | `198` | `42.74` | `9.31` | `0.5340` | `0.9872` | `2.04%` | `39.65` | `0.8460` |
| Finance & Banking | Financial Analysis & FP&A | `198` | `50.42` | `10.49` | `0.6659` | `0.9485` | `5.67%` | `42.40` | `0.8883` |
| Finance & Banking | Investment & Risk | `54` | `54.49` | `12.59` | **`0.3784`** | `0.9542` | `5.88%` | **`56.80`** | `0.7439` |
| Healthcare | Allied Health & Pharmacy | `144` | `39.27` | `12.41` | `0.6493` | `0.9894` | `4.23%` | `31.65` | `0.8865` |
| Healthcare | Healthcare Operations & Billing | `198` | `46.66` | `13.83` | `0.4440` | `0.9433` | `5.15%` | `42.34` | `0.7968` |
| Healthcare | Nursing & Clinical Care | `108` | `37.46` | `10.77` | `0.5926` | `0.9760` | `2.88%` | `31.23` | `0.8819` |
| Hospitality & Culinary | Culinary & Kitchen | `108` | `59.17` | `10.16` | `0.7751` | `0.9878` | `3.66%` | `47.95` | `0.9535` |
| Hospitality & Culinary | Hotel & Front Office | `270` | `54.05` | `11.38` | `0.6181` | `0.8193` | `5.04%` | `46.88` | `0.8750` |
| Hospitality & Culinary | Restaurant & F&B Management | `36` | `66.10` | `16.36` | `0.5490` | `0.9000` | **`23.08%`** | **`64.21`** | `0.8597` |
| Human Resources | HR Operations & Compensation | `198` | `57.76` | `15.28` | `0.7122` | `0.9676` | `10.93%` | `49.36` | `0.8906` |
| Human Resources | HRBP & HR Management | `198` | `57.40` | `14.44` | `0.8137` | `0.9281` | **`13.90%`** | `45.71` | `0.9361` |
| Human Resources | Talent Acquisition & Recruiting | `54` | `55.02` | `12.25` | **`0.8485`** | `1.0000` | `5.88%` | `38.90` | `0.9413` |
| IT & Software | Backend & Fullstack | `162` | `45.25` | `11.71` | **`0.4063`** | `0.9602` | `0.63%` | `43.10` | `0.8383` |
| IT & Software | Data / QA / Security | `162` | `43.97` | `10.51` | `0.5313` | `0.9875` | `1.25%` | `40.56` | `0.8650` |
| IT & Software | DevOps & Infrastructure | `126` | `44.47` | `10.19` | `0.6238` | `0.9919` | `1.61%` | `38.01` | `0.9019` |
| Logistics & Aviation | Aviation Operations | `18` | `51.54` | `9.85` | `0.8126` | — | `5.56%` | `42.19` | `0.9647` |
| Logistics & Aviation | Procurement & Sourcing | `216` | `51.15` | `13.48` | `0.5723` | `0.9574` | `6.83%` | **`49.88`** | `0.8407` |
| Logistics & Aviation | Supply Chain & Warehouse | `216` | `49.79` | `11.77` | `0.5521` | `0.9819` | `3.50%` | `46.59` | `0.8157` |
| Marketing & Digital Media | Brand & Marketing Management | `198` | `47.09` | `10.71` | `0.5897` | `0.9905` | `3.12%` | `39.08` | `0.8772` |
| Marketing & Digital Media | Content, Social & PR | `198` | `46.94` | `11.09` | `0.5801` | `0.9664` | `3.16%` | `40.05` | `0.8324` |
| Marketing & Digital Media | Performance & Growth Marketing | `54` | `48.45` | `11.18` | `0.6191` | — | `1.85%` | `44.66` | `0.8761` |
| Sales & Business Dev | Account Executive & Inside Sales | `198` | `47.45` | `12.78` | `0.5430` | `0.9427` | `4.17%` | `40.88` | `0.8720` |
| Sales & Business Dev | Business Development | `198` | `55.78` | `11.94` | `0.7870` | `0.9709` | **`13.11%`** | `42.60` | `0.9370` |
| Sales & Business Dev | Sales Management | `54` | `50.69` | `12.54` | **`0.3724`** | `0.9615` | `3.85%` | `46.72` | `0.7994` |

*(Blank `—` Gate AUROC occurs in sub-families with 0 oracle PASS pairs or single-class ground truth in the stratified subset.)*

**Worst Generalization Pockets Identified**:
1. **Unrelated-Industry Inflation in Generalist Operations Roles**: `Restaurant & F&B Management` (`Tier D mean = 64.21`, **`23.08%` False-High**), `Investment & Risk` (`Tier D = 56.80`, `rho = 0.3784`), `Sales Management` (`rho = 0.3724`), `Procurement & Sourcing` (`Tier D = 49.88`), and `General Ledger & Staff Accounting` (`16.37%` False-High). Generic terms like *Communication, Excel, Management, Leadership, Scheduling* trigger easy `PASS` + high semantic credit across completely wrong domains.
2. **Mechanical & Engineering Bottom Ranking (`NDCG@10 = 0.7152`, `rho = 0.4620`)**: Engineering sub-specialties (`AutoCAD`, `SolidWorks`, `Civil` vs `HVAC`) suffer low subdomain granularity in `esco_taxonomy_compact.json`.

---

## 3. Seniority Bias & Partial CV Completeness Robustness (`V4` vs. `B1`)

### 3.1 Systematic Entry-Level Over-Scoring Bias

| Seniority Band | `n` | `V4` Mean | `V4` Bias (`Pred-Ora`) | `B1` Bias | `V4` `rho` | `V4` False-High | `V4` Tier D Mean | `V4` NDCG@10 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `Entry / Associate` | `2,610` | **`54.35`** | **`+10.00`** | `-6.18` | `0.6170` | **`7.98%`** | **`46.91`** | `0.8811` |
| `Mid-Senior` | `1,926` | `46.49` | `+3.95` | `-5.98` | `0.6146` | `4.24%` | `38.58` | `0.8597` |
| `Senior / Leadership` | `828` | `43.45` | `+1.86` | `-4.00` | `0.6329` | `2.79%` | `36.05` | `0.8738` |

`H_CAME_V4_OFFLINE` exhibits a **`+10.00`-point upward score inflation on Entry / Associate JDs** (`False-High = 7.98%` vs. `2.79%` on Senior JDs), whereas `B1_RULE_NO_EMBED` does not (`bias = -6.18` vs `-4.00`). Because Entry JDs typically require fewer mandatory skills/years while carrying softer boilerplate descriptions, anisotropic embeddings (`0.81–0.94`) inflate Entry scores disproportionately (`Tier D = 46.91`, `3.79% >= 75`).

### 3.2 Completeness Stress Test (`COMPLETE` vs. Missing Education / Missing Dates)

| Completeness Stratum | `n` | `V4` Mean (`B1`) | `V4` Bias | `V4` `rho` (`B1`) | `V4` Gate AUROC | `V4` False-High | `V4` NDCG@10 |
|---|---:|---:|---:|---:|---:|---:|---:|
| `COMPLETE` | `5,154` | `50.19` (`37.75`) | `+6.59` | `0.6019` (`0.6699`) | `0.9455` | `6.05%` | `0.8758` |
| `PARTIAL_NO_DATES` | `72` | `39.88` (`34.83`) | `+7.93` | `0.6998` (`0.7439`) | `0.9296` | `0.00%` | `0.9590` |
| `PARTIAL_NO_EDU` | `138` | `42.23` (`29.94`) | `+5.26` | **`0.5407`** (`0.5935`) | `1.0000` | `0.73%` | `0.9771` |

When education records or employment dates are omitted, H-CAME V4 keeps coarse intra-JD ordering (`NDCG@10 >= 0.959`) **but violates Business Decision C** by either silently granting `NOT_APPLICABLE` bypasses or hard-zeroing component scores (`mean` drops `8–10` pts without emitting `UNKNOWN` verification states).

