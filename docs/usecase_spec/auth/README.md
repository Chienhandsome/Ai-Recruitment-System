# Xác thực và phiên đăng nhập

| Mã | Mục tiêu | Nguồn |
|---|---|---|
| AUTH-UC-001 | Đăng ký và hoàn tất tài khoản ứng viên/nhà tuyển dụng | Đã đăng ký, chưa có đặc tả chi tiết |
| AUTH-UC-002 | Đăng nhập bằng mật khẩu hoặc Google | [Use Case](use-cases/AUTH-UC-002_dang-nhap.md), [Activity](diagrams/AUTH-UC-002_activity.act), [Sequence](diagrams/AUTH-UC-002_sequence.seq) |
| AUTH-UC-003 | Đăng xuất | Đã đăng ký, chưa có đặc tả chi tiết |
| AUTH-UC-004 | Khôi phục/cập nhật mật khẩu | Đã đăng ký, chưa có đặc tả chi tiết |

## Nguồn đối chiếu (từ gốc repository)

- `frontend/src/app/login/page.tsx`: giao diện đăng nhập email/mật khẩu và Google OAuth, đồng bộ hồ sơ và điều hướng theo role.
- `frontend/src/app/auth/callback/route.ts`: xử lý mã OAuth callback từ Supabase Auth.
- `backend/src/modules/auth/auth.controller.ts`: các endpoint `POST /auth/bootstrap` và `GET /auth/me`.
- `backend/src/modules/auth/auth.service.ts`: kiểm tra trạng thái tài khoản, đồng bộ `lastLoginAt`, khởi tạo hoặc lấy hồ sơ người dùng và danh sách role (`CANDIDATE`, `RECRUITER`, `ADMIN`).
- `backend/src/modules/auth/guards/supabase-auth.guard.ts` và `roles.guard.ts`: xác thực Bearer token Supabase và kiểm tra trạng thái tài khoản/quyền theo vai trò.

