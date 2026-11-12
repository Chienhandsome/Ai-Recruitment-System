### INT-UC-005_Xác minh email và tham gia phiên phỏng vấn AI

### Mô tả use case INT-UC-005

| Trường | Nội dung |
|---|---|
| Use case: | INT-UC-005_Xác minh email và tham gia phiên phỏng vấn AI |
| Mục đích: | Cho phép ứng viên xác thực danh tính qua OTP email, thực hiện phiên phỏng vấn trực tuyến với trợ lý AI và đồng bộ kết quả kèm nhật ký giám sát về hệ thống |
| Mô tả: | Ứng viên mở liên kết phỏng vấn một lần, xác thực OTP email, cấp quyền thiết bị, trả lời các câu hỏi tương tác với AI dưới sự giám sát chống gian lận; khi hoàn tất, Interview Service đồng bộ biên bản và kết quả qua callback bảo mật |
| Actor: | Ứng viên |
| Tiền điều kiện: | Phiên phỏng vấn AI đã được khởi tạo và còn trong thời hạn hiệu lực<br>Ứng viên nhận được liên kết tham gia phỏng vấn hợp lệ |
| Hậu điều kiện: | Phiên phỏng vấn hoàn tất, biên bản hội thoại, video và nhật ký giám sát được lưu trữ và đồng bộ về hệ thống tuyển dụng |

### Luồng sự kiện chính

| Ứng viên | Hệ thống |
|---|---|
| 1. Mở liên kết phỏng vấn AI, yêu cầu mã OTP và nhập mã OTP nhận từ email | 2. Kiểm tra hiệu lực liên kết, đối soát mã OTP 6 số và cấp phiên truy cập phòng phỏng vấn một lần {{ref: BR-INT-001}} |
| 3. Cấp quyền Camera/Microphone và nhấn bắt đầu phiên phỏng vấn | 4. Kiểm tra thiết bị, khởi tạo phiên làm việc và phát câu hỏi mở đầu bằng giọng nói kèm phụ đề {{ref: BR-INT-002}} |
| 5. Trả lời từng câu hỏi qua Microphone hoặc văn bản và gửi câu trả lời | 6. Chuyển đổi giọng nói thành văn bản, ghi nhận sự kiện giám sát màn hình/camera và sinh câu hỏi thích ứng tiếp theo cho đến khi đủ số câu hỏi {{ref: BR-INT-002, BR-INT-003}} |
| | 7. Tổng kết phiên phỏng vấn, lưu biên bản hội thoại, video cùng nhật ký bảo mật và gửi callback ký HMAC-SHA256 đồng bộ kết quả về hệ thống; kết thúc UC {{ref: BR-INT-004}} |

### Luồng sự kiện phụ

| Ứng viên | Hệ thống |
|---|---|
| | 2.1. Nếu liên kết phỏng vấn đã hết hạn hoặc đã được sử dụng, từ chối mở phòng phỏng vấn và hiển thị thông báo lỗi; kết thúc UC {{ref: BR-INT-001}} |
| | 2.2. Nếu ứng viên nhập sai mã OTP khi liên kết vẫn còn hạn, hiển thị thông báo mã OTP không hợp lệ để ứng viên nhập lại; quay lại bước 1 {{ref: BR-INT-001}} |
| | 4.1. Nếu ứng viên từ chối hoặc chưa cấp quyền Camera/Microphone, hiển thị cảnh báo yêu cầu mở quyền thiết bị; quay lại bước 3 {{ref: BR-INT-002}} |
| | 6.1. Nếu ứng viên chuyển tab hoặc rời khung hình camera trong phiên, ghi nhận sự kiện vào nhật ký bảo mật, hiển thị cảnh báo nhắc nhở và tiếp tục phiên phỏng vấn {{ref: BR-INT-003}} |
| | 6.2. Nếu vi phạm quy chế vượt ngưỡng cho phép, dừng phiên phỏng vấn với trạng thái TERMINATED và đồng bộ biên bản vi phạm; kết thúc UC {{ref: BR-INT-003, BR-INT-004}} |

### Biểu đồ

Activity: `../diagrams/INT-UC-005_activity.act`

Sequence: `../diagrams/INT-UC-005_sequence.seq`

