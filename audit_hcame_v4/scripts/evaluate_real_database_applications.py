import os
import sys
import json
import time
from pathlib import Path

# Add ai-service to path
ROOT_DIR = Path(__file__).resolve().parent.parent.parent
AI_SERVICE_DIR = ROOT_DIR / "ai-service"
sys.path.insert(0, str(AI_SERVICE_DIR))

from app.schemas.matching import EvaluationRequest
from app.services.matching.matching_engine import matching_engine

def run_evaluation():
    input_file = ROOT_DIR / "audit_hcame_v4" / "datasets" / "real_database_applications.json"
    if not input_file.exists():
        print(f"Error: {input_file} not found!")
        return

    with open(input_file, "r", encoding="utf-8") as f:
        apps = json.load(f)

    print(f"=== EVALUATING {len(apps)} REAL APPLICATIONS FROM PRODUCTION/STAGING DATABASE ===")
    
    results = []
    start_all = time.time()
    
    level_counts = {"HIGH": 0, "MEDIUM": 0, "LOW": 0}
    gate_counts = {"PASS": 0, "FAIL": 0, "CONDITIONAL_PASS": 0, "NOT_APPLICABLE": 0}
    deltas = []

    for i, app_data in enumerate(apps, 1):
        app_id = app_data["application_id"]
        cand_name = app_data["candidate_name"]
        job_title = app_data["job_title"]
        db_score = app_data["db_overall_score"]

        t0 = time.time()
        try:
            req = EvaluationRequest.model_validate(app_data["evaluation_request"])
            res = matching_engine.evaluate(req)
            elapsed = time.time() - t0

            new_score = round(res.overall_score, 2)
            match_lvl = res.match_level
            level_counts[match_lvl] = level_counts.get(match_lvl, 0) + 1
            gate_counts[res.mandatory_status] = gate_counts.get(res.mandatory_status, 0) + 1

            delta = round(new_score - db_score, 2) if db_score is not None else None
            if delta is not None:
                deltas.append(delta)

            entry = {
                "application_id": app_id,
                "candidate_name": cand_name,
                "job_title": job_title,
                "db_score": db_score,
                "new_score": new_score,
                "delta": delta,
                "match_level": match_lvl,
                "skills_score": round(res.skills_score, 2),
                "experience_score": round(res.experience_score, 2),
                "education_score": round(res.education_score, 2),
                "other_score": round(res.other_score, 2),
                "mandatory_status": res.mandatory_status,
                "confidence_score": round(res.confidence_score, 2),
                "execution_time_sec": round(elapsed, 2)
            }
            results.append(entry)

            print(f"[{i:02d}/{len(apps)}] {cand_name[:25]:<25} -> {job_title[:30]:<30} | New: {new_score:5.2f} ({match_lvl:6}) | DB: {str(db_score):<5} | Delta: {str(delta):<6} | {elapsed:.2f}s")
        except Exception as e:
            print(f"[{i:02d}/{len(apps)}] ERROR evaluating {cand_name} -> {job_title}: {e}")

    total_time = round(time.time() - start_all, 2)
    output_file = ROOT_DIR / "audit_hcame_v4" / "results" / "real_database_evaluation_results.json"
    output_file.parent.mkdir(parents=True, exist_ok=True)
    
    scores = [r["new_score"] for r in results]
    avg_score = round(sum(scores) / len(scores), 2) if scores else 0
    min_score = min(scores) if scores else 0
    max_score = max(scores) if scores else 0
    avg_delta = round(sum(deltas) / len(deltas), 2) if deltas else 0

    summary = {
        "total_evaluated": len(results),
        "total_time_seconds": total_time,
        "average_time_per_cv_sec": round(total_time / len(results), 2) if results else 0,
        "score_statistics": {
            "min_score": min_score,
            "max_score": max_score,
            "avg_score": avg_score,
            "avg_delta_vs_db": avg_delta
        },
        "match_level_distribution": level_counts,
        "mandatory_gate_distribution": gate_counts,
        "evaluations": results
    }

    with open(output_file, "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)

    print("\n" + "="*50)
    print("EVALUATION FINISHED SUCCESSFULLY!")
    print(f"Total Applications: {len(results)}")
    print(f"Total Time        : {total_time}s (avg {summary['average_time_per_cv_sec']}s/app)")
    print(f"Score Range       : {min_score} - {max_score} (Avg: {avg_score})")
    print(f"Level Counts      : HIGH={level_counts.get('HIGH',0)}, MEDIUM={level_counts.get('MEDIUM',0)}, LOW={level_counts.get('LOW',0)}")
    print(f"Gate Counts       : {gate_counts}")
    print(f"Saved to          : {output_file}")

if __name__ == "__main__":
    run_evaluation()

