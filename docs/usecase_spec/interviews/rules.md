# Business rule — Interviews & AI Interview

Đường dẫn nguồn tính từ gốc repository.

**BR-INT-001:** Liên kết tham gia phỏng vấn AI (`launch_url`) có thời hạn hiệu lực và chỉ dùng một lần; ứng viên phải yêu cầu và xác thực đúng mã OTP 6 chữ số gửi qua email để nhận token phiên tham gia phỏng vấn. Nguồn: `interview-service/ONLINE_INTERVIEW_API.md`, `interview-service/online_interviews.py`.

**BR-INT-002:** Trước khi bắt đầu trả lời câu hỏi, ứng viên phải cấp quyền thiết bị Camera/Microphone trên trình duyệt; trong suốt phiên phỏng vấn, hệ thống phát câu hỏi qua dịch vụ tổng hợp giọng nói, chuyển câu trả lời âm thanh sang văn bản và sinh câu hỏi tiếp theo dựa trên ngữ cảnh CV/JD cho đến khi đạt `max_questions`. Nguồn: `interview-web`, `interview-service/online_interviews.py`.

**BR-INT-003:** Trong phiên phỏng vấn, các sự kiện rời màn hình, chuyển tab hoặc vi phạm quy chế được ghi nhận vào `security_events`; nếu vi phạm vượt ngưỡng hoặc phiên bị dừng sớm, phiên chuyển sang trạng thái `TERMINATED` kèm `termination_reason`. Nguồn: `interview-web`, `interview-service/online_interviews.py`.

**BR-INT-004:** Khi phiên phỏng vấn kết thúc (`COMPLETED`, `TERMINATED` hoặc `EXPIRED`), `Interview Service` lưu biên bản hội thoại, video và sự kiện bảo mật, sau đó gửi callback ký số `HMAC-SHA256` kèm `X-Interview-Event-Id` sang `AiInterviewsService` để đồng bộ kết quả cho nhà tuyển dụng. Nguồn: `interview-service/ONLINE_INTERVIEW_API.md`, `backend/src/modules/interviews/ai-interviews.service.ts`.

