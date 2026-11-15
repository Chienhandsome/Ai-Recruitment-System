# BÁO CÁO AUDIT TOÀN DIỆN HỆ THỐNG SMARTRECRUIT AI (GIAI ĐOẠN 1)

> **Phạm vi & Nguyên tắc**: Báo cáo này được lập trực tiếp từ việc đọc mã nguồn, schema cơ sở dữ liệu, cấu hình triển khai, tài liệu nội bộ và chạy kiểm thử thực tế trên workspace `d:\DATN\Ai-Recruitment-System-Test-Deploy` (không chỉnh sửa mã nguồn). Mọi kết luận kỹ thuật đều phân biệt rõ ràng giữa **Đã triển khai hoàn chỉnh**, **Triển khai một phần / Có mã không nối luồng / Mâu thuẫn nội bộ**, **Chỉ kiểm chứng trên dữ liệu tổng hợp**, và **Thiếu bằng chứng trong repository**.

---

## 1. System Overview (Tổng quan hệ thống)

**SmartRecruit AI** là hệ thống quản lý tuyển dụng (ATS) và sàng lọc, đánh giá mức độ phù hợp hồ sơ ứng viên – mô tả công việc (CV–JD Matching) ứng dụng kiến trúc đa dịch vụ (multi-service architecture).

### Đối chiếu kiến trúc dự kiến với mã nguồn thực tế

| Thành phần dự kiến | Trạng thái xác minh trong mã nguồn | Bằng chứng chính xác |
| :--- | :--- | :--- |
| **Frontend: Next.js, React, TypeScript** | **Đã triển khai** (với phạm vi UI rộng, không còn dùng mock array tĩnh cho trang chủ) | `frontend/package.json` (`next ^16.2.11`, `react 19.2.4`, `tailwindcss ^4`, `zod ^4.4.3`), `40` route `page.tsx`, `frontend/src/constants/mock-data.ts:3-5` rỗng (`[]`), `frontend/src/app/page.tsx:11-18` gọi `getCandidateJobCategories()`. |
| **Backend: NestJS** | **Đã triển khai phần lớn**, nhưng còn **5 module rỗng (stub)** và một số trường DB chưa nối logic | `backend/package.json` (`@nestjs/core ^11.0.1`, `@prisma/client ^6.4.0`), `backend/src/app.module.ts:36-77`, `19` controller files; 5 module rỗng (`CompaniesModule`, `DepartmentsModule`, `UsersModule`, `RolesModule`, `ScreeningsModule`). |
| **AI Service: Python, FastAPI** | **Đã triển khai** (HTTP API + 2 RabbitMQ worker + Modal remote inference tùy chọn) | `ai-service/app/main.py`, `ai-service/service_main.py`, `ai-service/worker_main.py`, `ai-service/modal_embedding_app.py`. |
| **Database: Supabase PostgreSQL** | **Đã triển khai** (Prisma ORM + Supabase Auth + Supabase Storage) | `backend/prisma/schema.prisma` (`1,555` dòng, **50 enums**, **48 models**), `37` migrations tại `backend/prisma/migrations/`. |
| **AI Matching: Rule Engine + Semantic Embedding + LLM** | **Đã triển khai lai (Hybrid)**, nhưng có hiện tượng **mã chết (dead code)** ở một số module V4 và **overfitting hiệu chuẩn điểm theo test case tổng hợp** | `ai-service/app/services/matching/matching_engine.py`, `generic_matcher.py`, `score_engine.py`, `semantic.py`, `transferable_skills.py`, `llm_adjudicator.py`. |
| **Embedding Model: Vietnamese Bi-Encoder fine-tune (MNRL?)** | **Đã xác minh fine-tune từ `keepitreal/vietnamese-sbert` bằng `CoSENTLoss`** (KHÔNG phải Multiple Negatives Ranking Loss); **thiếu script huấn luyện và dataset gốc trong repo** | `ai-service/app/models/fine_tuned_embedder/README.md:9,243,257-263`, `config.json:3,14,19,26,30`, `eval/*.csv`. |
| **Thành phần ngoài mô tả ban đầu: Interview Service** | **Có triển khai độc lập** trong repo (`interview-service/`, `interview-web/`, `interview-demo/`) | `interview-service/app.py:1-6`, `online_interviews.py:1-68`, tích hợp qua HMAC callback với `backend/src/modules/interviews/ai-interviews.service.ts`. |

> [!WARNING]
> **Tài liệu gốc đã lỗi thời (`README.md`)**: Ghi chú tại `README.md:18` viết rằng applications/screenings/interviews/notifications mới chỉ ở mức scaffolding chưa có luồng e2e, đồng thời dẫn link tới các file không tồn tại như `documents/database-schema.md`, `docs/cv-parse-pipeline-architecture.md`. Trên thực tế, `applications`, `resumes`, `interviews`, `notifications`, `offers`, `contracts`, `disputes`, `billing`, `candidate-insights`, `talent-invitations` đều đã được phát triển chi tiết trong `backend/src/modules/` và `frontend/src/`.

---

## 2. System Architecture (Kiến trúc hệ thống)

Hệ thống vận hành theo mô hình tách biệt lớp giao diện (SSR/CSR), lớp nghiệp vụ lõi (API Gateway & Orchestrator), tầng bất đồng bộ qua Message Broker, tầng AI chuyên biệt và các dịch vụ phụ trợ:

```mermaid
flowchart LR
    UI["Frontend (Next.js 16 / React 19)<br/>40 pages, Supabase SSR proxy.ts"] -->|REST JSON + Bearer JWT| API["Backend (NestJS 11 / Prisma 6)<br/>19 Controllers, 23 Module dirs"]
    UI -->|Auth / Realtime| SUPA["Supabase<br/>(PostgreSQL + Auth + Storage)"]
    API -->|Prisma ORM| SUPA
    API -->|Cache job list / categories| REDIS["Redis (ioredis / docker-compose)"]
    API -->|Publish: resume.analysis.requested<br/>evaluation.requested| RMQ["RabbitMQ<br/>Exchange: ai_recruitment_events (+DLX)"]
    API -->|HTTP sync JD-Fit /health wakeup| AIHTTP["AI Service HTTP (FastAPI)<br/>/api/v1/matching/evaluate"]
    RMQ -->|resume_analysis_queue| RESW["AI Resume Worker<br/>(pypdf / OCR / python-docx + Gemini)"]
    RMQ -->|evaluation_queue| EVALW["AI Evaluation Worker<br/>(MatchingEngine)"]
    RESW -->|resume.analysis.completed/failed| RMQ
    EVALW -->|evaluation.completed/failed| RMQ
    RESW -->|Download CV| SUPA
    EVALW -->|Optional remote embed| MODAL["Modal Web Function<br/>(ai-recruitment-embedder-v3)"]
    API -->|Webhook HMAC / Session| INT["Interview Service (FastAPI + SQLite)<br/>+ Google/Azure STT/TTS + Gemini"]
    API -->|Payment checkout/webhook| PAYOS["PayOS (@payos/node)"]
```

