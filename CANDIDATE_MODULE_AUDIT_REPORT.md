# BÁO CÁO AUDIT TOÀN DIỆN PHÂN HỆ CANDIDATE – SMARTRECRUIT AI

- **Phạm vi audit:** Toàn bộ phân hệ Candidate (Frontend Next.js, Backend NestJS, Database Prisma/PostgreSQL, AI Service FastAPI/Python Worker, Interview Service FastAPI).
- **Nguyên tắc tuân thủ:** **AUDIT ONLY** — không chỉnh sửa source code, không tạo code mới, không chạy database migration, không thay đổi `schema.prisma`, không ảnh hưởng phân hệ HR/Admin, chỉ thực hiện đọc mã nguồn và chạy kiểm thử unit/typecheck an toàn (mocked, không ghi DB thật).
- **Trạng thái đối chiếu công nghệ thực tế trong repository:**
  - **Frontend (`frontend/package.json`):** Next.js `16.2.11`, React `19.2.4`, TypeScript, Tailwind CSS v4 (`@tailwindcss/postcss`), shadcn/ui (`components.json` / Radix / CVA), `lucide-react`, `@supabase/ssr`, `react-hook-form`, `zod`, `sonner`.
  - **Backend (`backend/package.json`):** NestJS `11.0.1`, Prisma ORM `6.4.0` (PostgreSQL / Supabase), `@supabase/supabase-js`, `@payos/node`, `amqplib` / `amqp-connection-manager` (RabbitMQ), `ioredis` + `cache-manager`, `nodemailer`, `class-validator` + `zod`, Jest `30.0.0`.
  - **AI Service (`ai-service/`):** Python / FastAPI (`app/main.py`) + RabbitMQ Workers (`worker_main.py`, `resume_worker.py`, `evaluation_worker.py`), AI Matching Engine (`matching_engine.py`, `generic_matcher.py`, `score_engine.py`, `semantic.py` — hỗ trợ `SentenceTransformer` local hoặc Modal embedding + Gemini LLM adjudicator + Rule/Ontology KG).
  - **Interview Service (`interview-service/`):** Python / FastAPI (`app.py`, `online_interviews.py`) quản lý phiên phỏng vấn AI trực tuyến (Launch token, Email OTP, Participant HMAC token, SQLite/Supabase state & video upload).

---

## 1. Tóm tắt điều hành (Executive Summary)

### 1.1. Đánh giá tổng quan
Phân hệ **Candidate** trong SmartRecruit AI đã được đầu tư phát triển khá sâu ở **tầng Backend nghiệp vụ, Database và AI pipeline**, đặc biệt ở các luồng:
- Xác thực qua Supabase Auth + bootstrap vai trò/hồ sơ (`AuthModule`).
- Tải CV lên Supabase Storage, đẩy RabbitMQ sang `ai-service` để validate magic-byte, parse CV có cấu trúc (`ResumeParsingPipeline`) và hydrate hồ sơ có phân biệt dữ liệu `MANUAL` vs `EXTRACTED` (`ResumeHydrationService`).
- Tạo đơn ứng tuyển kèm `profileSnapshot`, hàng đợi đánh giá AI bất đồng bộ (`ApplicationEvaluationService` → RabbitMQ → `ai-service` `MatchingEngine` → `ApplicationsConsumer`).
- Chuỗi quy trình sau ứng tuyển: Phỏng vấn nhân sự + Phỏng vấn AI (`InterviewsModule` + `interview-service`), Đề nghị nhận việc (`OffersModule`), Ký kết hợp đồng điện tử/OTP/SmartCA/KYC (`ContractsModule`, `SmartCaModule`, `ContractVerificationModule`), Lời mời ứng tuyển (`TalentInvitationsModule`), Khiếu nại (`DisputesModule`), Gói Pro & AI JD-Fit Insights (`BillingModule`, `CandidateInsightsModule`).

Tuy nhiên, phân hệ Candidate **chưa hoàn thiện đồng đều ở tầng Frontend & tích hợp đầu-cuối (E2E)**. Cụ thể:
- **Thiếu hoàn toàn các trang cốt lõi:** Chưa có Candidate **Dashboard** (`/candidate/dashboard` chỉ redirect về `/candidate`), chưa có **Settings** (`/candidate/settings`, đổi mật khẩu trong app, upload avatar, cấu hình thông báo, xóa tài khoản), chưa có trang quản lý **Interview** tập trung (`/candidate/interviews`), chưa có trang quản lý **Contract** độc lập (`/candidate/contracts`), chưa có trang **Notification** đầy đủ (`/candidate/notifications`).
- **Tích hợp FE–BE đứt gãy / mất dữ liệu:**
  - Nộp đơn kèm upload CV mới ngay trong `ApplyJobModal` **bị lỗi 400** do không polling chờ trạng thái `PARSED`.
  - Học vấn (`Education`) bị mất trường `description` khi lưu do `EducationInputDto` thiếu field và `ValidationPipe({ whitelist: true })` tự tước bỏ; các cột `gpa`, `gpaScale`, `academicHonors` có trong DB nhưng bị bỏ trống.
  - Ngoại ngữ (`Languages`) chưa có bảng `CandidateLanguage`, chưa có API và hoàn toàn chưa có UI cho ứng viên.
  - Quản lý CV thiếu danh sách nhiều CV, thiếu preview/download/xóa CV và chưa nối UI cho `setPrimaryResume`; `GET /auth/me` không trả `primaryResumeId`.
  - Backend đã có `POST /applications/:id/withdraw`, `GET /interviews/my`, `PATCH /candidates/me/primary-resume/:resumeId` nhưng Frontend chưa nối UI sử dụng.
- **Lỗ hổng bảo mật & toàn vẹn dữ liệu nghiêm trọng:**
  - `POST /disputes/upload-evidence` không kiểm tra định dạng tệp; `@Public() GET /disputes/evidence-file/:fileName` cho phép truy cập công khai không cần đăng nhập tới chứng từ khiếu nại và cả mẫu PDF hợp đồng fallback (`contracts.service.ts`).
  - `GET /applications/me` (`findMine`) trả thẳng `interviewerNotes` của nhà tuyển dụng cho ứng viên xem, và đếm nhầm `Notification` `UNREAD` mà không lọc `recipientUserId`.
  - `CandidatesService.updateProfile` cập nhật bảng `users` ngoài `$transaction`, tiềm ẩn lệch dữ liệu khi transaction thất bại.
  - Trang `/candidate/applications` và `/candidate/verification` thiếu guard kiểm tra đúng role `CANDIDATE` ở server component (`requireProfile('CANDIDATE')`).

### 1.2. Kết quả kiểm thử an toàn đã thực hiện trong phiên Audit
- **Frontend Unit Tests (`node --test` trên `candidate-interview-state.test.mjs`, `job-seeking-card.test.mjs`, `skill-evidence.test.mjs`):** **15 passed, 0 failed, 0 skipped**.
- **Frontend TypeScript (`cd frontend; npx tsc --noEmit`):** **0 lỗi (exit code 0)**.
- **Backend TypeScript (`cd backend; npx tsc --noEmit`):** **0 lỗi (exit code 0)**.
- **Backend Jest Unit Tests (`cd backend; npx jest src/`):** **64/64 suites passed; 372 tests passed, 8 skipped, 380 total** *(8 test skip nằm tại `backend/src/infrastructure/cache/job-cache.service.spec.ts` do có điều kiện `process.env.REDIS_TEST_URL ? describe : describe.skip`)*.
- **AI Service Python Unit Tests (`ai-service/venv/Scripts/python.exe -m pytest tests/unit -p no:cacheprovider -q`):** **143 passed, 1 warning, 0 failed**.
- **Interview Service Python Tests (`pytest -p no:cacheprovider -q`):** **Không hoàn tất** (bị treo/chờ ở `test_online_interviews.py` quá 43 giây nên đã hủy chủ động bằng `manage_task kill` để tránh treo/tác động môi trường ngoài).

---

## 2. Kiểm tra Frontend Candidate

### 2.1. Cấu trúc giao diện, định tuyến & quản lý trạng thái

- **Candidate Layout:**
  - `frontend/src/app/candidate/layout.tsx` (Server Component): lấy session Supabase, gọi `getCurrentProfile(access_token)` và `getMyEntitlement(access_token, "CANDIDATE")`, render `CandidateHeader` + `<main className="flex-1">{children}</main>`.
  - Gói root `frontend/src/app/layout.tsx` load `Geist` & `Geist_Mono` + Sonner `<Toaster />`.
- **Candidate Dashboard:**
  - `frontend/src/app/candidate/dashboard/page.tsx` **không có nội dung dashboard**, chỉ thực hiện `redirect('/candidate')`.
- **Candidate Sidebar / Navbar / Header:**
  - Không dùng Sidebar cố định; sử dụng Top Navbar sticky trong `frontend/src/components/candidate/candidate-header.tsx` + `candidate-nav.tsx` (desktop `xl:flex`) + Mobile Drawer + `NotificationBell.tsx` + `UserMenu` (`user-menu.tsx`).
  - Menu điều hướng hiện có 6 mục (`candidate-nav.tsx` dòng 10-17):
    1. `Việc làm` → `/candidate`
    2. `Đơn ứng tuyển` → `/candidate/applications`
    3. `Lời mời ứng tuyển` → `/candidate/invitations`
    4. `Xác minh` → `/candidate/verification`
    5. `Hồ sơ` → `/candidate/profile`
    6. `Gói dịch vụ` → `/candidate/billing`
- **Danh sách toàn bộ các trang hiện có thuộc luồng Candidate (Next.js App Router):**

| Route | File | Vai trò / Ghi chú thực tế |
|---|---|---|
| `/candidate` | `frontend/src/app/candidate/page.tsx` | Trang tìm kiếm & gợi ý việc làm (`Phù hợp với bạn` / `Tất cả việc làm`) |
| `/candidate/dashboard` | `frontend/src/app/candidate/dashboard/page.tsx` | Legacy redirect → `/candidate` |
| `/candidate/jobs` | `frontend/src/app/candidate/jobs/page.tsx` | Legacy redirect (giữ nguyên query params) → `/candidate` |
| `/candidate/jobs/[id]` | `frontend/src/app/candidate/jobs/[id]/page.tsx` | Chi tiết công việc, nút ứng tuyển, `CandidatePremiumActions` (+ `loading.tsx`, `not-found.tsx`) |
| `/candidate/profile` | `frontend/src/app/candidate/profile/page.tsx` | Xem & chỉnh sửa hồ sơ cá nhân, kỹ năng, upload CV, tìm việc chủ động (+ `loading.tsx`) |
| `/candidate/applications` | `frontend/src/app/candidate/applications/page.tsx` | Theo dõi đơn ứng tuyển, lọc trạng thái, tích hợp Offer, Phỏng vấn, Hợp đồng, Khiếu nại, Pro JD-Fit (+ `loading.tsx`) |
| `/candidate/invitations` | `frontend/src/app/candidate/invitations/page.tsx` | Hộp thư lời mời ứng tuyển từ Nhà tuyển dụng |
| `/candidate/verification` | `frontend/src/app/candidate/verification/page.tsx` | Xác minh danh tính cá nhân phục vụ ký hợp đồng (`VerificationWorkspace`) |
| `/candidate/billing` | `frontend/src/app/candidate/billing/page.tsx` | Quản lý gói Pro, quyền lợi, lịch sử đơn hàng & giao dịch |
| `/candidate/billing/checkout` | `frontend/src/app/candidate/billing/checkout/page.tsx` | Trang thanh toán sandbox dev/test (`MOCK` pay) |
| `/candidate/billing/result` | `frontend/src/app/candidate/billing/result/page.tsx` | Trang kết quả thanh toán gói dịch vụ |
| `/verify-contract` | `frontend/src/app/verify-contract/page.tsx` | Cổng tra cứu/đối soát hợp đồng điện tử công khai |
| Auth routes | `/login`, `/register`, `/register/candidate`, `/verify-email`, `/complete-registration`, `/forgot-password`, `/update-password`, `/auth/callback`, `/auth/confirm` | Luồng đăng ký, đăng nhập, xác minh OTP email, OAuth Google, đặt lại mật khẩu |

- **Các trang còn thiếu so với yêu cầu ATS:** `/candidate/dashboard` (thực thụ), `/candidate/interviews`, `/candidate/contracts`, `/candidate/notifications`, `/candidate/settings`.
- **Candidate Components:** 25 file tại `frontend/src/components/candidate/` (bao gồm `offers/CandidateOfferCard.tsx`, `contracts/CandidateContractReviewModal.tsx`, `contracts/CandidateWarrantyFeedbackModal.tsx`, `billing/CandidateBillingWorkspace.tsx`, `profile-page-client.tsx`, `profile-view.tsx`, `profile-form.tsx`, `resume-upload.tsx`, `skills-editor.tsx`, `JobSeekingCard.tsx`, `apply-button.tsx`, `ApplyJobModal.tsx`, `CandidateApplicationInterviews.tsx`, `CandidateInterviewCard.tsx`, `CandidateAiInterviewCard.tsx`, `CandidateRescheduleModal.tsx`, `CandidatePremiumActions.tsx`, `NotificationBell.tsx`, `AutoMarkRead.tsx`, `BackToListButton.tsx`, `candidate-header.tsx`, `candidate-nav.tsx`, `user-menu.tsx`, `job-card.tsx`, `company-logo.tsx`) + các common components dùng chung tại `frontend/src/components/common/` (`ContractDocumentView.tsx`, `DigitalSignatureModal.tsx`, `SmartCaPanel.tsx`, `VerificationWorkspace.tsx`, `TalentInvitationInbox.tsx`, `ReportDisputeModal.tsx`, `DisputeDetailModal.tsx`).
- **Candidate Hooks:** Thư mục `frontend/src/hooks/` chỉ chứa `.gitkeep` — **0 custom hooks**. Toàn bộ state/polling/fetch đặt trực tiếp trong từng component.
- **Candidate API Services (`frontend/src/lib/`):** `candidate-api.ts`, `auth-api.ts`, `billing-api.ts`, `contract-api.ts`, `interview-api.ts`, `offer-api.ts`, `notification-api.ts`, `dispute-api.ts`, `talent-invitation-api.ts`, `candidate-interview-state.ts`, `application-stage.ts`.
- **State Management:** Không sử dụng Redux, Zustand hay TanStack Query. Chủ yếu dùng Next.js Server Components truyền props + React state cục bộ (`useState`, `useRef`, `useTransition`, `useOptimistic`) + URL `searchParams` + Supabase Client `getSession()` ở Client Components.
- **Route Protection:**
  - Middleware/Proxy (`frontend/src/lib/supabase/proxy.ts`) bảo vệ yêu cầu đăng nhập cho `/candidate/applications`, `/candidate/invitations`, `/candidate/profile`, `/candidate/billing`, `/candidate/verification` (trang `/candidate` và `/candidate/jobs/[id]` cho phép xem công khai).
  - Server-side Role Check: `requireProfile('CANDIDATE')` (`frontend/src/lib/server-profile.ts`) được gọi ở `candidate/profile/page.tsx`, `candidate/invitations/page.tsx`, `candidate/billing/page.tsx`, **nhưng bị thiếu ở `candidate/applications/page.tsx` và `candidate/verification/page.tsx`**.

### 2.2. Đánh giá 17 nhóm chức năng Frontend (cùng 5 phân hệ mở rộng thực tế)

