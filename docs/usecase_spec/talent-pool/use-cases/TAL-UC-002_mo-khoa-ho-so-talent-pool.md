### TAL-UC-002_Mở khóa hồ sơ và yêu cầu xem/tải CV

### Mô tả use case TAL-UC-002

| Trường | Nội dung |
|---|---|
| Use case: | TAL-UC-002_Mở khóa hồ sơ và yêu cầu xem/tải CV |
| Mục đích: | Cho phép nhà tuyển dụng sử dụng lượt mở khóa trong gói dịch vụ để xem đầy đủ thông tin liên hệ và truy cập CV của ứng viên trong Talent Pool |
| Mô tả: | Nhà tuyển dụng chọn một hồ sơ công khai trong Talent Pool và gửi yêu cầu mở khóa; hệ thống kiểm tra quyền truy cập gói, số lượt mở khóa còn lại, khấu trừ 1 lượt trong giao dịch và trả dữ liệu liên hệ cùng quyền xem/tải CV |
| Actor: | Nhà tuyển dụng |
| Tiền điều kiện: | Nhà tuyển dụng có phiên đăng nhập hợp lệ với vai trò RECRUITER<br>Gói dịch vụ của nhà tuyển dụng có quyền truy cập Talent Pool đang hoạt động |
| Hậu điều kiện: | Bản ghi CvUnlock được tạo cho nhà tuyển dụng, số lượt cvUnlockRemaining giảm 1 (nếu mở khóa mới) và thông tin liên hệ kèm CV của ứng viên được hiển thị đầy đủ |

### Luồng sự kiện chính

| Nhà tuyển dụng | Hệ thống |
|---|---|
| 1. Chọn hồ sơ ứng viên trong Talent Pool và gửi yêu cầu mở khóa thông tin liên hệ | 2. Kiểm tra phiên đăng nhập, vai trò RECRUITER và quyền truy cập Talent Pool của gói dịch vụ {{ref: BR-SRA-001, BR-TAL-001}} |
| | 3. Kiểm tra hồ sơ ứng viên đang bật hiển thị công khai và kiểm tra lịch sử mở khóa trước đó {{ref: BR-TAL-002, BR-TAL-003}} |
| | 4. Kiểm tra số lượt mở khóa còn lại, thực hiện giao dịch trừ 1 lượt cvUnlockRemaining và lưu bản ghi CvUnlock {{ref: BR-TAL-003}} |
| | 5. Trả dữ liệu hồ sơ đã giải mã gồm họ tên, email, số điện thoại, liên kết cá nhân và thông tin CV chính {{ref: BR-TAL-002, BR-TAL-004}} |
| 6. Yêu cầu xem trước hoặc tải tệp CV chính của ứng viên đã mở khóa | 7. Kiểm tra quyền mở khóa hợp lệ, cấp đường dẫn truy cập tệp CV và kết thúc UC {{ref: BR-TAL-004}} |

### Luồng sự kiện phụ

| Nhà tuyển dụng | Hệ thống |
|---|---|
| | 2.1. Nếu phiên không hợp lệ hoặc gói hiện tại không có quyền truy cập Talent Pool, từ chối yêu cầu với lỗi 403; kết thúc UC {{ref: BR-SRA-001, BR-TAL-001}} |
| | 3.1. Nếu hồ sơ ứng viên không tồn tại hoặc đã tắt chế độ hiển thị trong Talent Pool, trả thông báo không tìm thấy hồ sơ công khai để nhà tuyển dụng chọn ứng viên khác; quay lại bước 1 {{ref: BR-TAL-002}} |
| | 3.2. Nếu hồ sơ đã được nhà tuyển dụng này mở khóa trước đó, trả ngay thông tin liên hệ đầy đủ mà không trừ lượt mở khóa; chuyển sang bước 6 {{ref: BR-TAL-003}} |
| | 4.1. Nếu gói dịch vụ đã hết lượt mở khóa CV (`cvUnlockRemaining <= 0`), từ chối mở khóa và hiển thị thông báo gia hạn/nâng cấp gói; kết thúc UC {{ref: BR-TAL-003}} |

### Biểu đồ

Activity: `../diagrams/TAL-UC-002_activity.act`

Sequence: `../diagrams/TAL-UC-002_sequence.seq`