### Chi tiết từng tầng kiến trúc đã xác minh

1. **Frontend (`frontend/`)**:
   - `frontend/src/proxy.ts:9-15`: Edge proxy gọi `updateSession(request)` từ `@/lib/supabase/proxy` bảo vệ route.
   - Gồm 3 không gian chính: Ứng viên (`/candidate/*`), Nhà tuyển dụng (`/recruiter/*`), Quản trị (`/admin/*`), cộng thêm trang xác thực hợp đồng công khai `/verify-contract` (`frontend/src/app/verify-contract/page.tsx`).
2. **Backend (`backend/`)**:
   - `backend/src/main.ts:30-88`: Global prefix `/api`, `ValidationPipe({ whitelist: true, transform: true })`, `PrismaClientExceptionFilter`, Swagger `/api/docs`, CORS whitelist Vercel/localhost, bật `rawBody: true` cho webhook PayOS/Interview.
   - Bảo mật RBAC: `SupabaseAuthGuard` (`backend/src/modules/auth/guards/supabase-auth.guard.ts:14-64`) + `RolesGuard` (`ADMIN`, `RECRUITER`, `CANDIDATE`).
   - Cache công khai: `JobCacheService` qua `ioredis` với cơ chế random namespace generation (`docs/redis-job-cache.md:1-47`, `backend/src/infrastructure/cache/job-cache.service.ts`), fallback an toàn về DB khi thiếu `REDIS_URL`.
   - Hạ tầng tin cậy: `AiServiceWakeupService` (`backend/src/infrastructure/ai/ai-service-wakeup.service.ts:13-60`) gọi best-effort `GET /health` để đánh thức AI Service miễn phí trên Render trước khi worker tiêu thụ queue.
3. **AI Service (`ai-service/`)**:
   - Hai chế độ chạy:
     - **Single-container supervisor (Production/Render)**: `ai-service/service_main.py` quản lý 3 process con (`http-api`, `resume-analysis`, `application-evaluation`).
     - **Split processes (Local dev)**: `package.json` root chạy riêng `AI-API` (`uvicorn app.main:app`), `AI-WORKERS` (`worker_main.py`), hoặc `evaluation_worker_main.py`.
   - Message Broker (`ai-service/app/core/config.py`, `backend/src/infrastructure/rabbitmq/rabbitmq.constants.ts:1-21`): Exchange topic bền vững `ai_recruitment_events` + Dead-letter exchange `ai_recruitment_dlx`.
4. **Interview Service (`interview-service/`) — Thành phần độc lập**:
   - `interview-service/README.md:3`, `app.py:1-6`, `online_interviews.py:1-68`: Service FastAPI riêng dùng SQLite (`data/interviews.sqlite3`), OTP qua Supabase Auth hoặc SMTP, STT/TTS qua Google Cloud hoặc Azure, tạo câu hỏi follow-up qua Gemini và trả kết quả về `backend` qua HTTP callback ký HMAC-SHA256.

---

## 3. Core Business Processes (Các luồng nghiệp vụ cốt lõi)

### 3.1. Tải CV, trích xuất dữ liệu có cấu trúc & Hydrate hồ sơ ứng viên
1. **Upload & Deduplication**: `UploadResumeUseCase.execute` (`backend/src/modules/resumes/application/upload-resume.use-case.ts:35-100`) kiểm tra định dạng PDF/DOCX (`<= 5MB`), giới hạn 10 CV / 24h, tính SHA-256 chống upload trùng (`candidateId_fileSha256` lock `FOR UPDATE`), đẩy file lên Supabase Storage bucket `resumes`, lưu `Resume (parsingStatus='PENDING')`, phát thông điệp `resume.analysis.requested`.
2. **Xử lý ở AI Worker**: `ResumeMessageConsumer.process_message` (`ai-service/app/transport/rabbitmq/consumer.py:40-100`) -> `ResumeParsingPipeline.run` (`ai-service/app/domain/resume/pipeline.py:27-52`):
   - Tải file qua signed URL (fallback service role key nếu JWT hết hạn 400/401/403, `supabase_storage.py:34-83`).
   - Kiểm tra magic bytes (`%PDF-` hoặc `PK\x03\x04` chứa `word/document.xml`) và giới hạn giải nén DOCX `<= 50MB` chống zip bomb (`file_validator.py:12-49`).
   - Trích xuất text (`text_extractor.py:11-117`): `pypdf` tối đa 10 trang; nếu `< 100` ký tự tự động chuyển sang OCR (`pdf2image` 250 DPI + `pytesseract lang="vie+eng"`); DOCX đọc cả đoạn văn, bảng, header/footer và text box (`xpath(".//w:txbxContent//w:t")`).
   - Tiền xử lý (`text_preprocessor.py:9-31`): Chuẩn hóa Unicode `NFKC`, xóa ký tự điều khiển, loại dòng lặp > 3 lần (header/footer lặp), yêu cầu độ dài tối thiểu `50` ký tự, cắt trần `15,000` ký tự.
   - Trích xuất LLM (`gemini_llm.py:16-90`): Gọi Gemini Structured Output (`response_schema=LLMResumeExtraction`, `temperature=0.1`), cô lập nội dung CV trong cặp `---BEGIN CV---` ... `---END CV---` và gắn `ExtractedEvidence (is_inferred, source_text)` cho từng kỹ năng/kinh nghiệm/học vấn/dự án/chứng chỉ (`llm_output.py:39-57`).
   - Tính thâm niên hậu xử lý (`date_calculator.py:8-34`): Gộp các khoảng thời gian chồng lấn trước khi chia `365.25` (LLM bị cấm tự cộng số năm kinh nghiệm).
   - Lỗi tạm thời (`TransientError`: HTTP 408/429/5xx, lỗi mạng) được retry tối đa 3 lần theo exponential backoff `5s * 2^attempt` (`retry_policy.py:15-39`).
