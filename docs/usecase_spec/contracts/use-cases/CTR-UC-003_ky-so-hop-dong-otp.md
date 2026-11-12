### CTR-UC-003_Ký OTP hoặc tải bản ký theo luồng hỗ trợ

### Mô tả use case CTR-UC-003

| Trường | Nội dung |
|---|---|
| Use case: | CTR-UC-003_Ký OTP hoặc tải bản ký theo luồng hỗ trợ |
| Mục đích: | Thực hiện ký kết hợp đồng lao động điện tử bảo mật hai lớp qua mã OTP email kèm dấu niêm phong SHA-256 và lưu vết kiểm toán |
| Mô tả: | Người ký (ứng viên hoặc đại diện nhà tuyển dụng) yêu cầu mã OTP 6 chữ số qua email, cung cấp chữ ký số và xác nhận OTP; hệ thống đối soát OTP, ghi nhận vết kiểm toán, tính mã băm SHA-256 và hoàn tất trạng thái SIGNED/HIRED khi đủ chữ ký hai bên |
| Actor: | Người ký hợp đồng |
| Tiền điều kiện: | Người ký có phiên đăng nhập hợp lệ với vai trò CANDIDATE hoặc RECRUITER<br>Hợp đồng đã được khởi tạo và thuộc phạm vi truy cập của người ký |
| Hậu điều kiện: | Chữ ký, vết kiểm toán (IP, User Agent, thời gian ký) và chứng thư SHA-256 được lưu trữ; khi đủ hai bên ký, hợp đồng chuyển sang SIGNED và đơn ứng tuyển chuyển sang HIRED |

### Luồng sự kiện chính

| Người ký hợp đồng | Hệ thống |
|---|---|
| 1. Mở chi tiết hợp đồng lao động và gửi yêu cầu nhận mã xác thực OTP ký số | 2. Kiểm tra quyền truy cập hợp đồng, trạng thái chưa hoàn tất ký và giới hạn tần suất gửi OTP {{ref: BR-SRA-001, BR-CTR-001, BR-CTR-002}} |
| | 3. Hủy các mã OTP cũ chưa dùng, sinh mã OTP 6 số có hiệu lực 5 phút và gửi tới email của người ký {{ref: BR-CTR-002}} |
| 4. Tạo chữ ký trên khung ký điện tử, nhập mã OTP 6 số nhận từ email và gửi xác nhận ký | 5. Kiểm tra hiệu lực mã OTP, số lần thử và đối soát giá trị mã OTP {{ref: BR-CTR-003}} |
| | 6. Đánh dấu OTP đã dùng, ghi nhận chữ ký, IP, trình duyệt, tính mã băm SHA-256 và lưu chứng thư kiểm toán {{ref: BR-CTR-004}} |
| | 7. Cập nhật trạng thái hợp đồng (chuyển sang SIGNED và chuyển đơn ứng tuyển sang HIRED nếu cả hai bên đã ký), gửi thông báo và kết thúc UC {{ref: BR-CTR-004}} |

### Luồng sự kiện phụ

| Người ký hợp đồng | Hệ thống |
|---|---|
| | 2.1. Nếu người gọi không thuộc hợp đồng hoặc hợp đồng đã ở trạng thái SIGNED, từ chối yêu cầu; kết thúc UC {{ref: BR-CTR-001}} |
| | 2.2. Nếu người ký vừa yêu cầu mã OTP trong vòng 60 giây trước đó, từ chối phát sinh mã mới và thông báo chờ đủ thời gian để gửi lại; quay lại bước 1 {{ref: BR-CTR-002}} |
| | 5.1. Nếu nhập sai mã OTP khi chưa vượt quá 3 lần thử, tăng bộ đếm số lần thử sai và trả cảnh báo số lần còn lại để người ký nhập lại; quay lại bước 4 {{ref: BR-CTR-003}} |
| | 5.2. Nếu mã OTP đã quá hạn 5 phút hoặc nhập sai đủ 3 lần liên tiếp làm hủy hiệu lực mã OTP, trả thông báo yêu cầu nhận mã OTP mới; quay lại bước 1 {{ref: BR-CTR-003}} |
| | 6.1. Nếu nhà tuyển dụng thực hiện tải lên bản scan hợp đồng giấy đã ký tay, hệ thống tính mã băm SHA-256 trên tệp scan, lưu chứng thư kiểm toán và chuyển sang bước 7 {{ref: BR-CTR-004}} |

### Biểu đồ

Activity: `../diagrams/CTR-UC-003_activity.act`

Sequence: `../diagrams/CTR-UC-003_sequence.seq`

