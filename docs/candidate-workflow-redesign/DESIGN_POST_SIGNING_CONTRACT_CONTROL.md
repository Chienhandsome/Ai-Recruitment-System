# SPECIFICATION: Candidate Post-Signing Contract Control Interface & Workflow

**Document Reference**: SPEC-CON-2026-R3  
**Target Hub**: `frontend/src/app/candidate/contracts/page.tsx` (Planned Dedicated Route)  
**Related Components**: `frontend/src/components/candidate/contracts/`, `frontend/src/components/common/contracts/`  
**Backend Modules**: `backend/src/modules/contracts/`, `smartca/`, `contract-verification/`  
**Design Tokens**: Primary `#2563EB` (Royal Blue), Secondary `#EFF6FF` (Ice Blue Tint), Tertiary `#3B82F6` (Electric Blue), Neutral Dark `#1F2937` (Dark Slate), Inter font  
**Legal Framework**: Vietnam Labor Code 2019 (Law No. 45/2019/QH14, Article 14) & Law on Electronic Transactions 2023 (Law No. 20/2023/QH15, Articles 22-23)  
**Author**: Plan & Design Synthesis Specialist  
**Status**: Publication-Grade Architectural & UI/UX Specification  

---

## 1. Executive Summary & Legal / Business Context

In employment recruitment, the execution of an employment contract is not a fleeting transactional event—it is the creation of a legally binding, long-term relationship governed by strict labor regulations and electronic signature standards.

### 1.1 The Critical Deficiencies in the Current Contract Experience
In the current platform architecture:
1. **Trapped Within Job Application Cards**: Contracts are exclusively accessible as a secondary popup inside `CandidateOfferCard.tsx` within `/candidate/applications`. Once an application is archived or past-dated, candidates cannot easily locate their binding legal agreement.
2. **Absence of a Centralized Contract Repository**: Candidates have no dedicated dashboard (`/candidate/contracts`) to track active employment contracts, monitor probationary periods, or inspect historical agreements.
3. **Buried Cryptographic Verification & Audit Evidence**: High-value legal assets—such as the SHA-256 tamper-evident cryptographic seal, the DocuSign-standard Audit Certificate, and public verification lookup—are crowded into a single generic modal.
4. **Dispute & Warranty Rebuttal Disconnect**: Critical post-signing safeguards (such as the 30-day onboarding protection countdown and the 48-hour rebuttal window against employer warranty claims) lack an authoritative home.

### 1.2 Legal Framework & Compliance Foundations
The redesigned Post-Signing Contract Control hub ensures strict adherence to Vietnamese jurisprudence:
- **Vietnam Labor Code 2019 (Law No. 45/2019/QH14), Article 14, Clause 1**:
  *"An employment contract entered into via electronic means in the form of a data message in accordance with the law on electronic transactions shall have the same validity as a written employment contract."*
- **Law on Electronic Transactions 2023 (Law No. 20/2023/QH15), Articles 22 & 23**:
  Mandates data message integrity, signer identity authentication, non-repudiation, and tamper-evident audit trails.

---

## 2. Dedicated Contract Hub (`/candidate/contracts/`) Architecture

### 2.1 Route Structure & Navigation Integration

A dedicated route is established in the Next.js candidate portal:
```
frontend/src/app/candidate/contracts/page.tsx
```
- **SSR Rendering**: `export const dynamic = 'force-dynamic'` ensuring zero stale client caching of legal contracts.
- **Role Enforcement**: Guarded by `await requireProfile('CANDIDATE')`. Unauthenticated or non-candidate users are redirected to `/login`.
- **Navigation Integration**:
  - `CandidateNav.tsx`: Inserts navigation item `{ href: '/candidate/contracts', label: 'Hợp đồng', icon: FileCheck }` alongside *Đơn ứng tuyển*.
  - `CandidateHeader.tsx`: Adds quick contract badge with active counter.

---