| Nhóm chức năng | Trang UI | Component | API thực tế | Mock data | Loading | Empty | Error | Validation | Responsive | CRUD thực | Đánh giá FE |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **Authentication** | Có (`/login`, `/register/candidate`, `/verify-email`, `/forgot-password`, `/update-password`) | Hoàn thiện (`LoginForm`, `RegisterForm`, `VerifyEmailForm`, `ForgotPasswordForm`, `UpdatePasswordForm`, `GoogleAuthButton`) | Có (Supabase Auth + `/auth/bootstrap`) | Không | Có | N/A | Có | Có (`zod` + `react-hook-form` ở Login/Register/UpdatePwd; HTML email ở ForgotPwd) | Có | Tạo tài khoản, đăng nhập, khôi phục MK | Hoàn thiện |
| **Dashboard** | Không (`redirect('/candidate')`) | Không | Không | Không | Không | Không | Không | Không | Không | Không | Thiếu hoàn toàn |
| **Profile** | Có (`/candidate/profile`) | Bán hoàn thiện (`ProfileView` ẩn avatar/lương/preferredModel/uy tín; `ProfileForm` dùng `FormData`) | Có (`GET /auth/me?full=true`, `PATCH /candidates/me/profile`, `JobSeekingCard`) | Không | Có (`loading.tsx`, button spinner) | Có | Có (toast/inline) | Yếu (không Zod/RHF, không check URL/SĐT chi tiết) | Có | Đọc & Cập nhật | Làm dở |
| **Education** | Có (trong `/candidate/profile`) | Bán hoàn thiện (`ProfileView` không hiện `description`/`gpa`/`honors`; `ProfileForm` có `description`) | Có (nằm chung `PATCH /candidates/me/profile`, nhưng bị BE tước `description`) | Không | Có | Có | Theo form tổng | Yếu (không check `startDate <= endDate`, `new Date()` thiếu guard) | Có | CRUD trong mảng | Lỗi mất dữ liệu / Thiếu field |
| **Experience** | Có (trong `/candidate/profile`) | Đủ hiển thị timeline & form sửa/xóa | Có (nằm chung `PATCH /candidates/me/profile`) | Không | Có | Có | Theo form tổng | Yếu (không check `startDate <= endDate`) | Có | CRUD trong mảng | Thiếu validation & API riêng |
| **Skills** | Có (trong `/candidate/profile`) | Hoàn thiện (`SkillsEditor`, `SkillBadge`) | Có (`GET /skills`, `GET/PUT/DELETE /candidates/me/skills`) | Không | Có | Có | Có | Có (chọn từ danh mục chuẩn, proficiency, primary) | Có | CRUD thực | Hoàn thiện |
| **Certificates** | Có (trong `/candidate/profile`) | Bán hoàn thiện (`ProfileView` bỏ sót `expiryDate` và `credentialUrl`) | Có (nằm chung `PATCH /candidates/me/profile`) | Không | Có | Ẩn khối nếu rỗng | Theo form tổng | Yếu | Có | CRUD trong mảng | Thiếu hiển thị chi tiết |
| **Languages** | **Không** | **Không** | **Không** | Không | Không | Không | Không | Không | Không | Không | Thiếu hoàn toàn trên FE |
| **CV** | Có (trong Profile Edit & `ApplyJobModal`) | Làm dở (`ResumeUpload`, thiếu danh sách CV, thiếu Preview/Download/Xóa CV, không dùng `setPrimaryResume`) | Có upload & status & list; thiếu preview/download/delete | Không | Có (polling `getResumeStatus` ở `ResumeUpload`, nhưng thiếu ở `ApplyJobModal`) | Có ở modal | Có (nhưng lỗi 400 nếu nộp ngay sau upload trong modal) | Có check PDF/DOCX & `<=5MB` ở client | Có | Chỉ Upload & List (thiếu Update primary/Delete) | Làm dở / Bug polling ở Modal |
| **Job Search** | Có (`/candidate`) | Bán hoàn thiện (`FilterForm` thiếu filter `experienceLevel`, `minSalary`, `maxSalary`, `sort`) | Có (`GET /candidate/jobs`, `/candidate/jobs/recommended`, `/job-categories`) | Không (`mock-data.ts` rỗng, không dùng) | Có (`loading.tsx`) | Có | Có (`error.tsx`) | Có giới hạn `maxLength=100` | Có (sidebar desktop + drawer mobile) | Read + Filter + Pagination | Thiếu bộ lọc nâng cao |
| **Job Detail** | Có (`/candidate/jobs/[id]`) | Hoàn thiện | Có (`GET /candidate/jobs/:id`) | Không | Có (`loading.tsx`) | `not-found.tsx` | Có (`jobs/error.tsx`) | N/A | Có | Read | Hoàn thiện |
| **Application** | Có (Modal tại Job Detail & Invitations) | Làm dở (lỗi `ApplyJobModal` không poll CV mới, thiếu nút Rút đơn dù có `withdrawApplication`) | Có `POST /applications`; `withdrawApplication` bị bỏ không dùng | Không | Có | N/A | Có (toast) | Có check Proof-of-Work bắt buộc | Có | Chỉ Create (Withdraw chưa nối UI) | Làm dở / Bug upload+apply |
| **Application Tracking** | Có (`/candidate/applications`) | Bán hoàn thiện (thiếu timeline lịch sử `statusHistories`, thiếu CV đã nộp; `AutoMarkRead.tsx` không dùng) | Có (`GET /applications/me`) | Không | Có (`loading.tsx`) | Có | Không có `error.tsx` riêng ở `applications/` | Validate UUID `applicationId` & enum `stage` | Có | Read + Lọc stage + Phân trang | Thiếu lịch sử & lỗi badge unread |
| **Interview** | Nhúng trong `/candidate/applications` (thiếu trang `/candidate/interviews`) | Khá đủ (`CandidateApplicationInterviews`, `CandidateInterviewCard`, `CandidateAiInterviewCard`, `CandidateRescheduleModal`) | Có (`PATCH /interviews/:id/candidate-response`; `GET /interviews/my` chưa dùng ở FE) | Không | Có | Ẩn khối nếu không có lịch | Có | Có validate `proposedSlots`/notes ở modal | Có | Read + Respond (Accept/Decline/Reschedule) + Add Calendar | Thiếu trang riêng |
| **Offer** | Nhúng trong `/candidate/applications` | Hoàn thiện (`CandidateOfferCard`) | Có (`POST /offers/:id/accept`, `/decline`) | Không | Có | N/A | Có | Có lý do từ chối | Có | Read + Accept + Decline | Hoàn thiện |
| **Contract** | Nhúng trong Offer + `/verify-contract` (thiếu trang `/candidate/contracts`) | Khá đủ (`CandidateContractReviewModal`, `ContractDocumentView`, `DigitalSignatureModal`, `SmartCaPanel`, `CandidateWarrantyFeedbackModal`) | Có (`contracts/*`, `contracts/smartca/*`) | Không | Có | N/A | Có | Có check version & OTP 6 số | Có | Review, Request Revision, Approve, OTP E-Sign, SmartCA, Warranty Feedback | Thiếu trang hợp đồng riêng |
| **Notification** | Popover ở Header (`NotificationBell`, thiếu trang `/candidate/notifications`) | Đủ cơ bản + Supabase Realtime | Có (`notifications/*`) | Không | Có | Có | Có fallback | N/A | Có | Read + Mark Read + Mark All Read | Thiếu trang lịch sử đầy đủ |
| **Settings** | **Không** | **Không** | **Không** | Không | Không | Không | Không | Không | Không | Không | Thiếu hoàn toàn |
| **Talent Invitations** *(mở rộng)* | Có (`/candidate/invitations`) | Hoàn thiện (`TalentInvitationInbox`) | Có (`talent-invitations/candidate/*`) | Không | Có | Có | Có | Yêu cầu chọn CV đã parse | Có | List, Accept (kèm chọn CV), Decline | Hoàn thiện |
| **Verification / KYC** *(mở rộng)* | Có (`/candidate/verification`) | Đủ (`VerificationWorkspace`) | Có (`contract-verification/mine/*`) | Không | Có | Có | Có | Có | Có | Upload & Xem trạng thái KYC | Thiếu role guard server page |
| **Billing & AI Pro Insights** *(mở rộng)* | Có (`/candidate/billing*`) | Khá đủ (`CandidateBillingWorkspace`, `CandidatePremiumActions`) | Có (`billing/*`, `candidate/insights/*`, `candidate/mock-interviews`) | Có trang `/checkout` sandbox `MOCK` cho dev/test | Có | Có | Có | Có `requestId` idempotency | Có | Mua gói, phân tích JD-Fit, tạo Mock Interview | Sandbox mock ở checkout dev |
| **Disputes** *(mở rộng)* | Modal trong `CandidateOfferCard` | Đủ (`ReportDisputeModal`, `DisputeDetailModal`) | Có (`disputes/*`) | Không | Có | Có | Có | Check file `<=15MB` | Có | Create, Reply, Upload Evidence, Acknowledge | Rủi ro bảo mật upload/public evidence |

### 2.3. Đánh giá UI/UX Frontend
- **Tính đồng nhất thiết kế (`.agents/AGENTS.md` vs code thực tế):**
  - `frontend/src/app/globals.css` định nghĩa đúng hệ màu `#2563eb` (Primary), `#eff6ff` (Secondary), `#3b82f6` (Tertiary), `#1f2937` (Neutral) và `--font-sans: 'Inter', ui-sans-serif, system-ui, sans-serif;`.
  - **Sai lệch thực tế:** `frontend/src/app/layout.tsx` chỉ nạp font `Geist` và `Geist_Mono` (không nạp font `Inter` từ `next/font/google`), và `frontend/src/app/candidate/layout.tsx` dòng 39 còn **ép cứng** `font-[family-name:var(--font-geist-sans)]` cùng nền `bg-[#F8FAFC]`. Nhiều component như `profile-view.tsx`, `billing/result/page.tsx` dùng mã màu cứng `#0F172A`, `#F8FAFC`, `#64748B`, `bg-slate-900` thay vì `#1F2937`/`--foreground`.
- **Navigation & Liên kết luồng:**
  - `CandidateNav` đặt các link chính đầy đủ, có dấu chấm thông báo đỏ ở `Đơn ứng tuyển`. Tuy nhiên, `applications/page.tsx` (dòng 107, 149) lại trỏ link tới `/candidate/jobs` thay vì `/candidate`, buộc Next.js thực hiện thêm 1 lần redirect không cần thiết.
  - Không có điều hướng tới Lịch phỏng vấn, Hợp đồng, Thông báo toàn trang, Dashboard hoặc Cài đặt.
- **Trang trùng lặp / dư thừa:** `/candidate/dashboard/page.tsx` và `/candidate/jobs/page.tsx` chỉ là stub redirect về `/candidate`.
- **Chức năng/Component bị bỏ dở (chưa nối UI):**
  - `withdrawApplication` (`frontend/src/lib/candidate-api.ts:344`) không có nút bấm trên giao diện.
  - `setPrimaryResume` (`frontend/src/lib/candidate-api.ts:630`) không có nút bấm chọn CV chính trên trang Profile.
  - `getMyInterviews` (`frontend/src/lib/interview-api.ts:596`) không được gọi tại bất kỳ trang Candidate nào.
  - `AutoMarkRead.tsx` (`frontend/src/components/candidate/AutoMarkRead.tsx`) là dead code, không được import ở đâu.
- **Form bị mất dữ liệu:** `ProfileForm` cho nhập `educations[].description` nhưng Backend tước bỏ âm thầm khi lưu.
- **Dữ liệu giả lập:** `frontend/src/constants/mock-data.ts` định nghĩa mảng rỗng (`MOCK_DEPARTMENTS = []`, `MOCK_FEATURED_JOBS = []`) và không được import ở đâu; luồng `/candidate/billing/checkout` phục vụ `mockPayOrder` sandbox cho dev/test.

---

## 3. Kiểm tra Backend Candidate (NestJS Modules)

Thực tế trong `backend/src/modules/`, hệ thống **không tách** các module `ProfileModule`, `EducationModule`, `ExperienceModule`, `CertificateModule` riêng lẻ mà gộp vào `CandidatesModule`, `ResumesModule` và `AuthModule`. Ba module `UsersModule`, `RolesModule`, `ScreeningsModule` chỉ là **module vỏ rỗng** không có controller hay service nghiệp vụ.

