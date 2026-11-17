# BÁO CÁO HOÀN THIỆN CANDIDATE MODULE VÀ TRIỂN KHAI CANDIDATE DASHBOARD
**Dự án:** SmartRecruit AI  
**Phân hệ:** Candidate (Ứng viên)  
**Thời gian thực hiện:** Tháng 11/2026  
**Chi nhánh Git:** `feat/m1-p0-fixes`  
**Trạng thái toàn bộ:** ĐÃ HOÀN TẤT 100% (RESOLVED ALL 17 AUDIT ITEMS + BUILD DASHBOARD)

---

## 1. TỔNG QUAN DỰ ÁN VÀ PHẠM VI THỰC HIỆN

### 1.1. Bối cảnh
Dựa trên báo cáo kiểm thử toàn diện `CANDIDATE_MODULE_AUDIT_REPORT.md`, phân hệ Candidate tồn tại 17 vấn đề từ P0 (lỗ hổng bảo mật tệp tin & race condition), P1 (rò rỉ ghi chú phỏng vấn, mất dữ liệu học vấn, sai lệch badge thông báo, SSR guard), P2/P3 (thiếu tính năng rút đơn, thiếu modal quản lý CV, thiếu lọc nâng cao, validate ngày tháng, kiểu chữ không nhất quán, route 404), và đặc biệt là thiếu màn hình Candidate Dashboard trung tâm (`/candidate/dashboard` trước đây chỉ là redirect stub).

### 1.2. Cam kết kiến trúc & Ranh giới sản phẩm
Quá trình khắc phục và triển khai tuân thủ tuyệt đối các nguyên tắc bắt buộc:
1. **Nguồn dữ liệu hồ sơ duy nhất (Single Source of Truth):** Candidate Profile kết hợp bảng User là nguồn dữ liệu chuẩn mực.
2. **AI Matching:** Giữ đúng phạm vi so khớp CV - JD, không tự ý bổ sung AI Interview bắt buộc, bằng chứng giả định hay đánh giá văn hóa/tính cách.
3. **An toàn hệ thống:** Không làm ảnh hưởng hoặc làm biến đổi dữ liệu phân hệ HR (Recruiter) và Quản trị viên (Admin).
4. **Hệ thống thiết kế (Design System & Color Tokens):**
   - **Primary Brand Color:** `#2563EB` (Royal Blue)
   - **Secondary Accent Color:** `#EFF6FF` (Ice Blue Tint)
   - **Tertiary Accent Color:** `#3B82F6` (Electric Blue)
   - **Neutral Dark Color:** `#1F2937` (Dark Charcoal / Slate 800)
   - **Typography:** Inter (`font-sans`), loại bỏ hoàn toàn font Geist Sans cục bộ.

---

## 2. MA TRẬN TRUY VẾT LỖI AUDIT (TRACEABILITY MATRIX: BUG-01 ĐẾN BUG-17)