### 2.2 Wireframe Layout & Top KPI Metrics Strip

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ CANDIDATE NAVIGATION BAR                                                                                            │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ HEADER: Quản lý Hợp đồng lao động & Chữ ký số ──────────────────────────────── [ 🔍 Tra cứu công khai (/verify) ]  │
│ Toàn văn hợp đồng, biên bản kiểm toán chữ ký điện tử và hồ sơ bảo hành việc làm theo Bộ Luật Lao Động 2019        │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ TOP KPI SUMMARY CARDS:                                                                                              │
│ ┌────────────────────────┐ ┌────────────────────────┐ ┌────────────────────────┐ ┌────────────────────────┐       │
│ │ 🟢 ĐANG HIỆU LỰC       │ │ 🔵 CHỜ BẠN KÝ SỐ       │ │ 🟣 CHỜ ĐỐI TÁC ĐỐI KÝ  │ │ 🛡️ BẢO VỆ QUYỀN LỢI   │       │
│ │         1              │ │         0              │ │         1              │ │       24 Ngày        │       │
│ │ Hợp đồng lao động      │ │ Cần thực hiện ký OTP   │ │ Chờ NTD hoàn tất ký    │ │ Thời hạn bảo hành việc│       │
│ └────────────────────────┘ └────────────────────────┘ └────────────────────────┘ └────────────────────────┘       │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ FILTER & SEARCH CONTROLS:                                                                                           │
│ [ 🔍 Tìm kiếm theo tên công ty, chức danh, mã hợp đồng (HDLD-...) ]                                                  │
│ STATUS TABS: [ Tất cả (2) ] [ Đang hiệu lực (1) ] [ Chờ ký số (1) ] [ Đã hoàn tất ] [ Hết hạn / Đã hủy ]           │
│ DROPDOWNS:   [ Loại HĐ: Tất cả ▾ ]  [ Hình thức: Tất cả (OTP / SmartCA / Scan) ▾ ]  [ Sắp xếp: Mới nhất ▾ ]         │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ CONTRACT CARDS REPOSITORY:                                                                                          │
│                                                                                                                     │
│ ┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ 🏢 FinTech Innovations Global                       HĐLD-20261118-1001       [ 🟢 ĐANG HIỆU LỰC ]             │ │
│ │ Chức danh: Senior Backend Architect · Loại HĐ: Có thời hạn (12 tháng) · Hình thức: Ký điện tử OTP (DocuSign)    │ │
│ │ Thời hạn: 01/12/2026 - 30/11/2027 · Mức lương: 40,000,000 VND / tháng (Thử việc: 85% lương chính thức)         │ │
│ │                                                                                                                 │ │
│ │ 🛡️ Niêm phong điện tử SHA-256: 7f8a9b2c3d4e5f6a... [ Copy ] [ Tra cứu công khai ↗ ]                             │ │
│ │ 🕒 Ký ngày: 18/11/2026 10:15 (Đã hoàn tất chữ ký 2 bên)                                                         │ │
│ │                                                                                                                 │ │
│ │ [ Xem toàn văn & Biên bản ]    [ Tải PDF có chứng chỉ ]    [ Đối chất bảo hành (24d) ]    [ Báo cáo vi phạm ]   │ │
│ └─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘ │
│                                                                                                                     │
│ ┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐ │
│ │ 🏢 Acme Software Corp                               HĐLD-20261115-0842       [ 🔵 CHỜ BẠN KÝ ĐỐI ỨNG ]         │ │
│ │ Chức danh: Fullstack Engineer · Loại HĐ: Thử việc (02 tháng) · Hình thức: Chữ ký số SmartCA (VNPT)              │ │
│ │ Thời hạn: 01/12/2026 - 31/01/2027 · Mức lương: 28,000,000 VND / tháng                                           │ │
│ │                                                                                                                 │ │
│ │ ℹ️ Người đại diện Acme Software đã hoàn tất ký số SmartCA lúc 15/11/2026 14:30. Vui lòng kết nối ứng dụng VNPT   │ │
│ │    SmartCA để thực hiện ký số đối ứng hoàn tất hợp đồng (Doanh nghiệp ký trước, ứng viên ký đối ứng).            │ │
│ │                                                                                                                 │ │
│ │ [ ✍️ Kết nối VNPT SmartCA để ký ]    [ Xem văn bản đã ký bởi NTD ]    [ Kiểm tra tiến độ ]                      │ │
│ └─────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘ │
│                                                                                                                     │
│ (Ghi chú: Nếu NTD chưa ký SmartCA, thẻ hiển thị [ 🟣 CHỜ DOANH NGHIỆP KÝ TRƯỚC ] và nút ký của ứng viên tạm khóa;   │
│  Nếu là hình thức Ký OTP, ứng viên ký OTP trước thì thẻ chuyển [ 🟣 CHỜ ĐỐI TÁC ĐỐI KÝ ] chờ NTD đối ký).           │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Contract Status Visibility & Lifecycle State Mapping

