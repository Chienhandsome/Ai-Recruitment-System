# Business rule — Talent Pool

Đường dẫn nguồn tính từ gốc repository.

**BR-TAL-001:** Chỉ người dùng có vai trò `RECRUITER` sở hữu gói dịch vụ có quyền `talentPoolAccess = true` đang hoạt động (`ACTIVE`) mới được tra cứu và mở khóa hồ sơ trong Talent Pool. Nguồn: `backend/src/modules/billing/billing.controller.ts`, `backend/src/modules/billing/talent-pool.service.ts`.

**BR-TAL-002:** Hồ sơ trong Talent Pool phải thỏa mãn điều kiện hiển thị công khai (`talentPoolVisibilityWhere`); khi chưa mở khóa, hệ thống che mờ họ tên, địa chỉ và ẩn toàn bộ thông tin liên hệ (`email`, `phone`, liên kết mạng xã hội) cùng tệp CV gốc. Nguồn: `backend/src/modules/billing/talent-pool.service.ts`, `backend/src/modules/billing/talent-pool-visibility.ts`.

**BR-TAL-003:** Nếu nhà tuyển dụng đã mở khóa hồ sơ đó trước đây (`CvUnlock` đã tồn tại), hệ thống trả ngay hồ sơ đầy đủ mà không trừ thêm lượt `cvUnlockRemaining`. Khi mở khóa mới, gói dịch vụ phải còn `cvUnlockRemaining > 0`; hệ thống trừ 1 lượt mở khóa và lưu bản ghi `CvUnlock` trong cùng một giao dịch nguyên tử. Nguồn: `backend/src/modules/billing/talent-pool.service.ts`.

**BR-TAL-004:** Sau khi hồ sơ đã được mở khóa, nhà tuyển dụng có thể yêu cầu xem trước hoặc tải CV chính của ứng viên thông qua `TalentResumeService` hoặc chuyển sang gửi lời mời ứng tuyển (`INV-UC-001`). Nguồn: `backend/src/modules/billing/talent-resume.service.ts`, `frontend/src/app/recruiter/talent-pool`.