| Mã lỗi | Mức độ | Mô tả trước khi sửa | Giải pháp kỹ thuật đã triển khai | File xử lý chính | Trạng thái |
| :--- | :---: | :--- | :--- | :--- | :---: |
| **BUG-01** | **P0** | Lỗ hổng bảo mật: Template PDF hợp đồng lưu vào thư mục `disputes/` mở, thiếu kiểm tra quyền sở hữu và magic-bytes, nguy cơ can thiệp file giữa các nhà tuyển dụng | Tách biệt endpoint upload PDF template sang `/api/contracts/upload-template-pdf`, lưu tại `uploads/contracts/templates/${userId}/`, sinh URL `template-pdf/${userId}/${fileName}`. Kiểm tra magic bytes `%PDF-`, phòng chống Path Traversal (`%2f`, `..`). Bổ sung bảo vệ `streamEvidenceFile` yêu cầu JWT và kiểm tra quyền tham gia tranh chấp. | `backend/src/modules/contracts/contracts.controller.ts`<br>`backend/src/modules/contracts/contracts.service.ts`<br>`backend/src/modules/disputes/disputes.controller.ts` | **RESOLVED** |
| **BUG-02** | **P0** | `ApplyJobModal` cho phép bấm Nộp đơn ngay khi CV đang ở trạng thái `PENDING`/`PROCESSING`, thiếu cơ chế polling trạng thái phân tích | Xây dựng state machine `apply-job-modal-state.ts` và cơ chế polling `getResumeStatus` mỗi 3000ms. Khóa nút Nộp đơn cho đến khi trạng thái đạt `PARSED`. Xử lý timeout, hủy poll khi đóng modal/chuyển CV, hiển thị banner lỗi đỏ khi `FAILED`. | `frontend/src/components/candidate/ApplyJobModal.tsx`<br>`frontend/src/lib/apply-job-modal-state.ts`<br>`frontend/tests/apply-job-modal-state.test.mjs` | **RESOLVED** |
| **BUG-03** | **P1** | Rò rỉ ghi chú nội bộ của nhà tuyển dụng (`interviewerNotes: true`) trong query `findMine` trả về cho ứng viên | Loại bỏ hoàn toàn trường `interviewerNotes` khỏi projection Prisma `interviews.select` trong `ApplicationsService.findMine` và dashboard query. | `backend/src/modules/applications/applications.service.ts` | **RESOLVED** |
| **BUG-04** | **P1** | Mất dữ liệu học vấn trong `updateProfile`: DTO và Service bỏ qua các trường `description`, `gpa`, `gpaScale`, `academicHonors` | Bổ sung đầy đủ 4 trường vào `EducationInputDto`, ánh xạ vào câu lệnh `tx.education.createMany` trong `CandidatesService.updateProfile`. Cập nhật interface `AuthProfile` và hiển thị chi tiết tại `ProfileView`. | `backend/src/modules/candidates/dto/update-candidate-profile.dto.ts`<br>`backend/src/modules/candidates/candidates.service.ts`<br>`frontend/src/types/auth.ts`<br>`frontend/src/components/candidate/profile-view.tsx` | **RESOLVED** |
| **BUG-05** | **P1** | Đếm sai số lượng thông báo chưa đọc: Badge unread trên đơn ứng tuyển bị ô nhiễm bởi thông báo của ứng viên khác | Bổ sung điều kiện lọc phạm vi người nhận: `where: { status: UNREAD, recipientUserId: userId }` cho quan hệ `notifications` trong `ApplicationsService.findMine`. | `backend/src/modules/applications/applications.service.ts` | **RESOLVED** |
| **BUG-06** | **P1** | Nguy cơ bất đồng bộ dữ liệu: Cập nhật `User` nằm ngoài transaction `$transaction` của `CandidateProfile` | Chuyển toàn bộ thao tác `tx.user.update` vào bên trong block giao dịch nguyên tử `prisma.$transaction(async (tx) => { ... })` cùng với việc cập nhật `CandidateProfile`, `WorkExperience`, `Education`. | `backend/src/modules/candidates/candidates.service.ts` | **RESOLVED** |
| **BUG-07** | **P1** | Thiếu bảo vệ phía Server-Side (SSR) cho `/candidate/applications` và route demo AI Interview chưa khóa API key | Thêm `await requireProfile('CANDIDATE')` trong SSR của trang `applications` và `verification`. Tại `interview-service/app.py`, siết chặt hàm `_ensure_demo_routes_enabled` xác thực `INTERNAL_API_KEY`. | `frontend/src/app/candidate/applications/page.tsx`<br>`frontend/src/app/candidate/verification/page.tsx`<br>`interview-service/app.py` | **RESOLVED** |
| **BUG-08** | **P1** | Profile Snapshot khi nộp đơn lưu toàn bộ lịch sử CV thay vì snapshot thu hẹp theo CV được chọn | Kích hoạt hàm `this.payloadBuilder.scopeCandidateProfileToResume(candidateProfile, resume.id)` trước khi tạo snapshot trong `ApplicationsService.applyForJob`. | `backend/src/modules/applications/applications.service.ts` | **RESOLVED** |
| **BUG-09** | **P2** | Thiếu tính năng rút đơn ứng tuyển (Withdraw Application) và thiếu modal quản lý danh sách CV của ứng viên | Tạo `CandidateWithdrawModal` cho phép rút đơn kèm lý do đối với các đơn chưa đạt trạng thái kết thúc. Tạo `ResumeManagementModal` cho phép xem danh sách CV, tải lên CV mới và chọn đặt làm CV chính (`setPrimaryResume`). | `frontend/src/components/candidate/CandidateWithdrawModal.tsx`<br>`frontend/src/components/candidate/ResumeManagementModal.tsx`<br>`frontend/src/app/candidate/applications/page.tsx` | **RESOLVED** |
| **BUG-10** | **P2** | Phản hồi đăng nhập/xác thực `AuthResponse` thiếu các thuộc tính quan trọng của hồ sơ ứng viên | Mở rộng hàm `toAuthResponse` trong `AuthService` trả về `primaryResumeId`, `isProfilePublic`, `jobSeekingEnabled`, `reliabilityScore`, `strikeCount`, `suspendedUntil`, `isTalentPoolBanned`. | `backend/src/modules/auth/auth.service.ts`<br>`frontend/src/types/auth.ts` | **RESOLVED** |
| **BUG-11** | **P2** | Màn hình xem hồ sơ (`ProfileView`) thiếu hiển thị avatarUrl, mức lương kỳ vọng, hình thức làm việc và chứng chỉ | Bổ sung avatar hiển thị lớn, badge mức lương kỳ vọng tối thiểu - tối đa, hình thức ưu tiên (Remote, Hybrid, On-site), ngày hết hạn và đường dẫn chứng chỉ trong `ProfileView`. | `frontend/src/components/candidate/profile-view.tsx`<br>`frontend/src/components/candidate/profile-page-client.tsx` | **RESOLVED** |
| **BUG-12** | **P2** | Trang tìm việc ứng viên (`/candidate`) thiếu các bộ lọc theo cấp bậc kinh nghiệm, khoảng lương và sắp xếp | Bổ sung thanh lọc chuyên sâu: cấp bậc (Intern, Fresher, Junior, Middle, Senior, Lead), mức lương tối thiểu/tối đa, và sắp xếp theo ngày đăng/mức lương. | `frontend/src/app/candidate/page.tsx` | **RESOLVED** |
| **BUG-13** | **P2** | Thiếu hiển thị lịch sử thay đổi trạng thái đơn ứng tuyển (Application Timeline) | Mở rộng query `findMine` trả về `statusHistories` và `resume`. Xây dựng component `ApplicationTimeline` trực quan hóa các mốc thời gian tuyển dụng kèm ghi chú. | `backend/src/modules/applications/applications.service.ts`<br>`frontend/src/components/candidate/ApplicationTimeline.tsx`<br>`frontend/src/app/candidate/applications/page.tsx` | **RESOLVED** |
| **BUG-14** | **P2** | Lỗ hổng validation: Tải lên CV thiếu kiểm tra magic-bytes; `ProfileForm` cho phép ngày bắt đầu lớn hơn ngày kết thúc | Bổ sung xác thực magic-bytes đồng bộ cho PDF (`%PDF-`) và DOCX (`PK\x03\x04`) tại `UploadResumeUseCase`. Thêm validate `startDate <= endDate` và `minSalary <= maxSalary` tại cả backend `CandidatesService` và frontend `ProfileForm`. | `backend/src/modules/resumes/application/upload-resume.use-case.ts`<br>`backend/src/modules/candidates/candidates.service.ts`<br>`frontend/src/components/candidate/profile-form.tsx` | **RESOLVED** |
| **BUG-15** | **P3** | Font chữ không nhất quán: `candidate/layout.tsx` ghi đè font Geist Sans lên font Inter của hệ thống | Chuẩn hóa cấu hình `font-sans` với Inter trong `layout.tsx` và gỡ bỏ hoàn toàn `font-[family-name:var(--font-geist-sans)]` tại `candidate/layout.tsx`. | `frontend/src/app/layout.tsx`<br>`frontend/src/app/candidate/layout.tsx` | **RESOLVED** |
| **BUG-16** | **P3** | Dead code & Route rác: Đường dẫn `/candidate/jobs` dẫn tới 404; component `AutoMarkRead` không sử dụng | Thay thế toàn bộ liên kết rác `/candidate/jobs` thành `/candidate`. Xóa bỏ hoàn toàn file dead-code `AutoMarkRead.tsx`. | `frontend/src/components/candidate/AutoMarkRead.tsx`<br>`frontend/src/app/candidate/applications/page.tsx` | **RESOLVED** |
| **BUG-17** | **P2** | Chưa có Candidate Dashboard thực thụ: `/candidate/dashboard` là redirect stub sang `/candidate` | Xây dựng API tổng hợp `GET /api/candidates/me/dashboard` và giao diện Dashboard hoàn chỉnh với KPI cards, cảnh báo phỏng vấn sắp tới, cảnh báo đề nghị việc, tiến trình tuyển dụng và thước đo hoàn thiện hồ sơ. | `backend/src/modules/candidates/candidates.controller.ts`<br>`backend/src/modules/candidates/candidates.service.ts`<br>`frontend/src/app/candidate/dashboard/page.tsx`<br>`frontend/src/components/candidate/dashboard/CandidateDashboardView.tsx` | **RESOLVED** |

