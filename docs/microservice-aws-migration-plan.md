# Kế hoạch tách Microservice và chuyển deploy sang AWS

> Ràng buộc chính: **credit AWS** (ban đầu tính theo 100 USD; tài khoản thực tế có **160 USD**). Mọi lựa chọn bên dưới ưu tiên chi phí cố định thấp.
> Ngày lập: 24/11/2026. **Cập nhật 27/11/2026:** tài khoản gói Free bị gán vùng **Sydney** và chỉ tạo được máy nhỏ, nên chốt **1 EC2 `t4g.small` ở Sydney** (xem mục 2.1 và 5).

## 1. Hiện trạng

| Thành phần | Công nghệ | Nơi chạy hiện tại | Dữ liệu |
|---|---|---|---|
| backend | NestJS, 26 module, ~20k dòng service | Render | 1 Postgres Supabase, 59 model Prisma |
| ai-service | Python, RabbitMQ consumer | Render | Không có DB, chỉ đọc Supabase Storage |
| interview-service | Python (FastAPI) | Render | Bảng `online_interviews` trên Supabase (fallback SQLite) |
| frontend | Next.js | Vercel | Supabase Auth |
| Hạ tầng phụ | Redis, RabbitMQ | docker-compose local | |

Vấn đề: backend là **modular monolith**. 14 cặp domain bị nối bằng foreign key chéo (Application ↔ Candidate/Job, Contract/Offer/Dispute → Application, Interview → Application, Billing ↔ Candidate, mọi domain → User).

Điểm có thể tận dụng:
- RabbitMQ đã có (exchange `ai_recruitment_events`, có DLX).
- Đã có bảng outbox/inbox: `ContractSignedOutbox`, `OfferAcceptedOutbox`, `RecruitmentContractInbox`, `ContractAcceptedOffer`.
- Xác thực JWT dùng `supabase.auth.getClaims()`. Hàm này kiểm tra chữ ký bằng JWKS nên mọi service có thể tự xác thực, không cần gọi về một auth service trung tâm.

## 2. Kiến trúc đích trên AWS (tối ưu chi phí)

### 2.1 Các dịch vụ AWS sử dụng

| Dịch vụ | Vai trò | Chi phí ước tính/tháng |
|---|---|---|
| **1 EC2 `t4g.small`** (ARM, 2 vCPU, 2 GB RAM + 2 GB swap), Sydney `ap-southeast-2` | Chạy toàn bộ container bằng Docker Compose | ~15–37 USD (giá t4g.small ở các nguồn tổng hợp khác nhau: 0,021 hoặc 0,050 USD/giờ) |
| EBS gp3 30 GB | Ổ đĩa (code, Postgres data, RabbitMQ) | ~2.5–3 USD |
| Public IPv4 / Elastic IP | Địa chỉ cố định | ~3.6 USD |
| S3 | File CV, hợp đồng PDF, backup DB hằng ngày | < 1 USD |
| AWS Budgets | Cảnh báo chi phí | Miễn phí |
| **Tổng** | | **~25–48 USD cho 34 ngày** |

Hệ thống chỉ cần chạy **đến 31/12/2026** (bảo vệ xong đồ án). Từ 27/11 đến hết tháng 12 là khoảng 34 ngày, bật 24/7 tốn khoảng **25–48 USD** trên 160 USD credit, còn dư nhiều để thêm máy thứ hai nếu cần. Phần dư dùng cho phát sinh (data transfer, chạy thử, dựng lại máy). Sau khi bảo vệ: chụp backup DB lên S3 rồi **terminate EC2, xoá EBS, release Elastic IP** để không bị trừ tiếp.

> Các con số là ước tính on-demand. Kiểm tra lại giá theo region trước khi tạo tài nguyên.
> Region: **Sydney `ap-southeast-2`** (tài khoản chỉ dùng được vùng này; dùng vùng khác phải nâng cấp gói). Độ trễ đo từ máy phát triển: Singapore ~35 ms, Sydney ~236 ms, Oregon ~220 ms (nơi Render đang chạy). Supabase ở Singapore nên EC2 gọi Auth/Storage chậm thêm khoảng 90–100 ms mỗi lệnh, chấp nhận được cho buổi bảo vệ.

