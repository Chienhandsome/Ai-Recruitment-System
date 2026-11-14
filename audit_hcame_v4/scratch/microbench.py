import json
import re
import sys
import time
from pathlib import Path
import torch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ai-service"))

from app.core.config import settings
settings.llm_enabled = False

from app.schemas.matching import CandidateProfilePayload, JobPayload
import app.services.matching.generic_matcher as gm_mod
from app.services.matching.knowledge_graph import skill_kg
from app.services.matching.late_interaction import late_interaction_scorer
from app.services.matching.semantic import semantic_matcher

with open(ROOT / "audit_hcame_v4/datasets/real_public_benchmark.json", encoding="utf-8") as f:
    d = json.load(f)

sen_pat = re.compile(
    r"(?:^|\s)(?:intern|internship|thực tập sinh|thực tập|fresher|junior|jr\.?|middle|mid|senior|sr\.?|lead|principal|staff|nhân viên|chuyên viên|trưởng nhóm|quản lý)(?=\s|$)",
    re.I,
)

u = set(skill_kg._macro_prototypes.values())
j_sample = JobPayload.model_validate(next(iter(d["jds"].values()))["job_payload"])
c_sample = CandidateProfilePayload.model_validate(next(iter(d["cvs"].values()))["profile"])

for c in d["cvs"].values():
    cp = CandidateProfilePayload.model_validate(c["profile"])
    for ex in cp.work_experiences or []:
        pt = (ex.position_title or "").lower().strip()
        pc = re.sub(r"\s+", " ", sen_pat.sub(" ", pt)).strip()
        fx = f"{(ex.description or '').lower()} {(ex.achievements or '').lower()}".strip()
        for x in (pt, pc, fx):
            if x:
                u.add(x)
    for ps in late_interaction_scorer.extract_passages_from_profile(cp):
        if ps and ps.strip():
            u.add(ps.strip())
    for sk in cp.skills or []:
        if sk.skill_name.strip():
            u.add(sk.skill_name.lower().strip())
    cd = f"{cp.profile.desired_title or ''} {cp.profile.professional_summary or ''}" if cp.profile else ""
    cs = " ".join(s.skill_name for s in cp.skills or [])
    cex = " ".join(f"{e.position_title or ''} {e.description or ''}" for e in cp.work_experiences or [])
    cf = f"{cd} {cs} {cex}".lower().strip()[:320]
    if cf:
        u.add(cf)

for j in d["jds"].values():
    jp = JobPayload.model_validate(j["job_payload"])
    jt = (jp.title or "").lower().strip()
    jc = re.sub(r"\s+", " ", sen_pat.sub(" ", jt)).strip()
    jf = f"{jp.title or ''} {jp.description or ''} {jp.requirements or ''}".lower().strip()[:320]
    for x in (jt, jc, jf):
        if x:
            u.add(x)
    for cl in late_interaction_scorer.extract_clauses_from_job(jp):
        if cl and cl.strip():
            u.add(cl.strip())
    for sk in jp.required_skills or []:
        if sk.skill_name.strip():
            u.add(sk.skill_name.lower().strip())

ul = sorted([x for x in u if x], key=len)
print("total_base_unique:", len(ul))
print("buckets <=30:", sum(len(x) <= 30 for x in ul),
      "31..100:", sum(30 < len(x) <= 100 for x in ul),
      "101..250:", sum(100 < len(x) <= 250 for x in ul),
      ">250:", sum(len(x) > 250 for x in ul))

semantic_matcher.initialize()
m = semantic_matcher._model
with torch.inference_mode():
    for name, sub in [
        ("short<=30", [x for x in ul if len(x) <= 30][:256]),
        ("med31-100", [x for x in ul if 30 < len(x) <= 100][:256]),
        ("long101-250", [x for x in ul if 100 < len(x) <= 250][:64]),
        ("xl>250", [x for x in ul if len(x) > 250][:64]),
    ]:
        t0 = time.perf_counter()
        m.encode(sub, batch_size=32, show_progress_bar=False, normalize_embeddings=True)
        dt = time.perf_counter() - t0
        print(f"{name:12s} n={len(sub):3d} -> {len(sub)/dt:6.2f} txt/s ({dt:.2f}s)", flush=True)

