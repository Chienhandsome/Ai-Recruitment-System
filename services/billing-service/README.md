# billing-service

Microservice thứ hai tách khỏi core. Sở hữu 5 bảng trong database riêng `billing_db`:
`service_packages`, `package_orders`, `payment_transactions`, `package_entitlements`, `package_usage_logs`.

## Ranh giới với core

| Ở billing-service | Ở lại core-service | Lý do |
|---|---|---|
| Gói dịch vụ, đơn hàng, thanh toán PayOS/mock | | Dữ liệu tài chính |
| Quyền lợi gói (features, quota còn lại), lịch sử dùng quota | | Trạng thái gói |
| | Luật hạn mức tin tuyển dụng, ẩn tin khi đủ ứng viên | Cần đếm `job_postings`, `applications` (dữ liệu core) |
| | Talent pool (`/api/billing/talent-pool/*`), bảng `cv_unlocks` | Tìm kiếm trên hồ sơ ứng viên; `cv_unlocks` là quyền truy cập hồ sơ |
| | Bảo hành (`warranty_claims`) | Thuộc domain hợp đồng |

Core giữ `entitlement_id` (trong `cv_unlocks`, `candidate_jd_fit_analyses`, `candidate_profiles`) dưới dạng ID thuần, **không FK**.

## Giao tiếp

```
                 đồng bộ (HTTP nội bộ, x-internal-token)
core  ── GET  /api/internal/billing/entitlements/effective ─────►  billing
core  ── POST /api/internal/billing/quota/consume | refund ────►  billing   (idempotent theo requestId)
core  ── GET  /api/internal/billing/packages | orders ─────────►  billing   (trang admin)
billing ── GET /api/internal/billing-context/:userId ──────────►  core      (vai trò, hồ sơ, số tin)

                 bất đồng bộ (RabbitMQ)
core  ── outbox: billing.quota.credit.requested.v1 ────────────►  billing   (hoàn credit bảo hành)
billing ── billing.entitlement.changed.v1 ─────────────────────►  core      (xoá cache, đồng bộ trạng thái tìm việc)
```

### Các quyết định thiết kế

- **Facade ở core**: `EntitlementsService` giữ nguyên tên hàm, gọi billing qua HTTP, cache 15 giây. Billing phát `entitlement.changed` sau khi kích hoạt gói / trừ / hoàn quota để core xoá cache ngay.
- **Lỗi giữ nguyên thông báo**: `BillingClient` ném lại đúng status và message của billing (403 "Đã hết lượt…"), người dùng thấy như trước.
- **Mở khoá CV (saga)**: trừ quota ở billing trước (requestId cố định `cv-unlock:<hr>:<candidate>` → bấm nhiều lần chỉ trừ 1 lần), rồi ghi `cv_unlocks` ở core; core lỗi thì hoàn quota.
- **Thử lại sau khi đã hoàn quota**: cùng requestId mà bản ghi cũ đang `REFUNDED` thì bị trừ lại (trước đây được dùng miễn phí).
- **Hiển thị trong kho ứng viên**: bỏ phép join sang `package_entitlements`; dùng `jobSeekingUntil`/`jobSeekingEntitlementId` của core, được cập nhật từ event `entitlement.changed`.
- **Bảo hành**: core kiểm tra gói còn hiệu lực rồi ghi lệnh hoàn credit vào outbox trong cùng transaction duyệt; billing áp dụng idempotent (`warranty:<claimId>`).

## API công khai (qua gateway, đường dẫn không đổi)

`GET /api/billing/packages`, `GET /api/billing/me`, `POST|GET /api/billing/orders`, `GET /api/billing/orders/check-status`, `GET /api/billing/orders/:id`, `POST /api/billing/orders/:id/checkout`, `POST /api/billing/orders/:id/mock-pay`, `GET /api/billing/transactions`, `POST /api/billing/webhook/payos`.

## Chạy local

1. Database: `docker compose exec postgres sh /docker-entrypoint-initdb.d/01-service-databases.sh` (tạo `billing_db` trên volume đã có).
2. `docker compose up -d --build billing-service gateway`
3. Seed gói: `DATABASE_URL=postgresql://billing_svc:billing_svc@127.0.0.1:5433/billing_db npm run seed:packages`
4. `backend/.env` thêm: `BILLING_SERVICE_URL=http://127.0.0.1:3020`.

## Chuyển dữ liệu từ core

Tên bảng/cột giữ nguyên nên copy thẳng (đúng thứ tự vì có FK nội bộ):

```bash
pg_dump "$CORE_DATABASE_URL" --data-only \
  -t public.service_packages -t public.package_orders -t public.payment_transactions \
  -t public.package_entitlements -t public.package_usage_logs > billing-data.sql
psql "postgresql://billing_svc:<password>@127.0.0.1:5433/billing_db" -f billing-data.sql
```

Sau khi xác nhận, một migration sau của core sẽ drop 5 bảng cũ. Các script vận hành cũ (`scripts/sync-*-payos.js`, `check-pechin-billing.js`) đã chuyển vào `scripts/` của service này và cần trỏ `DATABASE_URL` vào `billing_db`.
