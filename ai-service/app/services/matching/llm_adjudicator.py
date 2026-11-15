"""
LLM Semantic Adjudicator & Depth Evaluator for H-CAME V4.
Uses Google Gemini (with Structured Output) to evaluate project depth,
business impact, and resolve borderline / ambiguous qualification criteria.
Does NOT generate interview questions (as requested).
"""
from collections import OrderedDict
import hashlib
import json
import logging
import os
import time
from typing import Any, Dict, Optional, Tuple
from google import genai
from google.genai import errors, types
from pydantic import BaseModel, Field, ValidationError

from app.core.config import settings
from app.schemas.matching import CandidateProfilePayload, JobPayload

logger = logging.getLogger(__name__)
MAX_LLM_CACHE_SIZE = 512


class LLMAdjudicationResult(BaseModel):
    project_impact_score: float = Field(
        default=0.0,
        description="Điểm cộng/trừ cho độ phức tạp, quy mô và chiều sâu thực tế của dự án/công việc trong hồ sơ (-5.0 đến +5.0). Dự án quy mô lớn, kỹ thuật cao được cộng điểm; dự án nhỏ lẻ, mô tả sơ sài bị trừ điểm nhẹ.",
    )
    borderline_skill_confirmed: bool = Field(
        default=True,
        description="Xác nhận ứng viên có thực sự nắm vững các kỹ năng yêu cầu trong thực tế hay không (True nếu chứng minh được qua ngữ cảnh, False nếu chỉ là nói suông/thiếu bằng chứng).",
    )
    seniority_depth_multiplier: float = Field(
        default=1.0,
        description="Hệ số chiều sâu thâm niên thực chiến (từ 0.9 đến 1.1).",
    )
    concise_reasoning: str = Field(
        default="",
        description="Nhận xét chuyên môn ngắn gọn (1-2 câu) giải thích lý do đánh giá hoặc điều chỉnh điểm của LLM.",
    )


class SkillTransferJudgement(BaseModel):
    is_transferable: bool = Field(
        description="Có thể chuyển giao năng lực thực tế giữa 2 kỹ năng này trong công việc hay không (True nếu người làm kỹ năng nguồn có thể học và thích ứng nhanh với kỹ năng mục tiêu, False nếu hoàn toàn khác biệt hoặc thuộc ngành nghề khác)."
    )
    transfer_credit: float = Field(
        default=0.0,
        description="Tỷ lệ kế thừa năng lực từ 0.0 (không kế thừa) đến 1.0 (kế thừa hoàn toàn). Ví dụ: 0.8 cho kỹ năng rất gần, 0.0 cho kỹ năng không liên quan."
    )
    reason_vi: str = Field(
        default="",
        description="Giải thích ngắn gọn 1 câu bằng tiếng Việt về lý do chuyển giao hoặc từ chối chuyển giao để báo cáo cho HR."
    )


