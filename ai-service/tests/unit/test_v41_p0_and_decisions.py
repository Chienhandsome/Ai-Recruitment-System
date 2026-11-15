# pyrefly: ignore [missing-import]
import pytest

# pyrefly: ignore [missing-import]
from app.schemas.matching import (
    CandidateCertificate,
    CandidateLanguage,
    CandidateProfilePayload,
    CandidateSkill,
    Education,
    EvaluationRequest,
    JobPayload,
    JobRequiredCertificate,
    JobRequiredLanguage,
    JobRequiredSkill,
    JobWeightsConfig,
    WorkExperience,
)

# pyrefly: ignore [missing-import]
from app.services.matching.generic_matcher import GenericMatchingEngine

# pyrefly: ignore [missing-import]
from app.services.matching.matching_engine import matching_engine

# pyrefly: ignore [missing-import]
from app.services.matching.score_engine import ScoreEngine


@pytest.mark.unit
def test_decision_a_waiver_scoped_by_regulated_role(mock_semantic_matcher):
    """Decision A waives non-regulated degree/major mismatch with deep experience, but blocks regulated roles unless explicitly enabled."""
    matcher = GenericMatchingEngine()
    req_non_reg = EvaluationRequest(
        application_id="waiver-it",
        evaluation_date="2026-11-14",
        candidate_profile=CandidateProfilePayload(
            skills=[CandidateSkill(skill_name="Java", proficiency_level="EXPERT")],
            work_experiences=[
                WorkExperience(
                    position_title="Senior Java Engineer",
                    start_date="2018-01-01",
                    is_current=True,
                    description="Built Java backend services.",
                )
            ],
            educations=[Education(school_name="FTU", degree="Bachelor", major="Accounting")],
        ),
        job=JobPayload(
            title="Senior Software Engineer",
            required_experience_years=4.0,
            requirements="Bachelor in Computer Science required.",
            required_skills=[JobRequiredSkill(skill_name="Java", is_mandatory=True)],
        ),
    )
    resp_it = matching_engine.evaluate(req_non_reg)
    assert resp_it.experience_waiver_applied is True
    assert resp_it.mandatory_status == "CONDITIONAL_PASS"

    req_regulated = EvaluationRequest(
        application_id="waiver-nurse",
        evaluation_date="2026-11-14",
        candidate_profile=CandidateProfilePayload(
            skills=[CandidateSkill(skill_name="Patient Care", proficiency_level="EXPERT")],
            work_experiences=[
                WorkExperience(
                    position_title="Care Coordinator",
                    start_date="2018-01-01",
                    is_current=True,
                    description="Managed patient care workflows.",
                )
            ],
            educations=[Education(school_name="Other Univ", degree="Bachelor", major="Business Administration")],
        ),
        job=JobPayload(
            title="Registered Nurse",
            required_experience_years=3.0,
            requirements="Bachelor in Nursing required.",
            required_skills=[JobRequiredSkill(skill_name="Patient Care", is_mandatory=True)],
        ),
    )
    resp_nurse = matching_engine.evaluate(req_regulated)
    assert not resp_nurse.experience_waiver_applied
    assert resp_nurse.mandatory_status == "FAIL"
    assert matcher is not None


@pytest.mark.unit
def test_decision_b_opt_out_flag_disables_cap():
    """Per-JD reject_on_missing_mandatory=False disables overall_score cap while preserving mandatory_status=FAIL."""
    req = EvaluationRequest(
        application_id="opt-out-cap",
        candidate_profile=CandidateProfilePayload(),
        job=JobPayload(title="Engineer", reject_on_missing_mandatory=False),
        weights=JobWeightsConfig(skills=50, experience=30, education=10, other=10),
    )
    metrics = {
        "skills": {"score": 0.9, "mandatory_ratio": 0.5, "missing_mandatory": ["Go"]},
        "experience": {"score": 0.9, "relevant_years": 4.0, "total_years": 4.0},
        "education": {"score": 0.9},
        "other": {"score": 0.9},
    }
    res = ScoreEngine().calculate(metrics, req)
    assert res["mandatory_status"] == "FAIL"
    assert res["mandatory_score_cap"] is None
    assert res["overall_score"] == 90.0
    assert res["raw_competency_score"] == 90.0


