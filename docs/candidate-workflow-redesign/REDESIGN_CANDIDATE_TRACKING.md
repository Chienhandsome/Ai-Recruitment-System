# SPECIFICATION & REDESIGN: Candidate Application Tracking Interface & Workflow

**Document Reference**: SPEC-UI-2026-R2  
**Target Page**: `frontend/src/app/candidate/applications/page.tsx`  
**Related Components**: `frontend/src/components/candidate/`  
**Design Tokens**: Primary `#2563EB` (Royal Blue), Secondary `#EFF6FF` (Ice Blue Tint), Tertiary `#3B82F6` (Electric Blue), Neutral Dark `#1F2937` (Dark Slate), Inter font  
**Author**: Plan & Design Synthesis Specialist  
**Status**: Publication-Grade UI/UX & Component Architecture Specification  

---

## 1. Executive Summary & Redesign Rationale

### 1.1 The Problems with the Current Implementation
The existing candidate applications page (`frontend/src/app/candidate/applications/page.tsx`) exhibits severe UX deficiencies that hinder candidate engagement and usability:

1. **Monolithic Vertical Stacking (Infinite Scroll Fatigue)**:
   - When a candidate applies to 5–15 jobs, all application cards are rendered simultaneously in an unsegmented vertical stack (`space-y-4`).
   - Each card expands inline to display full interview schedules, AI screening sessions, complete offer cards, and status histories.
   - Reviewing applications requires excessive vertical scrolling (exceeding 8–10 viewport heights).
2. **Missing Application Switcher / Master-Detail Hierarchy**:
   - Candidates cannot quickly switch between active applications or compare statuses across employers without scrolling back and forth.
3. **Primitive Status Representation (Lack of a Visual Stepper)**:
   - `ApplicationTimeline.tsx` is merely a collapsible text list displaying raw transition strings (`RECEIVED -> SCREENING`).
   - There is no visual pipeline progress bar, no milestone stepper, and no indication of remaining stages or expected turnaround SLAs.
4. **Inadequate Filtering & Search Controls**:
   - The only filter is a single native HTML `<select>` dropdown for stage. Candidates cannot search by company name, job title, or sort by deadline/salary.
5. **Buried Actions & Information Sprawl**:
   - Critical action buttons (Interview Confirm, Reschedule, Offer Accept, Contract Review) are scattered across nested child cards with inconsistent visual hierarchy.

### 1.2 Redesign Objectives & Architectural Solution
The redesigned candidate application tracking experience transitions to a **Master-Detail Workspace**:
- **Left Pane (Application Switcher Rail)**: High-density, compact application cards with instant search, status grouping tabs, sort controls, unread activity indicators, and next action countdowns.
- **Right Pane (Detail Workspace Canvas)**: Focused deep-dive view into the currently selected application featuring:
  - An interactive **5-Stage Visual Stepper** with milestone progress bars and contextual prompts.
  - Dedicated **Command Centers** for upcoming interviews, pending offers, and e-signature contracts.
  - Tabbed contextual panes for detailed status histories, submitted resumes, and AI job-fit preparation tips.
- **Fluid Responsive Adaptation**: Elegant single-pane collapse on mobile (< 768px) with sticky navigation and accessible touch targets.

---

## 2. Design System Tokens & Semantic Styling Guidelines

In accordance with project design standards and anti-slop frontend engineering directives (`stitch-design-taste` and `design-taste-frontend`), this redesign strictly adheres to the calibrated color palette and typographic hierarchy:

### 2.1 Color Tokens & Semantic Roles