| Module | 1. Tồn tại | 2. Controller | 3. Service nghiệp vụ | 4. DTO Validation | 5. Guard bảo vệ | 6. Hoạt động thực | 7. Exception | 8. Ownership check | 9. Pagination & Filter | 10. Unit / Int. Test |
|---|---|---|---|---|---|---|---|---|---|---|
| **AuthModule** | Có | `AuthController` | `AuthService`, `SupabaseAuthService` (verify JWT, bootstrap role, `/me`) | Có (`class-validator`) | Global `APP_GUARD`: `SupabaseAuthGuard`, `RolesGuard` | Có | Có (`401/403/400`) | Theo `user.id` từ JWT | N/A | Có (`auth.service.spec.ts`, `roles.guard.spec.ts`) |
| **CandidatesModule** | Có | `CandidatesController` | `CandidatesService`, `CandidateJobSeekingService` (profile CRUD, skills, job-seeking, primary resume) | Có (`UpdateCandidateProfileDto`, thiếu field Education `description`/`gpa`) | `SupabaseAuthGuard`, `RolesGuard`, `@Roles('CANDIDATE')` | Có (`user.update` ngoài `$transaction`) | Có (`400/404`) | Theo `userId` (`me/*`) | N/A | Có (`candidates.service.spec.ts`, `candidate-job-seeking.service.spec.ts`) |
| **ResumesModule** | Có | `ResumesController` | `ResumesService`, `UploadResumeUseCase`, `RetryStuckResumesUseCase`, `ResumeHydrationService` + 6 Writers | Multer limits + check `file.mimetype` & `5MB` | `@Roles('CANDIDATE')` | Có (kết nối Supabase + RabbitMQ + AI) | Có (`400/404/503`) | Check `candidateId` trên `GET :id/status` | `findMine` trả toàn bộ list không phân trang | Có (nhiều spec: upload, retry, hydration, writers, guard) |
| **SkillsModule** | Có | `SkillsController` | `SkillsService` (tìm kỹ năng/danh mục công khai + quản trị Admin) | Query params thuần | `@Public()` cho GET; `@Roles('ADMIN')` cho ghi | Có | Có | Công khai danh mục chuẩn | Filter `categoryId`, `search` | Không có spec riêng cho `SkillsService` |
| **JobsModule** | Có | `CandidateJobsController`, `JobCategoriesController` | `JobsService` (`findCandidateJobs`, `findRecommendedCandidateJobs`, `findCandidateJobDetail`) | Có (`QueryCandidateJobDto` dùng `class-validator`) | `@Public()` cho list/detail; `@Roles('CANDIDATE')` cho `recommended` | Có (`recommended` là rule heuristic `take: 100`, không dùng vector AI) | Có (`404`) | Theo `userId` cho `recommended`/`hasApplied` | Có (`page`, `limit`, `search`, `categoryId`, `employmentType`, `workingModel`, `experienceLevel`, salary, `sort`) | Có (`candidate-jobs.controller.spec.ts`, `jobs.service.spec.ts`) |
| **ApplicationsModule** | Có | `ApplicationsController` | `ApplicationsService`, `ApplicationAccessService`, `ApplicationEvaluationService`, `ApplicationsConsumer` | Có (`CreateApplicationDto`, `QueryMyApplicationsDto`) | `@Roles('CANDIDATE')` cho `apply`, `me`, `withdraw`; `@Roles('RECRUITER')` cho quản lý | Có (nhưng `findMine` rò rỉ `interviewerNotes` & bug unread notifications) | Có (`400/403/404/409`) | Chặt chẽ (`candidateProfileId(userId)` + `where: { candidateId }`) | Có (`page`, `limit`, `stage`, `applicationId`) | Có (`applications.service.spec.ts`, `consumer.spec.ts`, `access.spec.ts`, `stage-machine.spec.ts`) |
| **EvaluationModule** | Có | Không (nội bộ) | `AiMatchingClient`, `EvaluationPayloadBuilder` (gọi HTTP `/evaluate` sang `ai-service`) | Schema Zod (`AiResultSchema`) | Nội bộ service | Có | Có fallback/retry | Theo application/user | N/A | Có (`ai-matching.client.spec.ts`, `evaluation-payload.builder.spec.ts`) |
| **InterviewsModule** | Có | `InterviewsController` | `InterviewsService`, `AiInterviewsService`, `InterviewProcessService` | Có (`CandidateResponseInterviewDto`) | `@Roles('CANDIDATE')` (`my`, `:id/candidate-response`); `@Roles('RECRUITER','CANDIDATE')` (`:id`) | Có | Có | Check `candidate.userId` | `GET /interviews/my` trả array không phân trang | Có (`interviews.service.spec.ts`, `ai-interviews.service.spec.ts`, `process.spec.ts`) |
| **OffersModule** | Có | `OffersController` | `OffersService` (xem theo app, accept, decline + Outbox) | Có DTO | `@Roles('CANDIDATE')` cho `accept`/`decline`; `@Roles('RECRUITER','CANDIDATE')` cho `GET application/:id` | Có | Có | Check `candidate.userId` | N/A | Có (`offers.service.spec.ts`) |
| **ContractsModule (+ SmartCA)** | Có | `ContractsController`, `SmartCaController` | `ContractsService`, `SmartCaService`, `SmartCaPdfVerifier` | Có (`CandidateFeedbackDto`, `SignContractDto`) | `@Roles('CANDIDATE')` cho review/approve/feedback; OTP/SmartCA check signer side | Có (fallback custom PDF dùng route public `@Public()`!) | Có | Check `candidate.userId` & OTP email match | Không có endpoint list contracts của candidate | Có (`contracts.service.spec.ts`, `smartca.service.spec.ts`, `retention.spec.ts`, `outbox.spec.ts`) |
| **ContractVerificationModule** | Có | `ContractVerificationController` | `ContractVerificationService` (KYC ứng viên trước khi ký) | Có check file + metadata | `@Roles('CANDIDATE', 'RECRUITER')` cho `/mine/*` | Có | Có | Theo `scopeKey` gắn `userId` | Không phân trang cho `/mine` | Có (`contract-verification.service.spec.ts`) |
| **NotificationsModule** | Có | `NotificationsController` | `NotificationsService` | Query params thuần | `SupabaseAuthGuard` (không giới hạn role, mọi user đăng nhập) | Có | Có | Lọc `recipientUserId: userId` mọi thao tác | Có (`page`, `limit`, `status`) | Có (`notifications.service.spec.ts`) |
| **DisputesModule** | Có | `DisputesController` | `DisputesService` | `CreateDisputeDto`, `RespondDisputeDto` (thiếu validate file upload!) | `@Public()` ở `evidence-file/:fileName` (**lỗ hổng P0**); các route khác check Auth | Có | Có | Check `application.candidate.userId` / `recruiter.userId` ở detail/reply/acknowledge | Không có endpoint list all disputes của candidate (chỉ theo `applicationId`) | Có (`disputes.service.spec.ts`) |
| **TalentInvitationsModule** | Có | `TalentInvitationsController` | `TalentInvitationsService` | Có | `@Roles('CANDIDATE')` cho `candidate/*` | Có | Có | Check `candidate.userId` | Có (`page`, `limit`) | Có (`talent-invitations.service.spec.ts`) |
| **CandidateInsightsModule** | Có | `CandidateInsightsController` | `CandidateInsightsService` (JD Fit Analysis + Mock Interview) | `CreateJdFitAnalysisDto`, `CreateCandidateMockInterviewDto` | `@Roles('CANDIDATE')` + global `APP_GUARD` + Entitlement quota check | Có | Có | Check `userId`, `candidateId`, `applicationId` thuộc caller | Có (`GET` lịch sử giới hạn) | Có (`candidate-insights.service.spec.ts`, `jd-fit-ai.mapper.spec.ts`) |
| **BillingModule** | Có | `BillingController` | `BillingService`, `EntitlementsService` | Có | `@Public()` ở `packages` & `webhook/payos`; `@Roles('CANDIDATE','RECRUITER')` | Có (PayOS + sandbox `mock-pay` ở non-prod) | Có | Check `userId` + `audience` | List orders/transactions theo `userId` | Có (`billing.service.spec.ts`, `entitlements.service.spec.ts`) |
| **Users / Roles / Screenings Modules** | Vỏ rỗng | Không | Không | Không | Không | Không | Không | Không | Không | Không |

---

## 4. Phân tích Database (Prisma Schema)

### 4.1. Thống kê các Model liên quan đến Candidate (`backend/prisma/schema.prisma`)

| Model (`@@map`) | Primary Key | Foreign Keys chính | Quan hệ | Unique / Index nổi bật | Nullable quan trọng | Nguy cơ dư thừa / Thiếu |
|---|---|---|---|---|---|---|
| **User** (`users`) | `id` (`@db.Uuid` từ Supabase Auth) | Không | 1-1 `CandidateProfile`, 1-n `UserRole`, `Notification`, `PackageOrder`, `PackageEntitlement`, `CandidateJdFitAnalysis`, `Dispute`, `ContractSigningOtp` | `@unique(email)`, `@@index([email])` | `birthDay`, `phone`, `avatarUrl`, `lastLoginAt` | `avatarUrl` chưa dùng trên UI Candidate; `phone`/`fullName` lặp ở `CandidateProfile` |
| **CandidateProfile** (`candidate_profiles`) | `id` (`uuid`) | `userId` (`users`), `primaryResumeId` (`resumes`), `jobSeekingEntitlementId` (`package_entitlements`) | 1-1 `User`, 1-1 `Resume` (`PrimaryResume`), 1-n `Resume`, `Application`, `CandidateSkill`, `WorkExperience`, `Education`, `Project`, `Certificate`, `CandidateProof`, `TalentInvitation` | `@unique(userId)`, `@unique(primaryResumeId)`, `@@index([email/phone/status])`, `[isProfilePublic, status]`, `[jobSeekingEnabled, jobSeekingUntil]` | `userId`, `phone`, `address`, `desiredTitle`, `professionalSummary`, URLs, `jobSeekingConfirmedAt/Until/EntitlementId`, `primaryResumeId`, `suspendedUntil`, `expectedMinSalary`, `expectedMaxSalary`, `preferredModel` | **Dư thừa:** `fullName`, `email`, `phone` trùng với `User` (dễ lệch nếu `user.update` nằm ngoài `$transaction`). `userId` nullable (dù luồng Candidate luôn gắn user). |
| **Resume** (`resumes`) | `id` (`uuid`) | `candidateId` (`candidate_profiles`) | n-1 `CandidateProfile`, 1-1 `ResumeParsedData`, 1-n `Application`, `WorkExperience`, `Education`, `Project`, `Certificate`, `CandidateSkill`, `CandidateJdFitAnalysis` | `@@unique([candidateId, fileSha256])`, `@@index([candidateId])`, `@@index([parsingStatus])` | `fileSha256`, `parsingErrorMessage` | Đủ trường lưu trữ Storage & SHA-256 chống trùng file |
| **ResumeParsedData** (`resume_parsed_data`) | `id` (`uuid`) | `resumeId` (`resumes`) | 1-1 `Resume` | `@unique(resumeId)` | Mọi cột JSON (`educationData`, `experienceData`, `certificateData`, `projectData`, `languageData`, `rawParsedJson`), `summary`, `totalYearsExperience`, `llmModel`, `overallConfidence` | **Dư thừa & thiếu chuẩn hóa:** JSON `educationData`/`experienceData`/`projectData`/`certificateData` trùng lặp với bảng quan hệ sau khi hydrate; ngược lại `languageData` **chỉ nằm ở JSON**, chưa có bảng chuẩn |
| **CandidateSkill** (`candidate_skills`) | `id` (`uuid`) | `candidateId`, `resumeId`, `skillId` (`skills`) | n-1 `CandidateProfile`, `Skill`, `Resume` | `@@unique([candidateId, skillId])`, `@@index([resumeId])`, `@@index([skillId])` | `resumeId`, `sourceText` | **Cấu trúc rất tốt cho AI:** chuẩn hóa qua `Skill.normalizedName` + `SkillAlias`, có `proficiencyLevel`, `isPrimary`, `source`, `isInferred`, `sourceText`. Thiếu `yearsOfExperience` cho từng kỹ năng |
| **Skill / SkillAlias / UnrecognizedSkill** | `id` (`uuid`) | `categoryId` (`skill_categories`), `skillId` (`skills`) | `Skill` 1-n `SkillAlias`, `JobSkill`, `CandidateSkill` | `@unique(Skill.normalizedName)`, `@unique(SkillAlias.aliasName)`, `@unique(UnrecognizedSkill.normalizedName)` | `UnrecognizedSkill.normalizedName`, `categoryHint` | Hỗ trợ chuẩn hóa từ khóa kỹ năng đa biến thể khi parse CV & match JD |
| **WorkExperience** (`work_experiences`) | `id` (`uuid`) | `candidateProfileId`, `resumeId` | n-1 `CandidateProfile`, `Resume` (`onDelete: SetNull`) | `@@index([candidateProfileId])`, `@@index([resumeId])` | `resumeId`, `endDate`, `description`, `achievements`, `sourceText` | Đủ trường cơ bản (`source`: `MANUAL`/`EXTRACTED`), có evidence `isInferred`/`sourceText` |
| **Education** (`educations`) | `id` (`uuid`) | `candidateProfileId`, `resumeId` | n-1 `CandidateProfile`, `Resume` (`onDelete: SetNull`) | `@@index([candidateProfileId])`, `@@index([resumeId])` | `resumeId`, `major`, `degree`, `gpa`, `gpaScale`, `academicHonors`, `startDate`, `endDate`, `description`, `sourceText` | **Thiếu đồng bộ tầng trên:** DB có `gpa`, `gpaScale`, `academicHonors`, `description` nhưng DTO & Service chỉnh sửa thủ công không lưu! |
| **Project** (`projects`) | `id` (`uuid`) | `candidateProfileId`, `resumeId` | n-1 `CandidateProfile`, `Resume` | `@@index([candidateProfileId])`, `@@index([resumeId])` | `resumeId`, `projectRole`, `description`, `technologies` (`Json?`), `projectUrl`, `startDate`, `endDate`, `sourceText` | `technologies` dùng `Json?` thay vì nối `Skill`, phù hợp linh hoạt |
| **Certificate** (`certificates`) | `id` (`uuid`) | `candidateProfileId`, `resumeId` | n-1 `CandidateProfile`, `Resume` | `@@index([candidateProfileId])`, `@@index([resumeId])` | `resumeId`, `issueDate`, `expiryDate`, `credentialUrl`, `sourceText` | Đủ cho CV parsing & AI matching |
| **Language** | **KHÔNG TỒN TẠI bảng `CandidateLanguage`** | Chỉ có `JobLanguage` (`job_languages` gắn `jobId`) | Không có quan hệ với `CandidateProfile` | `@@unique([jobId, language])` | `JobLanguage.proficiency` | **Thiếu model `CandidateLanguage`:** ngoại ngữ ứng viên hiện chỉ đọc gián tiếp từ `ResumeParsedData.languageData` JSON, không thể thêm/sửa thủ công |
| **JobPosting** (`job_postings`) | `id` (`uuid`) | `recruiterId`, `departmentId`, `categoryId`, `moderationSubmittedById` | n-1 `RecruiterProfile`, `JobCategory`, `Department`; 1-n `JobSkill`, `JobCertificate`, `JobLanguage`, `Application`, `TalentInvitation` | `@unique(jobCode)`, `@@index([status, expiryDate, publishedAt])` | `requirements`, `benefits`, salaries, `location`, `requiredExperienceYears`, thresholds, `expiryDate`, `publishedAt`, `closedAt` | Đầy đủ trọng số AI (`skillWeight`, `experienceWeight`, `educationWeight`, `otherWeight`) và ngưỡng tự động |
| **Application** (`applications`) | `id` (`uuid`) | `jobId` (`job_postings`), `candidateId` (`candidate_profiles`), `resumeId` (`resumes`) | n-1 `JobPosting`, `CandidateProfile`, `Resume`; 1-n `AiMatchingResult`, `Interview`, `AiInterviewSession`, `ApplicationStatusHistory`, `Notification`, `Dispute`; 1-1 `Offer`, `Contract`, `InterviewProcess` | `@@unique([jobId, candidateId])`, `@@index([jobId, currentStage, appliedAt])`, `@@index([candidateId, appliedAt])`, `[processingStatus, nextEvaluationRetryAt]` | `profileSnapshot` (`Json?`), `nextEvaluationRetryAt`, `evaluationError`, `hrNotes` | **Rủi ro nhẹ:** Có `profileSnapshot` nhưng khi nộp bằng CV cũ không scope về `resumeId`. `hrNotes` được ẩn tốt ở `findMine` nhưng `interviewerNotes` trong `Interview` lại bị lộ |
| **ApplicationStatusHistory** (`application_status_histories`) | `id` (`uuid`) | `applicationId` (`applications`), `changedByUserId` (không khai báo FK tới `User`) | n-1 `Application` | `@@index([applicationId, createdAt])` | `previousStage`, `changedByUserId`, `note` | Ghi nhận tốt mọi chuyển đổi giai đoạn nhưng Candidate chưa được query xem lịch sử này |
| **AiMatchingResult** (`ai_matching_results`) | `id` (`uuid`) | `applicationId` (`applications`) | n-1 `Application` (`version` mặc định `1`) | `@@unique([applicationId, version])`, `@@index([overallScore])` | `skillScore`, `experienceScore`, `educationScore`, `projectScore`, các cột JSON (`matchedSkills`, `missingSkills`, `evidence`, `inputSnapshot`...) | Lưu đầy đủ điểm thành phần, cấp bậc kinh nghiệm (`levelGap`, `levelEligible`), bằng chứng và snapshot đầu vào |
| **Interview / InterviewProcess / InterviewRound / AiInterviewSession** | `id` (`uuid`) | `applicationId`, `roundId`, `processId` | `Application` 1-1 `InterviewProcess` 1-n `InterviewRound` 1-n `Interview` / `AiInterviewSession` | `@@unique([processId, order])`, `@unique(AiInterviewSession.interviewServiceId)` | `locationOrLink`, `interviewerNotes`, `candidateNotes`, `proposedSlots`, `score`, `roundId`, `transcript`, `videos` | Lưu `interviewServiceId` + `launchUrl` + callback events rất chặt; có bảng riêng không ghép lỏng lẻo |
| **Offer** (`offers`) | `id` (`uuid`) | `applicationId` (`applications`) | 1-1 `Application`, 1-1 `Contract` | `@unique(applicationId)`, `@@index([status])` | `benefits`, `workType`, `workLocation`, `notes`, `offerLetterUrl`, `candidateResponseAt`, `declineReason`, `declineNote` | Đủ trường nghiệp vụ Offer và đồng bộ Outbox `OfferAcceptedOutbox` |
| **Contract / ContractRevision / ContractHistory / ContractSigningOtp** | `id` (`uuid`) | `applicationId`, `offerId`, `contractId`, `userId` (`ContractSigningOtp`) | 1-1 `Application`, 1-1 `Offer`; 1-n `ContractRevision`, `ContractHistory`, `ContractSigningOtp`, `SmartCaSession`, `SmartCaAttempt`; 1-1 `WarrantyClaim` | `@unique(contractNumber, publicLookupCode, applicationId, offerId)`, `@@unique([contractId, version])` | `endDate`, `contractPdfUrl`, `signedPdfUrl`, signatures, `pdfSha256Hash`, IPs, `auditCertificate`, `latestRevisionNote` | **Dư thừa:** Lưu đồng thời dữ liệu hợp đồng ở bảng `Contract` (flat columns) + `ContractRevision.document` + `Contract.auditCertificate` JSON + `adminCandidateName`/`adminCompanyName` |
| **Notification** (`notifications`) | `id` (`uuid`) | `applicationId` (`applications`), `recipientUserId` (`users`) | n-1 `Application`, `User` | `@unique(eventKey)`, `@@index([recipientUserId, status])` | `eventKey`, `applicationId`, `recipientUserId`, `payload`, `readAt` | **`recipientUserId` nullable** trong schema nên cần query cẩn thận (hiện `ApplicationsService.findMine` đang thiếu filter `recipientUserId`, gây lỗi badge). Enum `NotificationType` còn hẹp (chỉ 4 giá trị) |

