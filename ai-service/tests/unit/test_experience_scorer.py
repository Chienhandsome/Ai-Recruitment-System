from datetime import datetime, timezone

import pytest

from app.schemas.matching import (
    CandidateProfilePayload,
    JobPayload,
    WorkExperience,
)
from app.services.matching.generic_matcher import GenericMatchingEngine


@pytest.mark.unit
def test_overlapping_tenures_are_merged_without_double_counting(mock_semantic_matcher):
    """Parallel jobs in the same 2-year window sum to ~2.0 years, not ~4.0 years."""
    matcher = GenericMatchingEngine()
    exps = [
        WorkExperience(
            position_title="Backend Developer",
            start_date="2022-01-01",
            end_date="2024-01-01",
        ),
        WorkExperience(
            position_title="Part-time API Consultant",
            start_date="2022-06-01",
            end_date="2023-12-01",
        ),
    ]
    years = matcher._calculate_total_years(
        exps, eval_dt=datetime(2025, 1, 1, tzinfo=timezone.utc)
    )
    assert 1.9 <= years <= 2.1


@pytest.mark.unit
def test_experience_senior_outscores_intern_same_duration(mock_semantic_matcher):
    """Role alignment & seniority: Backend Developer scores higher than Backend Intern on Backend Developer JD."""
    matcher = GenericMatchingEngine()
    eval_dt = datetime(2026, 7, 1, tzinfo=timezone.utc)
    job = JobPayload(
        title="Backend Developer",
        required_experience_years=1.0,
        experience_level="MIDDLE",
        evaluation_date="2026-07-01",
    )
    intern_cand = CandidateProfilePayload(
        work_experiences=[
            WorkExperience(
                position_title="Backend Intern",
                start_date="2025-01-01",
                end_date="2026-06-30",
            )
        ]
    )
    dev_cand = CandidateProfilePayload(
        work_experiences=[
            WorkExperience(
                position_title="Backend Developer",
                start_date="2025-01-01",
                end_date="2026-06-30",
            )
        ]
    )
    res_intern = matcher._match_experience(intern_cand, job, domain_compat=1.0, eval_dt=eval_dt)
    res_dev = matcher._match_experience(dev_cand, job, domain_compat=1.0, eval_dt=eval_dt)
    assert res_dev["score"] > res_intern["score"]


@pytest.mark.unit
def test_zero_required_years_does_not_penalize_fresher(mock_semantic_matcher):
    """When required_experience_years == 0.0, evaluation avoids ZeroDivisionError and credits short internships."""
    matcher = GenericMatchingEngine()
    job = JobPayload(
        title="QA Intern",
        required_experience_years=0.0,
        evaluation_date="2026-06-01",
    )
    empty_cand = CandidateProfilePayload(work_experiences=[])
    res_empty = matcher._match_experience(empty_cand, job, domain_compat=1.0)
    assert res_empty["duration_score"] == 0.0
    assert 0.0 <= res_empty["score"] <= 1.0

    intern_cand = CandidateProfilePayload(
        work_experiences=[
            WorkExperience(
                position_title="QA Intern",
                start_date="2026-01-01",
                end_date="2026-04-01",
            )
        ]
    )
    res_intern = matcher._match_experience(
        intern_cand,
        job,
        domain_compat=1.0,
        eval_dt=datetime(2026, 6, 1, tzinfo=timezone.utc),
    )
    assert res_intern["duration_score"] >= 0.8