### 2.2 Những thứ KHÔNG dùng (vì đốt credit)

| Dịch vụ | Lý do tránh | Chi phí nếu dùng |
|---|---|---|
| NAT Gateway | Tính tiền theo giờ dù không có traffic | ~32 USD/tháng + phí data |
| Application Load Balancer | Phí cố định theo giờ | ~16–20 USD/tháng |
| EKS | Phí control plane | ~73 USD/tháng |
| RDS (mỗi service 1 instance) | Nhân chi phí theo số service | ~13–15 USD/instance/tháng |
| Amazon MQ, ElastiCache | Đã có RabbitMQ/Redis chạy container | ~15–30 USD/tháng mỗi cái |

Thay thế: **Caddy** làm API gateway + HTTPS tự động (Let's Encrypt), Postgres/RabbitMQ/Redis chạy container trên cùng EC2.

### 2.3 Giữ lại bên ngoài AWS (miễn phí)

- **Supabase Auth**: giữ nguyên để không phải viết lại login, register, Google OAuth, reset password. Mỗi service tự verify JWT qua JWKS.
- **Frontend Next.js**: giữ trên Vercel (free tier). Có thể chuyển sang Amplify sau nếu bắt buộc "toàn bộ trên AWS".
- **Container registry**: GitHub Container Registry (GHCR) miễn phí, thay vì ECR.

### 2.4 Sơ đồ

```
                 Internet
                    │ HTTPS
          ┌─────────▼──────────┐
Vercel ──►│  Caddy (gateway)   │  EC2 t4g.small
(Next.js) │  /api/identity/*   │
          │  /api/jobs/*       │
          │  /api/candidates/* │
          │  /api/applications/*│
          │  /api/interviews/* │
          │  /api/contracts/*  │
          │  /api/billing/*    │
          └─────────┬──────────┘
     ┌──────────────┼───────────────────────────────┐
     ▼              ▼                               ▼
 [8 NestJS service] [ai-service] [interview-runtime(py)]
     │   ▲              ▲
     │   └── RabbitMQ (events) ──┘
     ▼
 Postgres container: 1 instance, mỗi service 1 database + 1 user riêng
 Redis container: cache + role cache
     │
     └── backup pg_dump hằng ngày ──► S3
```

## 3. Phân rã service (Database per Service)

Nguyên tắc: **mỗi service chỉ đọc/ghi database của mình**. Liên kết sang domain khác chỉ lưu **ID** (soft reference, không FK). Dữ liệu cần từ domain khác lấy qua **event** (đồng bộ bản sao đọc) hoặc **API nội bộ**.

| # | Service | Model sở hữu | Module NestJS hiện tại |
|---|---|---|---|
| 1 | **identity-service** | User, Role, UserRole, RecruiterProfile, Company, Department, AuditLog, SystemPolicy | auth, users, roles, recruiters, companies, departments, policies, admin (phần user) |
| 2 | **job-service** | JobPosting, JobCategory, JobSkill, JobCertificate, JobLanguage, Skill, SkillCategory, SkillAlias, UnrecognizedSkill | jobs, skills |
| 3 | **candidate-service** | CandidateProfile, Resume, ResumeParsedData, CandidateSkill, WorkExperience, Education, Project, Certificate, CandidateProof, CandidateJdFitAnalysis | candidates, resumes, candidate-insights |
| 4 | **application-service** | Application, AiMatchingResult, ApplicationStatusHistory, TalentInvitation | applications, screenings, evaluation, talent-invitations |
| 5 | **interview-service** | Interview, InterviewProcess, InterviewRound, AiInterviewSession, AiInterviewCallbackEvent | interviews (+ gộp bảng `online_interviews` của Python service) |
| 6 | **contract-service** | Offer, Contract, ContractHistory, ContractRevision, ContractSigningOtp, ContractVerification, SmartCa*, Dispute, các bảng outbox/inbox | offers, contracts, contract-verification, disputes |
| 7 | **billing-service** | ServicePackage, PackageOrder, PaymentTransaction, PackageEntitlement, PackageUsageLog, CvUnlock, WarrantyClaim | billing |
| 8 | **notification-service** | Notification | notifications (+ email) |
| — | **ai-service** (giữ nguyên) | Không DB | — |
| — | **admin** | Không DB riêng; trang admin gọi API các service (BFF/aggregation) | admin |

### 3.1 Xử lý các FK chéo hiện có

| FK hiện tại | Cách thay thế |
|---|---|
| Mọi bảng → `User` | Giữ cột `userId` (UUID từ Supabase), bỏ FK. Tên/email hiển thị lấy từ event `user.updated` lưu bản sao rút gọn, hoặc gọi identity-service. |
| `RolesGuard` đọc `UserRole` từ DB | identity-service publish `user.roles.changed` → cache vào Redis dùng chung; guard ở mọi service đọc Redis (fallback gọi identity-service). Force-logout cũng xoá cache này. |
| `Application` → `JobPosting`, `CandidateProfile`, `Resume` | Lưu ID + **snapshot** lúc nộp đơn (đã có `profileSnapshot`). Bổ sung snapshot tiêu đề job/công ty. Nghe `job.closed`, `job.updated`. |
| `Offer/Contract/Dispute` → `Application` | Lưu `applicationId`. Thông tin cần thiết (tên ứng viên, vị trí) chép vào lúc tạo offer qua event `application.hired`. Bỏ `RESTRICT` FK vừa thêm ở migration 23/11; thay bằng kiểm tra nghiệp vụ. |
| `Interview*` → `Application` | Lưu `applicationId`. Kết quả phỏng vấn publish `interview.completed` để application-service cập nhật stage. |
| `CandidateProfile` → `PackageEntitlement` (vòng phụ thuộc) | Bỏ cột ở phía candidate. Quyền lợi gói tra cứu qua billing-service (`GET /entitlements?userId=`) có cache Redis. |
| `CvUnlock` → `CandidateProfile`, `WarrantyClaim` → `Contract` | Lưu ID, billing nghe `contract.signed`, `contract.terminated`. |
| `Notification` → `Application` | Lưu ID; notification-service chỉ tiêu thụ event, không đọc DB khác. |
| `CandidateJdFitAnalysis` → `JobPosting` | Lưu `jobId` + snapshot yêu cầu job lúc phân tích. |

### 3.2 Giao tiếp giữa service

- **Bất đồng bộ (mặc định)**: RabbitMQ topic exchange `ai_recruitment_events` đã có. Dùng **transactional outbox** cho mọi event quan trọng (đã có mẫu ở contract).
- **Đồng bộ (khi cần đọc ngay)**: HTTP nội bộ trong Docker network, không đi qua Internet. Header `x-internal-token` để xác thực service-to-service.
- **Không** để service này truy vấn DB của service khác.

## 4. Lộ trình (Strangler pattern)

**Hạn chót: 31/12/2026.** Còn khoảng 5 tuần, trong đó tuần cuối dành cho báo cáo và demo, nên chỉ có ~4 tuần làm kỹ thuật. Tách đủ 8 service là rủi ro cao. Phạm vi cam kết:

| Tuần | Việc | Kết quả |
|---|---|---|
| 1 (25/11–1/12) | Giai đoạn 1 + tách **notification** | Khung shared lib, service đầu tiên chạy bằng docker-compose local |
| 2 (2/12–8/12) | Tách **billing** + **contract** | 3 service có DB riêng, giao tiếp bằng event |
| 3 (9/12–15/12) | Tách **interview**, sau đó Giai đoạn 0 (lên AWS) | Toàn bộ hệ thống đã tách chạy trên EC2 |
| 4 (16/12–22/12) | Test end-to-end trên AWS, sửa lỗi | Đóng băng code từ 22/12 |
| 5 (23/12–31/12) | Báo cáo, sơ đồ kiến trúc, demo | Bảo vệ; sau đó dọn tài nguyên AWS |

Quyết định của nhóm: **tách trước, deploy sau**. Trong tuần 1–3 mọi thứ chạy local bằng docker-compose. Rủi ro: lỗi hạ tầng AWS (build ARM, HTTPS, migrate DB, RAM) chỉ lộ ra từ tuần 3. Giảm thiểu: Dockerfile và compose viết ngay từ tuần 1 theo đúng cấu hình production, để tuần 3 chỉ còn tạo EC2 và chạy.

Phần còn lại (identity, job, candidate, application) ở lại một **core-service** có DB riêng. Trong báo cáo trình bày Giai đoạn 3 là hướng phát triển. Nếu còn thời gian ở tuần 4 thì tách thêm identity.

### Giai đoạn 0 — Lên AWS (tuần 3, sau khi tách xong)
Mục tiêu: hệ thống đã tách chạy trên AWS.

1. Tạo AWS Budget: cảnh báo ở 20 / 50 / 80 USD.
2. Viết `Dockerfile` cho backend và interview-service (ai-service đã có).
3. Viết `deploy/docker-compose.prod.yml`: Caddy, backend, ai-service, interview-service, Postgres, RabbitMQ, Redis.
4. Tạo EC2 t4g.small ở Sydney (Ubuntu 24.04 ARM), Security Group chỉ mở 22 (IP của nhóm), 80, 443.
5. Migrate DB: `pg_dump` từ Supabase → restore vào Postgres container. Giữ Supabase Auth.
6. Script backup `pg_dump` hằng ngày → S3 (IAM role cho EC2, không dùng access key).
7. Cập nhật: SSH vào EC2 chạy `deploy/scripts/deploy.sh` (git pull, build từng image, `up -d`). Hướng dẫn đầy đủ: `deploy/README.md`.
8. Trỏ frontend Vercel sang domain API mới.

### Giai đoạn 1 — Cấu trúc repo (tuần 1) — ĐÃ CHỐT
Không chuyển backend sang Nest monorepo (đổi đường dẫn ~20k dòng, rủi ro cao so với thời gian còn lại). Thay vào đó:
1. `backend/` giữ nguyên, đóng vai trò **core-service**.
2. Mỗi service mới là một NestJS app độc lập trong `services/<tên>-service/`: `package.json`, `prisma/schema.prisma`, `DATABASE_URL`, `Dockerfile` riêng.
3. Event contract đặt ở cả hai phía, có version trong routing key (`.v1`), đánh dấu `KEEP IN SYNC`. Khi có từ service thứ 3 trở lên thì gom phần chung (auth guard, RabbitMQ consumer, contract) vào `packages/common`.
4. Bảng `outbox_events` dùng chung trong core (`backend/src/infrastructure/outbox`) cho mọi event gửi sang service khác.
5. Gateway Caddy (`infrastructure/gateway/Caddyfile`) định tuyến theo path; `/api/internal/*` bị chặn từ Internet.

**Tiến độ:**
- notification-service đã tách (xem `services/notification-service/README.md`).
- billing-service đã tách (xem `services/billing-service/README.md`): 5 bảng billing sang `billing_db`, core giữ facade `EntitlementsService` + talent pool, bỏ 3 FK từ core sang `package_entitlements`.
- **Quyết định (24/11/2026): dừng tách ở notification + billing.** contract-service và interview-service chuyển sang hướng phát triển. Lý do với contract:
  - ~4000 dòng, gần như mọi hàm đi qua `contract → application → job/candidate/recruiter` để phân quyền.
  - Có 3 chỗ khoá dòng xuyên bảng trong cùng transaction (ký, rút hồ sơ, lưu trữ), sang microservice phải viết lại thành saga.
  - Warranty và dispute ghi/đọc hợp đồng trực tiếp.
  - Rủi ro làm hỏng luồng ký điện tử sát hạn bảo vệ.
  - Ranh giới event `offer.accepted` / `contract.signed` (outbox + inbox) đã có sẵn, là điểm tách tự nhiên nếu làm tiếp.
- Thời gian còn lại: deploy AWS (`deploy/README.md`, đã chạy thử với dữ liệu thật) và báo cáo.

### Giai đoạn 2 — Tách các service ít phụ thuộc trước (tuần 1–3)
Thứ tự dự kiến: **notification → billing → contract → interview**. Đã làm notification và billing; contract và interview để lại (xem quyết định ở trên).
Với mỗi service:
1. Tạo database + user Postgres riêng, copy bảng của service sang.
2. Thay FK chéo bằng ID + snapshot / event (theo bảng 3.1).
3. Bật route trên Caddy trỏ sang service mới, monolith ngừng xử lý route đó.
4. Xoá model khỏi schema monolith sau khi chạy ổn định.

### Giai đoạn 3 — Tách lõi (ngoài phạm vi đồ án, hướng phát triển)
Thứ tự: **identity → job → candidate → application**. Phần còn lại trong monolith biến mất.

### Giai đoạn 4 — Hoàn thiện
- Health check, restart policy, giới hạn RAM cho từng container (`mem_limit`).
- Log tập trung đơn giản (CloudWatch Agent, hoặc `docker logs` + log rotation để tiết kiệm).
- Tài liệu kiến trúc + sơ đồ cho báo cáo đồ án.

## 5. Ngân sách RAM trên t4g.small (2 GB)

Số đo thật bằng `docker stats --no-stream` trên stack chạy local ngày 24/11 (chưa có tải, đã import dữ liệu):

| Container | RAM đo được (MiB) | mem_limit |
|---|---|---|
| core-service | 98 | 512m |
| billing-service | 103 | 224m |
| notification-service | 68 | 192m |
| ai-service (Python, embedding trên Modal) | 285 | 640m |
| interview-service (Python) | 69 | 192m |
| Postgres | 65 | 256m |
| RabbitMQ (bản có giao diện quản trị) | 153 | 192m (bản không có giao diện: đo lại 119 MiB, ít hơn ~35 MiB) |
| Redis | 4 | 48m |
| Caddy | 11 | 64m |
| **Tổng container** | **~860–900** (đo lại sau khi chỉnh cấu hình: 902) | 2320m (giới hạn từng container, không phải mức dùng thật) |

Cộng hệ điều hành và Docker (~450 MB) thì khoảng 1,3 GB trên ~1,9 GB RAM dùng được. Một lần xử lý CV (OCR) thêm khoảng 300 MB, còn swap 2 GB làm lưới an toàn. Mục tiêu chỉ là chạy ổn cho buổi bảo vệ, không cần chịu nhiều người dùng hay chấm hàng loạt CV.

Lưu ý: image build ngay trên EC2 (không cần registry, 0$), lần lượt từng service (`deploy/scripts/deploy.sh`) và có swap 2 GB. ai-service dùng `requirements-deploy.txt` (bỏ torch, embedding trên Modal) nên nhẹ. Nếu thiếu RAM: thêm máy `t4g.small` thứ hai cùng AZ và chuyển ai-service sang đó (xem `deploy/README.md`, mục 8).

## 6. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Hết credit giữa chừng | Chỉ chạy đến 31/12 (~25–48 USD trên 160 USD credit); Budget alarm 30/60/100 USD; terminate tài nguyên sau bảo vệ |
| Một EC2 là điểm lỗi duy nhất | Chấp nhận cho đồ án; backup DB hằng ngày lên S3; có script dựng lại máy |
| Mất nhất quán dữ liệu khi bỏ FK | Outbox + consumer idempotent (đã có inbox pattern); kiểm tra nghiệp vụ thay cho `RESTRICT` |
| Migration dữ liệu lỗi | Chạy thử trên bản dump trước; giữ Supabase DB nguyên trạng đến khi xác nhận xong |
| Trang admin cần dữ liệu từ nhiều service | Admin BFF gọi song song các API; số liệu dashboard tính bằng event/read-model |

## 7. Quyết định cần chốt

- ~~Region: Singapore hay us-east-1.~~ Đã chốt: Sydney (tài khoản gói Free chỉ dùng được vùng này).
- Domain cho API (cần một tên miền hoặc dùng tạm `sslip.io`).
- Frontend giữ Vercel hay chuyển Amplify.
- Ai phụ trách từng service trong nhóm.