### 4.2. Kết quả kiểm tra 9 câu hỏi đặc biệt về Database

1. **`CandidateProfile` có liên kết đúng với `User` không?**
   **Có.** `CandidateProfile.userId` (`@unique @db.Uuid`) tham chiếu `User.id` (quan hệ 1-1). Tuy nhiên `userId` đang đặt là optional (`String?`) và một số cột (`fullName`, `email`, `phone`) bị lặp lại ở cả 2 bảng.
2. **`Skills` có cấu trúc phù hợp cho AI Matching không?**
   **Có.** `CandidateSkill` nối tới bảng chuẩn hóa `Skill` (`normalizedName` duy nhất) và `SkillAlias` (`aliasName`), lưu kèm `proficiencyLevel`, `isPrimary`, `source`, `isInferred`, `sourceText`, đồng bộ trực tiếp với `JobSkill` và `GenericMatchingEngine`.
3. **`Education` và `Experience` có lưu đủ thông tin cần thiết không?**
   **Ở tầng Database: Có.** `WorkExperience` có `companyName`, `positionTitle`, `startDate`, `endDate`, `isCurrent`, `description`, `achievements`, `source`, `isInferred`, `sourceText`. `Education` có cả `gpa`, `gpaScale`, `academicHonors`, `description`. **Ở tầng API/Service:** chưa lưu được `gpa`, `gpaScale`, `academicHonors`, `description` khi cập nhật thủ công.
4. **`Application` có liên kết đúng `Candidate` và `JobPosting` không?**
   **Có.** `Application` có FK `jobId` → `JobPosting.id`, `candidateId` → `CandidateProfile.id`, `resumeId` → `Resume.id`, kèm ràng buộc `@@unique([jobId, candidateId])` chống nộp trùng đơn.
5. **Có lưu snapshot hồ sơ tại thời điểm ứng tuyển không?**
   **Có một phần, còn lỗ hổng.** `Application.profileSnapshot` (`Json?`) được tạo trong `ApplicationsService.applyForJob` (`applications.service.ts` dòng 293-310) qua `buildProfileSnapshot(candidateProfile, resume, job, now)`. Tuy nhiên `applyForJob` **không gọi** `scopeCandidateProfileToResume(candidateProfile, resume.id)` nên nếu ứng viên chọn CV cũ (không phải CV chính), snapshot vẫn lấy bản ghi `WorkExperience`/`Education`/`Skill` `EXTRACTED` của CV chính mới nhất thay vì CV cũ đó.
6. **`AiMatchingResult` có liên kết với `Application` không?**
   **Có.** `AiMatchingResult.applicationId` tham chiếu `Application.id` (`onDelete: Cascade`), có `@@unique([applicationId, version])` hỗ trợ re-evaluation theo phiên bản.
7. **`Interview` có liên kết với `Application` không?**
   **Có.** Cả `Interview`, `InterviewProcess` (`@unique(applicationId)`) và `AiInterviewSession` đều có FK `applicationId` → `Application.id` (`onDelete: Cascade`) và liên kết `roundId` → `InterviewRound.id`.
8. **`Contract` có liên kết với `Candidate` và `Application` không?**
   **Liên kết gián tiếp với `Candidate` qua `Application`.** `Contract` có `applicationId` (`@unique`, FK → `Application.id`) và `offerId` (`@unique`, FK → `Offer.id`), từ `Application.candidateId` trỏ tới `CandidateProfile` (và `CandidateProfile.userId` trỏ tới `User`). Không có FK `candidateId` trực tiếp trên `Contract`.
9. **`Notification` có liên kết đúng người nhận không?**
   **Trong schema: Có (`recipientUserId` → `User.id`), nhưng có 2 điểm yếu:** (a) `recipientUserId` được khai báo nullable (`String?`); (b) Trong truy vấn `ApplicationsService.findMine` (`applications.service.ts:1495-1498`), backend include `notifications` chỉ lọc `status: UNREAD` mà **quên lọc `recipientUserId: userId`**, dẫn đến hiển thị nhầm badge từ thông báo của Recruiter.

---

## 5. Thống kê toàn bộ API dành cho Candidate

*(Ký hiệu trạng thái: `IMPLEMENTED` = Đã triển khai thực tế; `PARTIAL` = Mới triển khai một phần / còn lỗi logic hoặc thiếu FE; `MOCK` = Dữ liệu giả lập / sandbox; `BROKEN` = Đang lỗi khi chạy thực tế; `MISSING` = Chưa tồn tại API).*

| Method | Endpoint | Chức năng | Authentication | Status |
|---|---|---|---|---|
| `POST` | `/api/auth/bootstrap` | Khởi tạo/đồng bộ hồ sơ & gán role sau Supabase Auth | Bearer JWT (Supabase) | `IMPLEMENTED` |
| `GET` | `/api/auth/me` | Lấy thông tin user & hồ sơ (`?full=true`) | Bearer JWT | `PARTIAL` *(thiếu `primaryResumeId`, job-seeking & sanction fields)* |
| `GET` | `/api/candidates/me/profile` | Lấy chi tiết hồ sơ ứng viên độc lập | Candidate | `MISSING` *(FE đang dùng `/auth/me?full=true`)* |
| `PATCH` | `/api/candidates/me/profile` | Cập nhật hồ sơ cá nhân, WorkExp, Education, Project, Certificate | Candidate | `PARTIAL` *(mất `edu.description`/`gpa`/`honors`; `user.update` ngoài `$transaction`)* |
| `GET` | `/api/candidates/me/job-seeking` | Lấy trạng thái bật Tìm việc chủ động & điều kiện | Candidate | `IMPLEMENTED` |
| `PATCH` | `/api/candidates/me/job-seeking` | Bật/tắt Tìm việc chủ động kèm đồng ý chia sẻ hồ sơ | Candidate | `IMPLEMENTED` |
| `PATCH` | `/api/candidates/me/primary-resume/:resumeId` | Đặt CV chính cho hồ sơ | Candidate | `PARTIAL` *(Backend có, Frontend `setPrimaryResume` chưa gắn UI)* |
| `GET` | `/api/candidates/me/skills` | Lấy danh sách kỹ năng của ứng viên | Candidate | `IMPLEMENTED` |
| `PUT` | `/api/candidates/me/skills` | Cập nhật hàng loạt kỹ năng ứng viên | Candidate | `IMPLEMENTED` |
| `DELETE` | `/api/candidates/me/skills/:skillId` | Xóa một kỹ năng khỏi hồ sơ | Candidate | `IMPLEMENTED` |
| `GET/POST/PUT/DELETE` | `/api/candidates/me/languages` | Quản lý Ngoại ngữ của ứng viên | Candidate | `MISSING` |
| `GET` | `/api/skills` & `/api/categories` | Tra cứu danh mục & kỹ năng chuẩn hóa | Public | `IMPLEMENTED` |
| `POST` | `/api/resumes/upload` | Upload CV (PDF/DOCX <= 5MB) & đẩy hàng đợi parse | Candidate | `IMPLEMENTED` *(chỉ check header `mimetype` ở NestJS; magic byte chạy async ở AI worker)* |
| `GET` | `/api/resumes/:id/status` | Polling trạng thái xử lý CV | Candidate | `IMPLEMENTED` |
| `GET` | `/api/resumes` | Danh sách CV đã upload của ứng viên | Candidate | `PARTIAL` *(thiếu UI hiển thị danh sách trên trang Profile)* |
| `GET` | `/api/resumes/:id` & `/:id/download` | Xem chi tiết parsed / tải file CV gốc của chính mình | Candidate | `MISSING` |
| `DELETE` | `/api/resumes/:id` | Xóa một CV đã upload | Candidate | `MISSING` |
| `GET` | `/api/candidate/jobs` | Tìm kiếm việc làm đang `PUBLISHED` (lọc, phân trang) | Public | `PARTIAL` *(Backend hỗ trợ `experienceLevel`, `minSalary`, `maxSalary`, `sort`, FE mới gắn 5 filter)* |
| `GET` | `/api/candidate/jobs/recommended` | Gợi ý việc làm phù hợp cho ứng viên | Candidate | `PARTIAL` *(dùng rule/keyword heuristic trong `JobsService`, chưa dùng embedding)* |
| `GET` | `/api/candidate/jobs/:id` | Xem chi tiết tin tuyển dụng (+ `hasApplied` nếu có token) | Public / Optional JWT | `IMPLEMENTED` |
| `GET` | `/api/job-categories` | Danh sách ngành nghề công việc | Public | `IMPLEMENTED` |
| `POST` | `/api/applications` | Nộp đơn ứng tuyển vào tin tuyển dụng | Candidate | `PARTIAL` *(lỗi `BROKEN` khi upload CV mới trong `ApplyJobModal` rồi nộp ngay không chờ `PARSED`; chưa scope `profileSnapshot` theo CV cũ)* |
| `GET` | `/api/applications/me` | Danh sách đơn ứng tuyển, offer, phỏng vấn | Candidate | `PARTIAL` *(lộ `interviewerNotes`, bug unread notification không check `recipientUserId`, thiếu `statusHistories` & `resume`)* |
| `POST` | `/api/applications/:id/withdraw` | Rút đơn ứng tuyển (`WITHDRAWN`) | Candidate | `PARTIAL` *(Backend & API client đã có, Frontend chưa có nút bấm UI)* |
| `GET` | `/api/interviews/my` | Lấy danh sách toàn bộ lịch phỏng vấn của ứng viên | Candidate | `PARTIAL` *(Backend & API client có, Frontend chưa dùng)* |
| `GET` | `/api/interviews/:id` | Lấy chi tiết một buổi phỏng vấn | Candidate / Recruiter | `IMPLEMENTED` |
| `PATCH` | `/api/interviews/:id/candidate-response` | Phản hồi lịch PV (`ACCEPTED` / `RESCHEDULE_REQUESTED` / `DECLINED`) | Candidate | `IMPLEMENTED` |
| `GET` | `/api/offers/application/:applicationId` | Xem Offer gắn với đơn ứng tuyển | Candidate / Recruiter | `IMPLEMENTED` |
| `POST` | `/api/offers/:id/accept` | Chấp nhận Offer nhận việc | Candidate | `IMPLEMENTED` |
| `POST` | `/api/offers/:id/decline` | Từ chối Offer kèm lý do | Candidate | `IMPLEMENTED` |
| `GET` | `/api/contracts/application/:applicationId` | Lấy hợp đồng theo đơn ứng tuyển | Candidate / Recruiter / Admin | `IMPLEMENTED` |
| `GET` | `/api/contracts/:id` | Xem chi tiết hợp đồng | Candidate / Recruiter / Admin | `IMPLEMENTED` |
| `POST` | `/api/contracts/:id/request-revision` | Yêu cầu chỉnh sửa điều khoản hợp đồng | Candidate | `IMPLEMENTED` |
| `POST` | `/api/contracts/:id/approve` | Phê duyệt điều khoản hợp đồng (theo `version`) | Candidate | `IMPLEMENTED` |
| `GET` | `/api/contracts/:id/signing-readiness` | Kiểm tra điều kiện sẵn sàng ký (KYC, version...) | Candidate / Recruiter | `IMPLEMENTED` |
| `POST` | `/api/contracts/:id/request-otp` | Yêu cầu gửi OTP ký điện tử hợp đồng | Candidate / Recruiter | `IMPLEMENTED` |
| `POST` | `/api/contracts/:id/e-sign` | Ký hợp đồng điện tử bằng OTP + chữ ký | Candidate / Recruiter | `IMPLEMENTED` |
| `GET` | `/api/contracts/:id/scan-page/:pageNumber` | Xem trang scan hợp đồng đã ký | Candidate / Recruiter / Admin | `IMPLEMENTED` |
| `POST` | `/api/contracts/:id/warranty/candidate-feedback` | Phản hồi yêu cầu bảo hành tuyển dụng | Candidate | `IMPLEMENTED` |
| `GET` | `/api/contracts/verify/:contractNumber` | Đối soát / tra cứu công khai hợp đồng theo mã/lookup code | Public | `IMPLEMENTED` |
| `GET/POST` | `/api/contracts/smartca/*` (`availability`, `:id/pdf`, `:id/status`, `:id/connect`, `:id/credentials`, `:id/attempts`, `:id/attempts/:attemptId/refresh`) | Quy trình ký số VNPT SmartCA phía người ký | Candidate / Recruiter | `IMPLEMENTED` |
| `GET` | `/api/contract-verification/mine/:kind` & `/:id/document` | Xem trạng thái & chứng từ KYC cá nhân | Candidate / Recruiter | `IMPLEMENTED` |
| `POST` | `/api/contract-verification/mine/:kind` | Gửi hồ sơ xác minh danh tính KYC | Candidate / Recruiter | `IMPLEMENTED` |
| `GET` | `/api/notifications`, `/unread-count` | Lấy danh sách & số thông báo chưa đọc | Auth (All roles) | `IMPLEMENTED` |
| `PATCH` | `/api/notifications/:id/read`, `/read-all`, `/application/:applicationId/read` | Đánh dấu thông báo đã đọc | Auth (All roles) | `IMPLEMENTED` *(FE `AutoMarkRead` chưa gọi `/application/:id/read`)* |
| `GET` | `/api/talent-invitations/candidate` & `/candidate/resumes` | Xem lời mời ứng tuyển & CV hợp lệ để nhận lời mời | Candidate | `IMPLEMENTED` |
| `POST` | `/api/talent-invitations/candidate/:id/accept` & `/decline` | Chấp nhận hoặc từ chối lời mời ứng tuyển | Candidate | `IMPLEMENTED` |
| `POST` | `/api/disputes/upload-evidence` | Tải tệp bằng chứng khiếu nại | Auth | `PARTIAL` *(không validate MIME/extension/magic-byte ở server)* |
| `GET` | `/api/disputes/evidence-file/:fileName` | Tải/stream tệp bằng chứng & PDF mẫu fallback | `@Public()` | `BROKEN` / **Lỗ hổng P0** *(công khai không xác thực, cache public 1 năm)* |
| `POST/GET` | `/api/disputes`, `/application/:id`, `/:id`, `/:id/messages`, `/:id/acknowledge` | Tạo khiếu nại, trao đổi timeline, xác nhận phán quyết | Auth (Ownership check) | `IMPLEMENTED` |
| `GET` | `/api/billing/packages` | Lấy danh sách gói dịch vụ | Public | `IMPLEMENTED` |
| `GET/POST` | `/api/billing/me`, `/orders`, `/orders/:id/checkout`, `/orders/check-status`, `/transactions` | Xem quyền lợi, tạo đơn, checkout PayOS & lịch sử giao dịch | Candidate / Recruiter | `IMPLEMENTED` |
| `POST` | `/api/billing/orders/:orderId/mock-pay` | Giả lập thanh toán thành công trong dev/test | Candidate / Recruiter | `MOCK` *(chỉ bật non-production)* |
| `POST/GET` | `/api/candidate/insights/jd-fit`, `/jd-fit/latest`, `/mock-interviews` | Phân tích độ hợp CV–JD (Pro) & tạo buổi AI Mock Interview | Candidate (Entitlement) | `IMPLEMENTED` |
| `GET` | `/api/candidates/me/dashboard` | Thống kê KPI & hoạt động tổng quan ứng viên | Candidate | `MISSING` |
| `POST/PATCH/DELETE` | `/api/users/me/password`, `/avatar`, `/settings`, `/account` | Cài đặt tài khoản ứng viên (avatar, đổi MK nội bộ, xóa TK) | Candidate | `MISSING` |