### 3.1 Database Enum vs. Candidate Computed Lifecycle States

The database enum `ContractStatus` defines 7 technical states: `DRAFT`, `PENDING_REVIEW`, `REVISION_REQUESTED`, `APPROVED`, `SIGNED`, `REJECTED`, `CANCELLED`. In the Candidate Contract Hub, these are synthesized with document timestamps to produce an intuitive, legally accurate status hierarchy:

```
┌────────────────────────┬─────────────────────────────┬───────────────────┬────────────────────────────────────────┐
│ Database Status        │ Method & Timestamps         │ Candidate Display │ Badge Color Token & Meaning            │
├────────────────────────┼─────────────────────────────┼───────────────────┼────────────────────────────────────────┤
│ DRAFT                  │ -                           │ (Hidden)          │ Backend returns null; invisible to     │
│                        │                             │                   │ candidate until formally released.     │
├────────────────────────┼─────────────────────────────┼───────────────────┼────────────────────────────────────────┤
│ PENDING_REVIEW         │ -                           │ CHỜ BẠN DUYỆT     │ bg-amber-50 text-amber-700             │
│                        │                             │                   │ Candidate must review 10 articles.     │
├────────────────────────┼─────────────────────────────┼───────────────────┼────────────────────────────────────────┤
│ REVISION_REQUESTED     │ -                           │ ĐANG YÊU CẦU SỬA  │ bg-orange-50 text-orange-700           │
│                        │                             │                   │ Candidate requested clause changes.    │
├────────────────────────┼─────────────────────────────┼───────────────────┼────────────────────────────────────────┤
│ APPROVED (OTP Flow)    │ candidateSignedAt === null  │ CHỜ BẠN KÝ (OTP)  │ bg-[#EFF6FF] text-[#2563EB]            │
│                        │                             │                   │ Terms agreed; ready for OTP signing.   │
├────────────────────────┼─────────────────────────────┼───────────────────┼────────────────────────────────────────┤
│ APPROVED (OTP Flow)    │ candidateSignedAt !== null  │ CHỜ ĐỐI TÁC ĐỐI KÝ│ bg-indigo-50 text-indigo-700           │
│                        │ && employerSignedAt === null│                   │ Candidate signed; waiting for employer.│
├────────────────────────┼─────────────────────────────┼───────────────────┼────────────────────────────────────────┤
│ APPROVED (SmartCA)     │ employerSignedAt === null   │ CHỜ DN KÝ TRƯỚC   │ bg-purple-50 text-purple-700           │
│                        │                             │                   │ SmartCA requires Employer sign first.  │
├────────────────────────┼─────────────────────────────┼───────────────────┼────────────────────────────────────────┤
│ APPROVED (SmartCA)     │ employerSignedAt !== null   │ CHỜ BẠN KÝ ĐỐI ỨNG│ bg-[#EFF6FF] text-[#2563EB]            │
│                        │ && candidateSignedAt === null│                  │ Employer signed; candidate counter-sign│
├────────────────────────┼─────────────────────────────┼───────────────────┼────────────────────────────────────────┤
│ SIGNED                 │ now < startDate             │ CHỜ BẮT ĐẦU       │ bg-cyan-50 text-cyan-700               │
│                        │                             │                   │ Fully executed; onboarding pending.    │
├────────────────────────┼─────────────────────────────┼───────────────────┼────────────────────────────────────────┤
│ SIGNED                 │ startDate <= now <= endDate │ ĐANG HIỆU LỰC     │ bg-emerald-50 text-emerald-700         │
│                        │ (Asia/Ho_Chi_Minh UTC+7)    │                   │ Active employment relationship.        │
├────────────────────────┼─────────────────────────────┼───────────────────┼────────────────────────────────────────┤
│ SIGNED                 │ now > endDate (UTC+7 EOD)   │ ĐÃ HẾT HẠN        │ bg-slate-100 text-slate-600            │
│                        │                             │                   │ Contract duration completed.           │
├────────────────────────┼─────────────────────────────┼───────────────────┼────────────────────────────────────────┤
│ CANCELLED (Dispute/TL) │ isWarrantyClaimed = true    │ ĐÃ CHẤM DỨT       │ bg-amber-50 text-amber-800             │
│                        │ or mutual termination       │                   │ Terminated early under Labor Code.     │
├────────────────────────┼─────────────────────────────┼───────────────────┼────────────────────────────────────────┤
│ CANCELLED / REJECTED   │ -                           │ ĐÃ HỦY BỎ         │ bg-rose-50 text-rose-700               │
│                        │                             │                   │ Cancelled prior to signing.            │
└────────────────────────┴─────────────────────────────┴───────────────────┴────────────────────────────────────────┘
```