3. **Hydrate vào PostgreSQL & Hàng đợi kỹ năng lạ**: `ResumeResultListener` -> `ResumeHydrationService.hydrateProfile` (`resume-hydration.service.ts:32-100`) đảm bảo idempotency theo `primaryResumeId`; `SkillResolverService` (`skill-resolver.service.ts:36-99`) chuẩn hóa kỹ năng qua `Skill`/`SkillAlias` và đẩy mọi kỹ năng chưa nhận diện vào bảng `UnrecognizedSkill` (`PENDING`, đếm `frequency`) để Admin duyệt/map (`skills.controller.ts:78-100`).

### 3.2. Nộp đơn ứng tuyển & Chấm điểm AI bất đồng bộ
1. **Đóng băng Snapshot v2**: `ApplicationsService.applyForJob` (`backend/src/modules/applications/applications.service.ts:160-418`) kiểm tra chế tài (`suspendedUntil`), CV trạng thái `PARSED`, lock ứng viên & tin tuyển dụng (`FOR KEY SHARE` -> `FOR UPDATE`), kiểm tra giới hạn `applicantCap` và `targetHires`, rồi dựng `ApplicationProfileSnapshot` (`schemaVersion = 2`, `evaluation-payload.builder.ts:71-105`) lưu vào cột `Application.profileSnapshot`.
   - **Phát hiện sai lệch hợp đồng dữ liệu**: `EvaluationPayloadBuilder` (`evaluation-payload.builder.ts:281-326`) gửi `candidate_profile.languages` (lấy từ `resume.parsedData.languageData`), **nhưng hoàn toàn không có trường `required_languages` trong `job`** vì CSDL (`schema.prisma`) không có bảng `JobLanguage`!
2. **Phân phối & Lưu kết quả**: `ApplicationEvaluationService.dispatchNewApplication` -> `evaluation.requested` -> `EvaluationConsumer` (`evaluation_worker.py:44-109`) -> `MatchingEngine.evaluate` -> `ApplicationsConsumer.handleMessage` (`applications.consumer.ts:56-222`):
   - Lưu `AiMatchingResult` (lưu ý: `other_score` từ AI được ánh xạ sang cột `projectScore` ở `applications.consumer.ts:109`!).
   - Tự động chuyển giai đoạn `RECEIVED -> SCREENING` (`hrDecision = CONSIDER`) và tạo `Notification` đồng bộ trong cùng transaction với `eventKey` chống trùng (`applications.consumer.ts:165-194,244-309`).
   - **Phát hiện tính năng chưa nối luồng**: Mặc dù `JobPosting` có các cột `autoShortlistThreshold`, `autoRejectThreshold`, `rejectOnMissingMandatory` (`schema.prisma`, `jobs.service.ts:165-167`, `frontend/src/lib/recruiter-api.ts:26-28`), **tìm kiếm toàn bộ `backend/src/` cho thấy các trường này không hề được sử dụng trong consumer hay rule quyết định tự động nào**. Mọi hồ sơ chấm xong đều chỉ đi từ `RECEIVED -> SCREENING`.
3. **Phục hồi lỗi (Cron Jobs)**: `RetryStuckResumesUseCase` (`retry-stuck-resumes.use-case.ts:21-89`, `@Cron(EVERY_MINUTE)`, xử lý resume kẹt `> 10` phút) và `RetryApplicationEvaluationsUseCase` (tối đa `MAX_EVALUATION_ATTEMPTS = 5`, backoff `60s` đến `15m`, `application-evaluation.service.ts:14-180`).

### 3.3. Phân tích CV–JD Fit đồng bộ cho Ứng viên (Pro Feature)
- `CandidateInsightsController.analyzeJdFit` (`POST /api/candidate/insights/jd-fit`) -> `CandidateInsightsService.analyzeJdFit` (`candidate-insights.service.ts:41-99`) kiểm tra `requestId` chống trừ quota 2 lần, xác thực entitlement trả phí, tái sử dụng `profileSnapshot` nếu đã ứng tuyển (đảm bảo điểm số khớp với màn hình HR), gọi trực tiếp `POST /api/v1/matching/evaluate` qua `AiMatchingClient` (timeout mặc định `25,000 ms`, `ai-matching.client.ts:32-72`).

### 3.4. Quy trình sau sàng lọc (Human-in-the-loop, Phỏng vấn, Offer, Hợp đồng, Tranh chấp)
- Nhà tuyển dụng xem giải thích chi tiết từng trụ cột, lọc ứng viên (`RecruiterApplicationsRanking.tsx`), xem nguồn bằng chứng (`SkillEvidencePanel.tsx`, phân biệt `"Có bằng chứng trực tiếp"` vs `"AI suy luận · Cần xác minh"`), và tự quyết định chuyển stage theo state machine (`application-stage-machine.ts:3-40`).
- Hệ thống còn triển khai các nghiệp vụ mở rộng: Phỏng vấn nhiều vòng & AI Interview (`interviews/`), Offer (`offers/`), Hợp đồng ký số OTP & Bảo hành nhân sự (`contracts/`), Khiếu nại/Tranh chấp & Chế tài (`disputes/`), Tài khoản Pro/Enterprise qua PayOS & Talent Pool Opt-in (`billing/`, `talent-invitations/`, `candidates/candidate-job-seeking.service.ts`).

---

## 4. AI Architecture (Kiến trúc các thành phần AI)

Hệ thống sử dụng 3 công nghệ AI ở 2 pipeline tách biệt:

### 4.1. Pipeline trích xuất CV (Generative LLM Structured Output)
- **Model**: `settings.llm_model`, mặc định `gemini-2.5-flash` (`ai-service/app/core/config.py`).
- **Phương thức**: `GeminiLLMAdapter.extract` (`ai-service/app/adapters/gemini_llm.py:56-90`) ép đầu ra JSON theo Pydantic schema `LLMResumeExtraction` (`ai-service/app/schemas/llm_output.py:166-175`), `temperature=0.1`.
- **Thiết kế chống hallucination ở mức schema**: Mọi thực thể kế thừa `ExtractedEvidence (is_inferred, source_text <= 500)`; validator `@model_validator` tự động ép `is_inferred=True` nếu `source_text` rỗng (`llm_output.py:39-56`), và validator ngày tháng loại bỏ ngày tương lai hoặc `end_date < start_date` (`llm_output.py:29-36,80-90`).

### 4.2. Mô hình Vietnamese Bi-Encoder (Semantic Similarity)
- **Kiến trúc gốc & Tokenization**: Fine-tuned từ **`keepitreal/vietnamese-sbert`** (`RobertaModel` / PhoBERT, `hidden_size = 768`, `vocab_size = 64001`, `PhobertTokenizer`, `max_position_embeddings = 258`) tại `ai-service/app/models/fine_tuned_embedder/config.json:3,14,19,26,30`.
- **Cấu hình Fine-tuning ghi nhận trong Model Card** (`ai-service/app/models/fine_tuned_embedder/README.md:9,132-134,243,257-263,275-279`):
  - **Loss Function**: **`CoSENTLoss(scale=20.0, similarity_fct=pairwise_cos_sim)`** — **không phải `MultipleNegativesRankingLoss`** như giả thuyết ban đầu.
  - **Dataset size**: **9,062** cặp dữ liệu định dạng chuỗi có tiền tố ngữ cảnh `[CONTEXT] ... [CONTENT] ...`.
  - **Hyperparameters**: `num_train_epochs: 3`, `learning_rate: 5e-05`, `per_device_train_batch_size: 32`.
  - **Độ dài chuỗi tối đa (Mismatch cấu hình)**: Model card ghi `Maximum Sequence Length: 256 tokens`, nhưng mã thực thi trong `semantic.py:78` ép `self._model.max_seq_length = 128` để tối ưu tốc độ suy luận!
- **Triển khai Runtime (`SemanticMatcher`, `ai-service/app/services/matching/semantic.py:1-261`)**:
  - Hỗ trợ chế độ `local` (nạp `fine_tuned_embedder/`, nếu thiếu sẽ tự tải `XuanTruong03/ai-recruitment-embedder-v3` từ Hugging Face) hoặc `modal` (`ModalEmbeddingClient`, batch `<=128`, xác thực `Modal-Key`/`Modal-Secret`, `modal_embedding.py:11-50`, `modal_embedding_app.py`).
  - Cơ chế tối ưu hóa: Pre-warm khi khởi động API/worker (`app/main.py`, `evaluation_worker.py:161-170`), batch `prefetch` toàn bộ văn bản cần chấm một lượt trước khi vào vòng lặp tính cosine, kết hợp cache LRU toàn cục (`OrderedDict`, 4096 mục) + cache ngữ cảnh theo request (`ContextVar`).
  - **Fallback im lặng**: Nếu `SentenceTransformer` nạp thất bại, hệ thống âm thầm rơi về tính **Jaccard word overlap** thay vì báo lỗi.

### 4.3. Kiểm chứng tính khả chuyển kỹ năng & Thẩm định biên (Hybrid LLM)
1. **Skill Transfer Adjudication**: `LLMAdjudicator.judge_skill_transfer` (`transferable_skills.py:517-540`, `llm_adjudicator.py:185-247`) gọi Gemini (`temperature=0.0`, cache LRU 512) khi rule/cluster không quyết định được nhưng cosine thô đạt `>= 0.68`.
2. **Score Borderline Adjudication**: `LLMAdjudicator.adjudicate` (`llm_adjudicator.py:129-150`) dùng `temperature=0.1` và **chỉ được kích hoạt** khi `base_score >= 45.0` và (`base_score <= 82.0` hoặc có kỹ năng vùng biên); trong `matching_engine.py:50-60`, `impact_adj + depth_adj` bị khóa trong `[-3.0, +3.0]` nhưng có thể trừ thêm `-1.5` nếu có kỹ năng vùng biên chưa được xác nhận và `overall_score > 60.0` (tổng biên độ thực tế `[-4.5, +3.0]`, sau đó vẫn giữ nguyên cap/floor). Nếu API Gemini lỗi, hàm giữ nguyên điểm gốc (`matching_engine.py:126-128`, `llm_adjudicator.py:171-183`).

---

## 5. Matching Algorithm (Thuật toán đánh giá & tính điểm)

Luồng xử lý của `MatchingEngine.evaluate(request)` (`matching_engine.py:1-194`) gồm 4 bước nối tiếp:

### Bước 1: Trích xuất đặc trưng & So khớp 4 trụ cột (`GenericMatchingEngine.evaluate`, `generic_matcher.py`)
1. **Nhận diện lĩnh vực & tương thích miền (`_detect_subdomain`, `_calc_domain_compatibility`)**: Phân loại JD và hồ sơ ứng viên vào hệ thống subdomain (ví dụ: `IT_MOBILE_APP`, `IT_FRONTEND_WEB`, `MKT_AGENCY_SERVICES`, v.v.) để tính hệ số tương thích miền `[0.0, 1.0]`.
2. **Trụ cột 1 — Skills (`skills`)**: Thực hiện chuỗi matching theo thứ tự ưu tiên:
   - *(a) Khớp định danh / chuẩn hóa*: So khớp `skill_id` CSDL, `normalized_name` (`normalizer.py`), `SKILL_ALIASES` + RapidFuzz (`WRatio >= 85.0`).
   - *(b) Semantic Cosine*: Dùng `SemanticMatcher` tính độ tương đồng giữa yêu cầu kỹ năng JD và danh sách kỹ năng/ngữ cảnh ứng viên, có cổng kiểm soát miền (`domain gating 0.78`).
   - *(c) Kỹ năng chuyển giao có hướng (`DirectedSkillTransferEngine`, `transferable_skills.py:454-552`)*:
     - Tier 1: Từ điển quy tắc có hướng `_directed_rules` (ví dụ: `Kubernetes -> Docker` = `0.95` chiều xuống vs `Docker -> Kubernetes` = `0.65` chiều lên; `TypeScript -> JavaScript` = `0.95` vs ngược lại = `0.70`).
     - Rào cản liên ngành cứng (`_clusters` / `_cluster_to_family`): Chặn chuyển giao sai lĩnh vực (ví dụ: `Meta Ads` sang `Tailwind CSS`).
     - Tier 2: Suy luận phân cấp trong cùng cluster (`DOWNWARD = 0.92`, `PEER = 0.82`, `UPWARD = 0.65`).
     - Tier 3: Vector `>= 0.68` + Gemini `temperature=0.0` (fallback offline `raw_sim >= 0.88`).
   - *(d) Khai phá ngữ cảnh chống phủ định (`_search_in_context`, `_is_negated_mention`, `_is_explicitly_disclaimed`)*: Quét mô tả công việc/dự án với kiểm tra biên từ và từ khóa phủ định; các kỹ năng chỉ thấy gián tiếp qua ngữ cảnh được gắn cờ `requires_interview_verification = True`.