---

## 6. Phân tích chi tiết từng chức năng

1. **Authentication (`AuthModule` + `/login`, `/register/candidate`, `/verify-email`, `/forgot-password`, `/update-password`, `/auth/callback`, `/auth/confirm`):**
   - Dùng Supabase Auth (Email/Password + Google OAuth PKCE + Email OTP xác minh) kết hợp `POST /auth/bootstrap` (`AuthController`) để đồng bộ bản ghi `User`, gán `Role` (`CANDIDATE`) và khởi tạo `CandidateProfile` (rỗng) trong PostgreSQL.
   - Đã hoàn thiện đăng ký, đăng nhập, quên mật khẩu, xử lý hoàn tất role cho Google OAuth (`/register?complete=1` → `/complete-registration`). Điểm còn thiếu là đổi mật khẩu khi đang đăng nhập (thuộc Settings).
2. **Dashboard (`/candidate/dashboard`):**
   - Thực tế **chưa tồn tại**: `candidate/dashboard/page.tsx` chỉ gọi `redirect('/candidate')`. Không có dashboard thống kê số đơn ứng tuyển, tỷ lệ phản hồi, lịch phỏng vấn sắp tới, mức độ hoàn thiện hồ sơ.
3. **Profile, Education, Experience, Certificates, Skills, Languages (`/candidate/profile` + `CandidatesModule`):**
   - Trang `/candidate/profile` render 2 chế độ Xem (`ProfileView`) và Sửa (`ProfileForm`), kèm `SkillsEditor`, `ResumeUpload`, `JobSeekingCard`.
   - **Skills:** Hoàn chỉnh nhất — hỗ trợ tìm kiếm từ điển `Skill`, gắn `isPrimary`, chỉnh `proficiencyLevel`, xóa skill, bảo toàn `EXTRACTED`/`SELF_DECLARED`/`MANUAL` qua `SkillWriter`.
   - **Profile & Experience & Certificates:** Sửa được thông tin cơ bản, kinh nghiệm, dự án, chứng chỉ thông qua `PATCH /candidates/me/profile`. Tuy nhiên `CandidatesService.updateProfile` chạy `prisma.user.update` trước `$transaction`, `ProfileForm` không dùng `zod`/`react-hook-form`, `ProfileView` không hiển thị `avatarUrl`, lương kỳ vọng (`expectedMinSalary`/`expectedMaxSalary`), `preferredModel`, hay `expiryDate` & `credentialUrl` của chứng chỉ, cũng không hiển thị điểm uy tín `reliabilityScore`/`strikeCount`/`suspendedUntil`.
   - **Education:** Bị lỗi mất trường `description` khi lưu do `EducationInputDto` thiếu trường này; DB có `gpa`, `gpaScale`, `academicHonors` nhưng không được đưa lên DTO & UI.
   - **Languages:** AI parser & matching (`EvaluationPayloadBuilder` + `ai-service/language_matcher.py`) có đọc JSON `ResumeParsedData.languageData`, nhưng DB không có bảng `CandidateLanguage`, không có API và không có UI cho ứng viên.
4. **CV / Resume (`ResumesModule` + `ResumeUpload` + `ApplyJobModal`):**
   - Upload CV đẩy lên Supabase Storage bucket `resumes`, tính `fileSha256` chống duplicate, publish message qua RabbitMQ (`resume_processing`) sang `ai-service` (`ResumeParsingPipeline`), trả kết quả qua queue `resume_results` (`ResumeResultListener` → `ResumeHydrationService`).
   - Thiếu quản lý danh sách nhiều CV trên `/candidate/profile`, thiếu nút xem trước (Preview) / tải xuống / xóa CV, thiếu UI chuyển CV chính dù backend đã có `PATCH /candidates/me/primary-resume/:resumeId`.
5. **Job Search & Job Detail (`/candidate`, `/candidate/jobs/[id]` + `CandidateJobsController`):**
   - Hiển thị tin `PUBLISHED` chưa hết hạn. Tab `Phù hợp với bạn` gọi `GET /candidate/jobs/recommended`, hiện là thuật toán rule/keyword heuristic trên Node.js (`take: 100`, cộng điểm kỹ năng trùng, chức danh, từ khóa cố định mobile/frontend, mức lương & hình thức làm việc), **không phải vector/embedding matching**.
   - Bộ lọc UI hiện mới hỗ trợ 5 trường (`search`, `categoryId`, `employmentType`, `workingModel`, `location`), thiếu 4 tham số đã có ở `QueryCandidateJobDto` (`experienceLevel`, `minSalary`, `maxSalary`, `sort`).
6. **Application & Application Tracking (`ApplicationsModule` + `/candidate/applications`):**
   - Nộp đơn có kiểm tra Job `PUBLISHED`, applicant cap theo gói nhà tuyển dụng, Proof of Work bắt buộc, trùng đơn (`jobId_candidateId`), tạo `profileSnapshot`, `ApplicationStatusHistory` ban đầu và kích hoạt AI evaluation.
   - **Lỗi lớn:** Upload CV mới trong `ApplyJobModal` không polling `PARSED` trước khi bấm gửi gây lỗi 400; không có UI gọi `withdrawApplication`; `findMine` thiếu `statusHistories`, thiếu thông tin CV đã nộp, lộ `interviewerNotes`, và tính sai `hasUnreadUpdate` do không lọc `recipientUserId`.
7. **Interview (`InterviewsModule` + `interview-service` + `CandidateApplicationInterviews`):**
   - Hỗ trợ cả phỏng vấn nhân sự (đa vòng `InterviewProcess`/`InterviewRound`, phản hồi `ACCEPTED`/`RESCHEDULE_REQUESTED`/`DECLINED`, đề xuất giờ khác, xuất Google Calendar & `.ics`) lẫn Phỏng vấn AI (`AiInterviewSession` mở sang `interview-web` / `interview-service`).
   - Còn thiếu trang `/candidate/interviews` tổng hợp (`GET /interviews/my` chưa dùng) và cần vá lọc `interviewerNotes`.
8. **Offer, Contract, Verification, Disputes, Talent Invitations, Billing/Pro Insights:**
   - Các luồng nghiệp vụ Offer (`CandidateOfferCard`), Talent Invitations (`TalentInvitationInbox`), Contract Review + OTP E-sign + VNPT SmartCA (`CandidateContractReviewModal`, `SmartCaPanel`), KYC (`VerificationWorkspace`), và AI JD-Fit Pro (`CandidatePremiumActions`) đã được cài đặt thật và tích hợp khá sâu, tuy nhiên Contract/Dispute còn vướng lỗ hổng bảo mật tải lên & public file fallback (`/disputes/evidence-file/:fileName`).
9. **Notifications & Settings:**
   - Thông báo chỉ có Bell popover + Supabase Realtime; chưa có trang `/candidate/notifications`.
   - Settings (cài đặt tài khoản ứng viên) **chưa tồn tại** cả BE lẫn FE.

---

## 7. Truy vết 6 luồng nghiệp vụ trọng tâm (End-to-End Flow Trace)

### Luồng 1: Đăng ký và tạo hồ sơ
`Candidate đăng ký → Xác minh email / Google OAuth → Bootstrap User & CandidateProfile → Xem/Cập nhật hồ sơ & Upload CV`
- **File Frontend:** `frontend/src/components/auth/{register-form,login-form,verify-email-form,google-auth-button,complete-registration,account-type-selector}.tsx`, `frontend/src/app/auth/{callback,confirm}/route.ts`, `frontend/src/lib/auth-api.ts`, `frontend/src/lib/server-profile.ts`, `frontend/src/app/candidate/profile/page.tsx`, `frontend/src/components/candidate/{profile-page-client,profile-view,profile-form,resume-upload,skills-editor}.tsx`.
- **File Backend/AI:** `backend/src/modules/auth/{auth.controller,auth.service,supabase-auth.service}.ts`, `backend/src/modules/candidates/{candidates.controller,candidates.service}.ts`, `backend/src/modules/resumes/{resumes.controller,resumes.service}.ts`, `application/upload-resume.use-case.ts`, `hydration/resume-hydration.service.ts`, `ai-service/app/workers/resume_worker.py`, `ai-service/app/domain/resume/pipeline.py`.
- **API được gọi:** `Supabase signUp / verifyOtp / signInWithOAuth / exchangeCodeForSession` → `POST /api/auth/bootstrap` → `GET /api/auth/me?full=true` → `GET /api/candidates/me/skills` → `POST /api/resumes/upload` → `GET /api/resumes/:id/status` → `PATCH /api/candidates/me/profile` & `PUT /api/candidates/me/skills`.
- **Database sử dụng:** `users`, `roles`, `user_roles`, `candidate_profiles`, `resumes`, `resume_parsed_data`, `work_experiences`, `educations`, `projects`, `certificates`, `candidate_skills`, `skills`, `unrecognized_skills`.
- **Điểm chưa hoàn thiện:** Thiếu trang Settings/Upload Avatar/Đổi mật khẩu; không quản lý được nhiều CV (preview/download/xóa/chọn CV chính) trên UI; thiếu hoàn toàn Ngoại ngữ (`Languages`); `GET /auth/me` không trả `primaryResumeId` & thông tin uy tín/kỷ luật.
- **Nguy cơ lỗi:** Mất `education.description` khi submit `ProfileForm`; `user.update` ngoài `$transaction`; `ProfileForm` không validate ngày tháng `startDate > endDate`.

### Luồng 2: Tìm kiếm và ứng tuyển
`Candidate tìm JD → Xem chi tiết → Kiểm tra hồ sơ/CV → Ứng tuyển → Lưu Application`
- **File Frontend:** `frontend/src/app/candidate/page.tsx`, `frontend/src/app/candidate/jobs/[id]/page.tsx`, `frontend/src/components/candidate/{job-card,apply-button,ApplyJobModal}.tsx`, `frontend/src/lib/candidate-api.ts`.
- **File Backend:** `backend/src/modules/jobs/{candidate-jobs.controller,job-categories.controller,jobs.service}.ts`, `backend/src/modules/applications/{applications.controller,applications.service}.ts`.
- **API được gọi:** `GET /api/candidate/jobs` (hoặc `/recommended`) → `GET /api/job-categories` → `GET /api/candidate/jobs/:id` → `GET /api/auth/me?full=true` & `GET /api/resumes` (trong `ApplyJobModal`) → (tùy chọn `POST /api/resumes/upload`) → `POST /api/applications`.
- **Database sử dụng:** `job_postings`, `job_categories`, `job_skills`, `job_certificates`, `resumes`, `candidate_profiles`, `applications`, `application_status_histories`.
- **Điểm chưa hoàn thiện:** Bộ lọc Frontend thiếu `experienceLevel`, `minSalary`, `maxSalary`, `sort`; `ApplyJobModal` luôn fallback vào CV đầu tiên thay vì CV chính do `/auth/me` thiếu `primaryResumeId`; chưa có UI rút đơn ứng tuyển dù đã có `withdrawApplication`.
- **Nguy cơ lỗi:** **BUG P0** trong `ApplyJobModal` khi người dùng upload CV mới rồi bấm Nộp đơn ngay: CV chưa kịp parse xong (`PARSED`) nên `POST /api/applications` trả về `400 BadRequestException`. Ngoài ra `profileSnapshot` bị sai lệch nếu nộp bằng CV cũ không phải CV chính.

### Luồng 3: AI Matching
**Luồng 3A – AI Matching khi nộp đơn (`Application` async pipeline):**
- **File Frontend:** `frontend/src/app/candidate/applications/page.tsx` (chỉ hiển thị `processingCopy(application.processingStatus)` chung chung; kết quả điểm `AiMatchingResult` chi tiết dành cho Recruiter ở phân hệ HR).
- **File Backend/AI:** `backend/src/modules/applications/{application-evaluation.service,applications.consumer,retry-application-evaluations.use-case}.ts`, `backend/src/modules/evaluation/{evaluation-payload.builder,ai-matching.client}.ts`, `ai-service/worker_main.py`, `ai-service/app/workers/evaluation_worker.py`, `ai-service/app/services/matching/{matching_engine,generic_matcher,score_engine,semantic}.py`.
- **API / Queue được gọi:** NestJS publish message qua RabbitMQ queue đánh giá → `ai-service` `evaluation_worker` chạy `MatchingEngine` (Rule/Ontology + Temporal + Anti-Inflation + Embedding `SemanticMatcher` + Gemini LLM Adjudicator + `ScoreEngine`) → gửi kết quả về queue kết quả → NestJS `ApplicationsConsumer` lưu DB & cập nhật `processingStatus = COMPLETED` (có cơ chế `RetryApplicationEvaluationsUseCase` nếu AI service cold start/timeout).
- **Database sử dụng:** `applications`, `ai_matching_results`, `job_postings`, `job_skills`, `job_certificates`, `job_languages`, `candidate_profiles`, `resumes`, `resume_parsed_data`, `notifications`.