SKILL_TRANSFER_SYSTEM_PROMPT = """Bạn là Chuyên gia Đánh giá Kỹ năng và Năng lực Tuyển dụng Đa ngành (Senior Cross-Industry Skill Transfer Assessor).
Nhiệm vụ của bạn:
Thẩm định xem một nhân sự có kinh nghiệm ở 'Kỹ năng ứng viên có' (Source Skill) có thể chuyển giao (transfer) sang 'Kỹ năng yêu cầu tuyển dụng' (Target Skill) trong bối cảnh ngành nghề hay không.
Hệ thống tuyển dụng bao quát nhiều ngành nghề: Công nghệ thông tin, Marketing, Bán hàng, Kế toán & Tài chính, Logistics & Chuỗi cung ứng, Khách sạn & Nhà hàng, Nhân sự, Thiết kế, Kỹ thuật/Sản xuất.

NGUYÊN TẮC THẨM ĐỊNH ĐA NGÀNH:
1. KHÁC NGÀNH NGHỀ HOẶC LĨNH VỰC NGHIỆP VỤ HOÀN TOÀN KHÁC:
   - Ví dụ: 'Advantage+ Shopping Campaigns (Meta Ads)' vs 'Tailwind CSS' (Marketing Ads vs Frontend IT).
   - Ví dụ: 'Kế toán thuế TNCN' vs 'Lập trình Python' (Kế toán vs IT).
   - Ví dụ: 'Lễ tân khách sạn' vs 'Quản trị mạng hệ thống' (Khách sạn vs IT).
   - Ví dụ: 'Quản lý kho nội địa' vs 'Kê khai hải quan quốc tế VNACCS'.
   -> is_transferable = False, transfer_credit = 0.0, reason_vi nêu rõ hai kỹ năng thuộc hai lĩnh vực nghiệp vụ hoàn toàn khác biệt.
2. CÙNG NGÀNH HOẶC CÙNG PHÂN KHÚC NGHIỆP VỤ TƯƠNG ĐỒNG (Lateral Transfer):
   - Ví dụ: 'Vue.js' vs 'React' (Frontend Web Frameworks) -> is_transferable = True, credit = 0.82.
   - Ví dụ: 'Google Ads' vs 'Facebook Ads' (Performance Marketing) -> is_transferable = True, credit = 0.80.
   - Ví dụ: 'Smile PMS' vs 'Opera PMS' (Hotel Front Desk Systems) -> is_transferable = True, credit = 0.80.
   - Ví dụ: 'MISA' vs 'Bravo/Fast' (Phần mềm kế toán Việt Nam) -> is_transferable = True, credit = 0.85.
   -> is_transferable = True, transfer_credit từ 0.70 đến 0.85, reason_vi giải thích sự tương đồng nghiệp vụ.
3. QUAN HỆ BAO HÀM CHA - CON ĐA NGÀNH (Is-A / Subsumption: Công cụ cụ thể -> Khái niệm cha):
   - Nếu ứng viên có công cụ/chuyên môn cụ thể (Source Skill) là trường hợp con của yêu cầu tổng quát hơn (Target Skill), ví dụ: 'PostgreSQL'/'MySQL' -> 'SQL', 'MISA'/'SAP FICO' -> 'Phần mềm kế toán', 'Salesforce'/'HubSpot' -> 'CRM', 'Meta Ads' -> 'Performance Marketing', 'Opera PMS' -> 'Hệ thống quản lý khách sạn (PMS)', 'VNACCS' -> 'Khai báo hải quan':
   -> is_transferable = True, transfer_credit = 0.95 (KHÔNG phụ thuộc thâm niên nguồn < 1.0 năm).
   - Chiều ngược lại (chỉ có khái niệm chung -> đòi công cụ chuyên sâu đặc thù): chỉ chuyển giao một phần thấp (credit <= 0.60) hoặc is_transferable = False nếu là công cụ chuyên sâu riêng.
4. KHÔNG CHUYỂN GIAO KỸ NĂNG KHÔNG THAY THẾ ĐƯỢC:
   - Không đánh đồng 'Docker' -> 'Kubernetes', 'HTML/CSS' -> 'JavaScript', 'SEO' -> 'Performance Marketing', 'Kế toán tài chính' -> 'Kế toán thuế', 'UI Design' -> 'UX Research', 'Sales' -> 'Business Development'.
5. THÂM NIÊN KỸ NĂNG NGUỒN QUÁ NGẮN (< 1.0 NĂM) VỚI CHUYỂN GIAO NGANG HÀNG:
   - Nếu không phải quan hệ bao hàm (mục 3) mà ứng viên làm chưa đủ 1 năm ở công cụ nguồn -> Cần xem xét khắt khe, nếu không đủ chiều sâu thì is_transferable = False hoặc credit rất thấp.
TUYỆT ĐỐI KHÔNG sinh câu hỏi phỏng vấn. Chỉ trả lời JSON theo đúng schema."""