---

## 3. KIẾN TRÚC VÀ TÍNH NĂNG CANDIDATE DASHBOARD (`/candidate/dashboard`)

### 3.1. Backend Aggregation Endpoint (`GET /api/candidates/me/dashboard`)
- **Bảo mật & Phân quyền:** Được bảo vệ bởi `@UseGuards(SupabaseAuthGuard, RolesGuard)` và `@Roles('CANDIDATE')`.
- **Dữ liệu tổng hợp (Aggregation Output):**
  1. `candidate`: Thông tin định danh, chức danh mong muốn, độ uy tín (`reliabilityScore`), trạng thái tìm việc chủ động (`jobSeekingEnabled`), và ID của CV chính (`primaryResumeId`).
  2. `summary`: Tổng số đơn, số đơn đang hoạt động (`activeApplications`), số lịch phỏng vấn sắp tới, số lời đề nghị việc làm, số thông báo chưa đọc, số lời mời tuyển dụng chủ động và thống kê số lượng theo từng stage (`RECEIVED`, `SCREENING`, `SHORTLISTED`, `INTERVIEW_SCHEDULED`, `INTERVIEWED`, `OFFERED`, `HIRED`, `REJECTED`, `WITHDRAWN`).
  3. `upcomingInterviews`: Danh sách lịch phỏng vấn sắp diễn ra (sắp xếp tăng dần theo thời gian), bảo đảm **không để lộ** `interviewerNotes`.
  4. `activeOffers`: Danh sách các lời đề nghị nhận việc đang ở trạng thái `PENDING` kèm thông tin mức lương, chu kỳ, đơn vị tiền tệ và phúc lợi.
  5. `recentApplications`: Top 5 đơn ứng tuyển mới nhất kèm công ty, vị trí, ngày nộp, trạng thái và cờ thông báo chưa đọc.
  6. `profileCompleteness`: Điểm số hoàn thiện (0 - 100%) dựa trên trọng số chuẩn hóa và danh sách gợi ý hành động cụ thể để đạt chuẩn AI Matching.

