# Deploy lên AWS (1 máy EC2)

Toàn bộ backend chạy trên **một EC2 `t4g.medium`** bằng Docker Compose. Frontend và interview-web giữ trên Vercel. Supabase chỉ còn dùng cho **Auth + Storage**. Dữ liệu nằm trong Postgres trên EC2, mỗi service một database.

```
Vercel (Next.js) ──HTTPS──► Caddy :443 (api.<ip>.sslip.io)
                              ├─ /api/notifications/* ─► notification-service ─► notification_db
                              ├─ /api/billing/*       ─► billing-service      ─► billing_db
                              └─ /api/*               ─► core-service         ─► core_db
interview-web ──HTTPS──► Caddy (interview.<ip>.sslip.io) ─► interview-service
core ◄──RabbitMQ (outbox / events)──► notification, billing, ai-service
```

## Chi phí (trừ vào credit)

| Thành phần | ~USD/tháng |
|---|---|
| EC2 t4g.medium on-demand | ~24–27 |
| EBS gp3 30 GB | ~2,4 |
| IPv4 public | ~3,6 |
| S3 backup | < 0,1 |

Không dùng (đắt): NAT Gateway, ALB, RDS, EKS, Elastic IP không gắn máy.

## 0. Trước khi tạo máy

1. **Billing → Budgets**: tạo budget 25 USD/tháng, cảnh báo email ở 20/50/80%.
2. Chọn region gần (Singapore `ap-southeast-1`).

## 1. Tạo EC2

- AMI: **Ubuntu Server 24.04 LTS (arm64)**, type **t4g.medium**, ổ **gp3 30 GB**.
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

Script làm các việc sau:

1. Build image và chạy migration của từng service.
2. Copy dữ liệu từ Supabase: chỉ **đọc** Supabase, và chỉ copy những bảng mà DB đích có.
3. Bật toàn bộ stack.

Hệ thống mới chưa có dữ liệu cũ thì bỏ qua bước này, chạy `bash scripts/deploy.sh`.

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
| RabbitMQ UI | `ssh -L 15672:127.0.0.1:15672 ubuntu@<IP>` rồi mở http://localhost:15672 |
| Tạm tắt cho đỡ tốn | Stop instance trong console. Lưu ý IP public đổi sau khi start lại, phải sửa `.env` và Vercel |

## 7. Chạy thử stack production trên máy dev

```bash
cd deploy
# tạo .env.local-test (giống .env.prod.example, domain để trống)
docker compose -f docker-compose.prod.yml -f docker-compose.local-test.yml --env-file .env.local-test up -d --build
curl http://localhost:8088/api/health
```

## 8. Sau khi bảo vệ (hết 31/12)

Làm lần lượt:

1. Chạy `backup.sh` lần cuối và tải dump về.
2. **Terminate** EC2, xoá EBS volume còn lại (nếu có), xoá snapshot.
3. Release Elastic IP (nếu đã tạo) và xoá bucket S3.
4. Xem Billing → Bills để chắc chắn không còn dịch vụ nào chạy.
