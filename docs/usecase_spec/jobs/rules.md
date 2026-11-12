# Business rule — Jobs

Đường dẫn nguồn tính từ gốc repository.

**BR-JOB-001:** Chỉ người dùng có vai trò `RECRUITER` và đã có `RecruiterProfile` mới được tạo hoặc cập nhật tin tuyển dụng thuộc phạm vi quản lý. Nguồn: `backend/src/modules/jobs/jobs.controller.ts`, `backend/src/modules/jobs/jobs.service.ts`.

**BR-JOB-002:** Khi tạo tin tuyển dụng mới, hệ thống kiểm tra hạn mức đăng tin theo gói dịch vụ hiện hành qua `EntitlementsService.assertCanCreateJob`; nếu vượt quá hạn mức cho phép, yêu cầu bị từ chối với lỗi 403 Forbidden. Nguồn: `backend/src/modules/jobs/jobs.service.ts`, `backend/src/modules/billing/entitlements.service.ts`.

**BR-JOB-003:** Dữ liệu tin tuyển dụng phải hợp lệ theo DTO; nếu có `categoryId` thì danh mục phải tồn tại trong `JobCategory`; các trọng số chấm điểm AI (`skillWeight`, `experienceWeight`, `educationWeight`, `otherWeight`) và ngưỡng điểm tự động (`autoShortlistThreshold`, `autoRejectThreshold`) phải nằm trong miền hợp lệ và tổng tỷ trọng đạt 100%. Nguồn: `backend/src/modules/jobs/dto/create-job.dto.ts`, `backend/src/modules/jobs/jobs.service.ts`, `frontend/src/app/recruiter/jobs`.

**BR-JOB-004:** Hệ thống tự sinh mã `jobCode` duy nhất theo định dạng `JOB-YYMM-XXXX` khi tạo mới và lưu đồng bộ bản ghi `JobPosting` cùng danh sách `JobSkill` và `JobCertificate`. Nguồn: `backend/src/modules/jobs/jobs.service.ts`.

