"""Application settings loaded from environment variables."""

import os
from dataclasses import dataclass, field

from dotenv import load_dotenv

load_dotenv()


@dataclass
class Settings:
    # AI Service
    ai_service_port: int = field(
        default_factory=lambda: int(os.getenv("AI_SERVICE_PORT", "8000"))
    )
    ai_service_host: str = field(
        default_factory=lambda: os.getenv("AI_SERVICE_HOST", "127.0.0.1")
    )

    # RabbitMQ
    rabbitmq_url: str = field(
        default_factory=lambda: os.getenv(
            "RABBITMQ_URL", "amqp://guest:guest@localhost:5672"
        )
    )

    # Supabase (for downloading resume files)
    supabase_url: str = field(default_factory=lambda: os.getenv("SUPABASE_URL", ""))
    supabase_service_role_key: str = field(
        default_factory=lambda: os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    )
    supabase_storage_bucket: str = field(
        default_factory=lambda: os.getenv("SUPABASE_STORAGE_BUCKET", "resumes")
    )

    # LLM (Gemini)
    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", ""))
    llm_enabled: bool = field(
        default_factory=lambda: os.getenv("LLM_ENABLED", "true").strip().lower()
        not in {"0", "false", "no", "off"}
    )
    llm_model: str = field(
        default_factory=lambda: os.getenv("LLM_MODEL", "gemini-3.5-flash-lite")
    )
    llm_fallback_model: str = field(
        default_factory=lambda: os.getenv("LLM_FALLBACK_MODEL", "gemma-4-26b-a4b-it")
    )
    prompt_version: str = field(
        default_factory=lambda: os.getenv("RESUME_PROMPT_VERSION", "2.0")
    )
    parser_version: str = field(
        default_factory=lambda: os.getenv("RESUME_PARSER_VERSION", "2.0")
    )

    # Embedding provider. Keep local as the development default; production can
    # switch to the authenticated Modal endpoint without changing scoring code.
    embedding_provider: str = field(
        default_factory=lambda: os.getenv("EMBEDDING_PROVIDER", "local")
    )
    modal_embedding_url: str = field(
        default_factory=lambda: os.getenv("MODAL_EMBEDDING_URL", "")
    )
    modal_proxy_token_id: str = field(
        default_factory=lambda: os.getenv("MODAL_PROXY_TOKEN_ID", "")
    )
    modal_proxy_token_secret: str = field(
        default_factory=lambda: os.getenv("MODAL_PROXY_TOKEN_SECRET", "")
    )
    embedding_timeout_seconds: float = field(
        default_factory=lambda: float(os.getenv("EMBEDDING_TIMEOUT_SECONDS", "300"))
    )

    # RabbitMQ topology
    rabbitmq_exchange: str = "ai_recruitment_events"
    rabbitmq_queue: str = "resume_analysis_queue"
    routing_key_requested: str = "resume.analysis.requested"
    routing_key_completed: str = "resume.analysis.completed"
    routing_key_failed: str = "resume.analysis.failed"
    routing_key_dead: str = "resume.analysis.dead"
    rabbitmq_dead_letter_exchange: str = "ai_recruitment_dlx"
    rabbitmq_dead_letter_queue: str = "resume_analysis_dead_queue"

    evaluation_queue: str = "evaluation_queue"
    evaluation_result_queue: str = "evaluation_queue_result"
    evaluation_dead_letter_queue: str = "evaluation_dead_queue"
    evaluation_routing_key_requested: str = "evaluation.requested"
    evaluation_routing_key_completed: str = "evaluation.completed"
    evaluation_routing_key_failed: str = "evaluation.failed"
    evaluation_routing_key_dead: str = "evaluation.dead"


settings = Settings()