| Token Name | Hex Code | Functional Role in Redesign |
|---|---|---|
| **Primary Brand** | `#2563EB` (Royal Blue) | Primary CTA buttons, active stepper milestone fill, active tab underline, primary brand badges. |
| **Secondary Accent** | `#EFF6FF` (Ice Blue Tint) | Selected application card surface, search input background, active tab pill fill, subtle badge backdrops. |
| **Tertiary Accent** | `#3B82F6` (Electric Blue) | Button hover states, stepper connecting progress bar fill, secondary brand highlights. |
| **Neutral Dark** | `#1F2937` (Dark Slate / Slate 800) | Primary typography, headlines, high-contrast borders, dark container headings. |
| **Neutral Muted** | `#6B7280` (Slate 500) | Secondary body text, metadata labels, timestamps, helper text. |
| **Neutral Border** | `#E5E7EB` (Slate 200) | 1px card borders, section dividers, input outlines. |
| **Surface White** | `#FFFFFF` | Card surfaces, modal backgrounds, workspace canvas. |
| **Success Emerald** | `#10B981` (Emerald 600) | Completed milestones, accepted offers, signed contract verification seals (`bg-emerald-50 text-emerald-700`). |
| **Warning Amber** | `#F59E0B` (Amber 500) | Expiring offers, interview response pending, 24h grace period alerts (`bg-amber-50 text-amber-700`). |
| **Danger Rose** | `#EF4444` (Rose 500) | Rejection banners, withdrawal confirmation, urgent conflict alerts (`bg-rose-50 text-rose-700`). |

### 2.2 Typography & Materiality Rules
- **Font Family**: Inter (`font-sans`), loaded via `next/font/google`.
- **Typographic Scale**:
  - Workspace Page Title: `text-2xl font-bold tracking-tight text-[#1F2937]`
  - Detail Job Title: `text-xl font-bold text-[#1F2937]`
  - Section Headings: `text-sm font-semibold uppercase tracking-wider text-[#6B7280]`
  - Body Copy: `text-sm text-[#374151] leading-relaxed`
  - Compact Meta / Badges: `text-xs font-medium`
- **Shape Consistency**:
  - Outer Workspace Cards: `rounded-xl` (`12px`)
  - Inner Action Containers: `rounded-lg` (`8px`)
  - Badges & Pills: `rounded-full`
  - Interactive Buttons: `rounded-lg`
- **Tactile Push & Spring Physics**:
  - Interactive buttons simulate physical feedback: `active:scale-[0.98] transition-transform duration-100 ease-out`.
  - Modals and slide-in drawers use spring physics: `type: "spring", stiffness: 100, damping: 20`.
- **Accessibility & Contrast**:
  - Text contrast against backgrounds meets WCAG AA standards: `#2563EB` on white = `4.56:1`; `#1F2937` on white = `12.63:1`.
  - Focus rings utilize `focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2`.

---

## 3. Master-Detail Workspace Architecture

