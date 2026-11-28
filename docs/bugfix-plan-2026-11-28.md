# Plan sửa lỗi SmartRecruit AI — vòng test 28/11/2026

Nguồn: `tong-hop-loi-smartrecruit-ai-cho-claude.md`. Đã đối chiếu trên nhánh `feat/microservice-split` (`9c4dbc4`).
Mỗi đợt = 1 nhánh/PR nhỏ, test lại trên bản Vercel + EC2 trước khi sang đợt sau.

## Phát hiện khi đối chiếu code (khác báo cáo)

| Lỗi | Báo cáo nói | Code cho thấy |
|---|---|---|
| (25) Không lên lịch vòng 2 | Nút chỉ hiện khi danh sách trống | Nút "Lên lịch mới" (`CandidateScoringWorkspace.tsx:2076`) chỉ hiện khi `currentStage ∈ {SHORTLISTED, INTERVIEW_SCHEDULED, INTERVIEWED}`, **không phụ thuộc danh sách**. Đơn test đã sang Offer/hợp đồng nên nút ẩn. Đây là chặn theo giai đoạn, không phải thiếu nút. |
| (24) Mock interview `{"detail":"Not Found"}` | Route `?launch=` có thể thiếu | `{"detail":"Not Found"}` là lỗi của **FastAPI**. interview-web là trang tĩnh, route `?launch=` có trong `interview-web/app.js`. Vậy host `ai-recruitment-system-1har.onrender.com` đang chạy một app Python (deploy nhầm service), không phải trang tĩnh. Backend trừ quota **sau** khi tạo phiên thành công (`candidate-insights.service.ts:333`), nên nó không biết trang mở lỗi. |
| (6) Nhãn trạng thái | Không nhất quán | Backend dùng "Đạt yêu cầu hồ sơ" (`applications.service.ts:1231`, `applications.consumer.ts:351`), frontend dùng "Đã qua vòng hồ sơ" (`lib/application-stage.ts:6`). Hai bảng nhãn riêng. |
| (3) Đặt lại bộ lọc | Code trông đúng | Form dùng input uncontrolled `defaultValue`; khi điều hướng client-side Next.js giữ component nên `defaultValue` không áp lại. Cần `key` theo query + kiểm tra vì sao URL không đổi. |
| (18) PDF 401 | Regex thiếu `download-pdf` | Đúng: `CONTRACT_PDF_PROTECTED_PATH_RE` ở `lib/dispute-api.ts:327`. |
| V3 Footer link chết | `href="#"` | Đúng: `components/layout/public-footer.tsx` có nhiều `href="#"`. |

---

## Đợt 0 — Hạ tầng, không sửa code (làm ngay)

**(24a) Phòng mock interview trên Render**
1. Vào Render kiểm tra service `ai-recruitment-system-1har`: phải là **Static Site** build từ `interview-web/` (`build-config.js` nướng `INTERVIEW_WEB_API_URL=https://interview.54-153-197-158.sslip.io`). Nếu đang là Web Service Python thì tạo lại đúng loại.
2. Kiểm tra `curl https://ai-recruitment-system-1har.onrender.com/` trả HTML; `curl https://interview.<ip>.sslip.io/v1/public/launch/<token>` trả JSON hợp lệ.
3. Trên EC2: `INTERVIEW_WEB_ORIGIN` và `INTERVIEW_CORS_ORIGINS` khớp URL Render.
4. Hoàn 1 lượt mock interview đã trừ nhầm cho tài khoản ứng viên test (SQL tay trên billing DB).

---

## Đợt 1 — Lỗi Cao, sửa nhỏ (1 PR)

| # | Sửa | File |
|---|---|---|
| (18) | Thêm `download-pdf` vào regex: `[^/]+\/(?:template-pdf\|download-pdf\|scan-page\/\d+)`. Kiểm tra nút phía HR cũng đi qua hàm tải có token và báo lỗi khi thất bại. | `frontend/src/lib/dispute-api.ts:327` |
| (1) | Validate client (zod/form): tiêu đề, mô tả bắt buộc; `salaryMin ≤ salaryMax`. Server: thêm `@IsNotEmpty` + custom validator min≤max trong DTO tạo/sửa tin. | form tạo tin recruiter + `backend/src/modules/jobs/dto/*` |
| (2) | Form sửa tin load `job.skills` vào state ban đầu; khi lưu chỉ thay danh sách kỹ năng nếu người dùng đã đụng vào. | form sửa tin recruiter |
| (25) | Quyết định: cho phép "Lên lịch mới" ở mọi giai đoạn trước `HIRED/REJECTED/WITHDRAWN` hay giữ chặn sau Offer? Đề xuất: giữ chặn sau Offer, nhưng khi bị chặn thì hiện nút mờ + tooltip "Đơn đã sang giai đoạn Offer". Kiểm tra backend `POST /interviews` có cùng điều kiện. Trang Lịch phỏng vấn: thêm nút "Tạo lịch" mở chọn đơn. | `CandidateScoringWorkspace.tsx:2076`, interviews service backend |

