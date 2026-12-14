### CTR-UC-003_Ký OTP hoặc tải bản ký theo luồng hỗ trợ

### Mô tả use case CTR-UC-003

| Trường | Nội dung |
|---|---|
| Use case: | CTR-UC-003_Ký OTP hoặc tải bản ký theo luồng hỗ trợ |
| Mục đích: | Hoàn tất ký hợp đồng lao động bằng OTP email hoặc bằng bản ký tay được quét và Quản trị viên duyệt |
| Mô tả: | Với hình thức ELECTRONIC, ứng viên và đại diện nhà tuyển dụng ký bằng OTP email. Với hình thức MANUAL, nhà tuyển dụng tải bản scan đã ký để Quản trị viên duyệt. Hình thức SMARTCA dùng máy chủ giả lập, chưa kết nối VNPT thật, không có giá trị pháp lý và không được mô tả luồng ký trong UC này |
| Actor: | Người ký hợp đồng, Quản trị viên |
| Tiền điều kiện: | Người ký có phiên đăng nhập hợp lệ và thuộc phạm vi hợp đồng<br>Hợp đồng ở trạng thái APPROVED, offer đã ACCEPTED<br>Với ELECTRONIC: doanh nghiệp đã đủ gói HR Pro hoặc HR Premium khi tạo hoặc cập nhật hợp đồng; email nhận OTP là email tài khoản người ký, không đổi được khi ký |
| Hậu điều kiện: | Hợp đồng ở trạng thái SIGNED kèm mã băm SHA-256 và vết kiểm toán; sự kiện được lưu vào outbox để chuyển hồ sơ sang HIRED bất đồng bộ |

### Luồng sự kiện chính

| Người ký hợp đồng | Hệ thống |
|---|---|
| 1. Mở hợp đồng ELECTRONIC và yêu cầu mã OTP | 2. Kiểm tra quyền, trạng thái hợp đồng và cooldown 60 giây {{ref: BR-SRA-001, BR-CTR-001, BR-CTR-002}} |
|  | 3. Hủy OTP cũ, sinh mã 6 số hạn 5 phút và gửi tới email của người ký {{ref: BR-CTR-002}} |
| 4. Vẽ chữ ký, nhập OTP và xác nhận ký | 5. Kiểm tra hiệu lực, số lần thử và giá trị OTP {{ref: BR-CTR-003}} |
|  | 6. Đánh dấu OTP đã dùng, lưu chữ ký, IP, User-Agent và mã băm SHA-256 {{ref: BR-CTR-004}} |
|  | 7. Khi cả hai bên đã ký, chuyển hợp đồng sang SIGNED, ghi outbox và thông báo; kết thúc UC {{ref: BR-CTR-004}} |

### Luồng sự kiện phụ

| Người ký hợp đồng | Hệ thống |
|---|---|
| 1.1. Với hợp đồng MANUAL, nhà tuyển dụng tải bản scan đã ký | Lưu tệp, băm SHA-256 và ghi SCAN_PENDING_REVIEW {{ref: BR-CTR-008}} |
| 1.1.1. Quản trị viên: duyệt bản scan | Chuyển hợp đồng sang SIGNED và ghi outbox; kết thúc UC {{ref: BR-CTR-004, BR-CTR-008}} |
| 1.1.2. Quản trị viên: từ chối bản scan kèm lý do | Ghi lý do và yêu cầu nhà tuyển dụng tải lại; quay lại bước 1 {{ref: BR-CTR-008}} |
|  | 2.1. Nếu không đủ quyền hoặc hợp đồng chưa APPROVED, từ chối; kết thúc UC {{ref: BR-CTR-001}} |
|  | 2.2. Nếu chưa qua cooldown 60 giây, từ chối cấp mã mới; quay lại bước 1 {{ref: BR-CTR-002}} |
|  | 5.1. Nếu OTP sai, tăng số lần thử; còn lượt thì quay lại bước 4 {{ref: BR-CTR-003}} |
|  | 5.2. Nếu OTP hết hạn hoặc đã sai đủ 3 lần, mã bị hủy và yêu cầu xin mã mới; quay lại bước 1 {{ref: BR-CTR-003}} |
|  | 7.1. Nếu mới một bên ký, giữ APPROVED và thông báo bên còn lại; kết thúc UC, hợp đồng chưa hoàn tất {{ref: BR-CTR-004}} |

### Biểu đồ

Activity: `../diagrams/CTR-UC-003_activity.act`

Sequence: `../diagrams/CTR-UC-003_sequence.seq`