### 3.1 Structural Wireframe Layout

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ CANDIDATE NAVIGATION BAR (CandidateNav.tsx)                                                                          │
├─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ HEADER STRIP: Đơn ứng tuyển của tôi (Total: 4) ────────────────────────────────── [ Tìm việc khác (/candidate) ]    │
├───────────────────────────────────────────────┬─────────────────────────────────────────────────────────────────────┤
│ LEFT APPLICATION SWITCHER (380px)             │ RIGHT DETAIL WORKSPACE CANVAS (Flex-1)                              │
│                                               │                                                                     │
│ ┌───────────────────────────────────────────┐ │ ┌─────────────────────────────────────────────────────────────────┐ │
│ │ Search: [ 🔍 Tìm theo công ty, vị trí... ] │ │ │ JOB HEADER: Senior Backend Architect                              │ │
│ ├───────────────────────────────────────────┤ │ │ FinTech Innovations Global · TP. Hồ Chí Minh · 35M - 45M VND    │ │
│ │ TABS: [Tất cả(4)] [Đang xử lý] [Phỏng vấn]│ │ │ [ Rút hồ sơ ]                            [ Xem tin tuyển dụng ↗ ]│ │
│ ├───────────────────────────────────────────┤ │ └─────────────────────────────────────────────────────────────────┘ │
│ │ SORT: [ Sắp xếp: Mới nhất ▾ ]             │ │                                                                     │
│ ├───────────────────────────────────────────┤ │ ┌─────────────────────────────────────────────────────────────────┐ │
│ │ COMPACT APPLICATION CARD 1 (Active/Sel)   │ │ │ 5-STAGE VISUAL STEPPER COMPONENT                                │ │
│ │ ┌───┐ Senior Backend Architect            │ │ │ [✔ Tiếp nhận] ── [✔ Sàng lọc] ── [● Phỏng vấn] ── [○ Offer] ── [○]│ │
│ │ │🏢 │ FinTech Global · 12/11/2026         │ │ │ Thời gian phản hồi dự kiến: 2 ngày làm việc                     │ │
│ │ └───┘ [INTERVIEW_SCHEDULED] 🔵 Cập nhật mới│ │ └─────────────────────────────────────────────────────────────────┘ │
│ │ ⏰ Phỏng vấn kỹ thuật: 14:00 mai          │ │                                                                     │
│ ├───────────────────────────────────────────┤ │ ┌─────────────────────────────────────────────────────────────────┐ │
│ │ COMPACT APPLICATION CARD 2                │ │ │ INTERVIEW COMMAND CENTER                                        │ │
│ │ ┌───┐ Lead Fullstack Engineer             │ │ │ Vòng 1: Phỏng vấn Kỹ thuật & Kiến trúc (Google Meet)            │ │
│ │ │🏢 │ Tech Corp VN · 08/11/2026           │ │ │ Thời gian: 14:00 - 15:00, Thứ Năm 14/11/2026 (Còn 18 giờ)       │ │
│ │ └───┘ [OFFERED]                           │ │ │ [ Vào phòng họp ] [ Xác nhận tham gia ] [ Đề xuất dời lịch ]    │ │
│ │ 🎁 Đề nghị nhận việc chờ quyết định       │ │ └─────────────────────────────────────────────────────────────────┘ │
│ ├───────────────────────────────────────────┤ │                                                                     │
│ │ COMPACT APPLICATION CARD 3                │ │ ┌─────────────────────────────────────────────────────────────────┐ │
│ │ ┌───┐ AI Engineer                         │ │ │ WORKSPACE TABS: [ Tiến trình ] [ Hồ sơ đã nộp ] [ Đánh giá AI ] │ │
│ │ │🏢 │ AI Solutions · 01/11/2026           │ │ ├─────────────────────────────────────────────────────────────────┤ │
│ │ └───┘ [SCREENING]                         │ │ │ Chronological Timeline & Audit Trail (Notes, Scores, Feedback)  │ │
│ └───────────────────────────────────────────┘ │ └─────────────────────────────────────────────────────────────────┘ │
└───────────────────────────────────────────────┴─────────────────────────────────────────────────────────────────────┘
```

---

### 3.2 Left Pane: Application Switcher Specification

The left switcher rail provides immediate visibility over all concurrent applications:

1. **Search & Quick-Filter Toolbar**:
   - Search input with leading search icon (`Search` from Lucide, `strokeWidth={1.8}`):
     - Real-time client-side substring matching on `job.title` and `job.company.name`.
     - Clear button (`X`) when query is non-empty.
   - Status Category Tabs:
     - `Tất cả` (`All`): Renders all items.
     - `Đang xử lý` (`Active`): Stages `RECEIVED`, `SCREENING`, `SHORTLISTED`.
     - `Phỏng vấn` (`Interviews`): Stages `INTERVIEW_SCHEDULED`, `INTERVIEWED`.
     - `Đề nghị & Hợp đồng` (`Offers`): Stages `OFFERED`, `HIRED`.
     - `Đã đóng` (`Concluded`): Stages `REJECTED`, `WITHDRAWN`.
   - Sort Dropdown:
     - `Mới nhất` (`appliedAt` descending, default).
     - `Gần đây nhất` (`updatedAt` descending).
     - `Hạn xử lý gần nhất` (Closest interview schedule or offer expiration deadline).

2. **Compact Application Card Anatomy**:
   ```
   ┌────────────────────────────────────────────────────────┐
   │ [Logo/Monogram] Senior Backend Architect               │
   │                 Acme Tech Corp · Q.1, TP.HCM           │
   │                                                        │
   │ [ INTERVIEW_SCHEDULED ]             [ 🔵 Cập nhật mới ]│
   │                                                        │
   │ 📅 Phỏng vấn Vòng 1: 14:00 - 14/11/2026                │
   │ Ứng tuyển: 10/11/2026 (4 ngày trước)                   │
   └────────────────────────────────────────────────────────┘
   ```
   - **Visual States**:
     - *Selected State*: `bg-[#EFF6FF] border-[#2563EB] shadow-sm ring-1 ring-[#2563EB]/20`.
     - *Unselected Hover*: `bg-white hover:bg-slate-50/80 border-slate-200 transition-colors`.
     - *Unread Dot / Accent*: If `hasUnreadUpdate === true`, a 3px vertical accent bar (`bg-[#2563EB]`) is pinned to the left card edge, and a pulsing badge (`Cập nhật mới`) is displayed.
   - **Next Action Teaser**: Contextually displays the highest-urgency item:
     - For `INTERVIEW_SCHEDULED`: `📅 Phỏng vấn: {time}` (Red text if < 24h).
     - For `OFFERED`: `🎁 Đề nghị nhận việc: Hết hạn trong {days} ngày`.
     - For `SCREENING`: `⏳ Đang đánh giá hồ sơ`.

---

### 3.3 Right Pane: Detail Workspace Canvas Specification

When a candidate selects an application from the left switcher, the right canvas renders the complete operational console:

#### 1. Contextual Header Strip:
- Displays Job Title, Company Name (with link to company profile), Work Location, Salary Range, and Applied Date.
- Action Buttons:
  - `Xem tin tuyển dụng` (External link icon `ExternalLink` to `/jobs/:id`).
  - `Rút hồ sơ` (`CandidateWithdrawModal` trigger, disabled if contract is signed or stage is terminal).

#### 2. Interactive 5-Stage Visual Stepper (Detailed in Section 4).

#### 3. Dynamic Action Command Centers (Conditional on Current Stage):
- **Stage = `INTERVIEW_SCHEDULED`**: Mounts **Interview Command Center**:
  - Displays round order, interview title, meeting modality (`ONLINE` via Google Meet / Zoom vs. `OFFLINE` at office address).
  - Countdown timer: e.g., *"Cuộc phỏng vấn sẽ diễn ra sau 18 giờ 24 phút"*.
  - Action Group:
    - Primary CTA: `Vào phòng họp trực tuyến` (Links directly to `locationOrLink`).
    - Secondary CTA: `Xác nhận tham gia` (Triggers `PATCH /interviews/:id/candidate-response` with `ACCEPTED`).
    - Tertiary Action: `Đề xuất dời lịch` (Opens `CandidateRescheduleModal`).
    - Decline Action: `Từ chối phỏng vấn` (Opens decline confirmation).
    - Calendar Integration: `Thêm vào Google Calendar` / `Tải file .ics`.
  - Recruiter Contact Card: Recruiter full name, title, telephone link (`tel:`), email link (`mailto:`).
  - No-Show 24h Warning Banner: If status is `NO_SHOW`, an amber alert warns that candidate has 24 hours to request reschedule before automated rejection.
- **Stage = `OFFERED`**: Mounts **Offer Decision Area**:
  - Salary terms: Monthly gross salary, currency (`VND`), probation salary rate (`85%`).
  - Expected start date (`startDate`) and offer expiration countdown (`expiresAt`).
  - Benefits summary, working model (Hybrid/Onsite), and HR note.
  - Action Group:
    - Primary CTA: `Chấp nhận đề nghị` (Opens confirmation modal, triggers `POST /offers/:id/accept`).
    - Secondary CTA: `Từ chối đề nghị` (Opens structured decline modal).
  - Contract Gateway Teaser: Once offer is accepted, unlocks the `Xem & Ký Hợp đồng lao động` CTA.
- **Stage = `HIRED`**: Mounts **Hired Celebration & Contract Control Gateway**:
  - Welcome banner with congratulations message.
  - Fast action button: `Xem hợp đồng lao động đã ký` (Opens signed contract modal with SHA-256 seal and download buttons).

#### 4. Tabbed Contextual Panes:
- **Tab A: Tiến trình & Lịch sử (`Timeline`)**:
  - Chronological vertical timeline rendering every entry from `statusHistories`.
  - Displays timestamp, stage transition, and rich audit notes (including AI matching score summaries and recruiter evaluation feedback).
- **Tab B: Hồ sơ ứng tuyển (`Submitted Resume`)**:
  - Displays resume file name, file size, submission date, and an inline PDF viewer.
  - If the job required proof of work, displays the submitted repository or portfolio URL (`proofUrl`).
- **Tab C: Đánh giá & Lời khuyên AI (`AI Job Fit`)**:
  - Overall match score breakdown: Skills Match (%), Experience Match (%), Education Match (%).
  - AI match explanation: Key strengths identified and potential skill gaps.
  - Tailored interview preparation tips generated from the job description requirements.

---

## 4. Interactive 5-Stage Visual Stepper Component Specification

### 4.1 Milestone Mapping

The 9 backend stages are mapped cleanly into a **5-Stage Candidate Journey**:

```
[1. Tiếp nhận] ──────► [2. Sàng lọc] ──────► [3. Phỏng vấn] ──────► [4. Đề nghị] ──────► [5. Tuyển dụng]
 (RECEIVED)         (SCREENING /       (INTERVIEW_SCHEDULED   (OFFERED)            (HIRED)
                     SHORTLISTED)          / INTERVIEWED)
```

| Milestone # | Display Label (VI) | Covered Backend Stages | Milestone Description |
|---|---|---|---|
| **Step 1** | **Tiếp nhận hồ sơ** | `RECEIVED` | Hồ sơ đã được ghi nhận trên hệ thống và chuyển đến nhà tuyển dụng. |
| **Step 2** | **Sàng lọc & Đánh giá** | `SCREENING`, `SHORTLISTED` | Nhà tuyển dụng và AI đang đánh giá kinh nghiệm và mức độ phù hợp. |
| **Step 3** | **Phỏng vấn** | `INTERVIEW_SCHEDULED`, `INTERVIEWED` | Tham gia các vòng phỏng vấn chuyên môn và đánh giá năng lực. |
| **Step 4** | **Đề nghị nhận việc** | `OFFERED` | Nhận thư mời làm việc chính thức với chi tiết mức lương và phúc lợi. |
| **Step 5** | **Ký kết & Gia nhập** | `HIRED` | Hoàn tất ký hợp đồng điện tử và chuẩn bị bắt đầu công việc. |

---

### 4.2 Visual States per Step

```
1. Completed Step:
   ┌──────┐
   │  ✔   │  Circle: bg-[#2563EB] text-white
   └──────┘  Bar: Solid bg-[#2563EB] (h-1)
   Label: text-sm font-semibold text-[#1F2937]
   Subtext: Hoàn thành 10/11/2026

2. Current Active Step:
   ┌──────┐
   │  ●   │  Circle: bg-[#EFF6FF] text-[#2563EB] border-2 border-[#2563EB] ring-4 ring-[#EFF6FF]
   └──────┘  Bar: Progress animation or partial fill
   Label: text-sm font-bold text-[#2563EB]
   Prompt: Đang chờ phỏng vấn Vòng 1 (14/11)

3. Upcoming Step:
   ┌──────┐
   │  4   │  Circle: bg-slate-100 text-slate-400 border border-slate-300
   └──────┘  Bar: Slate-200 dashed (h-1)
   Label: text-sm font-medium text-slate-400
   Subtext: Chưa diễn ra

4. Terminal Branching Alert (Anchored when stage = REJECTED or WITHDRAWN):
   ┌────────────────────────────────────────────────────────────────────────┐
   │ ⚠️ Hồ sơ đã dừng lại ở giai đoạn: Sàng lọc hồ sơ (REJECTED)            │
   │ Lý do từ NTD: Ứng viên chưa đáp ứng đủ số năm kinh nghiệm yêu cầu.     │
   │ Cập nhật: 12/11/2026 15:30 · Hãy tiếp tục ứng tuyển các vị trí khác!   │
   └────────────────────────────────────────────────────────────────────────┘
```

#### Terminal State Handling:
- If an application is `REJECTED` or `WITHDRAWN`, the stepper visually preserves all milestones completed prior to the terminal event.
- The step where the termination occurred is marked with a distinctive icon (`XCircle` in rose for rejection, `AlertCircle` in slate for withdrawal).
- An informative alert card is anchored directly below the stepper, displaying the exact timestamp, the recruiter's explanation note from `ApplicationStatusHistory`, and a direct CTA button `Khám phá việc làm tương tự`.

---

## 5. Candidate Action Flows & Modal Specifications

### 5.1 Application Withdrawal Flow (`CandidateWithdrawModal.tsx`)

- **Trigger**: Click `Rút hồ sơ` button in detail header.
- **Precondition Check & Contract Invariant**:
  - If `currentStage === 'HIRED'` or `currentStage === 'REJECTED'`, button is hidden.
  - **Signed & Partially-Signed Lock**: If `contract?.status === 'SIGNED'` OR `contract?.candidateSignedAt != null`, button is strictly disabled with informative tooltip:
    *"Không thể rút hồ sơ khi bạn đã thực hiện ký hợp đồng (đang chờ doanh nghiệp đối ký hoặc đã hoàn tất)."*
- **Modal Dialog Structure**:
  - Header: `Xác nhận rút hồ sơ ứng tuyển` with alert triangle icon.
  - Warning Text: *"Thao tác này không thể hoàn tác. Mọi lịch phỏng vấn đã lên lịch hoặc đề nghị nhận việc hiện tại sẽ tự động bị hủy bỏ."*
  - Reason Category Selector (Radio Group bound to `WithdrawApplicationDto`):
    1. `ACCEPTED_ANOTHER_OFFER`: Đã tìm được công việc khác phù hợp hơn.
    2. `SALARY_EXPECTATION_MISMATCH`: Mức lương / Chế độ đãi ngộ chưa đạt kỳ vọng.
    3. `LOCATION_COMMUTE_ISSUE`: Địa điểm làm việc / Thời gian di chuyển không thuận tiện.
    4. `PERSONAL_REASON`: Lý do cá nhân / Thay đổi kế hoạch nghề nghiệp.
    5. `OTHER`: Khác (mở ô nhập chi tiết).
  - Candidate Note (Optional Textarea): Bound to `candidateNote`, maximum 500 characters with live character counter.
  - Actions:
    - Secondary: `Hủy bỏ` (Closes modal, preserves input in local component state).
    - Danger Action: `Xác nhận rút đơn` (Executes `POST /applications/:id/withdraw` with `{ reasonCategory, candidateNote }`).
- **Post-Mutation & Concurrency Error Handling**:
  - On Success: Displays Sonner toast `Đã rút hồ sơ ứng tuyển thành công.`, invalidates SWR cache (`invalidate()`), and transitions application to `Đã đóng` category tab.
  - On HTTP 409 Conflict (e.g. stage changed concurrently or signed contract was committed): Displays destructive error toast `Thao tác không thành công: Trạng thái hồ sơ đã thay đổi hoặc hợp đồng đang trong tiến trình ký kết. Vui lòng kiểm tra lại.`, triggers immediate cache invalidation, and closes modal.

---

### 5.2 Interview Reschedule Request Flow (`CandidateRescheduleModal.tsx`)

- **Trigger**: Click `Đề xuất dời lịch` in Interview Command Center.
- **Modal Dialog Structure**:
  - Header: `Đề xuất dời lịch phỏng vấn`
  - Current Schedule Display: `Phỏng vấn Kỹ thuật Backend - 14:00 Thứ Năm, 14/11/2026`
  - Proposed Slots Section:
    - Allows candidate to propose up to 3 alternative date-time slots.
    - Date picker + Time slot picker (constrained to business hours 08:00 - 18:00, Monday to Friday).
  - Reason Category Dropdown:
    1. Trùng lịch công tác / phỏng vấn khác.
    2. Lý do sức khỏe cá nhân.
    3. Khẩn cấp gia đình.
    4. Khác.
  - Candidate Notes Textarea: Mandatory explanation for HR.
  - Actions:
    - Secondary: `Đóng`
    - Primary: `Gửi đề xuất dời lịch` (`PATCH /interviews/:id/candidate-response` with `response: 'RESCHEDULE_REQUESTED'`).
- **Post-Mutation Behavior**:
  - Updates card status to `Đã gửi đề xuất dời lịch - Chờ NTD phản hồi`.
  - Appends entry to `statusHistories`.

---

### 5.3 Offer Decision Flow (`CandidateOfferCard.tsx`)

- **Accept Flow**:
  - Candidate clicks `Chấp nhận đề nghị`.
  - Confirmation dialog outlines salary, start date, and informs that accepting initiates contract drafting.
  - Calls `POST /offers/:id/accept`.
  - Background outbox triggers contract generation; UI transitions to show contract preparation spinner.
- **Decline Flow**:
  - Candidate clicks `Từ chối đề nghị`.
  - Opens `CandidateOfferDeclineModal`:
    - Structured decline reason selector: `SALARY_NOT_MATCH`, `LOCATION_NOT_SUITABLE`, `ANOTHER_OFFER`, `BENEFITS_NOT_COMPETITIVE`, `PERSONAL_REASON`.
    - Freeform feedback note for recruiter.
  - Submits `POST /offers/:id/decline`.
  - Updates application stage to `REJECTED`, logging decline reason in status history.

---

### 5.4 Form State Isolation & Background SWR Resilience in Modals

To guarantee that candidate input is never lost or corrupted during background data synchronizations:
1. **Isolated Component State Boundaries**:
   - `CandidateRescheduleModal`, `CandidateWithdrawModal`, and `CandidateOfferDeclineModal` maintain local React form state (`useState` / `useForm`).
   - When SWR revalidates in the background (15s cadence or window refocus), the data fetch updates the parent cache without re-mounting modal dialogs or wiping in-flight candidate draft entries.
2. **Optimistic Error Recovery**:
   - In the event of an API error or 409 Conflict, the modal remains open with candidate input intact, displaying an inline error banner explaining the conflict and giving the candidate an option to adjust and retry.
3. **Double-Click & Debounce Guards**:
   - Action buttons (`Xác nhận rút đơn`, `Gửi đề xuất dời lịch`, `Chấp nhận đề nghị`) implement immediate loading spinners and disabled state upon click, preventing duplicate HTTP requests.

---

## 6. Responsive Breakdown & Mobile Strategy

### 6.1 Viewport Breakpoints & Layout Shifts

| Viewport Range | Layout Configuration | Behavior & Navigation |
|---|---|---|
| **Desktop (≥ 1024px)** | 2-Pane Master-Detail Workspace | Left rail fixed 380px, right canvas flex-1. Both panes visible simultaneously. Left rail has independent scrollbar (`overflow-y-auto h-[calc(100vh-140px)]`). |
| **Tablet (768px – 1023px)** | Collapsible Drawer / Split View | Left rail collapses to a 72px icon rail with active logos and notification dots, or toggles out via a `Danh sách đơn` button. Detail canvas takes full width. |
| **Mobile (< 768px)** | Single-Pane Stack with Sticky Bar | Screen displays EITHER the Application Switcher OR the Detail View. Selecting a card transitions smoothly into the Detail View. Top sticky bar displays `← Quay lại danh sách đơn` and job title. |

### 6.2 Mobile Touch & Scroll Ergonomics
- All touch targets are minimum `44px` in height.
- Sticky bottom action bar on mobile for critical CTAs (`Vào phòng họp`, `Xác nhận tham gia`, `Xem hợp đồng`).
- Full-height sections utilize `min-h-[100dvh]` rather than `h-screen` to prevent iOS Safari address bar layout jumps.

---

## 7. Accessibility Specifications (WCAG AA Compliance)

1. **Semantic DOM Structure**:
   - Master list wrapped in `<nav aria-label="Danh sách đơn ứng tuyển">`.
   - Application switcher cards implemented as buttons with `role="tab"` and `aria-selected="true|false"`.
   - Detail canvas wrapped in `<main aria-label="Chi tiết đơn ứng tuyển">`.
2. **Keyboard Navigation Matrix**:
   - `ArrowDown` / `ArrowUp`: Navigates between application cards in the switcher rail.
   - `Enter` / `Space`: Selects focused application and loads detail workspace.
   - `Escape`: Closes open modals or drawers.
   - `Tab`: Sequential focus across interactive buttons within the detail view.
3. **Screen Reader Announcements**:
   - Stepper stages utilize `aria-current="step"` on the active milestone.
   - Changes in unread status updates trigger live region announcements via `aria-live="polite"`.