ADJUDICATION_SYSTEM_PROMPT = """Bạn là Chuyên gia Đánh giá Kỹ thuật và Năng lực Ứng viên (Senior Technical Talent Assessor).
Nhiệm vụ của bạn:
1. Đọc mô tả công việc (JD) và hồ sơ kinh nghiệm, dự án thực tế của ứng viên.
2. Đánh giá ĐỘ SÂU THỰC CHIẾN và QUY MÔ DỰ ÁN (project_impact_score từ -5.0 đến +5.0):
   - Cộng điểm (+1.0 đến +5.0): Dự án có độ phức tạp cao, quy mô lớn, số liệu thành tựu rõ ràng, giải quyết bài toán khó.
   - Điểm 0.0: Dự án ở mức tiêu chuẩn, phù hợp kỳ vọng bình thường.
   - Trừ điểm (-1.0 đến -5.0): Mô tả chung chung, thiếu số liệu, dự án quy mô nhỏ, công việc chỉ mang tính hỗ trợ cơ bản.
3. Thẩm định các kỹ năng ca biên hoặc tuyên bố năng lực (borderline_skill_confirmed: true/false).
4. Đưa ra nhận xét chuyên môn ngắn gọn (concise_reasoning: tối đa 2 câu).
LƯU Ý QUAN TRỌNG: Tuyệt đối KHÔNG sinh câu hỏi phỏng vấn. Chỉ tập trung vào thẩm định chiều sâu và điều chỉnh điểm số.
"""


