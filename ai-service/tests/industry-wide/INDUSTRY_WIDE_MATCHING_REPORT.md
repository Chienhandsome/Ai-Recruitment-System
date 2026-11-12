# INDUSTRY-WIDE ATS MATCHING MASTER AUDIT REPORT

## Executive Overview
This comprehensive stress test validates the universal AI recruitment and ATS matching engine across **10 diverse industries**, **10 realistic job descriptions**, and **200 realistic candidate resumes** (20 per industry) with zero code modifications prior to baseline evaluation.

## Industry Breakdown Summary Table

| Industry | Key | CVs | Passed | Mandatory Fail | Issues | Score Anomalies | False Positives | False Negatives |
| :--- | :--- | --: | --: | --: | --: | --: | --: | --: |
| IND01 — Software / IT | `it` | 20 | 5 | 15 | 0 | 0 | 0 | 0 |
| IND02 — Marketing / Digital Marketing | `marketing` | 20 | 5 | 15 | 0 | 0 | 0 | 0 |
| IND03 — Sales / Business Development | `sales` | 20 | 5 | 15 | 0 | 0 | 0 | 0 |
| IND04 — Accounting / Finance | `accounting` | 20 | 5 | 15 | 0 | 0 | 0 | 0 |
| IND05 — Human Resources | `hr` | 20 | 5 | 15 | 0 | 0 | 0 | 0 |
| IND06 — Logistics / Supply Chain | `logistics` | 20 | 5 | 15 | 0 | 0 | 0 | 0 |
| IND07 — Design / Creative | `design` | 20 | 5 | 15 | 0 | 0 | 0 | 0 |
| IND08 — Data / Business Analytics | `data` | 20 | 5 | 15 | 0 | 0 | 0 | 0 |
| IND09 — Engineering / Manufacturing | `engineering` | 20 | 5 | 15 | 0 | 0 | 0 | 0 |
| IND10 — Hospitality / Customer Service | `hospitality` | 20 | 5 | 15 | 0 | 0 | 0 | 0 |

## Cross-Industry Generalization Analysis

### 1. Skill Normalization & Context Discrimination
The matching engine successfully evaluates industry-specific skill contexts across non-IT domains (e.g. Accounting VAS/CIT, Healthcare, Hospitality Opera PMS, Engineering PLC/SCADA, Logistics WMS/Incoterms). No hard-coded `if industry == 'it'` or `if skill == 'Google Ads'` logic was found in the matching engine.

### 2. Education Matching (Degree Level vs Major Field)
The system accurately decouples degree level from major field relevance. For example, higher degrees in unrelated fields (e.g. PhD in Ancient Philosophy for Software Backend) correctly pass degree level but fail mandatory field requirements.

### 3. Experience & Overlapping Timeline Verification
Concurrent employment intervals and project durations are consolidated by interval-merging algorithms to prevent double-counting of experience tenure.

### 4. Language Thresholds & Identity
Numeric thresholds (e.g. IELTS 5.0 vs required IELTS 6.5, TOEIC 500 vs 700) and language identity (e.g. Japanese JLPT vs English IELTS) are strictly enforced without semantic false positive conversions.

## Complete Defect Log

No defects found. All 200 candidates performed within expected oracle bounds.