**Luồng 3B – AI JD-Fit Analysis cho Candidate Pro (sync HTTP) & Recommended Jobs:**
- **File Frontend:** `frontend/src/components/candidate/CandidatePremiumActions.tsx`, `frontend/src/lib/billing-api.ts`.
- **File Backend/AI:** `backend/src/modules/candidate-insights/{candidate-insights.controller,candidate-insights.service,jd-fit-ai.mapper}.ts`, `backend/src/modules/evaluation/ai-matching.client.ts` (`POST /api/v1/matching/evaluate` tới `ai-service/app/api/routes/matching.py`).
- **Database sử dụng:** `candidate_jd_fit_analyses`, `package_entitlements`, `package_usage_logs`.
- **Điểm chưa hoàn thiện & Nguy cơ lỗi:** Luồng `AiMatchingResult` + `evaluation_worker` hoạt động thật khá bài bản, **nhưng** trang gợi ý việc làm `/candidate` (`recommended`) chỉ là heuristic rule đơn giản ở NestJS chứ không dùng embedding. Ngoài ra với `applyForJob`, vì `profileSnapshot` chưa scope theo `resume.id` được chọn khi dùng CV cũ nên payload gửi qua AI có nguy cơ trộn dữ liệu đã hydrate từ CV mới nhất.

### Luồng 4: Theo dõi ứng tuyển
`Candidate xem danh sách Application → Lọc trạng thái → Theo dõi tiến độ`
- **File Frontend:** `frontend/src/app/candidate/applications/page.tsx`, `frontend/src/app/candidate/applications/application-stage-filter.tsx`, `frontend/src/lib/application-stage.ts`, `frontend/src/components/candidate/NotificationBell.tsx`.
- **File Backend:** `backend/src/modules/applications/{applications.controller,applications.service}.ts`, `backend/src/modules/notifications/{notifications.controller,notifications.service}.ts`.
- **API được gọi:** `GET /api/applications/me?page=1&limit=20&stage=...` (SSR), `GET /api/notifications/unread-count`, `GET /api/notifications`.
- **Database sử dụng:** `applications`, `notifications`, `job_postings`, `companies` (`application_status_histories` chưa được truy vấn trả về ở `findMine`).
- **Điểm chưa hoàn thiện:** Chưa hiển thị lịch sử thay đổi trạng thái (`ApplicationStatusHistory`), chưa hiển thị tên/file CV đã nộp, không có nút Rút hồ sơ (`POST /applications/:id/withdraw`), không dùng `AutoMarkRead.tsx`.
- **Nguy cơ lỗi:** Bug logic trong `findMine` (dòng 1495-1498) không lọc `recipientUserId` khi kiểm tra `UNREAD` notifications làm bật sai huy hiệu `"Cập nhật mới"` khi Recruiter có thông báo chưa đọc; thiếu `requireProfile('CANDIDATE')` ở `applications/page.tsx`.

### Luồng 5: Phỏng vấn (HR trực tiếp & AI Interview)
`HR tạo quy trình/lịch phỏng vấn → Candidate nhận thông báo → Xem thông tin, phản hồi (Chấp nhận/Dời lịch/Từ chối) hoặc Tham gia AI Interview`
- **File Frontend:** `frontend/src/components/candidate/{CandidateApplicationInterviews,CandidateInterviewCard,CandidateAiInterviewCard,CandidateRescheduleModal}.tsx`, `frontend/src/lib/{interview-api,candidate-interview-state}.ts`.
- **File Backend & Interview Service:** `backend/src/modules/interviews/{interviews.controller,interviews.service,ai-interviews.service}.ts`, `interview-service/online_interviews.py`, `interview-service/app.py`.
- **API được gọi:** `GET /api/applications/me` (trả lồng `interviews`, `interviewProcess`, `aiInterviewSessions`), `PATCH /api/interviews/:id/candidate-response`; với AI Interview: candidate mở `launchUrl` sang `interview-web` gọi `interview-service`: `GET /v1/public/launch/:launchToken` → `POST .../otp` → `POST .../verify` → các API `/v1/participant/{start,heartbeat,state,answers,speech/*,videos,terminate}` → callback HMAC về `POST /api/interviews/ai/callback`.
- **Database sử dụng:** `interviews`, `interview_processes`, `interview_rounds`, `ai_interview_sessions`, `ai_interview_callback_events`, `notifications` (cộng SQLite/Supabase bên `interview-service`).
- **Điểm chưa hoàn thiện:** Không có trang `/candidate/interviews` tổng hợp riêng (`GET /interviews/my` chưa dùng ở FE); UI phụ thuộc hoàn toàn vào trang `/candidate/applications`.
- **Nguy cơ lỗi:** **Lỗ hổng lộ dữ liệu (`BUG-03`):** `findMine` trả về `interviewerNotes` của HR cho ứng viên; các endpoint demo `/v1/interviews*` trong `interview-service/app.py` thiếu xác thực nếu biến môi trường không set đúng production.

### Luồng 6: Hợp đồng & Khiếu nại hậu tuyển dụng
`HR tạo hợp đồng (từ Offer ACCEPTED) → Gửi hợp đồng → Candidate xem → Yêu cầu sửa / Phê duyệt → Ký OTP hoặc SmartCA → Theo dõi ký kết / Phản hồi bảo hành / Khiếu nại`
- **File Frontend:** `frontend/src/components/candidate/offers/CandidateOfferCard.tsx`, `frontend/src/components/candidate/contracts/{CandidateContractReviewModal,CandidateWarrantyFeedbackModal}.tsx`, `frontend/src/components/common/contracts/{ContractDocumentView,DigitalSignatureModal,SmartCaPanel,VerificationWorkspace}.tsx`, `frontend/src/components/common/disputes/{ReportDisputeModal,DisputeDetailModal}.tsx`, `frontend/src/app/verify-contract/page.tsx`, `frontend/src/app/candidate/verification/page.tsx`, `frontend/src/lib/{offer-api,contract-api,dispute-api}.ts`.
- **File Backend:** `backend/src/modules/offers/{offers.controller,offers.service}.ts`, `backend/src/modules/contracts/{contracts.controller,contracts.service}.ts`, `backend/src/modules/contracts/smartca/{smartca.controller,smartca.service}.ts`, `backend/src/modules/contract-verification/{contract-verification.controller,contract-verification.service}.ts`, `backend/src/modules/disputes/{disputes.controller,disputes.service}.ts`.
- **API được gọi:** `POST /api/offers/:id/accept|decline` → `GET /api/contracts/application/:applicationId` → `POST /api/contracts/:id/request-revision` hoặc `approve` → `GET /signing-readiness` → `POST /request-otp` → `POST /e-sign` (hoặc `/contracts/smartca/:id/{connect,credentials,attempts,refresh}`) → `POST /api/contracts/:id/warranty/candidate-feedback` / `POST /api/disputes` + `POST /api/disputes/upload-evidence`.
- **Database sử dụng:** `offers`, `offer_accepted_outbox`, `contracts`, `contract_revisions`, `contract_histories`, `contract_signing_otps`, `contract_signed_outbox`, `contract_verifications`, `smartca_sessions`, `smartca_attempts`, `warranty_claims`, `disputes`.
- **Điểm chưa hoàn thiện:** Không có trang `/candidate/contracts` riêng để tra cứu lại tất cả hợp đồng mà phải mở từ thẻ Offer trong `/candidate/applications`; trang `/candidate/verification` thiếu `requireProfile('CANDIDATE')`.
- **Nguy cơ lỗi:** **Lỗ hổng bảo mật P0 (`BUG-01`):** Tải bằng chứng qua `/disputes/upload-evidence` không kiểm tra định dạng file và phục vụ công khai tại `@Public() GET /disputes/evidence-file/:fileName` (kể cả khi `ContractsService.uploadCustomContractPdf` fallback lưu file mẫu hợp đồng về đường dẫn này).

---

## 8. Kiểm tra Bảo mật (Security Audit)

### 8.1. Kết quả kiểm tra theo 9 câu hỏi trọng tâm

1. **Candidate có thể xem hồ sơ người khác không?**
   **Không (qua API Candidates).** `CandidatesController` áp dụng `@Roles('CANDIDATE')`, tất cả endpoint đều dùng `@CurrentUser() user.id` (`/me/*`), không nhận `candidateId` từ client. Hồ sơ chi tiết khi xem qua Talent Pool chỉ mở cho `@Roles('RECRUITER')` (`BillingController`).
2. **Candidate có thể sửa dữ liệu của người khác không?**
   **Không.** Các thao tác cập nhật hồ sơ, kỹ năng, tìm việc, đặt CV chính, phản hồi phỏng vấn/offer/hợp đồng/lời mời đều lọc theo `userId` hoặc `candidateId` lấy từ JWT đã xác thực ở `SupabaseAuthGuard`.
3. **Candidate có thể truy cập API HR/Admin không?**
   **Không.** `AuthModule` đăng ký cả `SupabaseAuthGuard` và `RolesGuard` làm global `APP_GUARD`, các controller HR (`JobsController`, `RecruitersController`, `ApplicationsController` phần quản trị) và Admin (`AdminController`, `SkillsController` phần ghi, `DisputesController` admin routes) đều gắn `@Roles('RECRUITER')` hoặc `@Roles('ADMIN')`. *Ngoại lệ nhỏ ở tầng trang Frontend:* `/candidate/applications` và `/candidate/verification` chưa gọi `requireProfile('CANDIDATE')` ở SSR.
4. **Có kiểm tra ownership của Application không?**
   **Có.** `ApplicationsService.findMine`, `withdraw`, `applyForJob` đều giải mã `candidateId` từ `accessService.candidateProfileId(userId)` và truy vấn `where: { id: applicationId, candidateId }`.
5. **Có kiểm tra ownership của Contract không?**
   **Có.** `ContractsService` (`getContractByApplication`, `getContractById`, `requestRevision`, `approveContract`, `requestSigningOtp`, `eSignContract`, `candidateRespondWarranty`) và `SmartCaService` đều kiểm tra `contract.application.candidate.userId === candidateUserId` trước khi cho phép thao tác hoặc trả lỗi `ForbiddenException`.
6. **Có thể tự sửa trạng thái ứng tuyển không?**
   **Không thể sửa tùy ý.** `PATCH /applications/:id/stage` yêu cầu `@Roles('RECRUITER')`. Candidate chỉ có thể gọi `POST /applications/:id/withdraw` và vẫn bị ràng buộc bởi `canTransitionApplication` (ví dụ không thể rút nếu đã `HIRED`/`REJECTED`/`WITHDRAWN`, hoặc hợp đồng đã `SIGNED`).
7. **Có thể tự sửa điểm AI Matching không?**
   **Không.** Không tồn tại HTTP API công khai hay Candidate API nào ghi vào bảng `ai_matching_results`. Điểm được tạo qua RabbitMQ worker (`ApplicationsConsumer` nhận từ `ai-service`).
8. **Upload CV có kiểm tra file không?**
   **Có 2 lớp, nhưng có độ trễ giữa API và Worker:** Ở NestJS (`UploadResumeUseCase`), hệ thống giới hạn 5MB và kiểm tra `file.mimetype` (PDF/DOCX từ multipart header) + `SupabaseStorageService` kiểm tra MIME và đuôi file (`.pdf`/`.docx`); còn kiểm tra **magic bytes** (`%PDF-`, `PK\x03\x04` kèm `word/document.xml`, chống zip-bomb > 50MB) chạy **bất đồng bộ** bên trong Python worker (`ai-service/app/domain/resume/steps/file_validator.py`). Trong khi đó, `POST /disputes/upload-evidence` lại **hoàn toàn không kiểm tra loại file**.
9. **Có lộ thông tin cá nhân hoặc dữ liệu nhạy cảm không?**
   **Có (2 điểm rò rỉ đã xác nhận):**
   - **Rò rỉ PII/File công khai (`BUG-01`):** `@Public() GET /api/disputes/evidence-file/:fileName` trả file bằng chứng tranh chấp & hợp đồng mẫu PDF fallback cho bất kỳ ai không cần token, kèm header `Cache-Control: public, max-age=31536000, immutable`.
   - **Rò rỉ ghi chú HR (`BUG-03`):** `ApplicationsService.findMine` (`applications.service.ts:1542`) select và trả về `interviewerNotes` của người phỏng vấn cho Candidate xem.

### 8.2. Bảng phân loại lỗ hổng bảo mật & rủi ro kỹ thuật (`P0`–`P3`)

*(Chi tiết hợp nhất ở Bảng Mục 9 dưới đây).*

---

## 9. Danh sách lỗi & Vấn đề tổng hợp (Consolidated Bugs & Issues List)

