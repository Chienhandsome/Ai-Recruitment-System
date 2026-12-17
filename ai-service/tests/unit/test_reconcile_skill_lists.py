from app.services.matching.matching_engine import reconcile_skill_lists


def test_below_threshold_mandatory_moves_from_matched_to_missing():
    matched = [
        {"name": "Node.js"},
        {"name": "NestJS"},
        {"name": "PostgreSQL", "source": "Dự án (Cần phỏng vấn xác minh)"},
    ]
    failures = [{"type": "SKILL", "requirement": "PostgreSQL", "status": "FAIL"}]
    m, miss = reconcile_skill_lists(matched, ["PostgreSQL"], failures)
    assert [x["name"] for x in m] == ["Node.js", "NestJS"]
    assert miss == ["PostgreSQL"]


def test_lists_are_disjoint_and_deduped():
    m, miss = reconcile_skill_lists(
        [{"name": "Node.js"}, {"name": "nodejs"}, {"name": "NestJS"}],
        ["nest js", "Kubernetes", "Kubernetes"],
        [{"type": "SKILL", "requirement": "Kubernetes"}, {"type": "EXPERIENCE", "requirement": "x"}],
    )
    assert [x["name"] for x in m] == ["Node.js"]
    assert miss == ["nest js", "Kubernetes"]
    assert not ({s.lower() for s in miss} & {x["name"].lower() for x in m})


def test_no_failures_keeps_everything():
    m, miss = reconcile_skill_lists([{"name": "Docker"}], [], [])
    assert [x["name"] for x in m] == ["Docker"] and miss == []
