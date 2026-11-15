import pytest

from app.schemas.matching import (
    CandidateProfilePayload,
    CandidateSkill,
    JobPayload,
    JobRequiredSkill,
)
from app.services.matching.generic_matcher import GenericMatchingEngine
from app.utils.normalizer import normalize_skill_name


@pytest.mark.unit
def test_skill_matching_prefers_canonical_database_id():
    matcher = GenericMatchingEngine()
    candidate = CandidateProfilePayload(
        skills=[
            CandidateSkill(
                skill_id="canonical-excel-id",
                skill_name="Legacy display label",
                proficiency_level="ADVANCED",
            )
        ]
    )
    job = JobPayload(
        title="Office Executive",
        required_skills=[
            JobRequiredSkill(
                skill_id="canonical-excel-id",
                skill_name="Microsoft Excel",
                minimum_level="INTERMEDIATE",
            )
        ],
    )

    result = matcher._match_skills(candidate, job)

    assert result["score"] == 1.0
    assert result["missing_mandatory"] == []
    assert result["matched"][0]["source"] == "skills_list"


@pytest.mark.unit
def test_skill_matching_falls_back_to_database_normalized_name():
    matcher = GenericMatchingEngine()
    candidate = CandidateProfilePayload(
        skills=[
            CandidateSkill(
                skill_id="legacy-id",
                skill_name="MS Excel",
                normalized_name="microsoft-excel",
                proficiency_level="ADVANCED",
            )
        ]
    )
    job = JobPayload(
        title="Accountant",
        required_skills=[
            JobRequiredSkill(
                skill_id="canonical-id",
                skill_name="Microsoft Excel",
                normalized_name="microsoft-excel",
                minimum_level="INTERMEDIATE",
            )
        ],
    )

    result = matcher._match_skills(candidate, job)

    assert result["score"] == 1.0
    assert result["missing"] == []


@pytest.mark.unit
@pytest.mark.parametrize(
    ("raw_name", "canonical_name"),
    [
        ("MS Excel", "Microsoft Excel"),
        ("PPT", "Microsoft PowerPoint"),
        ("Golang", "Go"),
        ("CSKH", "Customer Service"),
        ("Tuyển dụng", "Recruitment"),
        ("Meta Ads", "Facebook Ads"),
    ],
)
def test_common_office_and_technology_aliases(raw_name, canonical_name):
    assert normalize_skill_name(raw_name) == canonical_name


@pytest.mark.unit
@pytest.mark.parametrize(
    ("cand_skill", "job_skill"),
    [
        ("PostgreSQL", "SQL"),
        ("MySQL", "SQL"),
        ("MISA", "Phần mềm kế toán"),
        ("Salesforce", "CRM"),
        ("Opera PMS", "PMS"),
        ("VNACCS", "Khai báo hải quan"),
        ("Facebook Ads", "Performance Marketing"),
    ],
)
def test_esco_multi_industry_subsumption_child_satisfies_parent(cand_skill, job_skill):
    matcher = GenericMatchingEngine()
    candidate = CandidateProfilePayload(
        skills=[CandidateSkill(skill_name=cand_skill, proficiency_level="INTERMEDIATE")]
    )
    job = JobPayload(
        title="Specialist",
        required_skills=[
            JobRequiredSkill(
                skill_name=job_skill,
                is_mandatory=True,
                minimum_level="INTERMEDIATE",
            )
        ],
    )
    result = matcher._match_skills(candidate, job)
    assert result["missing_mandatory"] == []
    assert any(m["name"] == job_skill for m in result["matched"])
    assert result["score"] >= 0.90


@pytest.mark.unit
def test_esco_subsumption_does_not_grant_reverse_or_blocked_pairs():
    matcher = GenericMatchingEngine()
    # Parent (SQL) must NOT silently auto-pass specific PostgreSQL as 0.95 subsumption
    cand_parent = CandidateProfilePayload(
        skills=[CandidateSkill(skill_name="SQL", proficiency_level="INTERMEDIATE")]
    )
    job_specific = JobPayload(
        title="Backend Engineer",
        required_skills=[
            JobRequiredSkill(skill_name="PostgreSQL", is_mandatory=True, minimum_level="INTERMEDIATE")
        ],
    )
    rev = matcher._match_skills(cand_parent, job_specific)
    assert "PostgreSQL" in rev["missing_mandatory"]

    # Non-substitutable pair (Docker -> Kubernetes) must stay blocked
    cand_docker = CandidateProfilePayload(
        skills=[CandidateSkill(skill_name="Docker", proficiency_level="ADVANCED")]
    )
    job_k8s = JobPayload(
        title="DevOps Engineer",
        required_skills=[
            JobRequiredSkill(skill_name="Kubernetes", is_mandatory=True, minimum_level="INTERMEDIATE")
        ],
    )
    k8s_res = matcher._match_skills(cand_docker, job_k8s)
    assert "Kubernetes" in k8s_res["missing_mandatory"]