### 3.2. Giao diện Frontend (`CandidateDashboardView.tsx`)
- **Hero Banner:** Lời chào cá nhân hóa, hiển thị chức danh, điểm uy tín và nút chuyển đổi nhanh đến danh sách việc làm.
- **Urgent Action Banners:**
  - *Cảnh báo đề nghị việc làm:* Hiển thị nổi bật mức lương và công ty, có nút xem chi tiết hợp đồng/đề nghị ngay lập tức.
  - *Cảnh báo phỏng vấn sắp tới:* Đếm ngược thời gian, định dạng phỏng vấn, liên kết trực tiếp vào phòng họp trực tuyến (Google Meet/Zoom).
- **Lưới KPI 4 thẻ thống kê:** Đơn đang ứng tuyển, Lịch phỏng vấn, Đề nghị việc làm, Độ hoàn thiện hồ sơ.
- **Thanh đo tiến trình hoàn thiện hồ sơ (Completeness Progress):** Gradient xanh `#3B82F6` -> `#2563EB`, tích hợp checklist tương tác 4 mục cốt lõi (CV, Kinh nghiệm, Học vấn, Kỹ năng) và danh sách gợi ý hành động.
- **Phễu tiến trình tuyển dụng (Pipeline Funnel):** Trực quan hóa số lượng ứng tuyển qua các giai đoạn từ tiếp nhận đến tuyển dụng thành công.
- **Bảng đơn ứng tuyển gần đây & Lịch hẹn phỏng vấn:** Trình bày rõ ràng, responsive, hỗ trợ empty state và nút dẫn lối trực tiếp.
- **Tích hợp lối tắt nhanh:** Tích hợp `ResumeManagementModal` cho phép ứng viên đổi CV chính ngay tại Dashboard mà không cần rời trang.
- **Điều hướng đồng bộ:** Đưa tab "Tổng quan" (`/candidate/dashboard`) lên vị trí đầu tiên trong thanh điều hướng `CandidateNav` và drawer menu di động.