3. **Trụ cột 2 — Experience (`experience`)**: Tính tổng thâm niên không chồng lấn + thâm niên đúng miền (`domain_compat`), thời gian giữ vai trò quản lý, mức độ phù hợp kinh nghiệm dự án; song song đó `ExperienceLevelEvaluator` (`experience_level_evaluator.py`, phiên bản `experience-level-v1`) chấm độc lập cấp bậc `INTERN..DIRECTOR` qua ma trận `ADVISORY`/`REQUIRED` xuất ra trường riêng `experience_assessment`.
4. **Trụ cột 3 — Education (`education`)**: Tách biệt hoàn toàn **bậc bằng cấp** (`DEGREE_HIERARCHY` 1–5) khỏi **độ tương đồng chuyên ngành** (`ACADEMIC_DISCIPLINES` & `DISCIPLINE_COMPATIBILITY`: `EXACT`, `RELATED`, `ADJACENT`, `INCOMPATIBLE`), cộng thêm hệ số GPA/danh hiệu. Ví dụ: Thạc sĩ Kế toán cho vị trí Marketing bị đánh rớt chuyên ngành dù bậc bằng cao.
5. **Trụ cột 4 — Other (`other`)**: Tổng hợp từ chứng chỉ (`certificates`), ngoại ngữ (`language_matcher.py` chuẩn hóa IELTS, TOEIC, JLPT, HSK, CEFR và chặn nhầm lẫn giữa các ngôn ngữ khác nhau) và dự án (`projects`).

### Bước 2: Tổng hợp trọng số, Cổng bắt buộc & Mâu thuẫn hiệu chuẩn (`ScoreEngine.calculate`, `score_engine.py:1-486`)
- **Công thức trọng số**: Mặc định `skills=40.0`, `experience=30.0`, `education=15.0`, `other=15.0` (`score_engine.py:470-474`), chuẩn hóa nếu tổng khác 100%, giữ nguyên trọng số `0%` nếu được cấu hình.
- **Phân loại Match Level** (`score_engine.py:390-394`, `matching_engine.py:114-118`):
  $$\text{match\_level} = \begin{cases} \text{HIGH} & \text{if } \text{overall\_score} \ge 75.0 \\ \text{MEDIUM} & \text{if } 50.0 \le \text{overall\_score} < 75.0 \\ \text{LOW} & \text{if } \text{overall\_score} < 50.0 \end{cases}$$
- **MÂU THUẪN NỘI BỘ NGHIÊM TRỌNG ĐƯỢC PHÁT HIỆN**:
  1. Docstring đầu class tại `score_engine.py:13-16` tuyên bố: *"FinalScore is NEVER capped or artificially reduced by mandatory status."*
  2. **Thực tế mã nguồn làm điều ngược lại hoàn toàn**:
     - `score_engine.py:226-231` áp trần theo `domain_compatibility` (`<0.40 -> cap 52.0`, `<0.65 -> cap 62.0`, `<0.70 -> cap 69.0`).
     - Áp trần kinh nghiệm freelance (`83.5`).
     - `score_engine.py:271-366` cài đặt hàng loạt nhánh `mandatory_score_cap` (`35.0`, `50.0`, `54.0`, `62.0`, `64.0`, `67.5`, `73.5`, `78.0`, `80.0`, `83.5`, `88.0`) và `mandatory_score_floor` (`33.0`, `44.0`, `47.0`, `52.0`, `66.0`, `71.0`, `72.0`), trong comment code **đề cập trực tiếp tên test case từ bộ test tổng hợp (`CV03`–`CV20`)**!

### Bước 3 & 4: Thẩm định LLM (`LLMAdjudicator`) & Giải thích (`ExplainabilityEngine` + `SummaryGenerator`)
- Thẩm định điểm biên (`impact_adj + depth_adj` trong `[-3.0, +3.0]`, cộng thêm `-1.5` nếu có kỹ năng vùng biên chưa xác nhận và `overall_score > 60.0`) trong vùng cap/floor (`matching_engine.py:51-72`).
- Sinh `pillar_explanations`, `strengths`, `gaps`, `evidence`, `summary` bằng hệ thống template/quy tắc tiếng Việt (`explainability_engine.py`, `summary_generator.py`).

### Audit các module "H-CAME V4" chưa nối vào tính điểm (Unwired / Decorative Code)

| Module | Trạng thái trong mã nguồn | Bằng chứng chi tiết |
| :--- | :--- | :--- |
| **`SkillKnowledgeGraph`** (`knowledge_graph.py`, nạp `esco_taxonomy_compact.json`) | **Dead code** | Được import tại `generic_matcher.py:8`, nhưng **không được gọi ở bất kỳ dòng nào** trong toàn bộ `generic_matcher.py`. |
| **`LateInteractionScorer`** (`late_interaction.py`) | **Tính xong bỏ không** | Được gọi tính `late_score`/`late_alignments` tại `generic_matcher.py:182-188` và trả ra dict (`215-216`), nhưng `score_engine.py`, `matching_engine.py` và `EvaluationResponse` **hoàn toàn không đọc**. |
| **`TemporalCareerEngine`** (`temporal_engine.py`) | **Chỉ sinh text/metadata, không tác động điểm số** | Trả `temporal_recency_score` và `career_velocity` trong response; `explainability_engine.py:274-281` thậm chí sinh câu `"Cộng điểm gia tốc phát triển"`, nhưng **`score_engine.py` không hề cộng hay nhân các giá trị này vào điểm số**. |
| **`AntiInflationAuditor`** (`fraud_auditor.py`, nạp `wikidata_entity_timeline.json`) | **Chỉ gắn cờ text, không trừ điểm; import thừa** | `fraud_auditor.py:12` import `semantic_matcher` nhưng không dùng (trái với docstring). `evidence_confidence` và `inflation_flags` xuất hiện trong `gaps`/response nhưng **không làm thay đổi điểm số** (`test_scoring_policy.py:48` xác nhận). |