---

## 4. Document Preview & Inspection Architecture

When inspecting a contract via `CandidateContractReviewModal.tsx`, candidates access a modern dual-view reading experience:

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ MODAL HEADER: Hợp đồng lao động điện tử: HĐLD-20261118-1001                                          [ 🖨️ In ] [ ✕ ]│
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ TAB NAVIGATION:                                                                                                     │
│ [ 📄 Toàn văn hợp đồng (10 Điều) ]  [ 📑 Bản Scan / PDF Gốc ]  [ 🛡️ Chứng chỉ kiểm toán ]  [ ⚖️ Quyền lợi & Bảo hành ]│
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ DOCUMENT VIEWER CANVAS:                                                                                             │
│                                                                                                                     │
│   CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM                                                                                │
│   Độc lập - Tự do - Hạnh phúc                                                                                       │
│   --------------------------------                                                                                  │
│                                      HỢP ĐỒNG LAO ĐỘNG                                                              │
│                                Số: HĐLD-20261118-1001                                                               │
│                                                                                                                     │
│   Hôm nay, ngày 18 tháng 11 năm 2026, tại TP. Hồ Chí Minh, chúng tôi gồm:                                           │
│                                                                                                                     │
│   BÊN A (NGƯỜI SỬ DỤNG LAO ĐỘNG):                                                                                   │
│   Tên doanh nghiệp: Công ty Cổ phần FinTech Innovations Global                                                      │
│   Mã số thuế: 0312345678 · Đại diện bởi: Bà Lê Thị Mai - Chức vụ: Giám đốc Nhân sự                                 │
│                                                                                                                     │
│   BÊN B (NGƯỜI LAO ĐỘNG):                                                                                           │
│   Họ và tên: NGUYỄN VĂN A · Ngày sinh: 15/08/1995 · CCCD số: 079095001234                                          │
│   Địa chỉ thường trú: Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh                                                      │
│                                                                                                                     │
│   ĐIỀU 1: CÔNG VIỆC, ĐỊA ĐIỂM VÀ THỜI HẠN HỢP ĐỒNG                                                                 │
│   1.1. Chức danh công việc: Senior Backend Architect                                                                │
│   1.2. Địa điểm làm việc: Tòa nhà Bitexco, Q.1, TP.HCM (Mô hình: Hybrid)                                           │
│   1.3. Thời hạn hợp đồng: 12 tháng, từ ngày 01/12/2026 đến ngày 30/11/2027                                          │
│                                                                                                                     │
│   [ ... Các Điều khoản 2 đến 10 theo tiêu chuẩn Bộ Luật Lao Động 2019 ... ]                                         │
│                                                                                                                     │
│   ───────────────────────────────────────────────────────────────────────────────────────────────────────────────   │
│   CHỮ KÝ ĐIỆN TỬ BÊN A (NGƯỜI SỬ DỤNG LĐ)           │   CHỮ KÝ ĐIỆN TỬ BÊN B (NGƯỜI LAO ĐỘNG)                       │
│   [Ảnh Chữ ký số / Con dấu điện tử]                 │   [Chữ ký vẽ canvas / Chữ ký số SmartCA]                     │
│   Đại diện: Lê Thị Mai                              │   Người lao động: Nguyễn Văn A                                │
│   Ký ngày: 18/11/2026 11:00:24 (UTC+7)              │   Ký ngày: 18/11/2026 10:15:32 (UTC+7)                        │
│   Phương thức: Chữ ký số VNPT SmartCA               │   Phương thức: OTP Email 2FA (DocuSign Model)                 │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 4.1 Dual-View Rendering Engine
1. **View A: Interactive HTML Template (`ContractDocumentView.tsx`)**:
   - Structured typography conforming to standard Vietnamese legal contracts across 10 mandatory articles:
     - *Điều 1: Công việc, địa điểm làm việc và thời hạn hợp đồng*
     - *Điều 2: Chế độ làm việc và thời gian nghỉ ngơi*
     - *Điều 3: Nghĩa vụ và quyền lợi của người lao động (Lương, phụ cấp, thưởng, bảo hiểm)*
     - *Điều 4: Nghĩa vụ và quyền hạn của người sử dụng lao động*
     - *Điều 5: Thử việc và đánh giá kết quả thử việc*
     - *Điều 6: Bảo hiểm xã hội, y tế, thất nghiệp*
     - *Điều 7: An toàn vệ sinh lao động*
     - *Điều 8: Đào tạo, bồi dưỡng nâng cao tay nghề*
     - *Điều 9: Khen thưởng, xử lý kỷ luật lao động*
     - *Điều 10: Điều khoản thi hành và giải quyết tranh chấp*
   - Dynamic clause highlighting if revisions were negotiated.