## Đợt 2 — Lỗi Cao còn lại: mock interview quota (ĐÃ LÀM)

Cách đã làm: sau khi trừ quota, lưu `quotaRequestId` vào `config` của phiên. Mỗi lần liệt kê phiên, phiên chưa bắt đầu và đã hết hạn sẽ được hoàn lượt (đánh dấu `quotaRefunded`). Lượt đã trừ nhầm từ trước (không có `quotaRequestId`) vẫn cần hoàn tay bằng SQL.

**(24b)** Chuyển việc trừ quota sang lúc ứng viên **thực sự bắt đầu** phiên (verify OTP/ `begin` thành công ở interview-service), hoặc giữ trừ lúc tạo nhưng hoàn lượt nếu phiên hết hạn mà chưa bắt đầu câu nào. Đề xuất cách 2 (ít đụng interview-service): job định kỳ trong billing/backend quét phiên `CREATED` quá hạn → `refundQuota` (dùng cùng `requestId` để idempotent).
File: `backend/src/modules/candidate-insights/candidate-insights.service.ts`, `entitlements.service.ts`, interview-service.

## Đợt 3 — Luồng Offer → hợp đồng (Trung bình, 1 PR)

| # | Sửa |
|---|---|
| (17) | Khi gửi hợp đồng: chuyển stage đơn sang `CONTRACT_SENT` (hoặc stage hợp đồng hiện có trong enum), ghi activity log. |
| (22) | Trang đơn ứng viên: nếu có hợp đồng `SENT` thì hiện "Hợp đồng đã được gửi" + link `/candidate/contracts`. Phụ thuộc (17). |
| (21) | Hợp đồng "In ký tay/scan": thêm nút "Tôi đã xem và đồng ý ký" (ghi nhận `candidateAcknowledgedAt`), ghi rõ "ký ngoài ứng dụng". Thẻ thống kê lấy nhãn theo `signingMethod` thay vì cố định "Chờ bạn ký số". |
| (19) | Preview hợp đồng render từ dữ liệu form đang soạn (truyền payload hiện tại vào API preview), không dùng template mẫu. |
| (15) | Activity log: lấy `toStage` từ stage mới chứ không phải stage cũ (kiểm tra chỗ ghi log khi ứng viên chấp nhận Offer). |
| (16) | Offer mặc định `workingModel` từ tin đăng; bắt buộc ô liên hệ HR (client + DTO). |
| (14) | Phát notification cho HR khi gửi Offer (và soát các event: chấp nhận/từ chối Offer, gửi hợp đồng). Event đi qua notification-service, nên kiểm tra publisher trong backend + consumer trong `services/notification-service`. |
| (20) | Dashboard HR "Việc cần xử lý": đếm Offer được chấp nhận chưa tạo hợp đồng; chỉ tiêu tin tăng khi đơn `HIRED`/hợp đồng ký. Cần chốt định nghĩa trước. |

## Đợt 4 — Thời gian & thông báo (Trung bình)

| # | Sửa |
|---|---|
| (11) | Tạo helper chung `formatDateTimeVN()` dùng `Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })`, thay mọi chỗ format tay (nhật ký, thông báo, thẻ offer). Hạn Offer: lưu dạng `DATE` hoặc 23:59 giờ VN, không lưu nửa đêm UTC; hiển thị không cộng thêm ngày. Backend: thông báo dùng cùng helper (đang ra "02:00" UTC). |
| (6) | Một bảng nhãn stage duy nhất: backend trả `stage` code trong payload thông báo, frontend tự dịch bằng `lib/application-stage.ts`; hoặc đồng bộ 2 bảng về cùng chữ. Mở dropdown chuông thì gọi `PATCH /notifications/read-all`. Độ trễ 2–3 phút: kiểm tra log RabbitMQ consumer của notification-service trên EC2 (prefetch, retry delay) và SSE có bị proxy buffer không (`X-Accel-Buffering: no`). |

