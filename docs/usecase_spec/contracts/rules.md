# Business rule — Contracts & Warranty

Đường dẫn nguồn tính từ gốc repository.

**BR-CTR-001:** Chỉ ứng viên hoặc người ký phía nhà tuyển dụng thuộc hợp đồng được xin OTP và ký; hợp đồng phải dùng phương thức `ELECTRONIC` và ở trạng thái `APPROVED`. Quyền gói `HR_PRO` hoặc `HR_PREMIUM` được kiểm tra khi tạo hoặc cập nhật hợp đồng điện tử, không kiểm tra lại lúc xin OTP. Hoàn tất ký yêu cầu hồ sơ ở giai đoạn `OFFERED` và offer `ACCEPTED`. Phương thức `SMARTCA` dùng máy chủ giả lập, chưa kết nối VNPT thật, không có giá trị pháp lý. Nguồn: `backend/src/modules/contracts/contracts.service.ts`, `smartca-mock/server.py`.

**BR-CTR-002:** Mã OTP gồm 6 chữ số, hạn 5 phút; hai lần gửi cách nhau tối thiểu 60 giây, mã mới hủy các mã chưa dùng. Mã chỉ gửi tới email tài khoản của người ký, không nhận email khác. Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

**BR-CTR-003:** Khi ký điện tử, OTP phải còn hạn, chưa dùng và chưa sai đủ 3 lần. Mỗi lần nhập sai tăng `attempts`; sau 3 lần sai mã không còn dùng được và bị đánh dấu đã dùng ở lần gửi tiếp theo. Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

**BR-CTR-004:** Khi OTP hợp lệ, hệ thống lưu chữ ký, IP, `userAgent`, mã băm `SHA-256` và `auditCertificate`. Hợp đồng chỉ chuyển sang `SIGNED` khi cả hai bên đã ký, hoặc khi Quản trị viên duyệt bản scan hợp đồng ký tay. Sự kiện `contracts.signed.v1` được ghi vào outbox cùng giao dịch, phát qua RabbitMQ; Recruitment xử lý bất đồng bộ để chuyển hồ sơ hợp lệ sang `HIRED`. Nguồn: `backend/src/modules/contracts/contracts.service.ts`, `backend/src/modules/contracts/contract-signed-outbox.service.ts`, `backend/src/modules/applications/contract-signed.consumer.ts`.

**BR-CTR-005:** Chỉ nhà tuyển dụng quản lý vị trí của hợp đồng đã ký (`SIGNED`), chưa từng có yêu cầu bảo hành và nằm trong khung thời gian hợp lệ (từ trước ngày nhận việc tối đa 1 ngày đến hết 30 ngày kể từ `startDate`) mới được gửi yêu cầu bảo hành (`NO_SHOW` hoặc `EARLY_RESIGNATION`). Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

**BR-CTR-006:** Khi nhà tuyển dụng gửi yêu cầu bảo hành hợp lệ, hệ thống tạo bản ghi `WarrantyClaim` ở trạng thái `PENDING`, ghi lịch sử hợp đồng (`WARRANTY_CLAIM_SUBMITTED`) và gửi thông báo cho nhà tuyển dụng cùng ứng viên để đối chất trước khi Quản trị viên xét duyệt. Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

**BR-CTR-007:** Khi Quản trị viên phê duyệt yêu cầu bảo hành đang `PENDING`, hệ thống thực hiện giao dịch nguyên tử: chuyển yêu cầu sang `APPROVED`, đánh dấu `isWarrantyClaimed = true`, hoàn trả +1 lượt mở khóa CV (`cvUnlockRemaining`) nếu nhà tuyển dụng có gói còn hiệu lực, gia hạn tin tuyển dụng 30 ngày và áp dụng chế tài trừ điểm tin cậy đối với ứng viên vi phạm; nếu từ chối thì chuyển sang `REJECTED` kèm lý do. Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

**BR-CTR-008:** Chỉ nhà tuyển dụng được tải bản scan cho hợp đồng `MANUAL` đang `APPROVED`, chưa có bản scan chờ duyệt (PDF, JPG, PNG, WEBP). Hệ thống lưu tệp, tính `SHA-256` và ghi `SCAN_PENDING_REVIEW`. Quản trị viên không được duyệt bản scan do chính mình tải lên; từ chối phải có lý do và nhà tuyển dụng tải lại. Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

