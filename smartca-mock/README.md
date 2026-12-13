# Máy chủ giả lập VNPT SmartCA (chỉ để demo)

**Đây không phải dịch vụ của VNPT.** VNPT không cấp môi trường demo SmartCA cho
đồ án, nên máy chủ này đóng vai SmartCA để chạy trọn luồng ký số. Chữ ký dùng
chứng thư do một CA demo tự cấp, **không có giá trị pháp lý**.

Phần được kiểm chứng thật: backend gọi API theo giao thức SmartCA, PDF được ký
thật bằng pyHanko (ký nối tiếp, doanh nghiệp trước rồi ứng viên), và bộ kiểm tra
`backend/scripts/verify-smartca-pdf.py` xác thực chữ ký, chuỗi chứng thư và dấu
vân tay. Phần **chưa** kiểm chứng: máy chủ VNPT thật.

## Chạy

```powershell
cd smartca-mock
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python server.py
```

Lần chạy đầu tạo CA demo trong `smartca-mock/data/` (đã gitignore). Giữ thư mục
này: xóa đi thì chứng thư đổi, admin phải duyệt lại dấu vân tay.

Biến môi trường tùy chọn: `MOCK_HOST` (mặc định `127.0.0.1`), `MOCK_PORT`
(`8765`), `MOCK_CLIENT_ID`, `MOCK_CLIENT_SECRET`, `MOCK_DATA_DIR`,
`MOCK_AUTO_APPROVE=true` (ký ngay, không cần bấm xác nhận).

## Cấu hình backend (`backend/.env`)

```env
SMARTCA_ENABLED=true
SMARTCA_ENVIRONMENT=demo
SMARTCA_MOCK_URL=http://127.0.0.1:8765
SMARTCA_CLIENT_ID=smartca-mock-client
SMARTCA_CLIENT_SECRET=smartca-mock-secret
SMARTCA_REDIRECT_URI=http://localhost:3001/api/contracts/smartca/oauth/callback
SMARTCA_NOTIFY_URL=http://localhost:3001/api/contracts/smartca/notify
SMARTCA_TOKEN_KEY=<64 ký tự hex>
SMARTCA_PYTHON=D:/.../smartca-mock/.venv/Scripts/python.exe
SMARTCA_TRUST_ROOTS=D:/.../smartca-mock/data/ca.pem
```

- Tạo `SMARTCA_TOKEN_KEY`: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
- `SMARTCA_PYTHON` dùng chung venv của máy giả lập (đã có pyHanko cho bộ kiểm tra).
- `SMARTCA_MOCK_URL` bị bỏ qua khi `SMARTCA_ENVIRONMENT=production`.
- Trình duyệt phải mở được `SMARTCA_MOCK_URL`. Chạy trên EC2 thì đặt
  `MOCK_HOST=0.0.0.0`, mở cổng, và dùng địa chỉ công khai cho `SMARTCA_MOCK_URL`.
- Vẫn cần bucket Supabase riêng tư `contract-smartca-private` như luồng thật.

Khi bật, khung ký trên web hiện nhãn **GIẢ LẬP** màu vàng.

## Trên EC2

EC2 không mở SSH; mọi việc chạy qua GitHub Actions trên runner cài trên máy chủ.

1. Merge code vào `feat/microservice-split`: workflow **Deploy to EC2** đồng bộ code và build lại.
2. Chạy workflow **SmartCA setup on EC2** với `action=configure-mock`. Bước này ghi các
   biến `SMARTCA_*` và `COMPOSE_PROFILES=smartca-mock` vào `deploy/.env` (có bản sao lưu),
   giữ nguyên `SMARTCA_TOKEN_KEY` nếu đã có, khởi động container `smartca-mock` và tạo lại
   `gateway`, `core-service`.
3. Máy giả lập chạy tại `https://smartca-mock.54-153-197-158.sslip.io`, hoặc tên miền truyền
   vào ô `mock_domain` (ví dụ `smartca.congchien.id.vn`, cần bản ghi DNS A trỏ về EC2 trước).
   Trang xác nhận ký là `/app`. CA demo nằm trong volume `smartca_mock_data`; core-service chỉ đọc chứng thư CA
   (không có khóa) qua volume `smartca_mock_ca`.
4. Tắt sau buổi demo: chạy workflow với `action=disable`.

Trang `/app` công khai, ai có địa chỉ cũng xác nhận được yêu cầu ký đang chờ. Chữ ký chỉ dùng
chứng thư demo và mỗi chứng thư vẫn phải được admin duyệt, nên chấp nhận được cho buổi demo;
tắt máy giả lập khi không dùng.

## Kịch bản demo

1. HR tạo hợp đồng chọn ký SmartCA, tải PDF lên, gửi duyệt; admin duyệt.
2. HR mở khung SmartCA, bấm "Chuẩn bị kết nối" rồi "Mở trang đăng nhập SmartCA".
   Trang giả lập hỏi tên người ký, ví dụ `Công ty ABC - Nguyễn Văn A`.
   Cùng một tên luôn dùng lại cùng một chứng thư.
3. HR lấy danh sách chứng thư, gửi dấu vân tay cho admin. Admin duyệt ở mục
   liên kết chứng thư SmartCA.
4. HR chọn chứng thư, đồng ý và ký. Mở `http://127.0.0.1:8765/app` (vai ứng
   dụng SmartCA trên điện thoại), bấm **Xác nhận ký**. Quay lại web bấm "Kiểm tra lại".
5. Ứng viên làm tương tự với **tên khác** (ví dụ `Trần Thị Bình`); hệ thống từ chối
   nếu dùng cùng chứng thư với doanh nghiệp.
6. Tải PDF đã ký: trang cuối có hai ô "KY SO GIA LAP (DEMO)". Adobe Reader báo
   chữ ký chưa tin cậy cho tới khi thêm `data/ca.pem` vào danh sách tin cậy.

Có thể thử bấm **Từ chối** trên `/app` để demo trạng thái "Từ chối ký".

## API giả lập

| Đường dẫn | Vai trò |
|---|---|
| `POST /auth/authorize` | Trang đăng nhập, chuyển về `redirect_uri` kèm `code`, `state` |
| `POST /auth/token` | Đổi `code` (dùng một lần, 5 phút) lấy token 1 giờ |
| `POST /csc/credentials/list`, `/info` | Chứng thư của người đăng nhập |
| `POST /csc/signature/sign` | Tạo giao dịch chờ xác nhận (hết hạn sau 5 phút) |
| `POST /csc/credentials/gettraninfo` | Trạng thái: 0 chờ, 1 xong, 4001 hết hạn, 4002 từ chối, 4003 lỗi |
| `GET /app` | Xác nhận hoặc từ chối giao dịch; sau đó gọi `notifyUrl` của backend |
| `GET /trust-roots.pem` | Chứng thư CA demo |

Phiên đăng nhập và giao dịch chỉ nằm trong bộ nhớ: khởi động lại máy giả lập thì
người ký cần kết nối lại SmartCA.
