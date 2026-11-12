# Tin tuyển dụng

| Mã | Mục tiêu | Nguồn |
|---|---|---|
| JOB-UC-001 | Tìm kiếm và xem chi tiết việc làm | Đã đăng ký, chưa có đặc tả chi tiết |
| JOB-UC-002 | Tạo/cập nhật tin tuyển dụng | [Use Case](use-cases/JOB-UC-002_tao-cap-nhat-tin-tuyen-dung.md), [Activity](diagrams/JOB-UC-002_activity.act), [Sequence](diagrams/JOB-UC-002_sequence.seq) |
| JOB-UC-003 | Quản lý quota, hạn và xóa tin tuyển dụng | Đã đăng ký, chưa có đặc tả chi tiết |

## Nguồn đối chiếu (từ gốc repository)

- `backend/src/modules/jobs/jobs.controller.ts`: các endpoint `POST /jobs` và `PATCH /jobs/:id` với guard `SupabaseAuthGuard`, `RolesGuard` và `@Roles('RECRUITER')`.
- `backend/src/modules/jobs/jobs.service.ts`: kiểm tra `RecruiterProfile`, quyền lợi gói qua `EntitlementsService.assertCanCreateJob`, kiểm tra danh mục ngành nghề, sinh `jobCode` duy nhất và lưu cấu hình kỹ năng/chứng chỉ/trọng số AI.
- `backend/src/modules/jobs/dto/create-job.dto.ts` và `update-job.dto.ts`: ràng buộc dữ liệu tin tuyển dụng, yêu cầu kỹ năng (`MANDATORY`/`PREFERRED`), bằng chứng năng lực và cấu hình trọng số chấm điểm AI (`skillWeight`, `experienceWeight`, `educationWeight`, `otherWeight`).
- `frontend/src/app/recruiter/jobs`: giao diện soạn thảo tin tuyển dụng và cấu hình trọng số đánh giá AI.