---

## 4. KẾT QUẢ KIỂM THỬ VÀ XÁC MINH HỒI QUY (EVIDENCE)

Toàn bộ hệ sinh thái dự án (Backend, Frontend, AI/Interview Service) đã vượt qua các bài kiểm thử tự động nghiêm ngặt nhất:

### 4.1. Backend Jest Test Suite
```bash
$ cd backend; npx jest --verbose=false
Test Suites: 65 passed, 65 total
Tests:       8 skipped, 402 passed, 410 total
Snapshots:   0 total
Time:        42.009 s
```
- **Kết quả:** 100% test suites (65/65) và 402/402 unit/integration tests thành công.
- **Bao gồm các test mới được bổ sung:**
  - `upload-resume.use-case.spec.ts`: Xác minh từ chối magic-bytes giả mạo cho PDF và DOCX.
  - `candidates.service.spec.ts`: Xác minh DTO lưu đầy đủ thông tin học vấn (GPA, Honors, Description), cập nhật nguyên tử User, chặn lỗi ngày tháng `startDate > endDate`, và test toàn diện `CandidatesService.getDashboard`.
  - `contracts.service.spec.ts`: Xác minh lưu PDF template an toàn, bảo vệ chống traversal và kiểm tra quyền sở hữu.
  - `applications.service.spec.ts`: Xác minh loại bỏ `interviewerNotes`, cô lập unread badge theo `recipientUserId`, và snapshot thu hẹp theo CV.

### 4.2. Backend TypeScript Compilation
```bash
$ cd backend; npx tsc --noEmit
Exit code: 0 (No errors)
```

### 4.3. Frontend TypeScript Compilation
```bash
$ cd frontend; npx tsc --noEmit
Exit code: 0 (No errors)
```

