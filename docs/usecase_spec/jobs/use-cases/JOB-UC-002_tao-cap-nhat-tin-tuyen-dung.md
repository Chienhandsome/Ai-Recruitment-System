### JOB-UC-002_Tạo/cập nhật tin tuyển dụng

### Mô tả use case JOB-UC-002

| Trường | Nội dung |
|---|---|
| Use case: | JOB-UC-002_Tạo/cập nhật tin tuyển dụng |
| Mục đích: | Cho phép nhà tuyển dụng soạn thảo, cập nhật tin tuyển dụng cùng trọng số AI Matching và đưa tin qua kiểm duyệt để công khai |
| Mô tả: | Nhà tuyển dụng nhập thông tin vị trí, kỹ năng, yêu cầu bằng chứng năng lực và 4 trọng số đánh giá AI, lưu tin rồi gửi duyệt; Quản trị viên duyệt hoặc yêu cầu chỉnh sửa trước khi tin được công khai |
| Actor: | Nhà tuyển dụng, Quản trị viên |
| Tiền điều kiện: | Nhà tuyển dụng có phiên đăng nhập hợp lệ với vai trò RECRUITER<br>RecruiterProfile của người gọi đã tồn tại |
| Hậu điều kiện: | Tin được Quản trị viên duyệt ở trạng thái PUBLISHED cùng kỹ năng, chứng chỉ và trọng số AI đã lưu |

### Luồng sự kiện chính

| Nhà tuyển dụng | Hệ thống |
|---|---|
| 1. Nhập thông tin công việc, kỹ năng, yêu cầu bằng chứng năng lực, 4 trọng số AI và gửi yêu cầu lưu tin | 2. Kiểm tra phiên đăng nhập, vai trò RECRUITER, dữ liệu tin và từng trọng số trong khoảng 0–100 {{ref: BR-SRA-001, BR-JOB-001, BR-JOB-003}} |
|  | 3. Kiểm tra hồ sơ nhà tuyển dụng, hạn mức tạo tin (khi tạo mới) và danh mục ngành nghề {{ref: BR-JOB-001, BR-JOB-002, BR-JOB-003}} |
|  | 4. Lưu tin cùng kỹ năng, chứng chỉ và trọng số AI; tin mới được cấp mã và ở trạng thái DRAFT {{ref: BR-JOB-004}} |
| 5. Gửi tin đi duyệt | 6. Kiểm tra điều kiện gửi duyệt và chuyển tin sang PENDING_REVIEW {{ref: BR-JOB-005}} |
| 7. Quản trị viên: xem xét và duyệt tin đang chờ | 8. Kiểm tra hạn mức đăng, hạn đăng, chỉ tiêu; chuyển tin sang PUBLISHED và kết thúc UC {{ref: BR-JOB-005}} |

### Luồng sự kiện phụ

| Nhà tuyển dụng | Hệ thống |
|---|---|
|  | 2.1. Nếu phiên không hợp lệ hoặc người gọi không có vai trò RECRUITER, từ chối yêu cầu; kết thúc UC {{ref: BR-SRA-001, BR-JOB-001}} |
|  | 2.2. Nếu dữ liệu không hợp lệ hoặc có trọng số ngoài khoảng 0–100, báo lỗi để hiệu chỉnh; quay lại bước 1 {{ref: BR-JOB-003}} |
|  | 3.1. Nếu không tìm thấy RecruiterProfile hoặc hết hạn mức tạo tin, từ chối yêu cầu; kết thúc UC {{ref: BR-JOB-001, BR-JOB-002}} |
|  | 3.2. Nếu categoryId không tồn tại, trả lỗi danh mục không hợp lệ; quay lại bước 1 {{ref: BR-JOB-003}} |
|  | 4.1. Nếu nội dung của tin đã được duyệt (kể cả đang PUBLISHED) bị sửa, chuyển tin về DRAFT và xóa dấu đã duyệt; tiếp tục bước 5 {{ref: BR-JOB-006}} |
| 4.2. Chỉ lưu tin, chưa gửi duyệt | Giữ tin đã lưu; kết thúc UC |
|  | 6.1. Nếu chưa liên kết doanh nghiệp, hoặc trọng số kỹ năng lớn hơn 0 mà chưa có kỹ năng, từ chối gửi duyệt; quay lại bước 1 {{ref: BR-JOB-005}} |
| 7.1. Quản trị viên: yêu cầu chỉnh sửa kèm lý do | Chuyển tin sang CHANGES_REQUESTED và lưu lý do; nhà tuyển dụng sửa tin rồi gửi duyệt lại; quay lại bước 1 {{ref: BR-JOB-005}} |
|  | 8.1. Nếu không đạt hạn mức đăng, hạn đăng hoặc chỉ tiêu, báo lỗi cho Quản trị viên và giữ PENDING_REVIEW; quay lại bước 7 {{ref: BR-JOB-005}} |

### Biểu đồ

Activity: `../diagrams/JOB-UC-002_activity.act`

Sequence: `../diagrams/JOB-UC-002_sequence.seq`

