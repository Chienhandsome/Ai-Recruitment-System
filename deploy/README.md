# Deploy lên AWS (1 máy EC2)

Toàn bộ backend chạy trên **một EC2 `t4g.small`** (2 vCPU, 2 GB RAM + 2 GB swap) ở region **Sydney (`ap-southeast-2`)** bằng Docker Compose. Frontend và interview-web giữ trên Vercel. Supabase chỉ còn dùng cho **Auth + Storage**. Dữ liệu nằm trong Postgres trên EC2, mỗi service một database.

**Vì sao Sydney, vì sao 1 máy small:**
- Tài khoản AWS gói Free bị gán vùng Sydney. Dùng vùng khác (ví dụ Singapore, gần Supabase hơn) phải nâng cấp gói, nên không nâng cấp.
- Độ trễ đo từ máy phát triển: Sydney ~236 ms, tương đương Oregon (~220 ms, nơi Render đang chạy). EC2 gọi Supabase (Singapore) chậm thêm khoảng 90–100 ms mỗi lệnh Auth/Storage, chấp nhận được cho buổi bảo vệ.
- Mục tiêu chỉ là chạy ổn định đến hết 31/12 cho buổi bảo vệ, không cần chịu nhiều người dùng. Tất cả container dùng khoảng 0,86–0,90 GB RAM lúc rảnh (đo bằng `docker stats`), nên 2 GB RAM + swap là đủ.

```
Vercel (Next.js) ──HTTPS──► Caddy :443 (api.<ip>.sslip.io)
                              ├─ /api/notifications/* ─► notification-service ─► notification_db
                              ├─ /api/billing/*       ─► billing-service      ─► billing_db
                              └─ /api/*               ─► core-service         ─► core_db
interview-web ──HTTPS──► Caddy (interview.<ip>.sslip.io) ─► interview-service
core ◄──RabbitMQ (outbox / events)──► notification, billing, ai-service
```

## Chi phí (trừ vào credit)

Credit hiện có: 160 USD. Ước tính cho 34 ngày (từ cuối tháng 11 đến hết 31/12). Giá t4g.small ở các nguồn tổng hợp không thống nhất (0,021 hoặc 0,050 USD/giờ), nên ghi cả hai mức; bạn đối chiếu lại bằng AWS Pricing Calculator.

| Thành phần | Giá thấp | Giá cao |
|---|---|---|
| EC2 t4g.small (34 ngày) | ~17 | ~41 |
| IPv4 public | ~4 | ~4 |
| EBS gp3 30 GB | ~3,4 | ~3,4 |
| S3 backup | < 0,1 | < 0,1 |
| **Tổng** | **~25** | **~48** |

Không dùng (đắt): NAT Gateway, ALB, RDS, EKS, Elastic IP không gắn máy.

## 0. Trước khi tạo máy

1. **Billing → Budgets**: tạo budget theo tổng chi phí, cảnh báo email ở 30 / 60 / 100 USD.
2. Region: **Asia Pacific (Sydney) `ap-southeast-2`** (tài khoản chỉ dùng được vùng này). Tạo mọi tài nguyên (EC2, S3 backup) ở vùng này.

## 1. Tạo EC2

- AMI: **Ubuntu Server 24.04 LTS (arm64)**, type **t4g.small**, ổ **gp3 30 GB**.
- Key pair: tạo mới, tải file `.pem`.
- Security Group:
  - 22/tcp: chỉ **My IP**
  - 80/tcp, 443/tcp, 443/udp: Anywhere
- IAM role (để backup S3 không cần access key): tạo role cho EC2 với policy cho phép `s3:PutObject` vào bucket backup, rồi gắn vào máy.

## 2. Cài đặt máy (một lần)

```bash
ssh -i key.pem ubuntu@<IP>
git clone <repo-url> app && cd app
git checkout feat/microservice-split
bash deploy/scripts/ec2-bootstrap.sh
exit   # đăng nhập lại để nhận quyền docker
```

## 3. Cấu hình

```bash
cd ~/app/deploy
cp .env.prod.example .env
nano .env
```

- Thay `1-2-3-4` bằng IP public, dùng dấu gạch ngang. Ví dụ `api.13-250-10-7.sslip.io`.
- Sinh mỗi secret bằng `openssl rand -hex 32`.
- Đặt file key Google Speech vào `deploy/secrets/google-credentials.json` (tuỳ chọn).

## 4. Chuyển dữ liệu từ Supabase và khởi động

```bash
SUPABASE_DB_URL='postgresql://postgres.<ref>:<pw>@aws-0-<region>.pooler.supabase.com:5432/postgres' \
  bash scripts/import-from-supabase.sh
```

**Build trước, từng image một.** Máy chỉ có 2 GB RAM nên không build song song. Lần đầu tiên chạy:

```bash
bash scripts/deploy.sh
```

Script này build từng service (mất khoảng 10–15 phút lần đầu) rồi khởi động stack với DB trống. Không build lúc đang có người dùng.

Sau đó chạy lệnh import ở trên. Script import làm các việc sau:

1. Chờ migration của từng service chạy xong.
2. Copy dữ liệu từ Supabase: chỉ **đọc** Supabase, và chỉ copy những bảng và cột mà DB đích có.
3. Bật lại toàn bộ stack.

Hệ thống mới chưa có dữ liệu cũ thì bỏ qua bước import.

Kiểm tra:

```bash
curl https://api.<ip>.sslip.io/api/health
docker compose -f docker-compose.prod.yml ps
```

## 5. Trỏ frontend sang API mới

Trên Vercel, đặt các biến sau rồi redeploy:

