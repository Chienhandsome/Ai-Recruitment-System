# Ứng tuyển và đánh giá AI

| Mã | Mục tiêu | Nguồn |
|---|---|---|
| APP-UC-001 | Nộp hồ sơ ứng tuyển | Đã đăng ký, chưa có đặc tả chi tiết |
| APP-UC-002 | Theo dõi hồ sơ đã ứng tuyển | Đã đăng ký, chưa có đặc tả chi tiết |
| APP-UC-003 | Xem hồ sơ ứng tuyển và đánh giá AI | [Use Case](use-cases/APP-UC-003_xem-ho-so-va-danh-gia-ai.md), [Activity](diagrams/APP-UC-003_activity.act), [Sequence](diagrams/APP-UC-003_sequence.seq) |
| APP-UC-004 | Chuyển giai đoạn xử lý hồ sơ | Đã đăng ký, chưa có đặc tả chi tiết |

## Nguồn đối chiếu (từ gốc repository)

- `backend/src/modules/applications/applications.controller.ts`: các endpoint `POST /applications`, `GET /applications` và `GET /applications/:id`.
- `backend/src/modules/applications/applications.service.ts`: đóng gói `profileSnapshot`, khởi tạo hồ sơ ứng tuyển, truy vấn danh sách/chi tiết ứng viên kèm bản ghi `AiMatchingResult` mới nhất và quyền `aiRanking` theo gói.
- `backend/src/modules/applications/application-evaluation.service.ts`: gửi yêu cầu `evaluation.requested` qua RabbitMQ, quản lý trạng thái `QUEUED`/`MATCHING`/`EVALUATED`/`FAILED` và cơ chế thử lại.
- `ai-service/app/domain/evaluation`: xử lý so khớp ngữ nghĩa kỹ năng, thâm niên (kèm cơ chế fallback dự án cho Fresher), học vấn, khống chế trần điểm kỹ năng bắt buộc và sinh giải trình XAI.

