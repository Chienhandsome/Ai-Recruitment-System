# Business rule — Jobs

Đường dẫn nguồn tính từ gốc repository.

**BR-JOB-001:** Chỉ người dùng có vai trò `RECRUITER` và đã có `RecruiterProfile` mới được tạo hoặc cập nhật tin tuyển dụng thuộc phạm vi quản lý. Nguồn: `backend/src/modules/jobs/jobs.controller.ts`, `backend/src/modules/jobs/jobs.service.ts`.

**BR-JOB-002:** Khi tạo tin tuyển dụng mới, hệ thống kiểm tra hạn mức đăng tin theo gói dịch vụ hiện hành qua `EntitlementsService.assertCanCreateJob`; nếu vượt quá hạn mức cho phép, yêu cầu bị từ chối với lỗi 403 Forbidden. Nguồn: `backend/src/modules/jobs/jobs.service.ts`, `backend/src/modules/billing/entitlements.service.ts`.

**BR-JOB-003:** Dữ liệu tin tuyển dụng phải hợp lệ theo DTO; nếu có `categoryId` thì danh mục phải tồn tại trong `JobCategory`. Mỗi trọng số chấm điểm AI (`skillWeight`, `experienceWeight`, `educationWeight`, `otherWeight`) nằm trong khoảng 0–100; không bắt buộc tổng bằng 100, AI service tự chuẩn hóa khi chấm điểm (tổng bằng 0 thì điểm bằng 0). Nguồn: `backend/src/modules/jobs/dto/create-job.dto.ts`, `backend/src/modules/jobs/jobs.service.ts`, `ai-service/app/services/matching/score_engine.py`.

**BR-JOB-004:** Hệ thống tự sinh mã `jobCode` duy nhất theo định dạng `JOB-YYMM-XXXX` khi tạo mới và lưu đồng bộ bản ghi `JobPosting` cùng danh sách `JobSkill` và `JobCertificate`. Nguồn: `backend/src/modules/jobs/jobs.service.ts`.

**BR-JOB-005:** Tin mới ở trạng thái `DRAFT`. Gửi duyệt chuyển tin sang `PENDING_REVIEW`, yêu cầu đã liên kết doanh nghiệp có tên và có ít nhất một kỹ năng khi trọng số kỹ năng lớn hơn 0. Quản trị viên duyệt tin đang chờ, không bị khóa, còn hạn, chưa đủ chỉ tiêu và đạt `assertCanPublishJob` để chuyển sang `PUBLISHED`; hoặc chuyển sang `CHANGES_REQUESTED` kèm lý do bắt buộc. Nguồn: `backend/src/modules/jobs/jobs.service.ts`, `backend/src/modules/admin/admin.service.ts`.

**BR-JOB-006:** Không được sửa nội dung tin đang `PENDING_REVIEW` khi chưa rút về `DRAFT`. Sửa nội dung công khai, kỹ năng, chứng chỉ hoặc ngoại ngữ của tin đã được duyệt sẽ xóa dấu duyệt; tin `PUBLISHED`, `PAUSED` hoặc `CLOSED` không bị khóa quay về `DRAFT`. Chỉ đổi trọng số AI, ngưỡng điểm, hạn đăng hoặc chỉ tiêu không làm tin phải duyệt lại. Nguồn: `backend/src/modules/jobs/jobs.service.ts`.

