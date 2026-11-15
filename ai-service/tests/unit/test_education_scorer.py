import pytest

from app.schemas.matching import CandidateProfilePayload, Education, JobPayload
from app.services.matching.generic_matcher import GenericMatchingEngine


@pytest.mark.unit
def test_education_exact_degree_and_major_match(mock_semantic_matcher):
    """Exact IT major + Bachelor degree meets Bachelor CS requirement."""
    matcher = GenericMatchingEngine()
    cand = CandidateProfilePayload(
        educations=[
            Education(
                school_name="HCMUT",
                major="Computer Science",
                degree="Bachelor",
                gpa=3.6,
                gpa_scale=4.0,
            )
        ]
    )
    job = JobPayload(
        title="Backend Engineer",
        requirements="Tốt nghiệp đại học chuyên ngành Công nghệ thông tin / Computer Science.",
    )
    res = matcher._match_education(cand, job)
    assert res["degree_passed"] is True
    assert res["major_passed"] is True
    assert res["score"] >= 0.85


@pytest.mark.unit
def test_education_unrelated_major_penalized(mock_semantic_matcher):
    """Unrelated culinary major receives lower education relevance than CS major for SW Engineering."""
    matcher = GenericMatchingEngine()
    job = JobPayload(
        title="Backend Engineer",
        requirements="Tốt nghiệp đại học chuyên ngành Công nghệ thông tin.",
    )
    cs_cand = CandidateProfilePayload(
        educations=[Education(school_name="HUST", major="Software Engineering", degree="Bachelor")]
    )
    culinary_cand = CandidateProfilePayload(
        educations=[Education(school_name="Culinary Institute", major="Ẩm thực & Nấu ăn", degree="Bachelor")]
    )
    cs_res = matcher._match_education(cs_cand, job)
    culinary_res = matcher._match_education(culinary_cand, job)
    assert cs_res["score"] > culinary_res["score"]


@pytest.mark.unit
def test_education_missing_when_required_produces_unknown(mock_semantic_matcher):
    """Decision C: Empty educations when job states degree requirement yields UNKNOWN status and conservative prior."""
    matcher = GenericMatchingEngine()
    cand = CandidateProfilePayload(educations=[])
    job = JobPayload(
        title="Senior Accountant",
        requirements="Tốt nghiệp Đại học chuyên ngành Kế toán.",
    )
    res = matcher._match_education(cand, job)
    assert res["score"] == 0.40
    assert res["degree_passed"] is None
    assert res["education_status"] == "UNKNOWN"
    assert res["missing_data"] is True
    assert res["failures"] == []
