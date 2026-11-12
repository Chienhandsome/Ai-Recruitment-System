### JOB-UC-002_Tạo/cập nhật tin tuyển dụng

### Mô tả use case JOB-UC-002

| Trường | Nội dung |
|---|---|
| Use case: | JOB-UC-002_Tạo/cập nhật tin tuyển dụng |
| Mục đích: | Cho phép nhà tuyển dụng soạn thảo, cấu hình tiêu chí kỹ năng cùng trọng số AI Matching và lưu/xuất bản tin tuyển dụng |
| Mô tả: | Nhà tuyển dụng nhập thông tin vị trí, chọn kỹ năng bắt buộc/ưu tiên, yêu cầu bằng chứng năng lực và cấu hình 4 trọng số đánh giá AI; hệ thống kiểm tra quyền lợi gói, danh mục và lưu tin tuyển dụng |
| Actor: | Nhà tuyển dụng |
| Tiền điều kiện: | Nhà tuyển dụng có phiên đăng nhập hợp lệ với vai trò RECRUITER<br>RecruiterProfile của người gọi đã tồn tại |
| Hậu điều kiện: | Bản ghi JobPosting kèm danh mục kỹ năng, chứng chỉ và bộ trọng số AI được lưu thành công trong cơ sở dữ liệu |

### Luồng sự kiện chính

| Nhà tuyển dụng | Hệ thống |
|---|---|
| 1. Nhập thông tin công việc, danh sách kỹ năng, yêu cầu bằng chứng năng lực, cấu hình 4 trọng số AI và gửi yêu cầu lưu/xuất bản tin | 2. Kiểm tra phiên đăng nhập, vai trò RECRUITER và dữ liệu cấu hình trọng số {{ref: BR-SRA-001, BR-JOB-001, BR-JOB-003}} |
| | 3. Kiểm tra hồ sơ nhà tuyển dụng và hạn mức tạo tin trong gói dịch vụ hiện hành {{ref: BR-JOB-001, BR-JOB-002}} |
| | 4. Kiểm tra danh mục ngành nghề và sinh mã định danh tin tuyển dụng duy nhất {{ref: BR-JOB-003, BR-JOB-004}} |
| | 5. Lưu thông tin tin tuyển dụng, kỹ năng yêu cầu, chứng chỉ và trọng số AI; trả kết quả thành công và kết thúc UC {{ref: BR-JOB-004}} |

### Luồng sự kiện phụ

| Nhà tuyển dụng | Hệ thống |
|---|---|
| | 2.1. Nếu phiên không hợp lệ hoặc người gọi không có vai trò RECRUITER, từ chối yêu cầu; kết thúc UC {{ref: BR-SRA-001, BR-JOB-001}} |
| | 2.2. Nếu dữ liệu thiếu trường bắt buộc hoặc tổng 4 trọng số AI khác 100%, hiển thị cảnh báo lỗi kiểm thực để nhà tuyển dụng hiệu chỉnh; quay lại bước 1 {{ref: BR-JOB-003}} |
| | 3.1. Nếu không tìm thấy RecruiterProfile hoặc đã hết hạn mức đăng tin theo gói, từ chối yêu cầu và trả thông báo nâng cấp gói; kết thúc UC {{ref: BR-JOB-001, BR-JOB-002}} |
| | 4.1. Nếu categoryId được gửi lên nhưng không tồn tại trong hệ thống, trả lỗi danh mục không hợp lệ để nhà tuyển dụng chọn lại; quay lại bước 1 {{ref: BR-JOB-003}} |

### Biểu đồ

Activity: `../diagrams/JOB-UC-002_activity.act`

Sequence: `../diagrams/JOB-UC-002_sequence.seq`