2. **View B: High-Fidelity PDF & Wet-Signature Scan Viewer**:
   - For contracts utilizing uploaded templates or physical wet-ink scans (`MANUAL`), embeds an interactive canvas viewer:
     - Multi-page thumbnail rail with page jumping (`1 / N`).
     - Zoom, rotate, and full-screen inspection controls.
     - Capability to report blurry, clipped, or illegible scan pages back to the recruiter.

---

## 5. Cryptographic Verification & DocuSign-Standard Audit Trail

In strict compliance with Articles 22–23 of the Law on Electronic Transactions 2023, every executed contract is permanently bound to forensic authentication evidence.

### 5.1 SHA-256 Tamper-Proof Cryptographic Seal & PDF Binary Hash Architecture

#### Baseline Codebase Reality vs. Statutory Mandate:
- **Baseline Codebase Implementation (`contracts.service.ts:1961-1976`)**:
  In the baseline implementation, `pdfSha256Hash` was generated by hashing an ephemeral pipe-delimited text string composed of 11 database columns (`contractNumber|jobTitle|salary|currency|startDate|candidateName|companyName|signatureDataUrl|ip|txNow|txOtp.id`). It did **not** hash the rendered PDF binary file!
- **Statutory Risk**: Under **Article 23 Clause 1(c)-(d) of the Law on Electronic Transactions 2023 (Law No. 20/2023/QH15)** and **Article 14 of Vietnam Labor Code 2019**, electronic contracts are admissible and binding only if any alteration to the data message (the contract document file) subsequent to signing is reliably detectable. Hashing a database string creates a critical legal defect: modifying the stored PDF file in object storage leaves the database hash matching, rendering tamper detection impossible in judicial or arbitral proceedings.

