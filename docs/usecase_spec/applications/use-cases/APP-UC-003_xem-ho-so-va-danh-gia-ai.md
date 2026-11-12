### APP-UC-003_Xem hồ sơ ứng tuyển và đánh giá AI

### Mô tả use case APP-UC-003

| Trường | Nội dung |
|---|---|
| Use case: | APP-UC-003_Xem hồ sơ ứng tuyển và đánh giá AI |
| Mục đích: | Thực hiện đánh giá mức độ phù hợp đa chiều giữa CV và JD bằng AI và hiển thị báo cáo điểm số kèm giải trình XAI cho nhà tuyển dụng |
| Mô tả: | Từ hồ sơ ứng tuyển đã đóng gói snapshot, hệ thống xử lý chấm điểm đa tiêu chí qua hàng đợi, lưu kết quả AiMatchingResult và cung cấp báo cáo chi tiết cho nhà tuyển dụng có quyền truy cập |
| Actor: | Nhà tuyển dụng |
| Tiền điều kiện: | Nhà tuyển dụng có phiên đăng nhập hợp lệ với vai trò RECRUITER<br>Đơn ứng tuyển thuộc tin tuyển dụng trong phạm vi quản lý của nhà tuyển dụng |
| Hậu điều kiện: | Kết quả chấm điểm đa chiều và giải trình XAI được lưu trữ và hiển thị đầy đủ trên giao diện chi tiết hồ sơ ứng tuyển |

### Luồng sự kiện chính

| Nhà tuyển dụng | Hệ thống |
|---|---|
| 1. Chọn đơn ứng tuyển cần thẩm định trong danh sách ứng viên của tin tuyển dụng | 2. Kiểm tra phiên đăng nhập, vai trò RECRUITER và phạm vi quyền truy cập đơn ứng tuyển {{ref: BR-SRA-001, BR-APP-004}} |
| | 3. Truy vấn thông tin hồ sơ ứng tuyển, trạng thái xử lý đánh giá và kết quả AiMatchingResult mới nhất {{ref: BR-APP-001, BR-APP-003}} |
| | 4. Tổng hợp điểm tổng quát, điểm 4 trụ cột năng lực, kỹ năng khớp/thiếu, đánh giá cấp độ kinh nghiệm và giải trình XAI {{ref: BR-APP-002, BR-APP-003}} |
| | 5. Trả dữ liệu hồ sơ ứng tuyển kèm báo cáo đánh giá AI đa chiều lên giao diện; kết thúc UC {{ref: BR-APP-003, BR-APP-004}} |

### Luồng sự kiện phụ

| Nhà tuyển dụng | Hệ thống |
|---|---|
| | 2.1. Nếu phiên không hợp lệ hoặc đơn ứng tuyển không thuộc phạm vi quản lý của nhà tuyển dụng, từ chối truy cập hoặc trả lỗi không tìm thấy; kết thúc UC {{ref: BR-SRA-001, BR-APP-004}} |
| | 3.1. Nếu tiến trình đánh giá AI đang ở trạng thái QUEUED hoặc MATCHING, hiển thị thông tin hồ sơ kèm trạng thái đang xử lý để nhà tuyển dụng chọn xem lại sau; quay lại bước 1 {{ref: BR-APP-001}} |
| | 3.2. Nếu tiến trình đánh giá AI thất bại sau số lần thử lại tối đa, trả thông tin hồ sơ kèm thông báo lỗi đánh giá; kết thúc UC {{ref: BR-APP-001}} |
| | 4.1. Nếu gói dịch vụ hiện tại khóa tính năng xếp hạng trên danh sách, hệ thống ẩn điểm xếp hạng ở màn hình danh sách và thông báo quyền lợi gói; kết thúc UC {{ref: BR-APP-004}} |

### Biểu đồ

Activity: `../diagrams/APP-UC-003_activity.act`

Sequence: `../diagrams/APP-UC-003_sequence.seq`

