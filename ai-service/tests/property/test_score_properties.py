import pytest

from app.schemas.matching import (
    CandidateProfilePayload,
    CandidateSkill,
    EvaluationRequest,
    JobPayload,
    JobRequiredSkill,
    JobWeightsConfig,
    WorkExperience,
)
from app.services.matching.generic_matcher import GenericMatchingEngine
from app.services.matching.score_engine import ScoreEngine


def _make_metrics(skills: float, experience: float, education: float, other: float) -> dict:
    return {
        "skills": {
            "score": skills / 100.0,
            "mandatory_ratio": 1.0,
            "missing_mandatory": [],
            "conditional_mandatory": [],
            "matched": [],
        },
        "experience": {"score": experience / 100.0},
        "education": {"score": education / 100.0},
        "other": {"score": other / 100.0},
        "domain_compatibility": 1.0,
        "audit": {"evidence_confidence": 1.0, "risk_flags": []},
    }


def _make_request(weights: JobWeightsConfig | None = None) -> EvaluationRequest:
    return EvaluationRequest(
        application_id="prop-test-1",
        candidate_profile=CandidateProfilePayload(),
        job=JobPayload(
            title="Engineer",
            required_skills=[JobRequiredSkill(skill_name="Python", is_mandatory=True)],
        ),
        weights=weights,
    )


@pytest.mark.unit
@pytest.mark.parametrize(
    "skills,experience,education,other",
    [
        (0.0, 0.0, 0.0, 0.0),
        (100.0, 100.0, 100.0, 100.0),
        (82.5, 64.25, 90.0, 50.0),
        (15.0, 88.0, 40.0, 100.0),
    ],
)
def test_score_engine_bounds_and_breakdown_sum(skills, experience, education, other):
    """FinalScore is strictly within [0, 100] and Largest-Remainder breakdown sums accurately."""
    engine = ScoreEngine()
    res = engine.calculate(
        _make_metrics(skills, experience, education, other),
        _make_request(),
    )
    assert 0.0 <= res["overall_score"] <= 100.0
    breakdown_sum = sum(v["base_points"] for v in res["score_breakdown"].values())
    assert breakdown_sum == pytest.approx(res["overall_score"], abs=0.05)


@pytest.mark.unit
@pytest.mark.parametrize(
    "base_scores",
    [
        (40.0, 50.0, 60.0, 50.0),
        (70.0, 70.0, 70.0, 70.0),
    ],
)
def test_score_engine_monotonicity_across_pillars(base_scores):
    """Strictly increasing any single positive-weight pillar never decreases overall_score."""
    s, e, ed, o = base_scores
    engine = ScoreEngine()
    req = _make_request()
    baseline = engine.calculate(_make_metrics(s, e, ed, o), req)["overall_score"]
    boosted_skills = engine.calculate(_make_metrics(s + 10.0, e, ed, o), req)["overall_score"]
    boosted_exp = engine.calculate(_make_metrics(s, e + 10.0, ed, o), req)["overall_score"]
    assert boosted_skills >= baseline
    assert boosted_exp >= baseline


@pytest.mark.unit
@pytest.mark.parametrize("w_sum", [1.0, 100.0, 200.0])
def test_score_engine_scale_invariance_of_weights(w_sum):
    """Scaling all weights proportionally preserves the weighted overall_score."""
    engine = ScoreEngine()
    metrics = _make_metrics(80.0, 60.0, 90.0, 50.0)
    base = engine.calculate(
        metrics,
        _make_request(JobWeightsConfig(skills=40.0, experience=30.0, education=15.0, other=15.0)),
    )["overall_score"]
    scaled = engine.calculate(
        metrics,
        _make_request(
            JobWeightsConfig(
                skills=0.40 * w_sum,
                experience=0.30 * w_sum,
                education=0.15 * w_sum,
                other=0.15 * w_sum,
            )
        ),
    )["overall_score"]
    assert scaled == pytest.approx(base, abs=0.05)


@pytest.mark.unit
@pytest.mark.parametrize(
    "skill_name",
    ["Python", "Kế toán tổng hợp", "Docker & Kubernetes", "Phân tích dữ liệu"],
)
def test_generic_matcher_skill_bounds_and_unicode_stability(
    mock_semantic_matcher, skill_name
):
    """GenericMatchingEngine handles Unicode skill names safely with score in [0, 1]."""
    matcher = GenericMatchingEngine()
    cand = CandidateProfilePayload(
        skills=[CandidateSkill(skill_name=skill_name, proficiency_level="ADVANCED")],
        work_experiences=[
            WorkExperience(
                position_title="Specialist",
                start_date="2022-01-01",
                end_date="2024-01-01",
                description=f"Worked extensively with {skill_name}.",
            )
        ],
    )
    job = JobPayload(
        title="Specialist",
        required_skills=[
            JobRequiredSkill(
                skill_name=skill_name,
                is_mandatory=True,
                minimum_years=1.0,
                minimum_level="INTERMEDIATE",
            )
        ],
        required_experience_years=1.0,
        evaluation_date="2025-01-01",
    )
    res = matcher.evaluate(cand, job)
    assert 0.0 <= res["skills"]["score"] <= 1.0
    assert 0.0 <= res["experience"]["score"] <= 1.0
    assert res["skills"]["mandatory_ratio"] == pytest.approx(1.0)