@pytest.mark.unit
def test_p0_wrong_major_masters_never_beats_aligned_bachelor(mock_semantic_matcher):
    """Wrong-major Master's is capped <= 0.28 and scores strictly below aligned Bachelor."""
    matcher = GenericMatchingEngine()
    job = JobPayload(
        title="Software Engineer",
        requirements="Bachelor's degree in Computer Science required.",
    )
    master_pastry = CandidateProfilePayload(
        educations=[Education(school_name="CIA", degree="Master", major="Culinary Arts")]
    )
    bachelor_cs = CandidateProfilePayload(
        educations=[Education(school_name="HCMUT", degree="Bachelor", major="Computer Science")]
    )
    r_pastry = matcher._match_education(master_pastry, job)
    r_cs = matcher._match_education(bachelor_cs, job)
    assert r_pastry["score"] <= 0.28
    assert r_pastry["score"] < r_cs["score"]


@pytest.mark.unit
def test_p0_missing_major_returns_unknown_never_pass(mock_semantic_matcher):
    """Degree with major=None when JD specifies major returns UNKNOWN instead of bypassing."""
    matcher = GenericMatchingEngine()
    job = JobPayload(
        title="Software Engineer",
        requirements="Bachelor's degree in Computer Science required.",
    )
    cand = CandidateProfilePayload(
        educations=[Education(school_name="College", degree="Bachelor", major=None)]
    )
    res = matcher._match_education(cand, job)
    assert res["education_status"] == "UNKNOWN"
    assert res["major_passed"] is False
    assert res["score"] <= 0.45


@pytest.mark.unit
def test_p0_expired_certificate_and_cross_vendor_isolation(mock_semantic_matcher):
    """Expired certificates are excluded and Docker Certified Associate does not satisfy AWS Solutions Architect."""
    matcher = GenericMatchingEngine()
    job_rn = JobPayload(
        title="Registered Nurse",
        evaluation_date="2026-11-14",
        required_certificates=[JobRequiredCertificate(certificate_name="RN License", is_mandatory=True)],
    )
    cand_exp = CandidateProfilePayload(
        certificates=[
            CandidateCertificate(
                certificate_name="RN License",
                issuing_organization="State Board",
                issue_date="2016-01-01",
                expiry_date="2020-01-01",
            )
        ]
    )
    res_rn = matcher._match_certificates(cand_exp, job_rn)
    assert res_rn["score"] == 0.0
    assert len(res_rn["failures"]) == 1
    assert "RN License" in res_rn["expired_certificates"]

    job_aws = JobPayload(
        title="Cloud Architect",
        required_certificates=[
            JobRequiredCertificate(certificate_name="AWS Certified Solutions Architect", is_mandatory=True)
        ],
    )
    cand_docker = CandidateProfilePayload(
        certificates=[CandidateCertificate(certificate_name="Docker Certified Associate")]
    )
    res_aws = matcher._match_certificates(cand_docker, job_aws)
    assert res_aws["score"] == 0.0
    assert len(res_aws["failures"]) == 1


@pytest.mark.unit
def test_decision_c_missing_experience_dates_and_empty_language_level(mock_semantic_matcher):
    """Missing start_dates and blank language proficiency yield UNKNOWN rather than silent PASS or hard FAIL."""
    req = EvaluationRequest(
        application_id="unknown-fields",
        evaluation_date="2026-11-14",
        candidate_profile=CandidateProfilePayload(
            work_experiences=[
                WorkExperience(position_title="Accountant", description="Prepared financial statements.")
            ],
            languages=[CandidateLanguage(language="English", proficiency="")],
        ),
        job=JobPayload(
            title="Accountant",
            required_experience_years=3.0,
            required_languages=[
                JobRequiredLanguage(language="English", proficiency="IELTS 6.5", is_mandatory=True)
            ],
        ),
    )
    resp = matching_engine.evaluate(req)
    assert resp.mandatory_status == "UNKNOWN"
    assert "experience_dates" in resp.missing_data_fields
    assert "language_proficiency" in resp.missing_data_fields

