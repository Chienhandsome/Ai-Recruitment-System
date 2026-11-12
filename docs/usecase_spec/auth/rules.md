# Business rule — Auth

Đường dẫn nguồn tính từ gốc repository.

**BR-AUTH-001:** Đăng nhập bằng mật khẩu yêu cầu email đúng định dạng và mật khẩu không để trống; đăng nhập Google chuyển hướng qua luồng OAuth của Supabase Auth. Nguồn: `frontend/src/app/login/page.tsx`, `frontend/src/app/auth/callback/route.ts`.

**BR-AUTH-002:** Sau khi Supabase Auth cấp phiên hợp lệ, hệ thống gọi `POST /auth/bootstrap` hoặc `GET /auth/me` kèm Bearer token để đồng bộ thông tin người dùng nội bộ và cập nhật `lastLoginAt`. Nguồn: `backend/src/modules/auth/auth.controller.ts`, `backend/src/modules/auth/auth.service.ts`.

**BR-AUTH-003:** Tài khoản nội bộ có trạng thái khác `ACTIVE` (như `LOCKED` hoặc `INACTIVE`) bị từ chối truy cập với lỗi 403 Forbidden. Nguồn: `backend/src/modules/auth/guards/roles.guard.ts`, `backend/src/modules/auth/auth.service.ts`.

**BR-AUTH-004:** Nếu người dùng đăng nhập qua Google lần đầu chưa có bản ghi `User` và chưa chọn vai trò, hệ thống yêu cầu hoàn tất chọn vai trò (`ROLE_REQUIRED`) trước khi tạo hồ sơ `CandidateProfile` hoặc `RecruiterProfile`; khi đã có vai trò, giao diện điều hướng về dashboard tương ứng (`CANDIDATE`, `RECRUITER`, `ADMIN`). Nguồn: `backend/src/modules/auth/auth.service.ts`, `frontend/src/app/login/page.tsx`.