class LLMAdjudicator:
    def __init__(
        self,
        api_key: str = "",
        model_name: str = "",
        fallback_model: str = "",
    ):
        self._api_key = api_key or settings.gemini_api_key
        self._model_name = model_name or settings.llm_model
        self._fallback_model = fallback_model or getattr(
            settings, "llm_fallback_model", "gemma-4-26b-a4b-it"
        )
        self._client = None
        self._quota_cooldown_until: float = 0.0
        self._transfer_cache: OrderedDict[Tuple[str, str, str], SkillTransferJudgement] = OrderedDict()
        self._adjudicate_cache: OrderedDict[str, LLMAdjudicationResult] = OrderedDict()
        self._transfer_cache_path = os.path.join(
            os.path.dirname(os.path.dirname(os.path.dirname(__file__))),
            "data",
            "llm_skill_transfer_cache.json",
        )
        self._load_persistent_transfer_cache()
        if self._api_key:
            try:
                self._client = genai.Client(api_key=self._api_key)
            except Exception as e:
                logger.warning("Failed to initialize GenAI client: %s", e)

    def _load_persistent_transfer_cache(self) -> None:
        if not os.path.exists(self._transfer_cache_path):
            return
        try:
            with open(self._transfer_cache_path, "r", encoding="utf-8") as f:
                raw = json.load(f)
            if isinstance(raw, dict):
                for k_str, val in list(raw.items())[-MAX_LLM_CACHE_SIZE:]:
                    parts = k_str.split("||")
                    if len(parts) == 3:
                        self._transfer_cache[(parts[0], parts[1], parts[2])] = SkillTransferJudgement(**val)
        except Exception as exc:
            logger.debug("Could not load persistent skill transfer cache: %s", exc)

    def _save_persistent_transfer_cache(self) -> None:
        try:
            os.makedirs(os.path.dirname(self._transfer_cache_path), exist_ok=True)
            serializable = {
                f"{k[0]}||{k[1]}||{k[2]}": v.model_dump()
                for k, v in self._transfer_cache.items()
            }
            with open(self._transfer_cache_path, "w", encoding="utf-8") as f:
                json.dump(serializable, f, ensure_ascii=False, indent=2)
        except Exception as exc:
            logger.debug("Could not persist skill transfer cache: %s", exc)

    @property
    def is_available(self) -> bool:
        return bool(
            settings.llm_enabled
            and self._api_key
            and self._client is not None
            and time.time() >= self._quota_cooldown_until
        )

    def _generate_with_fallback(
        self,
        prompt: str,
        system_instruction: str,
        response_schema: Any,
    ) -> Optional[str]:
        models_to_try = [self._model_name]
        if self._fallback_model and self._fallback_model != self._model_name:
            models_to_try.append(self._fallback_model)

        exhausted_models = 0
        for idx, model in enumerate(models_to_try):
            try:
                response = self._client.models.generate_content(
                    model=model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system_instruction,
                        response_mime_type="application/json",
                        response_schema=response_schema,
                        temperature=0.0,
                    ),
                )
                if response and response.text:
                    if idx > 0:
                        logger.info("[LLMAdjudicator] Fallback model '%s' succeeded", model)
                    return response.text
                logger.warning("[LLMAdjudicator] Model '%s' returned empty response", model)
            except errors.APIError as exc:
                err_str = str(exc)
                if "429" in err_str or "RESOURCE_EXHAUSTED" in err_str:
                    exhausted_models += 1
                logger.warning("[LLMAdjudicator] Model '%s' API error: %s", model, exc)
                if idx < len(models_to_try) - 1:
                    logger.info("Attempting fallback model '%s'...", models_to_try[idx + 1])
                    continue
            except Exception as exc:
                err_str = str(exc)
                if "429" in err_str or "RESOURCE_EXHAUSTED" in err_str:
                    exhausted_models += 1
                logger.warning("[LLMAdjudicator] Model '%s' unexpected error: %s", model, exc)
                if idx < len(models_to_try) - 1:
                    logger.info("Attempting fallback model '%s'...", models_to_try[idx + 1])
                    continue

        if exhausted_models >= len(models_to_try):
            self._quota_cooldown_until = time.time() + 60.0
            logger.warning(
                "[LLMAdjudicator] All models exhausted quota. Pausing adjudicator for 60 seconds."
            )

        return None

    def adjudicate(
        self,
        cand_profile: CandidateProfilePayload,
        job: JobPayload,
        match_metrics: Dict[str, Any],
        final_scores: Dict[str, Any],
    ) -> Optional[LLMAdjudicationResult]:
        """
        Adjudicate candidate experience and project depth using LLM.
        Returns LLMAdjudicationResult if successful, or None if skipped/failed.
        """
        if not self.is_available:
            return None

        has_borderline_skills = any(
            m.get("requires_interview_verification")
            or "Kỹ năng chuyển giao" in m.get("source", "")
            for m in match_metrics.get("skills", {}).get("matched", [])
        )

        # Optimization: Only run LLM adjudication on borderline candidates (45.0 <= score <= 82.0)
        # or candidates with transferable/borderline skills to avoid wasting API quota and shifting calibrated high matches.
        base_score = float(final_scores.get("overall_score", 0.0) or 0.0)
        if base_score < 45.0 or (base_score > 82.0 and not has_borderline_skills):
            return None

        prompt = self._build_prompt(cand_profile, job, match_metrics, base_score)
        cache_key = hashlib.sha256(prompt.encode("utf-8")).hexdigest()
        if cache_key in self._adjudicate_cache:
            self._adjudicate_cache.move_to_end(cache_key)
            return self._adjudicate_cache[cache_key]

        raw_json = self._generate_with_fallback(
            prompt, ADJUDICATION_SYSTEM_PROMPT, LLMAdjudicationResult
        )
        if not raw_json:
            return None

        try:
            result = LLMAdjudicationResult.model_validate_json(raw_json)
            if not has_borderline_skills:
                result.borderline_skill_confirmed = True

            self._adjudicate_cache[cache_key] = result
            if len(self._adjudicate_cache) > MAX_LLM_CACHE_SIZE:
                self._adjudicate_cache.popitem(last=False)

            logger.info(
                "[LLMAdjudicator] Job: %s, Impact: %.1f, Confirmed: %s, Reason: %s",
                getattr(job, "title", "Job"),
                result.project_impact_score,
                result.borderline_skill_confirmed,
                result.concise_reasoning,
            )
            return result
        except ValidationError as exc:
            logger.warning("[LLMAdjudicator] Schema validation error: %s", exc)
            return None

    def judge_skill_transfer(
        self,
        target_skill: str,
        candidate_skill: str,
        domain_context: Optional[str] = None,
        source_years: float = 0.0,
    ) -> Optional[SkillTransferJudgement]:
        """
        Adjudicate whether candidate_skill can transfer to target_skill across any industry.
        Uses bounded LRU in-memory cache to ensure instant O(1) response on repeated pairs.
        """
        if not self.is_available:
            return None

        cache_key = (
            target_skill.strip().lower(),
            candidate_skill.strip().lower(),
            (domain_context or "").strip().lower(),
        )
        if cache_key in self._transfer_cache:
            self._transfer_cache.move_to_end(cache_key)
            return self._transfer_cache[cache_key]

        prompt = f"""THẨM ĐỊNH KHẢ NĂNG CHUYỂN GIAO KỸ NĂNG:
- Kỹ năng yêu cầu (Target Skill): {target_skill}
- Kỹ năng ứng viên có (Source Skill): {candidate_skill}
- Thâm niên ứng viên ở kỹ năng nguồn: {source_years:.1f} năm
- Bối cảnh ngành nghề tuyển dụng: {domain_context or 'Đa ngành / Tổng hợp'}

Hãy thẩm định xem trong thực tế tuyển dụng của ngành nghề này, năng lực từ kỹ năng nguồn có thể chuyển giao sang kỹ năng yêu cầu hay không."""

        raw_json = self._generate_with_fallback(
            prompt, SKILL_TRANSFER_SYSTEM_PROMPT, SkillTransferJudgement
        )
        if not raw_json:
            return None

        try:
            result = SkillTransferJudgement.model_validate_json(raw_json)
            self._transfer_cache[cache_key] = result
            if len(self._transfer_cache) > MAX_LLM_CACHE_SIZE:
                self._transfer_cache.popitem(last=False)
            self._save_persistent_transfer_cache()
            logger.info(
                "[LLMAdjudicator] Skill Transfer '%s' -> '%s' (Domain: %s): Transferable=%s, Credit=%.2f, Reason: %s",
                candidate_skill,
                target_skill,
                domain_context,
                result.is_transferable,
                result.transfer_credit,
                result.reason_vi,
            )
            return result
        except ValidationError as exc:
            logger.warning("[LLMAdjudicator] Skill transfer validation error: %s", exc)
            return None

    def _build_prompt(
        self,
        cand_profile: CandidateProfilePayload,
        job: JobPayload,
        match_metrics: Dict[str, Any],
        base_score: float,
    ) -> str:
        exps = []
        for e in (cand_profile.work_experiences or [])[:5]:
            exps.append(
                f"- Vị trí: {e.position_title or 'N/A'} tại {e.company_name or 'N/A'} "
                f"({e.start_date or ''} - {'Hiện tại' if getattr(e, 'is_current', False) else (e.end_date or '')})\n"
                f"  Mô tả: {e.description or 'N/A'}\n"
                f"  Thành tựu: {e.achievements or 'N/A'}"
            )
        exp_summary = "\n".join(exps) if exps else "Không có chi tiết kinh nghiệm."

        projs = []
        for p in (cand_profile.projects or [])[:4]:
            projs.append(
                f"- Dự án: {p.project_name or 'N/A'}\n"
                f"  Công nghệ: {', '.join(p.technologies or [])}\n"
                f"  Mô tả: {p.description or 'N/A'}"
            )
        proj_summary = "\n".join(projs) if projs else "Không có dự án độc lập."

        skills_list = [s.skill_name for s in (cand_profile.skills or [])[:20]]
        req_skills = [
            f"{s.skill_name} ({'Bắt buộc' if s.is_mandatory else 'Ưu tiên'})"
            for s in (job.required_skills or [])[:15]
        ]
        missing_mandatory = match_metrics.get("skills", {}).get("missing_mandatory", [])

        return f"""YÊU CẦU CÔNG VIỆC (JOB DESCRIPTION):
Tiêu đề: {job.title}
Cấp bậc yêu cầu: {job.experience_level or 'Không yêu cầu cụ thể'} ({job.required_experience_years} năm thâm niên)
Kỹ năng yêu cầu: {', '.join(req_skills) if req_skills else 'N/A'}
Mô tả công việc: {(job.description or '')[:800]}

HỒ SƠ ỨNG VIÊN (CANDIDATE PROFILE):
Tóm tắt năng lực: {getattr(cand_profile.profile, 'professional_summary', '') or 'N/A'}
Kỹ năng khai báo: {', '.join(skills_list) if skills_list else 'N/A'}
Kinh nghiệm làm việc:
{exp_summary}
Dự án tiêu biểu:
{proj_summary}

ĐÁNH GIÁ SƠ BỘ TỪ RULE ENGINE:
- Điểm sơ bộ: {base_score:.1f}/100
- Kỹ năng bắt buộc còn thiếu: {', '.join(missing_mandatory) if missing_mandatory else 'Không có (Đã đủ)'}

Hãy phân tích và trả lời theo schema JSON yêu cầu. Tuyệt đối KHÔNG sinh câu hỏi phỏng vấn."""


# Global singleton instance
llm_adjudicator = LLMAdjudicator()