- `NEXT_PUBLIC_API_URL=https://api.<ip>.sslip.io/api` cho frontend.
- `INTERVIEW_WEB_API_URL=https://interview.<ip>.sslip.io` cho interview-web.

Webhook PayOS đổi sang `https://api.<ip>.sslip.io/api/billing/webhook/payos`.

## 6. Vận hành

| Việc | Lệnh |
|---|---|
| Cập nhật code | `bash ~/app/deploy/scripts/deploy.sh` |
| Xem log | `docker compose -f docker-compose.prod.yml logs -f core-service` |
| Backup thủ công | `bash ~/app/deploy/scripts/backup.sh` |
| Backup hằng ngày | `crontab -e` → `30 19 * * * /home/ubuntu/app/deploy/scripts/backup.sh >> /home/ubuntu/backup.log 2>&1` |
| Xem RAM | `free -m` (xem cột swap), `docker stats --no-stream` |
| Xem hàng đợi RabbitMQ | `docker compose -f docker-compose.prod.yml exec rabbitmq rabbitmqctl list_queues name messages consumers` |
| RabbitMQ UI (mặc định tắt để tiết kiệm ~35 MB) | Bật: `docker compose -f docker-compose.prod.yml exec rabbitmq rabbitmq-plugins enable rabbitmq_management`, rồi `ssh -L 15672:127.0.0.1:15672 ubuntu@<IP>` và mở http://localhost:15672 (user `app`, mật khẩu `RABBITMQ_PASSWORD`). Tắt lại: `... rabbitmq-plugins disable rabbitmq_management` |
| Tạm tắt cho đỡ tốn | Stop instance trong console. Lưu ý IP public đổi sau khi start lại, phải sửa `.env` và Vercel |

## 7. Chạy stack microservice trên máy dev (Windows)

Stack chạy hoàn toàn tách biệt: Postgres, RabbitMQ và Redis đều nằm trong Docker. Chỉ Supabase Auth và Storage là dùng chung với bản thật. Yêu cầu: Docker Desktop, Node, Git Bash, đang ở nhánh `feat/microservice-split`, và đã có `backend/.env` cùng `ai-service/.env`.

```powershell
.\deploy\scripts\local.ps1 up              # lần đầu: tự tạo deploy/.env.local-test, build image, in các URL
.\deploy\scripts\local.ps1 import          # chép dữ liệu thật từ Supabase vào DB local (chỉ đọc Supabase)
.\deploy\scripts\local.ps1 frontend        # Next.js trỏ vào gateway local, mở http://localhost:3000
.\deploy\scripts\local.ps1 status
.\deploy\scripts\local.ps1 logs core-service
.\deploy\scripts\local.ps1 stop            # tắt, giữ dữ liệu
```

Nếu PowerShell chặn script, chạy kèm `powershell -ExecutionPolicy Bypass -File .\deploy\scripts\local.ps1 up`.

| Gì | Ở đâu |
|---|---|
| API qua gateway | http://127.0.0.1:8088/api |
| interview-service | http://127.0.0.1:8089 |
| RabbitMQ UI | http://127.0.0.1:15673 (user `app`, mật khẩu `RABBITMQ_PASSWORD` trong `deploy/.env.local-test`) |
| Postgres | `127.0.0.1:5434`, user `postgres`; các DB `core_db`, `billing_db`, `notification_db` |

**Không được làm trên nhánh này:**
- Không chạy `npm run start:dev`/`start:prod` trong `backend/` với `backend/.env` đang trỏ vào Supabase thật, vì core mới sẽ ghi vào DB production và `start:prod` còn chạy migration.
- Không dùng `docker compose ... down -v`, vì lệnh này xoá dữ liệu local.
- Không merge vào `main` khi production còn chạy trên Render. Ngày 24/11 đã xảy ra sự cố vì merge vào `main`; xem commit revert `7d77b8e`.

## 8. Nếu thiếu RAM

Dấu hiệu: `free -m` cho thấy swap dùng trên ~500 MB kéo dài, hoặc có container bị restart. Kiểm tra container nào bị giết vì hết RAM:

```bash
docker inspect -f '{{.Name}} oom={{.State.OOMKilled}} restarts={{.RestartCount}}' $(docker ps -aq)
```

Xử lý theo thứ tự:
1. Tạm dừng thứ không cần khi demo, ví dụ `docker compose -f docker-compose.prod.yml stop interview-service` nếu không demo phỏng vấn AI.
2. Thêm máy `t4g.small` thứ hai trong **cùng AZ** (traffic qua IP private miễn phí) và chuyển `ai-service` sang đó. ai-service chỉ cần RabbitMQ và Supabase, còn core gọi nó qua `AI_SERVICE_URL`. Phải mở cổng RabbitMQ (5672) trên IP private của máy 1 và cổng 8000 của máy 2 trong Security Group. Thêm khoảng 24–48 USD đến hết tháng 12. Cấu hình này chưa viết sẵn, làm khi cần.

Lưu ý: t4g là loại CPU burstable. Đủ cho demo; nếu tải CPU cao kéo dài thì máy chậm đi hoặc bị tính thêm một khoản nhỏ.

## 9. Sau khi bảo vệ (hết 31/12)

Làm lần lượt:

1. Chạy `backup.sh` lần cuối và tải dump về.
2. **Terminate** EC2, xoá EBS volume còn lại (nếu có), xoá snapshot.
3. Release Elastic IP (nếu đã tạo) và xoá bucket S3.
4. Xem Billing → Bills để chắc chắn không còn dịch vụ nào chạy.
