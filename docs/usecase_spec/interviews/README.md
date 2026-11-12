# Phỏng vấn và phỏng vấn AI

| Mã | Mục tiêu | Nguồn |
|---|---|---|
| INT-UC-001 | Lập/cập nhật lịch và ghi nhận phản hồi phỏng vấn | Đã đăng ký, chưa có đặc tả chi tiết |
| INT-UC-002 | Xem và phản hồi lịch phỏng vấn | Đã đăng ký, chưa có đặc tả chi tiết |
| INT-UC-003 | Thiết lập và điều phối quy trình nhiều vòng | Đã đăng ký, chưa có đặc tả chi tiết |
| INT-UC-004 | Tạo phiên, xem kết quả/video và quyết định phỏng vấn AI | Đã đăng ký, chưa có đặc tả chi tiết |
| INT-UC-005 | Xác minh email và tham gia phiên phỏng vấn AI | [Use Case](use-cases/INT-UC-005_tham-gia-phong-van-ai.md), [Activity](diagrams/INT-UC-005_activity.act), [Sequence](diagrams/INT-UC-005_sequence.seq) |

## Nguồn đối chiếu (từ gốc repository)

- `interview-web`: giao diện phòng phỏng vấn trực tuyến cho ứng viên, xác minh OTP email, kiểm tra Camera/Microphone và ghi nhận sự kiện giám sát.
- `interview-service/online_interviews.py` và `app.py`: quản lý phiên phỏng vấn AI, cấp/xác thực OTP một lần cho `launch_url`, tổng hợp giọng nói (`synthesize`), nhận diện giọng nói (`transcribe`), sinh câu hỏi thích ứng, lưu video/transcript/security_events và gửi callback ký HMAC-SHA256.
- `backend/src/modules/interviews/interviews.controller.ts` và `ai-interviews.service.ts`: nhận callback `POST /interviews/ai/callback`, kiểm tra chữ ký HMAC-SHA256 và đồng bộ trạng thái phiên phỏng vấn về hệ thống tuyển dụng.

