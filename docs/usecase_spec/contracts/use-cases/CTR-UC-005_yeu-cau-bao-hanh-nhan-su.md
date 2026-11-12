### CTR-UC-005_Gửi yêu cầu bảo hành và phản hồi

### Mô tả use case CTR-UC-005

| Trường | Nội dung |
|---|---|
| Use case: | CTR-UC-005_Gửi yêu cầu bảo hành và phản hồi |
| Mục đích: | Bảo vệ quyền lợi nhà tuyển dụng khi ứng viên không đến nhận việc hoặc tự ý nghỉ việc sớm trong thời hạn bảo hành 30 ngày và thực hiện bồi hoàn lượt mở khóa CV sau khi thẩm định |
| Mô tả: | Nhà tuyển dụng gửi yêu cầu bảo hành kèm bằng chứng cho hợp đồng đã ký; hệ thống ghi nhận trạng thái PENDING, tiếp nhận phản hồi đối chất và sau khi Quản trị viên thẩm định phê duyệt sẽ hoàn trả +1 lượt mở khóa CV cùng gia hạn tin tuyển dụng 30 ngày |
| Actor: | Nhà tuyển dụng |
| Tiền điều kiện: | Nhà tuyển dụng có phiên đăng nhập hợp lệ với vai trò RECRUITER<br>Hợp đồng lao động đã ở trạng thái SIGNED và thuộc vị trí do nhà tuyển dụng quản lý |
| Hậu điều kiện: | Yêu cầu bảo hành được khởi tạo, thẩm định và khi được phê duyệt thì hệ thống hoàn trả +1 lượt cvUnlockRemaining, gia hạn tin tuyển dụng 30 ngày và đánh dấu hợp đồng đã bảo hành |

### Luồng sự kiện chính

| Nhà tuyển dụng | Hệ thống |
|---|---|
| 1. Chọn hợp đồng đã ký gặp sự cố nhận việc, nhập lý do bảo hành (NO_SHOW hoặc EARLY_RESIGNATION), đính kèm bằng chứng và gửi yêu cầu | 2. Kiểm tra quyền sở hữu hợp đồng, trạng thái SIGNED, chưa có yêu cầu bảo hành trước đó và còn trong thời hạn bảo hành 30 ngày {{ref: BR-SRA-001, BR-CTR-005}} |
| | 3. Tạo bản ghi WarrantyClaim ở trạng thái PENDING, lưu lịch sử hợp đồng và gửi thông báo cho các bên liên quan {{ref: BR-CTR-006}} |
| | 4. Tiếp nhận quyết định thẩm định phê duyệt của Quản trị viên trên hồ sơ bảo hành đang PENDING {{ref: BR-CTR-007}} |
| | 5. Thực hiện giao dịch cập nhật WarrantyClaim sang APPROVED, hoàn trả +1 lượt mở khóa CV, gia hạn tin tuyển dụng 30 ngày, áp dụng chế tài ứng viên và thông báo kết quả; kết thúc UC {{ref: BR-CTR-007}} |

### Luồng sự kiện phụ

| Nhà tuyển dụng | Hệ thống |
|---|---|
| | 2.1. Nếu thiếu lý do bảo hành hoặc chưa đính kèm bằng chứng hợp lệ, hiển thị cảnh báo lỗi kiểm thực trên biểu mẫu để nhà tuyển dụng bổ sung; quay lại bước 1 {{ref: BR-CTR-005}} |
| | 2.2. Nếu người gọi không phải nhà tuyển dụng của hợp đồng, hợp đồng chưa SIGNED, đã có yêu cầu bảo hành trước đó hoặc đã quá thời hạn 30 ngày, từ chối yêu cầu; kết thúc UC {{ref: BR-CTR-005}} |
| | 3.1. Nếu ứng viên gửi phản hồi đối chất trong khi hồ sơ đang PENDING, hệ thống lưu nội dung giải trình và bằng chứng đối chất vào WarrantyClaim để phục vụ thẩm định; tiếp tục bước 4 {{ref: BR-CTR-006}} |
| | 4.1. Nếu Quản trị viên từ chối yêu cầu bảo hành do bằng chứng không hợp lệ, hệ thống cập nhật trạng thái REJECTED kèm lý do bác bỏ và thông báo cho nhà tuyển dụng; kết thúc UC {{ref: BR-CTR-007}} |

### Biểu đồ

Activity: `../diagrams/CTR-UC-005_activity.act`

Sequence: `../diagrams/CTR-UC-005_sequence.seq`