#### Architectural Specification for Canonical PDF Binary Buffer Hashing:
1. **Binary Buffer Hash Generation**:
   Upon completion of the second signature (whether via Electronic OTP or SmartCA), the backend compiles the executed contract into its final canonical PDF byte buffer:
   ```typescript
   // Render final executed PDF with embedded signatures & stamps
   const finalExecutedPdfBuffer: Buffer = await this.renderFinalExecutedPdf(contract.id, tx);

   // Compute SHA-256 over raw binary PDF bytes (FIPS 180-4 compliant)
   const seal = crypto.createHash('sha256').update(finalExecutedPdfBuffer).digest('hex');

   // Persist binary seal in database and upload rendered PDF to S3/MinIO
   data.pdfSha256Hash = seal;
   await this.storageService.saveContractPdf(contract.id, finalExecutedPdfBuffer);
   ```
2. **Verification Portal Protocol (`/verify-contract`)**:
   - The public verification portal at `/verify-contract?number=HDLD-20261118-1001` retrieves the stored PDF byte buffer from object storage.
   - It computes `crypto.createHash('sha256').update(downloadedBuffer).digest('hex')` and validates equality against `contract.pdfSha256Hash`.
   - Any modification to text, metadata, or embedded signatures on storage results in a hash mismatch, immediately flagging the document as tampered.
3. **PKCS#7 ByteRange Verification for SmartCA Contracts**:
   - For `SMARTCA` contracts, `/verify-contract` additionally parses the PDF's incremental update revisions and validates the PKCS#7 digital signature dictionaries.
   - Verifies the `ByteRange [offset1, length1, offset2, length2]` digesting all bytes outside the `/Contents` hex string.
   - Extracts and renders X.509 certificate attributes: Signer Common Name (CN), Organization (O), CA Issuer (VNPT-CA), OCSP/CRL revocation status, and certified signing timestamp.

---
### 5.2 DocuSign-Standard Audit Trail Specification

