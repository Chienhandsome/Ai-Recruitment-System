import pytest

from app.schemas.matching import (
    CandidateProfilePayload,
    CandidateSkill,
    JobPayload,
    JobRequiredSkill,
    WorkExperience,
)
from app.services.matching.generic_matcher import GenericMatchingEngine


@pytest.mark.unit
def test_metamorphic_skill_addition_increases_skill_score(mock_semantic_matcher):
    """Adding a required skill to candidate profile monotonically increases skill score."""
    matcher = GenericMatchingEngine()
    job = JobPayload(
        title="Data Engineer",
        evaluation_date="2026-01-01",
        required_skills=[
            JobRequiredSkill(skill_name="Python", is_mandatory=True, minimum_level="INTERMEDIATE", minimum_years=1.0),
            JobRequiredSkill(skill_name="Pandas", is_mandatory=True, minimum_level="INTERMEDIATE", minimum_years=1.0),
        ],
    )
    exps = [
        WorkExperience(
            position_title="Data Analyst",
            start_date="2023-01-01",
            end_date="2025-12-31",
            description="Built data processing scripts using Python and Pandas.",
        )
    ]
    cand_1 = CandidateProfilePayload(
        skills=[CandidateSkill(skill_name="Python", proficiency_level="ADVANCED")],
        work_experiences=exps,
    )
    cand_2 = CandidateProfilePayload(
        skills=[
            CandidateSkill(skill_name="Python", proficiency_level="ADVANCED"),
            CandidateSkill(skill_name="Pandas", proficiency_level="ADVANCED"),
        ],
        work_experiences=exps,
    )
    res_1 = matcher._match_skills(cand_1, job)
    res_2 = matcher._match_skills(cand_2, job)
    assert res_2["score"] > res_1["score"]
    assert res_2["mandatory_ratio"] == 1.0


@pytest.mark.unit
def test_missing_mandatory_skill_flagged_in_missing_mandatory(mock_semantic_matcher):
    """Missing mandatory requirement is recorded in missing_mandatory with low mandatory_ratio."""
    matcher = GenericMatchingEngine()
    job = JobPayload(
        title="Cloud Engineer",
        required_skills=[
            JobRequiredSkill(skill_name="Kubernetes", is_mandatory=True),
        ],
    )
    cand = CandidateProfilePayload(
        skills=[CandidateSkill(skill_name="Microsoft Excel", proficiency_level="ADVANCED")]
    )
    res = matcher._match_skills(cand, job)
    assert "Kubernetes" in res["missing_mandatory"]
    assert res["mandatory_ratio"] == 0.0
