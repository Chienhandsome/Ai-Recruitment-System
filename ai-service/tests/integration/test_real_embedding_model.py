from pathlib import Path
import pytest
from app.services.matching.semantic import SemanticMatcher


@pytest.mark.slow
@pytest.mark.integration
def test_real_sentence_transformer_similarity():
    """
    Integration test using the local fine-tuned Vietnamese/bilingual SentenceTransformer model.
    Validates semantic similarity between related tech descriptions vs. unrelated topics.
    """
    matcher = SemanticMatcher()
    model_path = matcher._model_name or ""
    if not (model_path and Path(model_path).exists()):
        pytest.skip(f"Local embedding model not available at {model_path}")

    matcher.initialize()

    text_target = "Junior Backend Developer with NestJS and PostgreSQL REST API experience"
    text_related = "Backend Engineer developing scalable RESTful web microservices using NestJS and SQL"
    text_unrelated = "Senior Financial Accountant managing monthly balance sheets and audit tax reports"

    sim_related = matcher.compute_similarity(text_target, text_related)
    sim_unrelated = matcher.compute_similarity(text_target, text_unrelated)

    assert 0.0 <= sim_related <= 1.0
    assert 0.0 <= sim_unrelated <= 1.0
    assert sim_related > sim_unrelated, f"Expected related sim ({sim_related:.3f}) > unrelated sim ({sim_unrelated:.3f})"
