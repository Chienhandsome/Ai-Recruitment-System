# Business rule — Applications & AI Matching

Đường dẫn nguồn tính từ gốc repository.

**BR-APP-001:** Khi hồ sơ ứng tuyển được tạo hợp lệ với CV đã `PARSED`, hệ thống đóng gói `profileSnapshot` và phát sự kiện `evaluation.requested` qua RabbitMQ để đánh giá bất đồng bộ, đồng thời chuyển trạng thái xử lý sang `MATCHING`. Nguồn: `backend/src/modules/applications/applications.service.ts`, `backend/src/modules/applications/application-evaluation.service.ts`.

**BR-APP-002:** Tiến trình AI Matching chấm điểm 4 trụ cột theo trọng số của JD (`skillWeight`, `experienceWeight`, `educationWeight`, `otherWeight`), áp dụng cơ chế fallback lấy điểm dự án thay thế khi ứng viên chưa có thâm niên thực tế và khống chế trần điểm nếu thiếu kỹ năng bắt buộc. Nguồn: `ai-service/app/domain/evaluation`, `backend/src/modules/evaluation/evaluation-payload.builder.ts`.

**BR-APP-003:** Kết quả đánh giá lưu trong `AiMatchingResult` gồm điểm tổng (`overallScore`), điểm thành phần, danh sách kỹ năng khớp/thiếu, bằng chứng trích xuất và tóm tắt giải trình XAI (`reasoningSummary`); nếu bước sinh nhận xét LLM gặp sự cố, hệ thống dùng mẫu nhận xét theo quy tắc để không làm gián đoạn kết quả chấm điểm. Nguồn: `backend/src/modules/applications/applications.service.ts`, `ai-service/app/domain/evaluation`.

**BR-APP-004:** Nhà tuyển dụng chỉ được xem hồ sơ ứng tuyển và kết quả đánh giá AI thuộc phạm vi tin tuyển dụng/công ty của mình theo `ApplicationAccessService`; việc xếp hạng/lọc điểm trên danh sách tuân theo quyền `aiRanking` của gói dịch vụ hiện hành. Nguồn: `backend/src/modules/applications/application-access.service.ts`, `backend/src/modules/applications/applications.service.ts`.