| ID | Mức độ | Phân loại | Vị trí file & dòng | Mô tả vấn đề & Tác động thực tế | Hướng xử lý |
|---|---|---|---|---|---|
| `BUG-01` | **P0** | Bảo mật / Upload & Public PII Leak | `backend/src/modules/disputes/disputes.controller.ts:48-73`, `disputes.service.ts:700-784`, `contracts.service.ts:198-230` | `uploadEvidenceFiles` không validate MIME, phần mở rộng hay magic byte trước khi ghi file xuống `uploads/evidence`. `@Public() GET /disputes/evidence-file/:fileName` mở công khai không JWT/ownership check, lại trả `Cache-Control: public` 1 năm và thiếu `X-Content-Type-Options: nosniff` — gây rò rỉ bằng chứng tranh chấp nhạy cảm và mẫu hợp đồng fallback. | Whitelist magic bytes + MIME ở upload; xóa `@Public()`, lưu private bucket Supabase Storage và phát signed URL ngắn hạn sau khi kiểm tra ownership. |
| `BUG-02` | **P0** | Lỗi luồng cốt lõi (Broken) | `frontend/src/components/candidate/ApplyJobModal.tsx:136-165`, `backend/src/modules/applications/applications.service.ts:219-223` | Trong `ApplyJobModal`, khi ứng viên chọn tải lên CV mới, modal gán thẳng `uploadedResumeId = res.id` và **không polling** `getResumeStatus` chờ `PARSED`. Nếu ứng viên nhấn "Nộp đơn", backend trả ngay `400 BadRequestException` vì CV còn đang `PROCESSING`/`PENDING`. | Tái sử dụng logic polling `getResumeStatus` trong `ApplyJobModal` và khóa nút nộp đơn cho tới khi `parsingStatus === 'PARSED'`. |
| `BUG-03` | **P1** | Bảo mật / Rò rỉ nội bộ HR | `backend/src/modules/applications/applications.service.ts:1542` | `findMine` truy vấn và trả về `interviewerNotes` của HR trong từng object `Interview` gửi cho Candidate. | Bỏ `interviewerNotes` khỏi select dành cho Candidate trong `findMine` (và rà soát `InterviewsService.findOne` cho role `CANDIDATE`). |
| `BUG-04` | **P1** | Mất dữ liệu (Data Loss) | `frontend/src/components/candidate/profile-form.tsx:267-288`, `backend/src/modules/candidates/dto/update-candidate-profile.dto.ts:58-77`, `candidates.service.ts:312-324`, `main.ts:41-46` | `ProfileForm` gửi `educations[].description`, nhưng `EducationInputDto` không khai báo `description`, `gpa`, `gpaScale`, `academicHonors`. `ValidationPipe({ whitelist: true })` tự tước `description` và `CandidatesService` không ghi các cột này xuống DB dù `schema.prisma` đã có. | Bổ sung `description`, `gpa`, `gpaScale`, `academicHonors` vào `EducationInputDto`, `CandidatesService.updateProfile` và hiển thị/nhập liệu trên FE. |
| `BUG-05` | **P1** | Sai lệch logic thông báo | `backend/src/modules/applications/applications.service.ts:1495-1498`, `frontend/src/app/candidate/applications/page.tsx:155,189` | `findMine` include `notifications: { where: { status: UNREAD } }` mà **không lọc `recipientUserId: userId`**. Thông báo chưa đọc của Recruiter gắn `applicationId` sẽ làm card của Candidate hiện nhầm `"Cập nhật mới"`. | Bổ sung `recipientUserId: userId` vào điều kiện `where` của `notifications` trong `findMine`; đồng thời gắn/tích hợp cơ chế đánh dấu đã đọc hợp lý. |
| `BUG-06` | **P1** | Toàn vẹn Transaction DB | `backend/src/modules/candidates/candidates.service.ts:176-185,218` | `CandidatesService.updateProfile` thực hiện `this.prisma.user.update(...)` **bên ngoài** `this.prisma.$transaction(...)`, có thể gây lệch dữ liệu giữa `users` và `candidate_profiles` nếu transaction phía sau lỗi. | Đưa `tx.user.update(...)` vào bên trong khối `this.prisma.$transaction(...)`. |
| `BUG-07` | **P1** | Thiếu Role Guard SSR & Auth Demo | `frontend/src/app/candidate/applications/page.tsx:73-84`, `verification/page.tsx:1-5`, `interview-service/app.py:380-455` | Hai page Candidate chưa gọi `requireProfile('CANDIDATE')` như `profile`/`invitations`/`billing`; các route demo `/v1/interviews*` trên `interview-service` mở không auth khi chưa đặt `ENV=production`. | Thêm `await requireProfile('CANDIDATE')` cho hai page Next.js; khóa hoặc bảo vệ key/auth cho demo routes trên `interview-service`. |
| `BUG-08` | **P1** | Sai lệch `profileSnapshot` & AI | `backend/src/modules/applications/applications.service.ts:293-298` | `applyForJob` gọi `buildProfileSnapshot` không scope theo `resume.id` được chọn khi ứng viên nộp bằng CV cũ không phải CV chính, làm snapshot và dữ liệu đánh giá AI lẫn với bản ghi `EXTRACTED` của CV chính mới nhất. | Scope dữ liệu CV hoặc đọc bổ sung từ `resume.parsedData` đúng với `resume.id` đã chọn khi tạo `profileSnapshot`. |
| `BUG-09` | **P2** | Đứt gãy tích hợp FE–BE | `frontend/src/lib/candidate-api.ts:344,630`, `interview-api.ts:596`, `components/candidate/AutoMarkRead.tsx` | Các hàm API `withdrawApplication`, `setPrimaryResume`, `getMyInterviews` đã viết nhưng không có UI gọi; `AutoMarkRead.tsx` là dead code. Candidate chưa thể tự rút đơn, đặt CV chính hoặc xem trang lịch PV tổng hợp. | Hoàn thiện nút Rút hồ sơ (kèm modal xác nhận), trang/khối Quản lý danh sách CV (xem trước, tải, đặt chính, xóa) và trang `/candidate/interviews`. |
| `BUG-10` | **P2** | Thiếu trường API Contract | `backend/src/modules/auth/auth.service.ts:299-333`, `frontend/src/components/candidate/ApplyJobModal.tsx:93-96` | `GET /auth/me` không trả `primaryResumeId`, trạng thái tìm việc (`isProfilePublic`, `jobSeekingEnabled`) và thông tin uy tín/kỷ luật (`reliabilityScore`, `strikeCount`, `suspendedUntil`, `isTalentPoolBanned`). | Bổ sung các trường này vào `AuthService.toAuthResponse` (hoặc tạo `GET /candidates/me/profile`) và hiển thị cảnh báo nếu tài khoản bị hạn chế. |
| `BUG-11` | **P2** | Thiếu tính năng Profile & Languages | `frontend/src/components/candidate/profile-view.tsx:102-104,266-294,395-417` | `ProfileView` không render `avatarUrl`, lương kỳ vọng, hình thức làm việc, `cert.expiryDate`, `cert.credentialUrl`; **chưa có bảng/API/UI quản lý Ngoại ngữ (`Languages`)**. | Tạo model `CandidateLanguage`, API CRUD ngoại ngữ, và bổ sung hiển thị đầy đủ trên `ProfileView`/`ProfileForm`. |
| `BUG-12` | **P2** | Bộ lọc Tìm việc & AI Recommendation | `frontend/src/app/candidate/page.tsx:331-405`, `backend/src/modules/jobs/jobs.service.ts:444-757` | `FilterForm` bỏ sót `experienceLevel`, `minSalary`, `maxSalary`, `sort` dù `QueryCandidateJobDto` đã hỗ trợ; tab `Phù hợp với bạn` chỉ chấm điểm heuristic thay vì embedding vector. | Gắn đủ bộ lọc trên `FilterForm`; nâng cấp `recommended` sang semantic/vector matching có cache. |
| `BUG-13` | **P2** | Thiếu lịch sử theo dõi đơn | `backend/src/modules/applications/applications.service.ts:1489-1619`, `frontend/src/app/candidate/applications/page.tsx` | `findMine` không trả về `statusHistories` và thông tin `resume` đã dùng ứng tuyển; trang `/candidate/applications` cũng chưa có `error.tsx`. | Trả thêm `statusHistories` (lọc ghi chú nội bộ nếu cần) và metadata `resume` trong `findMine`, render timeline trên UI. |
| `BUG-14` | **P2** | Thiếu Validation Client & Magic-byte Sync | `frontend/src/components/candidate/profile-form.tsx:250-337`, `backend/src/modules/resumes/application/upload-resume.use-case.ts:210-222` | `ProfileForm` dùng `FormData` thuần thiếu kiểm tra `startDate <= endDate`, guard `new Date().toISOString()`; `UploadResumeUseCase` tin vào `file.mimetype` từ header ở bước đồng bộ (magic bytes mới kiểm tra sau ở worker). | Chuẩn hóa `ProfileForm` bằng `react-hook-form` + `zod`; kiểm tra magic byte PDF/DOCX ngay tại NestJS upload use case. |
| `BUG-15` | **P3** | Sai lệch Design System (Font & Màu) | `frontend/src/app/layout.tsx`, `frontend/src/app/globals.css:59`, `frontend/src/app/candidate/layout.tsx:39`, `billing/result/page.tsx:86` | `globals.css` đặt `Inter`, nhưng `app/layout.tsx` chỉ load `Geist` và `candidate/layout.tsx` ép dùng `--font-geist-sans`; nhiều trang hardcode `#0F172A`, `#F8FAFC`, `bg-slate-900` thay vì `#2563EB`/`#EFF6FF`/`#3B82F6`/`#1F2937`. | Nạp `Inter` qua `next/font/google` trong `app/layout.tsx`, gỡ override `--font-geist-sans` ở `candidate/layout.tsx` và chuẩn hóa màu theo `AGENTS.md`. |
| `BUG-16` | **P3** | Dead Code & Route Redirect thừa | `frontend/src/app/candidate/{dashboard,jobs}/page.tsx`, `constants/mock-data.ts`, `applications/page.tsx:107`, `backend/src/modules/{users,roles,screenings}/*.module.ts` | Các nút ở `applications/page.tsx` còn link `/candidate/jobs` gây redirect thừa; tồn tại `mock-data.ts` rỗng, `AutoMarkRead.tsx` và 3 module BE rỗng (`Users`, `Roles`, `Screenings`). | Cập nhật link sang `/candidate`, xóa dead code không sử dụng khi bảo trì. |
| `BUG-17` | **P3** | Thiếu trang chuyên biệt & Enum Notification hẹp | `backend/prisma/schema.prisma:312-317`, `frontend/src/components/candidate/NotificationBell.tsx` | Thiếu trang `/candidate/notifications`, `/candidate/settings`, `/candidate/contracts`; `NotificationType` mới có 4 giá trị nên Offer/Contract/Dispute bị gộp vào `SYSTEM_ALERT`. | Bổ sung enum `NotificationType` chi tiết hơn và xây dựng các trang tổng hợp còn thiếu. |

---

## 10. Ma trận đánh giá mức độ hoàn thiện (Completion Matrix)

*(Sử dụng đúng 7 nhãn chuẩn: `COMPLETED`, `PARTIAL`, `UI ONLY`, `BACKEND ONLY`, `MOCK`, `BROKEN`, `MISSING`)*.

| # | Chức năng | Frontend | Backend | Database | API Integration | Đánh giá |
|---|---|---|---|---|---|---|
| 1 | **Authentication** *(Mục 4.2)* | Đủ Login, Register, Verify OTP, Google OAuth, Forgot/Update Pwd | `AuthController` + `AuthService` + Global Guards (`APP_GUARD`) | `User`, `Role`, `UserRole`, `CandidateProfile` | Supabase Auth + `/auth/bootstrap` + `/auth/me` | **`COMPLETED`** |
| 2 | **Dashboard** *(Mục 4.2 & 9)* | Chỉ có `redirect('/candidate')` (`dashboard/page.tsx`) | Không có endpoint KPI/Dashboard Candidate | Dữ liệu phân tán ở `Application`, `Interview`, `Offer` | Không có | **`MISSING`** |
| 3 | **Profile** *(Mục 4.2 & 9)* | Có View/Edit/JobSeeking, nhưng ẩn avatar/lương/preferredModel/uy tín | `PATCH /candidates/me/profile`, `job-seeking` (`user.update` ngoài tx) | `CandidateProfile`, `User` | Có kết nối (`GET /auth/me?full=true` thiếu `primaryResumeId` & reliability) | **`PARTIAL`** |
| 4 | **Education** *(Mục 4.2 & 9)* | Xem & sửa trong Profile (`ProfileForm` gửi `description`; thiếu `gpa`) | `EducationInputDto` thiếu `description`/`gpa`/`honors` → bị strip | `Education` (có đủ cột) | Kết nối qua `PATCH /me/profile` nhưng **mất `description`** | **`PARTIAL`** |
| 5 | **Experience** *(Mục 4.2 & 9)* | Xem timeline & CRUD trong Profile (thiếu validate ngày) | `CandidatesService.updateProfile` + `ExperienceWriter` (thiếu API riêng) | `WorkExperience` | Kết nối qua `PATCH /me/profile` | **`PARTIAL`** |
| 6 | **Skills** *(Mục 4.2 & 9)* | `SkillsEditor` + `SkillBadge` (Primary/Level/Source) | `GET/PUT/DELETE /candidates/me/skills` + `SkillResolver`/`Normalizer` | `CandidateSkill`, `Skill`, `SkillAlias`, `UnrecognizedSkill` | Đồng bộ đầy đủ & liên thông AI Matching | **`COMPLETED`** |
| 7 | **Certificates** *(Mục 4.2)* | `ProfileView` bỏ sót `expiryDate` & `credentialUrl`; `ProfileForm` sửa đủ | `CandidatesService.updateProfile` + `CertificateWriter` | `Certificate` | Kết nối qua `PATCH /me/profile` | **`PARTIAL`** |
| 8 | **Languages** *(Mục 4.2)* | Không có giao diện xem/nhập ngoại ngữ | Chỉ đọc gián tiếp trong `EvaluationPayloadBuilder` & `language_matcher.py`; không có API Candidate | Chỉ có `JobLanguage` & `ResumeParsedData.languageData` JSON; thiếu `CandidateLanguage` | Không có API cho Candidate | **`PARTIAL`** |
| 9 | **CV / Resume** *(Mục 4.2 & 9)* | Có upload & chọn CV ở modal; thiếu list nhiều CV, preview/download/xóa & `setPrimaryResume` | Có upload/status/list/setPrimary; thiếu `GET :id`, download & `DELETE` | `Resume`, `ResumeParsedData` | Hoạt động phần upload/status + RabbitMQ parse | **`PARTIAL`** |
| 10 | **Job Search** *(Mục 4.2 & 9)* | `/candidate` thiếu filter `experienceLevel`, lương, `sort` | `GET /candidate/jobs`, `/recommended` (rule heuristic, chưa vector AI) | `JobPosting`, `JobSkill`, `JobCategory`, `Company` | Kết nối 5 filter chính & phân trang | **`PARTIAL`** |
| 11 | **Job Detail** *(Mục 4.2)* | `/candidate/jobs/[id]` + `ApplyButton` + `CandidatePremiumActions` | `GET /candidate/jobs/:id` (+ `hasApplied`) | `JobPosting`, `JobSkill`, `JobCertificate`, `Application` | Đầy đủ | **`COMPLETED`** |
| 12 | **Application** *(Mục 4.2 & 9)* | `ApplyJobModal` lỗi khi upload CV mới nộp ngay; thiếu nút Rút đơn | `POST /applications` (chưa scope snapshot theo CV cũ) & `POST /:id/withdraw` | `Application`, `ApplicationStatusHistory`, `CandidateProof` | Nộp đơn bằng CV sẵn có OK; upload+apply **lỗi**; withdraw chưa nối UI | **`PARTIAL`** |
| 13 | **Application Tracking** *(Mục 4.2)* | `/candidate/applications` thiếu timeline `statusHistories`, thiếu CV đã nộp; `AutoMarkRead` bỏ trống | `GET /applications/me` (bug `hasUnreadUpdate` không lọc `recipientUserId`) | `Application`, `ApplicationStatusHistory`, `Notification` | Có lọc stage & phân trang nhưng thiếu timeline & sai unread | **`PARTIAL`** |
| 14 | **Interview** *(Mục 4.2 & 9)* | Nhúng trong Applications (Human & AI Interview, Calendar, Reschedule); thiếu trang `/candidate/interviews` | `InterviewsController` + `interview-service` (`findMine` lộ `interviewerNotes`; demo routes chưa auth chặt) | `Interview`, `InterviewProcess`, `InterviewRound`, `AiInterviewSession` | Phản hồi lịch, `.ics`, AI Interview + webhook hoạt động | **`PARTIAL`** |
| 15 | **Offer** *(Mục 4.2 mở rộng)* | `CandidateOfferCard` (xem, đồng ý, từ chối kèm lý do) | `OffersController` (`GET /application/:id`, `accept`, `decline`) | `Offer`, `OfferAcceptedOutbox` | Đầy đủ | **`COMPLETED`** |
| 16 | **Contract** *(Mục 4.2 & 9)* | Modal Review/Sign/SmartCA + `/verify-contract`; thiếu trang `/candidate/contracts` riêng | `ContractsController` + `SmartCaController` (rủi ro PDF fallback qua public dispute endpoint) | `Contract`, `ContractRevision`, `ContractHistory`, `ContractSigningOtp`, `SmartCa*` | Review, revision, approve, OTP e-sign, SmartCA, warranty feedback hoạt động | **`PARTIAL`** |
| 17 | **Notification** *(Mục 4.2 & 9)* | `NotificationBell` popover + Realtime; thiếu trang `/candidate/notifications` | `NotificationsController` (enum `NotificationType` mới có 4 loại) | `Notification` | List popover, unread count, mark read, Supabase Realtime hoạt động | **`PARTIAL`** |
| 18 | **Settings** *(Mục 4.2)* | Không có trang `/candidate/settings`, đổi MK nội bộ, upload avatar hay xóa TK | Không có API cho Candidate settings/avatar/xóa TK | Chỉ có cột `User.avatarUrl` chưa dùng | Không có | **`MISSING`** |
| 19 | **Talent Invitations** *(Mở rộng)* | `/candidate/invitations` + `TalentInvitationInbox` | `TalentInvitationsController` | `TalentInvitation`, `Application` | Xem lời mời, chọn CV chấp nhận hoặc từ chối | **`COMPLETED`** |
| 20 | **Identity Verification (KYC)** *(Mở rộng)* | `/candidate/verification` (thiếu SSR `requireProfile('CANDIDATE')`) | `ContractVerificationController` (`/mine/*`) | `ContractVerification` | Upload & kiểm tra trạng thái duyệt KYC | **`PARTIAL`** |
| 21 | **Billing & AI Pro Insights** *(Mở rộng)* | `/candidate/billing*`, `CandidatePremiumActions` (`/checkout` chạy sandbox mock-pay) | `BillingController` (PayOS + mock-pay non-prod) + `CandidateInsightsController` | `ServicePackage`, `PackageOrder`, `PackageEntitlement`, `CandidateJdFitAnalysis` | Xem gói, mua gói, JD Fit Analysis & tạo Mock Interview hoạt động | **`PARTIAL`** |
| 22 | **Disputes** *(Mở rộng)* | `ReportDisputeModal` & `DisputeDetailModal` trong Offer Card | `DisputesController` (**lỗ hổng P0** upload không check loại file & `@Public()` stream file) | `Dispute` | Tạo, trả lời, xác nhận tranh chấp hoạt động nhưng mất an toàn file | **`PARTIAL`** |

