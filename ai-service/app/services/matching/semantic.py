from collections import OrderedDict
import contextvars
import logging
import os
from typing import List, Optional

# pyrefly: ignore [missing-import]
import numpy as np

from app.adapters.modal_embedding import ModalEmbeddingClient
from app.core.config import settings
from app.ports.embedding_port import EmbeddingProviderError

logger = logging.getLogger("ai_matching.semantic")

MAX_EMBEDDING_CACHE_SIZE = 4096


class SemanticMatcher:
    """Compute semantic similarity with local or Modal-hosted embeddings."""

    _instance: Optional["SemanticMatcher"] = None

    def __new__(cls, model_name: str = None):
        if cls._instance is None:
            cls._instance = super(SemanticMatcher, cls).__new__(cls)
            cls._instance._model = None
            cls._instance._modal_client = None
            cls._instance._provider = settings.embedding_provider.strip().lower()
            cls._instance._embedding_cache = contextvars.ContextVar(
                "semantic_embedding_cache", default=None
            )
            cls._instance._global_cache = OrderedDict()
            cls._instance._dimension = 768
            if model_name is None:
                fine_tuned_path = os.path.join(
                    os.path.dirname(
                        os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
                    ),
                    "models",
                    "fine_tuned_embedder",
                )
                model_name = (
                    fine_tuned_path
                    if os.path.exists(fine_tuned_path) and os.listdir(fine_tuned_path)
                    else "XuanTruong03/ai-recruitment-embedder-v3"
                )
            cls._instance._model_name = model_name
            cls._instance._initialized = False
            cls._instance._debias_mu = None
            cls._instance._debias_pcs = None
            cls._instance._debias_c_floor = 0.0
            cls._instance._debias_enabled = (
                os.getenv("ENABLE_EMBEDDING_DEBIAS", "true").strip().lower()
                not in ("0", "false", "no")
            )
        elif model_name and model_name != cls._instance._model_name:
            cls._instance._model_name = model_name
            cls._instance._model = None
            cls._instance._initialized = False
            cls._instance._debias_mu = None
            cls._instance._debias_pcs = None
            cls._instance._debias_c_floor = 0.0
            cls._instance._global_cache.clear()
        return cls._instance

    def initialize(self) -> None:
        """Initialize the configured embedding provider once per process."""
        if self._initialized:
            return

        if self._provider == "modal":
            self._modal_client = ModalEmbeddingClient(
                endpoint_url=settings.modal_embedding_url,
                token_id=settings.modal_proxy_token_id,
                token_secret=settings.modal_proxy_token_secret,
                timeout_seconds=settings.embedding_timeout_seconds,
            )
            self._initialized = True
            self._load_debias_stats()
            logger.info("Modal embedding provider initialized")
            return

        if self._provider != "local":
            raise EmbeddingProviderError(
                f"Unsupported embedding provider: {self._provider}"
            )

        try:
            # pyrefly: ignore [missing-import]
            from sentence_transformers import SentenceTransformer

            logger.info("Loading local SentenceTransformer model: %s", self._model_name)
            self._model = SentenceTransformer(self._model_name)
            # PhoBERT max_position_embeddings is 258 (256 usable content tokens)
            self._model.max_seq_length = 256
            dim_getter = getattr(self._model, "get_embedding_dimension", None) or getattr(
                self._model, "get_sentence_embedding_dimension", None
            )
            if callable(dim_getter):
                dim = dim_getter()
                if isinstance(dim, int) and dim > 0:
                    self._dimension = dim
            self._initialized = True
            self._load_debias_stats()
            logger.info("SentenceTransformer model loaded successfully (dim=%s, max_seq=%s)", self._dimension, self._model.max_seq_length)
        except Exception as exc:
            logger.warning(
                "Could not load SentenceTransformer (%s); "
                "local similarity will use Jaccard",
                exc,
            )
            self._model = None
            self._initialized = False

    def _load_debias_stats(self) -> None:
        """Load zero-leakage Dev+Val All-but-the-Top PCA debiasing & c_floor stats if present."""
        self._debias_mu = None
        self._debias_pcs = None
        self._debias_c_floor = 0.0
        if not getattr(self, "_debias_enabled", True):
            return
        candidates = []
        if self._model_name and os.path.isdir(self._model_name):
            candidates.append(os.path.join(self._model_name, "debias_stats.npz"))
        default_dir = os.path.join(
            os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
            "models",
            "fine_tuned_embedder",
            "debias_stats.npz",
        )
        candidates.append(default_dir)
        stats_path = next((p for p in candidates if os.path.isfile(p)), None)
        if not stats_path:
            return
        try:
            with np.load(stats_path) as data:
                mu = np.asarray(data["mu"], dtype=np.float32)
                pcs = np.asarray(data["pcs"], dtype=np.float32)
                c_floor = float(np.asarray(data["c_floor"], dtype=np.float32).reshape(-1)[0])
            if mu.ndim == 1 and pcs.ndim == 2 and pcs.shape[1] == mu.shape[0]:
                self._debias_mu = mu
                self._debias_pcs = pcs
                self._debias_c_floor = max(0.0, min(0.5, c_floor))
                logger.info(
                    "Loaded embedding debias stats (%s): k=%d, dim=%d, c_floor=%.4f",
                    stats_path,
                    pcs.shape[0],
                    mu.shape[0],
                    self._debias_c_floor,
                )
        except Exception as exc:
            logger.warning("Failed to load debias_stats.npz (%s): %s", stats_path, exc)

    def _has_active_debias(self, dim: Optional[int] = None) -> bool:
        if (
            not getattr(self, "_debias_enabled", True)
            or getattr(self, "_debias_mu", None) is None
            or getattr(self, "_debias_pcs", None) is None
        ):
            return False
        if self._model is None and self._modal_client is None:
            return False
        if dim is not None and dim != int(self._debias_mu.shape[0]):
            return False
        return True

    def debias_matrix(self, vectors: np.ndarray) -> np.ndarray:
        """Apply All-but-the-Top centering + top-k PC projection row-wise when stats match."""
        arr = np.asarray(vectors, dtype=np.float32)
        if arr.ndim != 2 or arr.shape[0] == 0 or not self._has_active_debias(arr.shape[1]):
            return arr
        centered = arr - self._debias_mu
        proj = centered - (centered @ self._debias_pcs.T) @ self._debias_pcs
        norms = np.linalg.norm(proj, axis=1, keepdims=True)
        valid = norms[:, 0] > 1e-8
        out = arr.copy()
        out[valid] = proj[valid] / norms[valid]
        return out

    def calibrate_similarity_matrix(self, sim_matrix: np.ndarray) -> np.ndarray:
        """Apply contrast floor calibration to cosine similarity matrix when debiasing is active."""
        if not self._has_active_debias():
            return np.clip(sim_matrix, 0.0, 1.0)
        c_floor = float(self._debias_c_floor)
        return np.clip((sim_matrix - c_floor) / max(1.0 - c_floor, 1e-6), 0.0, 1.0)

    def _similarity_pair(
        self, vec1: np.ndarray, vec2: np.ndarray, debias: bool = True
    ) -> float:
        if (
            debias
            and vec1.ndim == 1
            and vec2.ndim == 1
            and vec1.shape == vec2.shape
            and self._has_active_debias(vec1.shape[0])
        ):
            proj = self.debias_matrix(np.stack([vec1, vec2], axis=0))
            raw_cos = self._cosine_similarity(proj[0], proj[1])
            c_floor = float(self._debias_c_floor)
            return float(np.clip((raw_cos - c_floor) / max(1.0 - c_floor, 1e-6), 0.0, 1.0))
        return self._cosine_similarity(vec1, vec2)

    def _cache_key(self, text: str) -> tuple:
        backend_id = id(self._modal_client) if self._provider == "modal" else id(self._model)
        return (self._provider, backend_id, text)

    def _put_global_cache(self, text: str, vec: np.ndarray) -> None:
        key = self._cache_key(text)
        if key in self._global_cache:
            self._global_cache.move_to_end(key)
        self._global_cache[key] = vec
        if len(self._global_cache) > MAX_EMBEDDING_CACHE_SIZE:
            self._global_cache.popitem(last=False)

    def prefetch(self, texts: List[str]) -> None:
        """Embed all unique evaluation texts in one provider batch."""
        unique_texts = list(
            dict.fromkeys(text.strip() for text in texts if text and text.strip())
        )
        self._embedding_cache.set({})
        if not unique_texts:
            return

        self.initialize()
        cache = {}
        missing_texts = []
        for t in unique_texts:
            key = self._cache_key(t)
            if key in self._global_cache:
                self._global_cache.move_to_end(key)
                cache[t] = self._global_cache[key]
            else:
                missing_texts.append(t)

        if missing_texts:
            try:
                if self._provider == "modal":
                    vectors = self._modal_client.embed(missing_texts)
                elif self._model is not None:
                    vectors = self._model.encode(
                        missing_texts,
                        batch_size=8,
                        convert_to_numpy=True,
                        normalize_embeddings=True,
                        show_progress_bar=False,
                    )
                else:
                    return

                for text, vector in zip(missing_texts, vectors, strict=True):
                    arr = np.asarray(vector, dtype=float)
                    cache[text] = arr
                    self._put_global_cache(text, arr)
            except Exception as exc:
                logger.warning("Prefetch embedding failed, falling back to on-demand/Jaccard: %s", exc)
                if "not enough memory" in str(exc).lower():
                    import gc
                    self._model = None
                    gc.collect()

        self._embedding_cache.set(cache)

    def clear_cache(self) -> None:
        self._embedding_cache.set(None)

    def compute_similarity(
        self, text1: str, text2: str, debias: bool = True
    ) -> float:
        if not text1 or not text2 or not text1.strip() or not text2.strip():
            return 0.0

        try:
            vec1, vec2 = self._vectors_for([text1, text2])
            return self._similarity_pair(vec1, vec2, debias=debias)
        except EmbeddingProviderError:
            raise
        except Exception as exc:
            logger.warning("Embedding similarity failed: %s", exc)

        return self._jaccard_similarity(text1, text2)

    def compute_best_similarity(
        self, target_text: str, candidate_texts: List[str], debias: bool = True
    ) -> float:
        valid_candidates = [text for text in candidate_texts if text and text.strip()]
        if not valid_candidates or not target_text or not target_text.strip():
            return 0.0

        try:
            vectors = self._vectors_for([target_text, *valid_candidates])
            target_vec = vectors[0]
            candidate_vectors = vectors[1:]
            scores = [
                self._similarity_pair(target_vec, vector, debias=debias)
                for vector in candidate_vectors
            ]
            return max(scores) if scores else 0.0
        except EmbeddingProviderError:
            raise
        except Exception as exc:
            logger.warning("Batch embedding similarity failed: %s", exc)

        scores = [
            self._jaccard_similarity(target_text, candidate)
            for candidate in valid_candidates
        ]
        return max(scores) if scores else 0.0

    def embed_batch(self, texts: List[str]) -> np.ndarray:
        """Return raw embedding matrix for a list of texts."""
        dim = getattr(self, "_dimension", 768)
        if not texts:
            return np.zeros((0, dim), dtype=float)
        try:
            vectors = self._vectors_for(texts)
            arr = np.asarray(vectors, dtype=float)
            if arr.ndim == 2 and arr.shape[1] > 0:
                self._dimension = arr.shape[1]
            return arr
        except Exception as exc:
            logger.warning("embed_batch failed: %s", exc)
            return np.zeros((len(texts), dim), dtype=float)

    def _vectors_for(self, texts: List[str]) -> List[np.ndarray]:
        self.initialize()
        cache = dict(self._embedding_cache.get() or {})
        missing_texts = []
        for text in dict.fromkeys(texts):
            if text in cache:
                continue
            key = self._cache_key(text)
            if key in self._global_cache:
                self._global_cache.move_to_end(key)
                cache[text] = self._global_cache[key]
            else:
                missing_texts.append(text)

        if missing_texts:
            if self._provider == "modal":
                vectors = self._modal_client.embed(missing_texts)
            elif self._model is not None:
                vectors = self._model.encode(
                    missing_texts,
                    batch_size=8,
                    convert_to_numpy=True,
                    normalize_embeddings=True,
                    show_progress_bar=False,
                )
            else:
                raise RuntimeError("Local embedding model is unavailable")

            for text, vector in zip(missing_texts, vectors, strict=True):
                arr = np.asarray(vector, dtype=float)
                cache[text] = arr
                self._put_global_cache(text, arr)

        self._embedding_cache.set(cache)
        return [cache[text] for text in texts]

    @staticmethod
    def _cosine_similarity(vec1: np.ndarray, vec2: np.ndarray) -> float:
        norm1 = np.linalg.norm(vec1)
        norm2 = np.linalg.norm(vec2)
        if norm1 == 0 or norm2 == 0:
            return 0.0
        similarity = float(np.dot(vec1, vec2) / (norm1 * norm2))
        return max(0.0, min(1.0, similarity))

    @staticmethod
    def _jaccard_similarity(text1: str, text2: str) -> float:
        words1 = set(text1.lower().split())
        words2 = set(text2.lower().split())
        if not words1 or not words2:
            return 0.0
        intersection = words1.intersection(words2)
        union = words1.union(words2)
        return len(intersection) / len(union)


semantic_matcher = SemanticMatcher()