---

## 6. Database Design (Thiết kế Cơ sở dữ liệu)

- **File chuẩn**: `backend/prisma/schema.prisma` (`1,555` dòng), với **50 enums** và **48 models** qua **37 migrations**.
- **Nhóm bảng chính**:
  1. *Tổ chức & Phân quyền*: `Company`, `Department`, `User`, `Role`, `UserRole`, `RecruiterProfile`, `CandidateProfile`, `CandidateProof`.
  2. *Việc làm & Taxonomy Kỹ năng*: `JobCategory`, `JobPosting`, `JobSkill`, `JobCertificate`, `SkillCategory`, `Skill`, `SkillAlias`, `UnrecognizedSkill`. Seed chuẩn trong `backend/prisma/skill-catalog.ts` gồm **16 danh mục (`SKILL_CATEGORIES`)** và **479 kỹ năng nguyên tử** (`hard`/`soft`), kèm `32` quy tắc di trú kỹ năng ghép cũ trong `seed-skill-catalog.ts:24-59`.
  3. *Hồ sơ & Trích xuất*: `Resume`, `ResumeParsedData` (lưu `rawJson`, `languageData`, `llmModel`, `promptVersion`, `parserVersion`, `rawTextHash`, `extractionDurationMs`), `CandidateSkill` (có `isPrimary`, `proficiencyLevel`, `source`), `WorkExperience`, `Education`, `Project`, `Certificate`.
  4. *Ứng tuyển & Kết quả AI*: `Application` (khóa duy nhất `(jobId, candidateId)`, cột `profileSnapshot` kiểu JSON để tái lập đánh giá bất biến), `AiMatchingResult` (lưu điểm tổng, match level, 4 điểm thành phần, evidence JSON, `inputSnapshot`, các trường `ExperienceLevel` v1), `ApplicationStatusHistory`, `Notification` (chống trùng qua `eventKey`), `AuditLog`.
  5. *Phỏng vấn, Hậu tuyển dụng & Monetization*: `Interview`, `InterviewProcess`, `InterviewRound`, `AiInterviewSession`, `AiInterviewCallbackEvent`, `Offer`, `Contract`, `ContractHistory`, `ContractSigningOtp`, `WarrantyClaim`, `Dispute`, `SystemPolicy`, `ServicePackage`, `PackageOrder`, `PaymentTransaction`, `PackageEntitlement`, `PackageUsageLog`, `CandidateJdFitAnalysis`, `CvUnlock`, `TalentInvitation`.
- **Khoảng trống schema**: Không có bảng `JobLanguage` nên yêu cầu ngoại ngữ của JD không đi từ DB sang AI Service khi chấm ứng tuyển thực tế.

---

## 7. Implementation Evidence (Bằng chứng triển khai)

- **Frontend (`frontend/`)**: Đã triển khai 40 trang App Router, API clients (`lib/*.ts`), biểu đồ phân tích nhà tuyển dụng (`AiScoreDistributionChart.tsx`, `RecruitmentFunnelChart.tsx`), workspace chấm điểm & giải thích AI (`CandidateScoringWorkspace.tsx`, `CandidateEvaluationModal.tsx`, `AiReviewSummary.tsx`, `SkillEvidencePanel.tsx`), upload CV (`resume-upload.tsx`), trang xem AI JD-Fit cho ứng viên (`CandidatePremiumActions.tsx`), trang hợp đồng/tranh chấp/thanh toán PayOS.
- **Backend (`backend/`)**: Đã triển khai 19 controller với guard JWT Supabase & phân quyền vai trò, tích hợp RabbitMQ hai chiều (CV parsing + Matching evaluation), cron job dọn & retry tác vụ kẹt, Redis cache danh sách job công khai, PayOS checkout/webhook (`payos-payment.provider.ts`), ký HMAC với `interview-service`. **5 module để trống** (`companies`, `departments`, `users`, `roles`, `screenings`) do logic đã nằm rải trong `auth`, `admin`, `recruiters`, `candidates`, `applications`.
- **AI Service (`ai-service/`)**: Đã triển khai FastAPI `/api/v1/matching/evaluate`, 2 RabbitMQ worker, pipeline trích xuất PDF/DOCX/OCR + Gemini Structured Output, engine matching 4 trụ cột + semantic caching + directed skill transfer + LLM adjudication + template explainability + Modal serverless embedder.

---

## 8. Testing Evidence (Bằng chứng kiểm thử đã xác minh trực tiếp)

Các lệnh kiểm thử dưới đây đã được **chạy trực tiếp trong phiên audit này** (trên nguyên trạng mã nguồn):

### 8.1. Backend NestJS (`npm test` / Jest)
- **Kết quả thực tế quan sát được**:
  - `Test Suites: 1 failed, 52 passed, 53 total`
  - `Tests: 2 failed, 8 skipped, 296 passed, 306 total` (`13.45 s`)
- **Chi tiết lỗi & test bị bỏ qua**:
  - Suite thất bại duy nhất là `modules/interviews/ai-interviews.service.spec.ts` (2 test fail: `verifies HMAC, stores the callback once and keeps the application awaiting HR review` và `moves a managed AI round to review without completing the application`, đều lỗi `TypeError: prisma.aiInterviewSession.updateMany is not a function` tại `modules/interviews/ai-interviews.service.ts:976:57`).
  - Cả **8 tests skipped** đều thuộc khối `integration('Public job cache with real Redis', ...)` trong `backend/src/infrastructure/cache/job-cache.service.spec.ts:9,38-245` (tự động `describe.skip` khi chưa thiết lập biến môi trường `REDIS_TEST_URL`).