## Đợt 5 — Tính năng thiếu (Trung bình)

| # | Sửa |
|---|---|
| (5) | Bảng `SavedJob(candidateId, jobId, createdAt)` + `POST/DELETE /candidate/saved-jobs/:jobId`, `GET /candidate/saved-jobs`; `BookmarkButton` gọi API, trạng thái ban đầu lấy từ server; trang `/candidate/saved-jobs` + mục trong nav. |
| (8) | Workspace chấm điểm: thêm link "Xem/Tải CV gốc" cho đơn ứng tuyển (ứng viên đã nộp CV cho tin này nên không cần mở khóa). Backend trả signed URL của resume gắn với application. |
| (3) | Thêm `key={JSON.stringify(query)}` cho form lọc; debug trên trình duyệt vì sao click "Đặt lại" không đổi URL (có thể bị overlay chặn hoặc Link nằm trong form submit). |
| V5 | Thêm trường `benefits` (Quyền lợi) vào model Job (migration), DTO, form bước 2, trang chi tiết tin. |
| V3 | Sửa các `href="#"` trong `public-footer.tsx`; "Bảng giá dịch vụ" trỏ tới trang bảng giá công khai mới (`/pricing`) đọc danh sách gói từ billing-service, thêm vào navbar trang chủ. |
| V1, V2 | Thiết kế lại trang xác minh: hướng dẫn giấy tờ, các bước, trạng thái/lịch sử nộp, nút chọn file tiếng Việt (input ẩn + label). V2 thêm layout recruiter (sidebar) và CTA "Liên kết doanh nghiệp" khi chưa có công ty. |
| V4 | Cần Chiến quyết định có chặn tạo tin khi chưa xác minh doanh nghiệp. Tối thiểu: bỏ fallback "Công ty ABC", dùng tên công ty thật hoặc chặn gửi duyệt khi chưa có tên công ty. |

## Đợt 6 — Lỗi nhỏ / hiển thị (gom 1 PR)

- (7) Hộp xác nhận trước "Tạo kế hoạch nhiều vòng".
- (13) Form sửa lời nhắn chào mừng load đủ nội dung đã lưu.
- (23) Format tiền `Intl.NumberFormat('vi-VN')` → "25.000.000 ₫/tháng"; tên công ty thật + mã tin trên trang chi tiết (cùng gốc với V4).
- V6 Ô nhập kỹ năng lọc danh sách gợi ý theo chữ gõ.
- Phần 4: form chấm điểm phỏng vấn để trống nhận xét; thẻ lịch hiện tên/email ứng viên; skeleton thay cho "(0) Chưa có lịch" lúc tải; ô đồng ý "Tìm việc chủ động" giữ trạng thái sau khi lưu; nhãn ACTIVE ở billing; parse học vấn thiếu tháng bắt đầu; admin dashboard đếm người dùng/kỹ năng nhất quán; số marketing trang chủ lấy từ API.
- SENIOR vs JUNIOR level fit 100/100: kiểm tra logic chấm level trong `ai-service`.

## Quyết định đã chốt (Chiến, 28/11/2026)

1. **(25)** Giữ chặn lên lịch sau Offer. Nút "Lên lịch mới" vẫn hiện nhưng mờ, kèm dòng "Đơn đã sang giai đoạn Offer". Backend `POST /interviews` chặn cùng điều kiện. Trước Offer thì luôn cho thêm vòng.
2. **V4** Cho tạo bản nháp khi chưa xác minh doanh nghiệp; **chặn "Gửi duyệt"** (client + server) khi tài khoản chưa liên kết công ty có tên thật, hiện CTA tới trang xác minh. Bỏ fallback "Công ty ABC".
3. **V7** Đổi hero dashboard ứng viên sang nền sáng (trắng/xanh nhạt), đưa vào Đợt 6.
4. **(20)** "Việc cần xử lý" = tổng 3 nhóm, mỗi nhóm có link lọc: (a) đơn mới chưa xem/chấm, (b) Offer đã chấp nhận nhưng chưa tạo hợp đồng, (c) buổi phỏng vấn đã qua giờ nhưng chưa đánh dấu/chấm. Không tính dời lịch/tranh chấp.

