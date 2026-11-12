### AUTH-UC-002_Đăng nhập bằng mật khẩu hoặc Google

### Mô tả use case AUTH-UC-002

| Trường | Nội dung |
|---|---|
| Use case: | AUTH-UC-002_Đăng nhập bằng mật khẩu hoặc Google |
| Mục đích: | Xác thực danh tính người dùng, khởi tạo phiên làm việc và điều hướng theo vai trò |
| Mô tả: | Người dùng đăng nhập qua email/mật khẩu hoặc Google OAuth với Supabase Auth, sau đó hệ thống đồng bộ hồ sơ nội bộ, kiểm tra trạng thái hoạt động và điều hướng về phân hệ theo role |
| Actor: | Người dùng |
| Tiền điều kiện: | Người dùng truy cập màn hình đăng nhập<br>Tài khoản đã được tạo hoặc có tài khoản Google hợp lệ |
| Hậu điều kiện: | Phiên đăng nhập hợp lệ được lưu trữ<br>Hệ thống cập nhật thời điểm đăng nhập gần nhất và điều hướng người dùng tới trang đích theo vai trò |

### Luồng sự kiện chính

| Người dùng | Hệ thống |
|---|---|
| 1. Nhập email, mật khẩu và gửi yêu cầu đăng nhập hoặc chọn đăng nhập với Google | 2. Kiểm tra dữ liệu đầu vào và gửi yêu cầu xác thực tới Supabase Auth {{ref: BR-AUTH-001}} |
| | 3. Nhận phiên xác thực hợp lệ và gửi yêu cầu đồng bộ hồ sơ người dùng nội bộ {{ref: BR-AUTH-002}} |
| | 4. Kiểm tra trạng thái tài khoản đang hoạt động và cập nhật thời điểm đăng nhập gần nhất {{ref: BR-AUTH-002, BR-AUTH-003}} |
| | 5. Truy vấn vai trò của người dùng, trả thông tin hồ sơ và điều hướng về dashboard tương ứng; kết thúc UC {{ref: BR-AUTH-004}} |

### Luồng sự kiện phụ

| Người dùng | Hệ thống |
|---|---|
| | 2.1. Nếu thiếu thông tin hoặc sai định dạng email, hiển thị thông báo lỗi trên biểu mẫu để người dùng nhập lại; quay lại bước 1 {{ref: BR-AUTH-001}} |
| | 2.2. Nếu sai thông tin đăng nhập hoặc hủy xác thực Google, trả thông báo xác thực thất bại để người dùng thử lại; quay lại bước 1 {{ref: BR-AUTH-001}} |
| | 3.1. Nếu token phiên không hợp lệ hoặc hết hạn, từ chối yêu cầu đồng bộ; kết thúc UC {{ref: BR-SRA-001}} |
| | 4.1. Nếu tài khoản bị khóa hoặc ngừng hoạt động, từ chối truy cập và hiển thị cảnh báo khóa tài khoản; kết thúc UC {{ref: BR-AUTH-003}} |
| | 5.1. Nếu tài khoản OAuth mới chưa có vai trò nội bộ, chuyển người dùng sang bước chọn vai trò để hoàn tất đăng ký; kết thúc UC {{ref: BR-AUTH-004}} |

### Biểu đồ

Activity: `../diagrams/AUTH-UC-002_activity.act`

Sequence: `../diagrams/AUTH-UC-002_sequence.seq`