- **E2E**: `backend/test/app.e2e-spec.ts` chỉ kiểm tra 2 route cơ bản (`GET /` và `GET /auth/me -> 401`), chưa chạy do phụ thuộc môi trường runtime.

### 8.2. Frontend Next.js (`node --test tests/*.test.mjs`)
- **Kết quả thực tế quan sát được**: **26 / 26 tests passed** (`0 failed, 0 skipped`, `suites 0`) qua 5 file: `candidate-interview-state`, `interview-review-state`, `job-seeking-card`, `recruiter-interview-state`, `skill-evidence` (`1783.21 ms`).
- **Phạm vi**: Chỉ kiểm thử logic state thuần JS/MJS; **không có bộ test UI/E2E trình duyệt (Playwright/Cypress)**.

### 8.3. AI Service (`pytest` trong `ai-service/venv`)
1. **Lỗi collection do test cũ không cập nhật sau refactor (`5` files)**:
   - `tests/unit/test_education_scorer.py`, `test_experience_scorer.py`, `test_project_scorer.py`, `test_skill_matcher.py` lỗi `ModuleNotFoundError` vì import các file cũ (`education_matcher`, `experience_matcher`, `project_matcher`, `skills_matcher`) đã bị gộp vào `generic_matcher.py`. (Tương tự bên trong hàm test `test_start_date_after_end_date_handled_safely` tại `tests/unit/test_payload_validation.py:56`).
   - `tests/property/test_score_properties.py` lỗi `ModuleNotFoundError: No module named 'hypothesis'` (không có trong `requirements.txt`).
2. **Kết quả chạy nhóm unit/audit tests sạch không qua lifespan FastAPI (`17` files)**:
   - **135 passed, 4 failed, 1 warning** (`41.46 s`).
   - **4 test FAILED chứng minh mâu thuẫn chính sách điểm trong `score_engine.py`**:
     - `test_scoring_policy.py::test_mandatory_gap_caps_score_and_breakdown`: `assert 52.0 == 80.0` (do domain compatibility cap `52.0`).
     - `test_scoring_policy.py::test_domain_and_evidence_confidence_are_not_global_multipliers`: `assert 52.0 == 80.0`.
     - `test_scoring_engine_audit.py::test_m01_high_score_with_mandatory_fail`: `assert 35.0 in (85.0, 85.5)` (do thiếu kỹ năng bắt buộc bị cap xuống `35.0`).
     - `test_scoring_engine_audit.py::test_m03_weight_0_mandatory_true_missing`: `assert 35.0 == 100.0`.
3. **Lỗi schema cũ trên test API / Fairness / Determinism**:
   - `tests/integration/test_evaluation_api.py:19`, `tests/test_api_route.py:28`, `tests/unit/test_determinism_and_metamorphic.py:29`, `tests/unit/test_fairness.py:41` đều kiểm tra thuộc tính cũ `project_score` trong khi `EvaluationResponse` (`ai-service/app/schemas/matching.py:249`) đã đổi thành `other_score` (`test_evaluation_api.py` xác nhận `FAILED`).
4. **Hạn chế của Performance & Stress Tests**:
   - `tests/performance/test_batch_evaluation_performance.py:17` & `test_concurrency.py:9` dùng fixture `mock_semantic_matcher` (Jaccard word intersection, `conftest.py:70-99`), nên ngưỡng `< 200 ms` **không đo thời gian suy luận thực của mô hình PhoBERT hay Gemini API**.
   - `tests/regression/test_expected_score_ranges.py` & `tests/test_matching.py` đọc dữ liệu mock cố định trên máy cục bộ (`d:\DATN\Du_lieu_gia_AI_Service_Tuyen_dung`: 15 đơn ứng tuyển giả trên 5 JD). Khi chạy thử nghiệm không mock, một số ca trong `test_expected_score_ranges.py` xuất hiện `F` trước khi dừng để bảo toàn file tracked.
   - `tests/industry-wide/` (`FINAL_TEST_SUMMARY.md`, `INDUSTRY_WIDE_MATCHING_REPORT.md`, `evaluations_200cv_results.json`) ghi nhận `0 issues / 200 CVs` across `10` ngành. Tuy nhiên, đây là **dữ liệu tổng hợp sinh bằng script Python (`dataset_builder.py`, `generators/*.py`) theo 20 mẫu (`CV01–CV20`)**, và `score_engine.py:271-366` chứa các luật hiệu chuẩn trùng khớp trực tiếp với các nhãn `CV03–CV20` đó.

---

## 9. Research Contributions (Đóng góp khoa học tiềm năng cần kiểm chứng)

Dựa trên thực tế mã nguồn (chỉ ghi nhận những phần thực sự tồn tại trong code, tách biệt với phần chưa nối luồng):

1. **Kiến trúc kỹ thuật (System & Hybrid Matching Engineering)**:
   - Thiết kế kết hợp **Deterministic Rule & Context-Negation Engine + Fine-tuned Vietnamese Bi-Encoder (`CoSENTLoss`) + Directed Asymmetric Skill Transfer Graph (`_directed_rules` + cluster hierarchy + LLM fallback) + Bounded LLM Adjudicator (`impact_adj + depth_adj` trong `[-3.0, +3.0]`, trừ thêm `1.5` nếu kỹ năng vùng biên chưa xác nhận)**, giúp giữ tính quyết định/giải thích được của ATS truyền thống nhưng xử lý được đồng nghĩa ngữ nghĩa tiếng Việt/Anh và chuyển giao kỹ năng bất đối xứng (ví dụ `Kubernetes -> Docker` khác `Docker -> Kubernetes`).
   - Cơ chế trích xuất hồ sơ có chứng cứ (`ExtractedEvidence`: `source_text` + `is_inferred`) xuyên suốt từ Gemini JSON output -> DB -> AI Matching -> giao diện HR (`SkillEvidencePanel.tsx`), buộc AI gắn trích dẫn hoặc đánh dấu `"Cần phỏng vấn xác minh"`.
   - Đóng băng bất biến đầu vào (`ApplicationProfileSnapshot` v2) cho phép tái lập điểm số giữa HR và góc nhìn ứng viên.