## Điều tra riêng

**Kết luận V8 (đã điều tra, không phải lỗ hổng):** Supabase Auth giữ một phiên duy nhất trong cookie của mỗi trình duyệt (`frontend/src/lib/supabase/proxy.ts`). Đăng nhập admin ở `/admin/login` trên cùng Chrome profile đã ghi đè phiên ứng viên, nên các trang sau đó bị đưa về Admin Portal. Khi test nhiều vai, dùng profile/trình duyệt riêng cho mỗi vai. Không cần sửa code.

- **V8 phiên ứng viên bị đẩy sang Admin**: kiểm tra admin login lưu token ở đâu (cookie/localStorage chung key với ứng viên?) và middleware chọn role theo token nào. Tái hiện: đăng nhập admin ở `/admin/login`, rồi tab khác đăng nhập ứng viên. Nếu dùng chung storage key thì tách key hoặc khi đăng nhập vai mới thì xóa phiên cũ. Mức rủi ro bảo mật: cần làm sớm (đợt 1–2).

## Test lại sau khi sửa

- Sau (25)/tạo đơn mới ở giai đoạn SHORTLISTED: tạo lịch PENDING → test lại (9) xác nhận/dời lịch, (10) dashboard + Lời mời, (12) link họp.
- Sau đợt 0: mở phòng mock interview, kiểm tra quota.
- Phần 6 của báo cáo (SmartCA, PayOS sandbox, nhóm Free) giữ nguyên danh sách.
- Không xóa dữ liệu test ở Phần 7 cho tới khi xong các đợt.

## Không sửa

(4) điểm AI ẩn phía ứng viên, tab "Dành cho bạn" 0 vị trí, phân quyền gói Free/Pro, "Việc làm mới nhất" trống, luồng chờ admin duyệt tin.

---

## Trạng thái thực hiện (cập nhật 28/11/2026, commit local, chưa push)

**Đã sửa trong code:** (1)(2)(3)(5)(6 phần nhãn + đánh dấu đã đọc)(7)(8)(11)(13)(14)(15)(16)(17 qua nhật ký)(18)(19)(20)(21 nhãn)(22)(23)(24b hoàn quota)(25 theo quyết định)
V1, V2, V3, V4, V5 (backend đã có `benefits`, form thiếu ô nhập), V6, V8 (không phải lỗi). Một số mục Phần 4: ghi chú chấm phỏng vấn không còn tự điền ghi chú cũ.

**Việc cần làm tay / kiểm tra thêm:**
- Đợt 0: tạo project Vercel cho `interview-web`, đổi `INTERVIEW_WEB_ORIGIN` / `INTERVIEW_CORS_ORIGINS` trên EC2, hoàn tay 1 lượt mock interview bị trừ nhầm.
- **Migration mới `20261128230000_add_saved_jobs`**: chạy `prisma migrate deploy` trên EC2 trước khi dùng tính năng lưu việc làm. Có `prisma generate` lại sau khi pull.
- (6) độ trễ thông báo 2–3 phút: chưa tìm ra nguyên nhân trong code (consumer prefetch 10, chuông poll 30s). Cần xem log RabbitMQ/notification-service trên EC2 khi tái hiện.
- (9)(10)(12): test lại bằng đơn mới ở giai đoạn "Đã qua vòng hồ sơ" với lịch PENDING.
- (17): giữ nguyên stage OFFERED (không thêm enum stage mới để tránh migration lớn); trạng thái hợp đồng hiện qua nhật ký và Cổng Hợp đồng.
- V7: mã nguồn dashboard ứng viên hiện đã là nền sáng; nếu bản deploy vẫn đen thì do bản build cũ.
- V4 mới chặn ở bước "Gửi duyệt"; chưa tìm ra nơi sinh chữ "Công ty ABC" (có trong `seed.ts`, nên kiểm tra dữ liệu DB test).
- Chưa làm: nhãn ACTIVE ở billing, parse học vấn thiếu tháng, đếm người dùng/kỹ năng ở admin, số marketing trang chủ, "Gợi ý cải thiện CV", level fit SENIOR/JUNIOR (cần xem `ai-service`), thẻ lịch phỏng vấn thiếu tên ứng viên.
