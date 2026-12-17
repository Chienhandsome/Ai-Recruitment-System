from app.services.matching.matching_engine import reconcile_skill_lists


def test_matched_and_missing_are_disjoint():
    matched = [
        {"name": "PostgreSQL", "requires_interview_verification": True},
        {"name": "NestJS", "years_gap": 1},
        {"name": "Docker"},
    ]
    missing = ["PostgreSQL", "nest js", "Kubernetes", "Kubernetes"]
    m, miss = reconcile_skill_lists(matched, missing)
    assert miss == ["Kubernetes"]
    assert [x["name"] for x in m] == ["PostgreSQL", "NestJS", "Docker"]
    assert m[0]["requires_interview_verification"] is True


def test_matched_deduped():
    m, _ = reconcile_skill_lists([{"name": "Node.js"}, {"name": "nodejs"}], [])
    assert len(m) == 1
