import pytest

from app.schemas.matching import (
    CandidateProfilePayload,
    CandidateProject,
    JobPayload,
    JobRequiredSkill,
)
from app.services.matching.generic_matcher import GenericMatchingEngine


@pytest.mark.unit
def test_relevant_projects_score_above_irrelevant_projects(mock_semantic_matcher):
    """Projects applying JD stack and role score substantially higher than unrelated projects."""
    matcher = GenericMatchingEngine()
    job = JobPayload(
        title="Backend Developer",
        required_skills=[
            JobRequiredSkill(skill_name="NestJS", is_mandatory=True),
            JobRequiredSkill(skill_name="PostgreSQL", is_mandatory=True),
        ],
    )
    strong_cand = CandidateProfilePayload(
        projects=[
            CandidateProject(
                project_name="Smart Recruitment Platform",
                project_role="Backend Developer",
                description="Built scalable REST APIs and job matching pipelines using NestJS and PostgreSQL.",
                technologies=["NestJS", "PostgreSQL", "Docker"],
            )
        ]
    )
    weak_cand = CandidateProfilePayload(
        projects=[
            CandidateProject(
                project_name="Wedding Floral Decoration",
                project_role="Decorator",
                description="Arranged flower bouquets for weekend banquet events.",
                technologies=["Floral Design"],
            )
        ]
    )
    res_strong = matcher._eval_projects(strong_cand, job)
    res_weak = matcher._eval_projects(weak_cand, job)
    assert res_strong["project_count"] == 1
    assert res_strong["skill_app_ratio"] == pytest.approx(1.0)
    assert res_strong["score"] > res_weak["score"]


@pytest.mark.unit
def test_empty_projects_returns_zero_count_and_zero_score(mock_semantic_matcher):
    matcher = GenericMatchingEngine()
    job = JobPayload(title="Backend Developer")
    cand = CandidateProfilePayload(projects=[])
    res = matcher._eval_projects(cand, job)
    assert res["score"] == 0.0
    assert res["project_count"] == 0
