# Kho nhân tài (Talent Pool)

| Mã | Mục tiêu | Nguồn |
|---|---|---|
| TAL-UC-001 | Tìm và xem hồ sơ trong talent pool | Đã đăng ký, chưa có đặc tả chi tiết |
| TAL-UC-002 | Mở khóa hồ sơ và yêu cầu xem/tải CV | [Use Case](use-cases/TAL-UC-002_mo-khoa-ho-so-talent-pool.md), [Activity](diagrams/TAL-UC-002_activity.act), [Sequence](diagrams/TAL-UC-002_sequence.seq) |

## Nguồn đối chiếu (từ gốc repository)

- `backend/src/modules/billing/billing.controller.ts`: các endpoint `GET /billing/talent-pool`, `GET /billing/talent-pool/:candidateProfileId`, `POST /billing/talent-pool/:candidateProfileId/unlock` và `POST /billing/talent-pool/:candidateProfileId/resume-access`.
- `backend/src/modules/billing/talent-pool.service.ts`: kiểm tra quyền truy cập Talent Pool qua `EntitlementsService.assertTalentPool`, che mờ thông tin liên hệ khi chưa mở khóa, khấu trừ `cvUnlockRemaining` và tạo bản ghi `CvUnlock` trong giao dịch cơ sở dữ liệu.
- `backend/src/modules/billing/talent-resume.service.ts`: kiểm tra trạng thái đã mở khóa và cấp quyền xem trước (`preview`) hoặc tải (`download`) CV chính của ứng viên.
- `frontend/src/app/recruiter/talent-pool`: giao diện tra cứu Talent Pool, mở khóa thông tin liên hệ và gửi lời mời ứng tuyển.