The Audit Trail tab renders an immutable audit table synthesized from `contract.auditCertificate` and `contract.histories`:

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ CHỨNG CHỈ KIỂM TOÁN GIAO DỊCH ĐIỆN TỬ (ELECTRONIC TRANSACTION AUDIT CERTIFICATE)                                    │
│ Tiêu chuẩn: DocuSign Encompass Standard & Nghị định 52/2013/NĐ-CP, Luật Giao dịch Điện tử 2023                      │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ THÔNG TIN VĂN BẢN:                                                                                                  │
│ • Mã định danh hợp đồng: HDLD-20261118-1001         • Mã tra cứu công khai: 8f4e2a1b-3c5d-4e7f-9a0b-1c2d3e4f5a6b    │
│ • Tiêu đề: Hợp đồng lao động xác định thời hạn       • Thuật toán băm: SHA-256 (FIPS 180-4)                          │
│ • Khóa băm niêm phong: 7f8a9b2c3d4e5f6a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a                             │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ BẰNG CHỨNG XÁC THỰC BÊN A (NGƯỜI SỬ DỤNG LAO ĐỘNG):                                                                 │
│ • Người ký: Lê Thị Mai                              • Email: mai.nguyen@fintech.example.com                         │
│ • Chức vụ: Giám đốc Nhân sự                         • Địa chỉ IP: 115.78.23.45 (TP. Hồ Chí Minh, VN)               │
│ • Thiết bị: macOS 14.5 / Chrome 131.0               • Thời gian ký: 18/11/2026 11:00:24 (UTC+7)                     │
│ • Hình thức xác thực: Chữ ký số VNPT SmartCA        • Số serial chứng thư: 54:02:1A:8F:B3:9C:12:0D                  │
│ • Nhà cung cấp CA: VNPT-CA Remote Signing           • Trạng thái OCSP/CRL: HỢP LỆ (GOOD)                            │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ BẰNG CHỨNG XÁC THỰC BÊN B (NGƯỜI LAO ĐỘNG):                                                                         │
│ • Người ký: Nguyễn Văn A                            • Email: nguyenvana@email.com                                   │
│ • Số CCCD: 079095001234                             • Địa chỉ IP: 14.161.42.110 (TP. Hồ Chí Minh, VN)              │
│ • Thiết bị: Windows 11 / Edge 130.0                 • Thời gian ký: 18/11/2026 10:15:32 (UTC+7)                     │
│ • Hình thức xác thực: Mã OTP 2FA qua Email          • Mã phiên giao dịch OTP: OTP-TXN-882194                        │
│ • Cam kết pháp lý: Đã tích chấp thuận điều khoản hợp đồng và quy chế giao dịch điện tử lúc 10:14:50 UTC+7          │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ NHẬT KÝ SỰ KIỆN (CHRONOLOGICAL EVENT LOG - VÍ DỤ QUY TRÌNH SMARTCA THUẦN TÚY):                                     │
│ 1. 15/11/2026 09:00:00 - Tạo bản thảo hợp đồng (v1) bởi Lê Thị Mai (HR)                                             │
│ 2. 16/11/2026 14:20:00 - Gửi hợp đồng cho ứng viên xem xét (Chuyển trạng thái: PENDING_REVIEW)                     │
│ 3. 17/11/2026 10:00:00 - Ứng viên Nguyễn Văn A đồng ý toàn bộ điều khoản (Chuyển trạng thái: APPROVED)             │
│ 4. 18/11/2026 09:30:15 - NTD hoàn tất ký số SmartCA Bên A (Chữ ký 1: Chứng thư tổ chức Acme Software)              │
│ 5. 18/11/2026 10:15:32 - Ứng viên hoàn tất ký số SmartCA Bên B (Chữ ký 2: Chứng thư cá nhân, Chuyển: SIGNED)        │
│ 6. 18/11/2026 10:15:35 - Hệ thống tạo niêm phong mật mã SHA-256 trên PDF binary; Lên lịch kích hoạt bảo hành 30 ngày│
│    (Thời hạn bảo hành 30 ngày chính thức đếm ngược từ ngày bắt đầu làm việc startDate: 01/12/2026)                  │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 6. Secure Download & Export Capabilities

Candidates have access to secure, tamper-resistant document export options:
1. **Certified Signed PDF (`GET /contracts/:id/download-signed`)**:
   - Downloads the official signed document containing embedded digital certificates, signature canvas images, and the SHA-256 cryptographic seal.
   - For SmartCA contracts, streams the certified PDF with PKCS#7 digital signature dictionaries verifiable in Adobe Acrobat Reader.
2. **Standalone Audit Certificate PDF**:
   - Generates a 2-page formal certificate summarizing signer identities, timestamps, IP addresses, and verification keys.
3. **Audit Certificate JSON**:
   - Exports the raw cryptographic certificate payload for legal submission or compliance archiving.

---

## 7. 30-Day Warranty Protection & Dispute Resolution Workflow

