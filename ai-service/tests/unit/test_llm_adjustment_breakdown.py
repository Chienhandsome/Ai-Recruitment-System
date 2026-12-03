import pytest

from app.schemas.matching import EvaluationRequest
from app.services.matching.llm_adjudicator import (
    LLMAdjudicationResult,
    llm_adjudicator,
)
from app.services.matching.matching_engine import matching_engine
from tests.fixtures.payload_factory import make_evaluation_payload

PILLARS = ("skills", "experience", "education", "other")


def _evaluate(monkeypatch, impact: float):
    result = LLMAdjudicationResult(project_impact_score=impact)
    monkeypatch.setattr(llm_adjudicator, "adjudicate", lambda **_: result)
    request = EvaluationRequest.model_validate(make_evaluation_payload())
    return matching_engine.evaluate(request)


@pytest.mark.unit
@pytest.mark.parametrize("impact", [4.8, 1.0, -4.8])
def test_llm_adjustment_keeps_pillars_within_max(
    monkeypatch, mock_semantic_matcher, impact
):
    response = _evaluate(monkeypatch, impact)
    breakdown = response.score_breakdown.model_dump()

    # The fixture must have at least one maxed pillar, or the test proves nothing.
    assert any(breakdown[k]["normalized_score"] == 100.0 for k in PILLARS)
    assert response.score_adjustment != 0.0
    for key in PILLARS:
        pillar = breakdown[key]
        assert 0.0 <= pillar["earned_points"] <= pillar["max_points"], key
        assert pillar["adjustment_points"] == pytest.approx(
            pillar["earned_points"] - pillar["base_points"], abs=0.001
        )
    assert sum(breakdown[k]["earned_points"] for k in PILLARS) == pytest.approx(
        response.overall_score, abs=0.001
    )