---

## 11. Đề xuất kế hoạch hoàn thiện (Ưu tiên thực tế)

**Thứ tự ưu tiên bắt buộc:** `(1) Nghiệp vụ cốt lõi` → `(2) Tính đúng đắn dữ liệu` → `(3) Bảo mật` → `(4) Khả năng tích hợp AI Matching` → `(5) Trải nghiệm người dùng (UI/UX)`.

### Nhóm A: Chức năng đã hoàn thiện (Không cần triển khai lại)
1. **Authentication** (`login`, `register/candidate`, `verify-email`, `forgot-password`, `update-password`, Google OAuth, `auth/bootstrap`) — chỉ bổ sung API đổi mật khẩu nội bộ trong mục Settings sau này.
2. **Skills** (`GET/PUT/DELETE /candidates/me/skills`, `SkillsEditor`, `SkillResolver`/`SkillNormalizer`).
3. **Job Detail** (`/candidate/jobs/[id]`).
4. **Offer** (`CandidateOfferCard` + `OffersController` + `OfferAcceptedOutbox`).
5. **Talent Invitations** (`/candidate/invitations` + `TalentInvitationInbox` + `TalentInvitationsController`).

### Nhóm B: Chức năng cần sửa lỗi (Sắp xếp theo thứ tự ưu tiên trên)
1. **[Ưu tiên 1 – Nghiệp vụ cốt lõi | P0]** Sửa `ApplyJobModal.tsx` (`BUG-02`): bổ sung polling `getResumeStatus` khi ứng viên upload CV mới ngay tại modal và khóa nút nộp đơn tới khi CV đạt `PARSED` (hoặc chặn lỗi sớm thân thiện).
2. **[Ưu tiên 2 – Tính đúng đắn dữ liệu | P1]** Sửa mất dữ liệu Học vấn (`BUG-04`): bổ sung `description`, `gpa`, `gpaScale`, `academicHonors` vào `EducationInputDto`, `CandidatesService.updateProfile` và `ProfileForm`/`ProfileView`.
3. **[Ưu tiên 2 – Tính đúng đắn dữ liệu | P1]** Đưa `user.update` vào trong `$transaction` tại `CandidatesService.updateProfile` (`BUG-06`); sửa filter `notifications` trong `ApplicationsService.findMine` thêm `recipientUserId: userId` (`BUG-05`).
4. **[Ưu tiên 2 – Dữ liệu & AI Matching | P1]** Scope `profileSnapshot` trong `ApplicationsService.applyForJob` theo đúng `resume.id` được chọn (`BUG-08`) để không trộn dữ liệu `EXTRACTED` giữa CV cũ và CV chính.
5. **[Ưu tiên 3 – Bảo mật | P0 & P1]**
   - Vá lỗ hổng upload & công khai tệp ở `DisputesController`/`DisputesService` và fallback URL trong `ContractsService` (`BUG-01`): kiểm tra magic bytes + whitelist MIME/ext, bỏ `@Public()` trên `evidence-file/:fileName`, đổi sang private bucket + signed URL sau khi check ownership.
   - Bỏ `interviewerNotes` khỏi `ApplicationsService.findMine` (`BUG-03`); thêm `requireProfile('CANDIDATE')` cho `/candidate/applications` & `/candidate/verification`; khóa demo routes `/v1/interviews*` ở `interview-service` (`BUG-07`).

### Nhóm C: Chức năng cần hoàn thiện (Phần đã có vs Phần còn thiếu)
1. **CV / Resume (`PARTIAL` → `COMPLETED`):** Đã có upload, polling parse, list API, đặt CV chính API → **Cần làm:** bổ sung API `GET /resumes/:id`, `GET /resumes/:id/download`, `DELETE /resumes/:id`; trả `primaryResumeId` trong `GET /auth/me`; xây dựng giao diện Quản lý danh sách CV trên `/candidate/profile` gắn nút Đặt làm CV chính (`setPrimaryResume`), Xem trước/Tải về, Xóa; kiểm tra magic-byte ngay ở `UploadResumeUseCase`.
2. **Application & Application Tracking (`PARTIAL` → `COMPLETED`):** Đã có danh sách, lọc stage, phân trang, API rút đơn → **Cần làm:** gắn nút Rút đơn (`withdrawApplication`) kèm modal xác nhận; trả `statusHistories` và thông tin `resume` đã dùng trong `findMine` để hiển thị dòng thời gian; tích hợp hoặc dọn bỏ `AutoMarkRead.tsx`.
3. **Profile, Experience, Certificates (`PARTIAL` → `COMPLETED`):** Đã có khung View/Edit cơ bản → **Cần làm:** hiển thị `avatarUrl`, mức lương kỳ vọng, hình thức làm việc, `cert.expiryDate`/`credentialUrl`, thông tin `reliabilityScore`/`strikeCount`; chuẩn hóa `ProfileForm` dùng `react-hook-form` + `zod` (kiểm tra `startDate <= endDate`, SĐT, URL).
4. **Languages (`PARTIAL` → `COMPLETED`):** Đã có `ResumeParsedData.languageData` & `language_matcher.py` → **Cần làm:** thêm model Prisma `CandidateLanguage` (cần bước schema & migration khi triển khai), sync lúc hydrate CV, tạo API CRUD ngoại ngữ và UI nhập liệu trên Profile.
5. **Job Search & AI Recommendation (`PARTIAL` → `COMPLETED`):** Đã có 5 bộ lọc cơ bản + rule recommendation → **Cần làm:** gắn UI cho `experienceLevel`, `minSalary`, `maxSalary`, `sort`; nâng cấp `/candidate/jobs/recommended` sang vector/embedding similarity hoặc phối hợp pre-computed scores.
6. **Interview & Contract & Notification & Verification (`PARTIAL` → `COMPLETED`):** Đã có tương tác đầy đủ qua `/candidate/applications` & `NotificationBell` → **Cần làm:** mở trang chuyên biệt `/candidate/interviews` (dùng `GET /interviews/my`), `/candidate/contracts` (tập trung hợp đồng nhiều ứng tuyển), `/candidate/notifications` (phân trang, mở rộng `NotificationType`).
7. **UI/UX Consistency (`P3`):** Nạp font `Inter` chuẩn theo `.agents/AGENTS.md` trong `app/layout.tsx`, bỏ ép `--font-geist-sans` ở `candidate/layout.tsx`, thay toàn bộ đường dẫn `/candidate/jobs` thừa về `/candidate`, đồng nhất token màu.

### Nhóm D: Chức năng chưa tồn tại (`MISSING` — Cần thiết kế mới)
1. **Candidate Dashboard (`/candidate/dashboard`):**
   - *Phạm vi:* Tạo `GET /candidates/me/dashboard` tổng hợp KPI (tổng đơn theo giai đoạn, lịch phỏng vấn sắp tới, offer/hợp đồng chờ phản hồi, % hoàn thiện hồ sơ, lời mời chờ xử lý) và giao diện dashboard thực thụ tại `/candidate/dashboard` + điều hướng trên `CandidateNav`.
   - *Dependency:* `CandidatesModule`, `ApplicationsModule`, `InterviewsModule`, `OffersModule`, `ContractsModule`, `TalentInvitationsModule`.
2. **Candidate Settings (`/candidate/settings`):**
   - *Phạm vi:* Giao diện & API đổi mật khẩu khi đang đăng nhập (Supabase `updateUser`), upload/cập nhật `User.avatarUrl` (Supabase Storage bucket công khai/signed + validate ảnh), cấu hình nhận thông báo, và yêu cầu vô hiệu hóa/xóa tài khoản tự phục vụ.
   - *Dependency:* `AuthModule`, `SupabaseStorageService`, bảng tùy chọn người dùng (nếu lưu cấu hình thông báo).

---

## 12. Danh sách file bằng chứng & Tổng kết số liệu Audit

### 12.1. Danh sách file bằng chứng chính đã kiểm tra trực tiếp
- **Frontend Routes & Layout:** `frontend/src/app/layout.tsx`, `frontend/src/app/globals.css`, `frontend/src/app/candidate/layout.tsx`, `frontend/src/app/candidate/page.tsx`, `frontend/src/app/candidate/dashboard/page.tsx`, `frontend/src/app/candidate/jobs/page.tsx`, `frontend/src/app/candidate/jobs/[id]/page.tsx`, `frontend/src/app/candidate/profile/page.tsx`, `frontend/src/app/candidate/applications/page.tsx`, `frontend/src/app/candidate/applications/application-stage-filter.tsx`, `frontend/src/app/candidate/invitations/page.tsx`, `frontend/src/app/candidate/verification/page.tsx`, `frontend/src/app/candidate/billing/{page,checkout/page,result/page}.tsx`, `frontend/src/app/verify-contract/page.tsx`, `frontend/src/app/register/{page,candidate/page}.tsx`, `frontend/src/app/verify-email/page.tsx`, `frontend/src/app/auth/{callback,confirm}/route.ts`.
- **Frontend Components & Auth & API Clients:** `frontend/src/components/candidate/{candidate-header,candidate-nav,profile-page-client,profile-view,profile-form,resume-upload,ApplyJobModal,job-card,BackToListButton,company-logo,AutoMarkRead}.tsx`, `frontend/src/components/auth/{login-form,register-form,forgot-password-form,update-password-form,complete-registration,google-auth-button,verify-email-form,account-type-selector}.tsx`, `frontend/src/components/common/{contracts/ContractDocumentView,disputes/ReportDisputeModal,disputes/DisputeDetailModal}.tsx`, `frontend/src/lib/{candidate-api,auth-api,billing-api,contract-api,interview-api,offer-api,notification-api,dispute-api,talent-invitation-api,candidate-interview-state,application-stage}.ts`, `frontend/src/schemas/auth.schema.ts`, `frontend/src/types/{auth,job}.ts`, `frontend/src/constants/mock-data.ts`.
- **Backend NestJS & Prisma:** `backend/prisma/schema.prisma`, `backend/package.json`, `backend/src/main.ts`, `backend/src/app.module.ts`, `backend/src/modules/auth/{auth.module,auth.controller,auth.service}.ts`, `backend/src/modules/candidates/{candidates.controller,candidates.service,dto/update-candidate-profile.dto}.ts`, `backend/src/modules/resumes/{resumes.controller,resume.types,application/upload-resume.use-case}.ts`, `backend/src/modules/jobs/{candidate-jobs.controller,job-categories.controller,jobs.service}.ts`, `backend/src/modules/applications/{applications.controller,applications.service,application-stage-machine,dto/ai-result.dto}.ts`, `backend/src/modules/evaluation/evaluation-payload.builder.ts`, `backend/src/modules/interviews/{interviews.controller,interviews.service,dto/candidate-response-interview.dto}.ts`, `backend/src/modules/offers/{offers.controller,offers.service}.ts`, `backend/src/modules/contracts/{contracts.controller,contracts.service,smartca/smartca.controller,smartca/smartca.service}.ts`, `backend/src/modules/contract-verification/{contract-verification.controller,contract-verification.service}.ts`, `backend/src/modules/notifications/{notifications.controller,notifications.service}.ts`, `backend/src/modules/disputes/{disputes.controller,disputes.service,dto/create-dispute.dto}.ts`, `backend/src/modules/talent-invitations/{talent-invitations.controller,talent-invitations.service}.ts`, `backend/src/modules/candidate-insights/{candidate-insights.controller,candidate-insights.service,jd-fit-ai.mapper}.ts`, `backend/src/modules/billing/{billing.controller,entitlements.service,talent-pool-visibility}.ts`, `backend/src/modules/{users/users,roles/roles,screenings/screenings}.module.ts`.
- **AI Service & Interview Service & Tests:** `ai-service/app/domain/resume/{pipeline,steps/file_validator}.py`, `ai-service/app/services/matching/{generic_matcher,score_engine,semantic,matching_engine}.py`, `interview-service/{app,online_interviews,test_app,test_online_interviews}.py`, `frontend/tests/{candidate-interview-state,job-seeking-card}.test.mjs`.

---

### 12.2. Tổng kết số liệu cuối báo cáo *(khớp 1-1 với Mục 9 và Mục 10)*

- **Tổng số chức năng được đánh giá trong ma trận:** **22**
  - **Tổng số chức năng `COMPLETED`:** **5** *(Authentication, Skills, Job Detail, Offer, Talent Invitations)*
  - **Tổng số chức năng `PARTIAL`:** **15** *(Profile, Education, Experience, Certificates, Languages, CV / Resume, Job Search, Application, Application Tracking, Interview, Contract, Notification, Identity Verification (KYC), Billing & AI Pro Insights, Disputes)*
  - **Tổng số chức năng `UI ONLY`:** **0**
  - **Tổng số chức năng `BACKEND ONLY`:** **0** *(ghi nhận 3 API con có backend/client nhưng chưa gắn UI: `withdrawApplication`, `PATCH /candidates/me/primary-resume/:resumeId`, `GET /interviews/my`)*
  - **Tổng số chức năng `MOCK`:** **0** *(ghi nhận trang `/candidate/billing/checkout` & `POST /billing/orders/:orderId/mock-pay` dùng luồng mock sandbox cho dev/test bên cạnh PayOS)*
  - **Tổng số chức năng `BROKEN`:** **0** *(ghi nhận luồng con upload CV mới rồi nộp đơn ngay trong `ApplyJobModal` đang `BROKEN` do thiếu polling `PARSED`)*
  - **Tổng số chức năng `MISSING`:** **2** *(Dashboard, Settings)*
- **Tổng số lỗi & lỗ hổng bảo mật được phân loại (`17` vấn đề):**
  - **Tổng số lỗi `P0` (Nghiêm trọng):** **2** *(`BUG-01`, `BUG-02`)*
  - **Tổng số lỗi `P1` (Cao):** **6** *(`BUG-03`, `BUG-04`, `BUG-05`, `BUG-06`, `BUG-07`, `BUG-08`)*
  - **Tổng số lỗi `P2` (Trung bình):** **6** *(`BUG-09`, `BUG-10`, `BUG-11`, `BUG-12`, `BUG-13`, `BUG-14`)*
  - **Tổng số lỗi `P3` (Thấp):** **3** *(`BUG-15`, `BUG-16`, `BUG-17`)*
