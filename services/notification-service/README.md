# notification-service

Microservice đầu tiên tách khỏi backend (core-service). Sở hữu **duy nhất** bảng `notifications` trong database riêng `notification_db`.

## Luồng hoạt động

```
core-service                         RabbitMQ                          notification-service
─────────────                        ────────                          ────────────────────
transaction nghiệp vụ
  └─ INSERT outbox_events  ──relay──► notifications.create.requested.v1 ──► INSERT notifications
     (cùng transaction)     (2 giây)   notifications.purge-by-application   (bỏ trùng theo eventKey)
                                       .requested.v1                         └─ đẩy tín hiệu SSE

frontend ──► gateway /api/notifications/*  ──────────────────────────────────► REST + SSE
core     ──► GET /api/internal/notifications/unread-summary (x-internal-token) ─► số chưa đọc
```

- **Không có FK** sang database khác: `recipientUserId` (id user Supabase) và `applicationId` chỉ là tham chiếu.
- **Idempotent**: cùng `eventKey` không tạo 2 thông báo, nên RabbitMQ gửi lại cũng an toàn.
- **Realtime**: `GET /api/notifications/stream` (Server-Sent Events) thay cho Supabase Realtime.
- **Lỗi xử lý**: thử lại 3 lần, sau đó chuyển vào hàng `notification_service.commands.dead`.

## API

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/api/notifications?status=&page=&limit=` | Danh sách của user đăng nhập |
| GET | `/api/notifications/unread-count` | Badge |
| GET | `/api/notifications/stream` | SSE, header `Authorization: Bearer <token>` |
| PATCH | `/api/notifications/:id/read` | |
| PATCH | `/api/notifications/read-all` | |
| PATCH | `/api/notifications/application/:applicationId/read` | |
| GET | `/api/internal/notifications/unread-summary?userId=` | Chỉ trong mạng Docker, header `x-internal-token` |
| GET | `/api/health` | Health check |

## Chạy local

1. Bật Docker Desktop.
2. Ở thư mục gốc: `cp .env.example .env` rồi điền `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `INTERNAL_SERVICE_TOKEN`.
3. Thêm vào `backend/.env`:
   ```
   NOTIFICATION_SERVICE_URL=http://127.0.0.1:3010   # 127.0.0.1, không dùng localhost (Node 22 ưu tiên IPv6 ::1)
   INTERNAL_SERVICE_TOKEN=<giống .env gốc>
   ```
4. Chạy migration cho backend (tạo bảng `outbox_events`): `cd backend && npx prisma migrate deploy`.
5. Khởi động hạ tầng + service: `docker compose up -d --build postgres rabbitmq redis notification-service gateway`.
6. Chạy backend trên máy: `cd backend && npm run start:dev` (cổng 3001).
7. Frontend trỏ vào gateway: `NEXT_PUBLIC_API_URL=http://localhost:8080/api`.

## Chuyển dữ liệu thông báo cũ

Bảng mới giữ nguyên tên cột với bảng `notifications` trong database core, nên có thể copy thẳng:

```bash
pg_dump "$CORE_DATABASE_URL" --data-only --table=public.notifications --column-inserts > notifications.sql
psql "postgresql://notification_svc:<password>@localhost:5433/notification_db" -f notifications.sql
```

Sau khi xác nhận dữ liệu đã sang đủ, bảng `notifications` trong core không còn được ghi nữa (chỉ còn xoá dòng cũ khi xoá hồ sơ) và sẽ bị drop ở một migration sau.

## Test

```bash
npm install
npm test
```