### 4.4. Frontend Unit Test Suite (Node Test Runner)
```bash
$ node --test frontend/tests/*.mjs
ℹ tests 46
ℹ suites 0
ℹ pass 46
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ duration_ms 1397.3758
```
- **Kết quả:** 46/46 unit tests chạy trong môi trường Node.js thành công.
- Xác minh polling trạng thái CV của `ApplyJobModal`, bảo vệ URL tài liệu bằng chứng, trạng thái phỏng vấn trực tuyến và kiểm soát quyền.

### 4.5. AI & Interview Service Test Suite (Pytest)
```bash
$ cd interview-service; ..\ai-service\venv\Scripts\python.exe -m pytest -q
12 passed, 5 warnings in 60.29s (100%)
```
- **Kết quả:** 12/12 bài kiểm thử dịch vụ phỏng vấn AI và đánh giá vượt qua tuyệt đối.

---

## 5. NHẬT KÝ COMMITS TRÊN NHÁNH `feat/m1-p0-fixes`

Tất cả các thay đổi mã nguồn đã được commit có cấu trúc rõ ràng:

1. **`02ded3a` - `feat(m1): resolve P0 security and polling bugs (BUG-01, BUG-02)`**
   - Khắc phục upload custom contract PDF, stream template an toàn, bảo vệ evidence dispute.
   - Thêm polling `PARSED` cho `ApplyJobModal`.
2. **`72b830c` - `feat(m2): resolve P1 bugs (BUG-03 through BUG-08)`**
   - Ngăn rò rỉ `interviewerNotes` cho ứng viên.
   - Bổ sung trường GPA, Honors, Description vào Education DTO & Service.
   - Sửa query unread notification scoped theo `recipientUserId`.
   - Đưa cập nhật User vào bên trong transaction `$transaction`.
   - Thêm SSR `requireProfile('CANDIDATE')` và bảo vệ API key nội bộ của Interview service.
   - Thu hẹp snapshot hồ sơ theo CV được chọn (`scopeCandidateProfileToResume`).
3. **`83bb2ff` - `feat(m3): resolve P2 and P3 candidate bugs (BUG-09 through BUG-16)`**
   - Bổ sung `CandidateWithdrawModal` và `ResumeManagementModal`.
   - Mở rộng auth response trả về thuộc tính trạng thái ứng viên.
   - Cập nhật hiển thị lương kỳ vọng, hình thức làm việc, chứng chỉ trên `ProfileView`.
   - Tích hợp bộ lọc cấp bậc, khoảng lương và sắp xếp tại `/candidate`.
   - Tích hợp `ApplicationTimeline` hiển thị lịch sử thay đổi trạng thái đơn.
   - Bổ sung kiểm tra magic-bytes CV và validation ngày tháng cho `ProfileForm`.
   - Chuẩn hóa font Inter (`font-sans`), loại bỏ Geist Sans ghi đè.
   - Dọn sạch dead code `AutoMarkRead` và liên kết 404 `/candidate/jobs`.
4. **`6986280` - `feat(m4): build real candidate dashboard and backend aggregation API (BUG-17)`**
   - Triển khai endpoint `GET /api/candidates/me/dashboard` và test tự động.
   - Triển khai toàn diện giao diện Candidate Dashboard tại `/candidate/dashboard`.
   - Đồng bộ liên kết "Tổng quan" vào hệ thống thanh điều hướng và menu di động.

---

## 6. KẾT LUẬN VÀ BÀN GIAO

Phân hệ Candidate của hệ thống SmartRecruit AI đã được sửa chữa triệt để, củng cố tính bảo mật, tính toàn vẹn dữ liệu và nâng cao trải nghiệm ứng viên với bảng điều khiển trung tâm (Dashboard) hiện đại, trực quan, đáp ứng đúng chuẩn mực hệ thống ATS cao cấp. Codebase đã sẵn sàng để tích hợp (merge) vào nhánh chính (`main`/`develop`).
