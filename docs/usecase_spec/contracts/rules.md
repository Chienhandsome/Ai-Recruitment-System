# Business rule — Contracts & Warranty

Đường dẫn nguồn tính từ gốc repository.

**BR-CTR-001:** Chỉ ứng viên hoặc nhà tuyển dụng thuộc hồ sơ ứng tuyển của hợp đồng mới có quyền yêu cầu OTP và ký hợp đồng; hợp đồng phải dùng phương thức `ELECTRONIC` và ở trạng thái `APPROVED` khi xin OTP hoặc ký. Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

**BR-CTR-002:** Khi yêu cầu mã OTP ký hợp đồng, hệ thống giới hạn gửi lại tối thiểu 60 giây giữa hai lần liên tiếp, hủy hiệu lực các OTP chưa dùng trước đó, sinh mã 6 chữ số ngẫu nhiên có thời hạn 5 phút và gửi qua email thông qua `EmailService`. Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

**BR-CTR-003:** Khi xác nhận ký điện tử (`eSignContract`), hệ thống kiểm tra OTP còn hạn, chưa sử dụng và số lần nhập sai chưa vượt 3 lần; nếu nhập sai thì tăng `attempts` và khóa mã sau 3 lần thử sai. Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

**BR-CTR-004:** Khi OTP hợp lệ, hệ thống đánh dấu OTP đã dùng, ghi nhận chữ ký, địa chỉ IP, `userAgent`, tính mã băm `SHA-256` và tạo chứng thư kiểm toán (`auditCertificate`); khi cả hai bên đã ký hoặc admin đã duyệt bản scan của hợp đồng ký tay, trạng thái hợp đồng chuyển sang `SIGNED` và lưu sự kiện `contracts.signed.v1`. Recruitment xử lý sự kiện để chuyển hồ sơ hợp lệ sang `HIRED`. Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

**BR-CTR-005:** Chỉ nhà tuyển dụng quản lý vị trí của hợp đồng đã ký (`SIGNED`), chưa từng có yêu cầu bảo hành và nằm trong khung thời gian hợp lệ (từ trước ngày nhận việc tối đa 1 ngày đến hết 30 ngày kể từ `startDate`) mới được gửi yêu cầu bảo hành (`NO_SHOW` hoặc `EARLY_RESIGNATION`). Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

**BR-CTR-006:** Khi nhà tuyển dụng gửi yêu cầu bảo hành hợp lệ, hệ thống tạo bản ghi `WarrantyClaim` ở trạng thái `PENDING`, ghi lịch sử hợp đồng (`WARRANTY_CLAIM_SUBMITTED`) và gửi thông báo cho nhà tuyển dụng cùng ứng viên để đối chất trước khi Quản trị viên xét duyệt. Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

**BR-CTR-007:** Khi Quản trị viên phê duyệt yêu cầu bảo hành đang `PENDING`, hệ thống thực hiện giao dịch nguyên tử: chuyển yêu cầu sang `APPROVED`, đánh dấu `isWarrantyClaimed = true`, hoàn trả +1 lượt mở khóa CV (`cvUnlockRemaining`) nếu nhà tuyển dụng có gói còn hiệu lực, gia hạn tin tuyển dụng 30 ngày và áp dụng chế tài trừ điểm tin cậy đối với ứng viên vi phạm; nếu từ chối thì chuyển sang `REJECTED` kèm lý do. Nguồn: `backend/src/modules/contracts/contracts.service.ts`.

