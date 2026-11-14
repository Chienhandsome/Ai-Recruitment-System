import sys
import torch
from pathlib import Path

sys.path.insert(0, str(Path(r"d:\DATN\Ai-Recruitment-System-Test-Deploy\audit_hcame_v4\scripts")))
import run_improvement_experiments as p8

p8._silence_logs()
p8.semantic_mod.MAX_EMBEDDING_CACHE_SIZE = 150000
p8.semantic_matcher.initialize()
torch.set_num_threads(4)

build_edge_fn = p8._load_edge_case_builder()

for cname, kw in [
    ("EXP1_RULES", {"enable_rule_fixes": True}),
    ("EXP1_AND_AC", {"enable_rule_fixes": True, "enable_decisions_ac": True}),
]:
    with p8.apply_experiment_patches(**kw) as cnt:
        ecs = build_edge_fn()
        failed = []
        passed = 0
        for ec in ecs:
            req_ec = p8.EvaluationRequest.model_validate(ec["payload"])
            resp_ec = p8.matching_engine.evaluate(req_ec)
            ok, msg = ec["assertion_fn"](resp_ec, ec["payload"])
            if ok:
                passed += 1
            else:
                failed.append((ec["test_id"], ec["severity_if_fail"], resp_ec.overall_score, resp_ec.mandatory_status, msg))
        print(f"\n=== {cname}: {passed}/{len(ecs)} passed, {len(failed)} failed, counters={cnt} ===")
        for f in failed:
            print("  FAIL:", f)