2. **Đóng góp thực nghiệm (Hiện chưa đủ bằng chứng để khẳng định trong bài báo)**:
   - Model `ai-recruitment-embedder-v3` (9,062 cặp, `CoSENTLoss`) ghi nhận các chỉ số trong repo: `pearson_cosine = 0.9357` / `spearman_cosine = 0.5652` trong model card `README.md:222-223`, `cosine_pearson = 0.9854` / `cosine_spearman = 0.5535` ở epoch 3 (`eval/similarity_evaluation_InDomain_Val_results.csv`), và `cosine_pearson = 0.7211` / `cosine_spearman = 0.7256` ở epoch 4 (`eval/similarity_evaluation_results.csv`). Các kết quả này có tiềm năng làm đóng góp thực nghiệm về Bi-Encoder tiếng Việt trong lĩnh vực tuyển dụng **nếu** tác giả cung cấp được quy trình tạo dữ liệu, chia tập train/val/test và đo đối chiếu (baselines + ablations).

---

## 10. Limitations (Hạn chế phát hiện trực tiếp trong hệ thống)

1. **Hiệu chuẩn cứng theo kịch bản test (`score_engine.py:271-366`)**: Sự xuất hiện của các ngưỡng cap/floor gắn với nhãn `CV03–CV20` và mâu thuẫn với chính docstring/unit test gốc (`test_scoring_policy.py`, `test_scoring_engine_audit.py`) làm giảm tính tổng quát lý thuyết của công thức điểm tổng và gây khó khăn khi bảo vệ trước hội đồng khoa học nếu không tái cấu trúc thành hàm phạt có nguyên lý toán học rõ ràng hoặc công bố minh bạch.
2. **H-CAME V4 chưa hoàn thiện liên kết (`dead/decorative code`)**: `SkillKnowledgeGraph` không được gọi; `LateInteractionScorer` tính ra nhưng bỏ qua; `TemporalCareerEngine` in lời giải thích *"Cộng điểm gia tốc"* dù không cộng điểm; `AntiInflationAuditor` không trừ điểm. Không được tuyên bố các thành phần này tham gia vào công thức tính `overall_score` khi viết bài báo.
3. **Đứt gãy hợp đồng trường ngôn ngữ từ DB sang AI Service**: `EvaluationPayloadBuilder` không truyền `job.required_languages` (DB chưa có bảng `JobLanguage`), khiến `LanguageMatcher` chỉ chạy với payload tổng hợp.
4. **Cắt ngắn token embedding**: Model card huấn luyện với `256 tokens`, nhưng runtime (`semantic.py:78`) cắt xuống `128 tokens`.
5. **Test suite bị lệch sau refactoring**: 5 test lỗi collection, 4 test scoring fail, 4 test còn đọc trường cũ `project_score`, 1 suite Jest fail ở mock Prisma.
6. **Chưa có benchmark trên CV thực tế**: Toàn bộ đánh giá trong repo đều dùng dữ liệu tổng hợp (`15`, `20`, `200` CVs).

---

## 11. Missing Evidence (Bằng chứng còn thiếu trước Giai đoạn 2–6)

Để bài báo khoa học đạt chuẩn IEEE / SSRC và vượt qua phản biện mà **không bịa đặt số liệu**, các hạng mục sau hiện **không có trong repository** và cần được làm rõ hoặc thực hiện bổ sung:

1. **Mã nguồn & dữ liệu huấn luyện mô hình Embedding V3**:
   - Không có script huấn luyện (`CoSENTLoss`, `keepitreal/vietnamese-sbert`), không có tập dữ liệu `9,062` cặp (`[CONTEXT] ... [CONTENT] ...`), không rõ tiêu chí gán nhãn (similarity score continuous hay binary), cũng như sự khác biệt giữa 2 file đánh giá (`README.md` `0.9357/0.5652` vs `eval/similarity_evaluation_InDomain_Val_results.csv` epoch 3 `0.9854/0.5535` và `eval/similarity_evaluation_results.csv` epoch 4 `0.7211/0.7256`).
2. **Thực nghiệm so sánh Baseline cho Bi-Encoder**:
   - Chưa có bảng so sánh định lượng trên cùng tập test giữa: TF-IDF/BM25, `keepitreal/vietnamese-sbert` (zero-shot trước khi fine-tune), các mô hình đa ngữ (như `BAAI/bge-m3` hoặc `intfloat/multilingual-e5`), và `ai-recruitment-embedder-v3`.
3. **Thực nghiệm Ablation Study cho Matching Engine**:
   - Chưa có số liệu đo đóng góp riêng của từng tầng: (i) Rule-only, (ii) Semantic-only, (iii) Rule + Fine-tuned Bi-Encoder, (iv) + Directed Transferable Skills, (v) + Bounded LLM Adjudicator.
4. **Tập đánh giá có nhãn từ chuyên gia nhân sự (Human Ground Truth)**:
   - Chưa có tập CV–JD thực (đã ẩn danh PII) được HR chấm hạng/gán nhãn để đo Accuracy, Macro-F1 (theo `HIGH`/`MEDIUM`/`LOW`), NDCG@k, Spearman/Kendall ranking correlation.
5. **Độ chính xác trích xuất thông tin CV (Information Extraction Evaluation)**:
   - Chưa có đánh giá Precision/Recall/F1 của `GeminiLLMAdapter` + `pypdf`/`OCR` trên mẫu CV thực tiếng Việt/Anh (PDF text vs PDF scan vs DOCX nhiều cột).
6. **Đo hiệu năng thực tế không mock (Real Latency & Resource Profiling)**:
   - Chưa có benchmark latency P50/P95 và RAM/CPU thực tế khi nạp thật `ai-recruitment-embedder-v3` (local CPU vs Modal remote) và khi gọi Gemini API.
7. **Thông tin tác giả & Ngôn ngữ bài báo cho `SSRC_Word_Template.docx`**:
   - Template SSRC (`SSRC_Word_Template.docx`, 2 cột US Letter `8.5x11in`, lề `0.65/0.70in`, Abstract `150–250` từ, độ dài khuyến nghị `8–12` trang) hỗ trợ cả tiêu chuẩn IEEE tiếng Anh và hướng dẫn tiếng Việt cho SSRC; cần xác nhận ngôn ngữ viết bài (tiếng Anh hay tiếng Việt) và việc có công bố sử dụng AI trong phần Acknowledgment theo quy định của template.
