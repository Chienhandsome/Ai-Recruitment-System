# Hợp đồng lao động và bảo hành tuyển dụng

| Mã | Mục tiêu | Nguồn |
|---|---|---|
| CTR-UC-001 | Soạn, gửi và cập nhật hợp đồng | Đã đăng ký, chưa có đặc tả chi tiết |
| CTR-UC-002 | Duyệt hoặc yêu cầu sửa hợp đồng | Đã đăng ký, chưa có đặc tả chi tiết |
| CTR-UC-003 | Ký OTP hoặc tải bản ký theo luồng hỗ trợ | [Use Case](use-cases/CTR-UC-003_ky-so-hop-dong-otp.md), [Activity](diagrams/CTR-UC-003_activity.act), [Sequence](diagrams/CTR-UC-003_sequence.seq) |
| CTR-UC-004 | Tra cứu xác minh hợp đồng | Đã đăng ký, chưa có đặc tả chi tiết |
| CTR-UC-005 | Gửi yêu cầu bảo hành và phản hồi | [Use Case](use-cases/CTR-UC-005_yeu-cau-bao-hanh-nhan-su.md), [Activity](diagrams/CTR-UC-005_activity.act), [Sequence](diagrams/CTR-UC-005_sequence.seq) |
| CTR-UC-006 | Kiểm tra hợp đồng và xử lý yêu cầu bảo hành | Đã đăng ký, chưa có đặc tả chi tiết |

## Nguồn đối chiếu (từ gốc repository)

- `backend/src/modules/contracts/contracts.controller.ts`: các endpoint ký số (`POST /contracts/:id/request-otp`, `POST /contracts/:id/e-sign`, `POST /contracts/:id/upload-signed`) và bảo hành (`POST /contracts/:id/warranty/claim`, `POST /contracts/:id/warranty/candidate-feedback`, `POST /contracts/admin/warranty-claims/:claimId/approve`, `POST /contracts/admin/warranty-claims/:claimId/reject`).
- `backend/src/modules/contracts/contracts.service.ts`: kiểm tra quyền truy cập hợp đồng, sinh và đối soát OTP 6 chữ số có hạn 5 phút, tính mã băm SHA-256 và chứng thư kiểm toán (`auditCertificate`), chuyển trạng thái ứng tuyển sang `HIRED`, tiếp nhận và thẩm định yêu cầu bảo hành 30 ngày kèm hoàn trả +1 lượt mở khóa CV.
- `frontend/src/components/common/contracts/DigitalSignatureModal.tsx` và `frontend/src/components/recruiter/contracts/ClaimWarrantyModal.tsx`: giao diện ký số OTP và gửi yêu cầu bảo hành.