The B2B recruitment model provides an employer warranty period (typically 30 days) covering early resignation or unexcused no-show. To prevent malicious or unjustified employer warranty claims, the candidate hub integrates comprehensive procedural safeguards:

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ 🛡️ TRUNG TÂM BẢO VỆ QUYỀN LỢI ỨNG VIÊN & ĐỐI CHẤT BẢO HÀNH (30 NGÀY)                                                 │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ Thời hạn bảo vệ việc làm: Còn lại 24 ngày (Bắt đầu từ: 01/12/2026 · Hết hạn bảo hành: 31/12/2026)                   │
│ [██████████████████████░░░░░░░░] 20% Thời gian thử việc đã hoàn thành an toàn                                      │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ TÌNH TRẠNG KHIẾU NẠI HIỆN TẠI:                                                                                      │
│ • Không có khiếu nại nào từ Nhà tuyển dụng. Quyền lợi nhận việc và hồ sơ của bạn được đảm bảo tuyệt đối.            │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ QUY TRÌNH PHẢN HỒI ĐỐI CHẤT TRONG 48 GIỜ (COUNTER-EVIDENCE PROCEDURE):                                             │
│ Trong trường hợp NTD gửi yêu cầu bảo hành (báo cáo No-Show hoặc Tự ý nghỉ việc):                                    │
│ 1. Hệ thống lập tức gửi thông báo khẩn qua Email và SMS.                                                            │
│ 2. Ứng viên có quyền kích hoạt cửa sổ đối chất trong vòng 48 giờ (`CandidateWarrantyFeedbackModal.tsx`).            │
│ 3. Nộp biên bản bàn giao, tin nhắn làm việc, hoặc lý do chính đáng để bảo vệ hồ sơ nghề nghiệp.                    │
│                                                                                                                     │
│ [ Gửi biên bản đối chất dự phòng ]                [ ⚖️ Khiếu nại vi phạm hợp đồng (ReportDisputeModal) ]            │
└─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 7.1 48-Hour Rebuttal Window Enforcement & Lockout Safeguards (`CandidateWarrantyFeedbackModal.tsx`)

#### Baseline Defect & Adversarial Exploit Addressed:
In the baseline implementation (`contracts.service.ts:2773-2812`), an administrator could execute `adminApproveWarranty` immediately at Hour 2 without verifying elapsed time. This immediately cancelled the contract and stamped the candidate's application with `currentStage: REJECTED`. If the candidate attempted to submit legitimate counter-evidence at Hour 47, `candidateRespondWarranty` threw HTTP 409 Conflict: `"Hồ sơ bảo hành đã được xử lý hoặc đóng, không thể gửi thêm phản hồi."` This violated fundamental procedural fairness and candidate employment rights.

#### Architectural Safeguards & State Machine Enforcement:
1. **Explicit Rebuttal Deadline in Data Model**:
   - The `WarrantyClaim` model includes `rebuttalDeadline: DateTime` computed strictly as `createdAt + 48 hours`.
2. **Backend Administrative Lockout Guard**:
   - In `adminApproveWarranty`, the system strictly prevents premature approval:
     ```typescript
     if (!claim.candidateResponse && now < claim.rebuttalDeadline) {
       throw new BadRequestException(
         'Chưa hết thời hạn 48 giờ đối chất của ứng viên. Không thể phê duyệt bảo hành trước khi ứng viên phản hồi hoặc quá hạn đối chất.',
       );
     }
     ```
3. **Dispute State Transition (`INVESTIGATING` / `DISPUTED`)**:
   - When candidate submits counter-evidence via `CandidateWarrantyFeedbackModal.tsx` (`POST /contracts/:id/warranty/candidate-feedback`), the claim status transitions from `PENDING` to `INVESTIGATING`.
   - The recruiter's credit refund is held in escrow, and unilateral cancellation is locked until the Platform Dispute Board completes formal review.
4. **Timeout Handling**:
   - If 48 hours elapse with no response, an automated cron flags `candidateResponse = 'NO_RESPONSE_TIMEOUT'`, enabling administrator adjudication.
5. **Non-Punitive Resolution Mapping**:
   - When resolving warranty claims:
     - **Candidate Fault (Confirmed unexcused no-show/abandonment)**: Application stage transitions to `REJECTED`.
     - **Company Misconduct (Salary cut, breach of terms) or Mutual Agreement**: Application stage transitions to `TERMINATED` (or neutral `CONCLUDED`), strictly preserving candidate record integrity and preventing punitive blacklisting.

### 7.2 Formal Dispute Resolution (`ReportDisputeModal.tsx`)
- Candidates can proactively report employer breaches (e.g. Failure to pay agreed salary, illegal termination during probation, withholding social insurance).
- Creates an official `Dispute` record tied to the `contract.id` and `application.id`, initiating an administrative hold on recruiter warranty payouts and locking contract state.
