# IMPLEMENTATION & ROLLOUT PLAN: Candidate Tracking & Post-Signing Contract Control

**Document Reference**: PLAN-ROLLOUT-2026-R4  
**Project**: AI-Powered Recruitment & Electronic Contract Management Platform  
**Target Modules**: `backend/src/modules/applications/`, `interviews/`, `contracts/`, `offers/`  
**Target Frontend Pages**: `frontend/src/app/candidate/applications/page.tsx`, `frontend/src/app/candidate/contracts/page.tsx`  
**Author**: Plan & Design Synthesis Specialist  
**Status**: Publication-Grade Implementation Roadmap & Execution Plan  

---

## 1. Executive Roadmap & Phased Execution Milestones

To deliver the application tracking redesign (R1, R2) and dedicated post-signing contract control hub (R3) without service disruption, the implementation is partitioned into four disciplined, sequential milestones:

```
┌─────────────────────────────────────────────────────────────────────────────────────────────────┐
│                                   PHASED EXECUTION ROADMAP                                      │
├─────────────────────┬─────────────────────┬─────────────────────┬───────────────────────────────┤
│ MILESTONE 1 (M1)    │ MILESTONE 2 (M2)    │ MILESTONE 3 (M3)    │ MILESTONE 4 (M4)              │
│ Architecture &      │ Candidate Tracking  │ Dedicated Contract  │ Verification, Performance     │
│ Ground Truth Survey │ Redesign (R2)       │ Control Hub (R3)    │ Optimization & Rollout        │
│ [ COMPLETED ]       │ [ Estimated: 4 Days]│ [ Estimated: 4 Days]│ [ Estimated: 3 Days ]         │
├─────────────────────┼─────────────────────┼─────────────────────┼───────────────────────────────┤
│ • Backend Survey    │ • Workspace Layout  │ • GET /contracts/my │ • Unit & Integration Tests    │
│ • Frontend Survey   │ • 5-Stage Stepper   │ • /candidate/       │ • E2E Test Scenarios          │
│ • Contracts Survey  │ • Switcher Rail     │   contracts route   │ • Core Web Vitals Audit       │
│ • State Machine     │ • Command Centers   │ • Audit Certificate │ • Feature Flag Canary Release │
│   Invariant Mapping │ • Client SWR Poll   │ • 30d Warranty Hub  │ • Production Deployment       │
└─────────────────────┴─────────────────────┴─────────────────────┴───────────────────────────────┘
```

---

### Detailed Milestone Specifications

#### Milestone M1: Architecture & Ground Truth Validation (COMPLETED)
- **Scope**: Codebase audit of NestJS backend modules, Prisma schema, Next.js candidate portal, and legal signing infrastructure.
- **Deliverables**: Three survey handoffs and comprehensive research report `RESEARCH_APPLICATION_TRACKING.md`.
- **Status**: Formally validated and accepted.

#### Milestone M2: Candidate Application Tracking Redesign (R2)
- **Scope**: Re-architect `frontend/src/app/candidate/applications/page.tsx` into a Master-Detail Workspace.
- **Dependencies**: M1 completion.
- **Key Tasks**:
  1. Build `ApplicationWorkspace.tsx` combining `ApplicationSwitcherRail` (left 380px) and `ApplicationDetailCanvas` (right flex-1).
  2. Implement `CompactApplicationCard.tsx` with logo, stage badge, unread dot, next action teaser, and keyboard navigation.
  3. Build interactive `VisualMilestoneStepper.tsx` covering all 5 stages with active/completed/terminal states and expected SLAs.
  4. Build contextual command centers: `InterviewCommandCenter.tsx`, `OfferDecisionArea.tsx`, `ContractGatewayCard.tsx`.
  5. Implement `useCandidateApplications` SWR hook with 15-second polling, focus revalidation, and mutation cache invalidation.
- **Acceptance Criteria**:
  - [ ] Candidate can switch seamlessly between 15+ concurrent applications without infinite vertical scroll.
  - [ ] Visual stepper dynamically updates stage progression and displays contextual action prompts.
  - [ ] Candidates can accept/reschedule/decline interviews and accept/decline offers directly from the workspace.
  - [ ] 100% compliant with brand tokens: `#2563EB`, `#EFF6FF`, `#3B82F6`, `#1F2937`, Inter font.

#### Milestone M3: Dedicated Candidate Contract Control Hub (R3)
- **Scope**: Build the centralized `/candidate/contracts/` repository and enhance post-signing legal verification.
- **Dependencies**: M1, M2.
- **Key Tasks**:
  1. Implement backend endpoint `GET /contracts/my` in `ContractsController` and `ContractsService` with pagination and KPI metrics aggregation.
  2. Create route `frontend/src/app/candidate/contracts/page.tsx` with top KPI summary cards (Active, Pending Signature, Counter-Signature, 30-day Warranty).
  3. Update `CandidateNav.tsx` and `CandidateHeader.tsx` with navigation links to the Contract Hub.
  4. Enhance `CandidateContractReviewModal.tsx` with dual-view tabs (10-Article HTML Viewer + PDF Canvas Viewer).
  5. Implement `AuditCertificateTab.tsx` displaying full DocuSign-standard signer forensic evidence, IP addresses, timestamps, and 1-click SHA-256 seal copy.
  6. Connect 30-day warranty countdown and 48-hour rebuttal counter-evidence submission flow (`CandidateWarrantyFeedbackModal.tsx`).
- **Acceptance Criteria**:
  - [ ] Candidate can view all employment contracts in one centralized dashboard.
  - [ ] Candidates can inspect DocuSign-standard audit trail, copy SHA-256 seal, and verify independently at `/verify-contract`.
  - [ ] Candidates can submit 48-hour counter-evidence rebuttal if employer files an unjust warranty claim.

#### Milestone M4: End-to-End Verification, Performance Optimization & Canary Rollout
- **Scope**: Rigorous testing across backend, frontend, performance profiling, and phased production rollout.
- **Dependencies**: M2, M3.
- **Key Tasks**:
  1. Execute unit and integration test suites (`npm run test` for backend and frontend).
  2. Write Playwright E2E tests simulating multi-job application tracking, interview rescheduling, and contract signing.
  3. Profile Core Web Vitals (LCP < 1.8s, CLS < 0.05, INP < 150ms).
  4. Deploy behind feature flag `NEXT_PUBLIC_ENABLE_NEW_TRACKING_UI` with canary rollout (10% -> 50% -> 100%).

---

## 2. Backend API Endpoint & Schema Adjustments

### 2.1 Proposed Endpoint: `GET /contracts/my`

To support the dedicated Candidate Contract Hub, the backend provides an authenticated endpoint returning all contracts belonging to the authenticated candidate across all job applications, enriched with lifecycle metrics.

#### Route Placement & Shadowing Defense Invariant:
> **CRITICAL ROUTE DECLARATION ORDER**: In `ContractsController` (`backend/src/modules/contracts/contracts.controller.ts`), `@Get('my')` **MUST** be declared **ABOVE** `@Get(':id')` (declared at line 242 with `ParseUUIDPipe`).
> In Express/NestJS router matching, route declarations evaluate sequentially top-down. If `@Get(':id')` is registered before `@Get('my')`, any incoming request to `/contracts/my` is intercepted by the parameterized route, and `ParseUUIDPipe` attempts to parse the string `'my'` as a UUID v4, immediately returning HTTP 400 Bad Request (`Validation failed (uuid v4 is expected)`). Registering `@Get('my')` before `@Get(':id')` ensures correct resolution.

#### Endpoint Contract:
```http
GET /contracts/my?status={status}&contractType={type}&signingMethod={method}&search={query}&page={page}&limit={limit}
```
- **Controller**: `backend/src/modules/contracts/contracts.controller.ts`
- **Method**: `@Get('my')` (declared before `@Get(':id')`)
- **Guards**: `@UseGuards(SupabaseAuthGuard, RolesGuard)` with `@Roles('CANDIDATE')`.
- **Query DTO (`QueryMyContractsDto`)**:
  ```typescript
  export enum CandidateContractFilterStatus {
    ALL = 'ALL',
    ACTIVE = 'ACTIVE',
    PENDING_SIGNATURE = 'PENDING_SIGNATURE',
    AWAITING_COUNTER_SIGNATURE = 'AWAITING_COUNTER_SIGNATURE',
    UPCOMING = 'UPCOMING',
    COMPLETED = 'COMPLETED',
    EXPIRED = 'EXPIRED',
    TERMINATED = 'TERMINATED',
    CANCELLED = 'CANCELLED',
  }

  export class QueryMyContractsDto {
    @IsOptional()
    @IsEnum(CandidateContractFilterStatus)
    status?: CandidateContractFilterStatus = CandidateContractFilterStatus.ALL;

    @IsOptional()
    @IsEnum(ContractType)
    contractType?: ContractType;

    @IsOptional()
    @IsEnum(ContractSigningMethod)
    signingMethod?: ContractSigningMethod;

    @IsOptional()
    @IsString()
    search?: string;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    page?: number = 1;

    @IsOptional()
    @Type(() => Number)
    @IsInt()
    @Min(1)
    @Max(50)
    limit?: number = 10;
  }
  ```

#### Service Implementation Logic (`ContractsService.findMine`):
```typescript
async findMine(userId: string, query: QueryMyContractsDto) {
  // 1. Resolve candidateProfile
  const candidate = await this.prisma.candidateProfile.findUnique({
    where: { userId },
  });
  if (!candidate) throw new NotFoundException('Không tìm thấy thông tin hồ sơ ứng viên.');

  // 2. Base filter scoping to candidate applications
  // Strictly filter out DRAFT contracts to maintain employer pre-release privacy!
  const where: Prisma.ContractWhereInput = {
    application: { candidateId: candidate.id },
    status: { not: ContractStatus.DRAFT },
  };

  if (query.contractType) where.contractType = query.contractType;
  if (query.signingMethod) where.signingMethod = query.signingMethod;

  // 3. Search query composition across relations
  // Note: JobPosting relates to Recruiter which relates to Company (JobPosting has NO direct company relation)
  const searchCondition: Prisma.ContractWhereInput | undefined = query.search ? {
    OR: [
      { contractNumber: { contains: query.search, mode: 'insensitive' } },
      { jobTitle: { contains: query.search, mode: 'insensitive' } },
      {
        application: {
          job: {
            recruiter: {
              company: { name: { contains: query.search, mode: 'insensitive' } },
            },
          },
        },
      },
    ],
  } : undefined;

  // 4. Status mapping with Asia/Ho_Chi_Minh (UTC+7) boundary normalization
  const now = new Date();
  let statusCondition: Prisma.ContractWhereInput | undefined;

  if (query.status === CandidateContractFilterStatus.PENDING_SIGNATURE) {
    statusCondition = {
      status: ContractStatus.APPROVED,
      candidateSignedAt: null,
      OR: [
        { signingMethod: { not: ContractSigningMethod.SMARTCA } },
        { employerSignedAt: { not: null } },
      ],
    };
  } else if (query.status === CandidateContractFilterStatus.AWAITING_COUNTER_SIGNATURE) {
    statusCondition = {
      status: ContractStatus.APPROVED,
      OR: [
        {
          signingMethod: ContractSigningMethod.ELECTRONIC,
          candidateSignedAt: { not: null },
          employerSignedAt: null,
        },
        {
          signingMethod: ContractSigningMethod.SMARTCA,
          employerSignedAt: null,
        },
      ],
    };
  } else if (query.status === CandidateContractFilterStatus.UPCOMING) {
    statusCondition = {
      status: ContractStatus.SIGNED,
      startDate: { gt: now },
    };
  } else if (query.status === CandidateContractFilterStatus.ACTIVE) {
    statusCondition = {
      status: ContractStatus.SIGNED,
      startDate: { lte: now },
      OR: [{ endDate: null }, { endDate: { gte: now } }],
    };
  } else if (query.status === CandidateContractFilterStatus.EXPIRED || query.status === CandidateContractFilterStatus.COMPLETED) {
    statusCondition = {
      status: ContractStatus.SIGNED,
      endDate: { lt: now },
    };
  } else if (query.status === CandidateContractFilterStatus.TERMINATED) {
    statusCondition = {
      status: ContractStatus.CANCELLED,
      isWarrantyClaimed: true,
    };
  } else if (query.status === CandidateContractFilterStatus.CANCELLED) {
    statusCondition = {
      status: { in: [ContractStatus.CANCELLED, ContractStatus.REJECTED] },
    };
  }

  // Combine search and status filters under AND to prevent overwriting where.OR!
  where.AND = [
    ...(searchCondition ? [searchCondition] : []),
    ...(statusCondition ? [statusCondition] : []),
  ];

  // 5. Query items and aggregate KPI metrics in parallel
  const [items, total, activeCount, pendingSignatureCount, awaitingCounterCount, warrantyClaimsCount] = await Promise.all([
    this.prisma.contract.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: { createdAt: 'desc' },
      include: {
        application: {
          select: {
            id: true,
            job: {
              select: {
                id: true,
                title: true,
                recruiter: {
                  select: {
                    company: {
                      select: {
                        id: true,
                        name: true,
                        logoUrl: true,
                        // Note: Company model has NO 'verified' column
                      },
                    },
                  },
                },
              },
            },
          },
        },
        warrantyClaim: true,
      },
    }),
    this.prisma.contract.count({ where }),
    this.prisma.contract.count({
      where: {
        application: { candidateId: candidate.id },
        status: ContractStatus.SIGNED,
        startDate: { lte: now },
        OR: [{ endDate: null }, { endDate: { gte: now } }],
      },
    }),
    this.prisma.contract.count({
      where: {
        application: { candidateId: candidate.id },
        status: ContractStatus.APPROVED,
        candidateSignedAt: null,
        OR: [
          { signingMethod: { not: ContractSigningMethod.SMARTCA } },
          { employerSignedAt: { not: null } },
        ],
      },
    }),
    this.prisma.contract.count({
      where: {
        application: { candidateId: candidate.id },
        status: ContractStatus.APPROVED,
        OR: [
          { signingMethod: ContractSigningMethod.ELECTRONIC, candidateSignedAt: { not: null }, employerSignedAt: null },
          { signingMethod: ContractSigningMethod.SMARTCA, employerSignedAt: null },
        ],
      },
    }),
    this.prisma.warrantyClaim.count({
      where: {
        contract: { application: { candidateId: candidate.id } },
        status: 'PENDING',
      },
    }),
  ]);

  return {
    data: items,
    metrics: {
      activeCount,
      pendingSignatureCount,
      awaitingCounterSignatureCount: awaitingCounterCount,
      warrantyActionRequiredCount: warrantyClaimsCount,
      totalContractsCount: total,
    },
    meta: {
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
    },
  };
}
```

---

### 2.2 Proposed Endpoint: `GET /contracts/:id/audit-certificate`

- **Purpose**: Generates and serves the complete DocuSign-standard cryptographic audit trail payload for third-party compliance verification.
- **Controller Route**: `@Get(':id/audit-certificate')`
- **Response Structure (Homogeneous Signing Compliant)**:
  ```json
  {
    "contractNumber": "HDLD-20261118-1001",
    "publicLookupCode": "8f4e2a1b-3c5d-4e7f-9a0b-1c2d3e4f5a6b",
    "documentTitle": "Hợp đồng lao động xác định thời hạn",
    "pdfBinarySha256": "7f8a9b2c3d4e5f6a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a",
    "termsFingerprint": "9a3b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b",
    "executedAt": "2026-11-18T11:00:24.000Z",
    "signingMethod": "SMARTCA",
    "signers": [
      {
        "role": "EMPLOYER",
        "name": "Lê Thị Mai",
        "email": "mai.nguyen@fintech.example.com",
        "title": "Giám đốc Nhân sự",
        "ipAddress": "115.78.23.45",
        "userAgent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)...",
        "signedAt": "2026-11-18T09:30:15.000Z",
        "method": "SMARTCA",
        "certificateSerial": "54:02:1A:8F:B3:9C:12:0D",
        "caIssuer": "VNPT-CA Remote Signing",
        "ocspStatus": "GOOD"
      },
      {
        "role": "CANDIDATE",
        "name": "Nguyễn Văn A",
        "email": "nguyenvana@email.com",
        "citizenId": "079095001234",
        "ipAddress": "14.161.42.110",
        "userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)...",
        "signedAt": "2026-11-18T10:15:32.000Z",
        "method": "SMARTCA",
        "certificateSerial": "2A:1B:0C:9D:8E:7F:6A:5B",
        "caIssuer": "VNPT-CA Remote Signing",
        "ocspStatus": "GOOD",
        "ersdConsentTimestamp": "2026-11-18T10:14:50.000Z"
      }
    ],
    "timeline": [
      { "action": "DRAFT_CREATED", "performedBy": "Lê Thị Mai", "timestamp": "2026-11-15T09:00:00.000Z" },
      { "action": "SUBMITTED_FOR_REVIEW", "performedBy": "Lê Thị Mai", "timestamp": "2026-11-16T14:20:00.000Z" },
      { "action": "TERMS_APPROVED", "performedBy": "Nguyễn Văn A", "timestamp": "2026-11-17T10:00:00.000Z" },
      { "action": "EMPLOYER_SIGNED_FIRST", "performedBy": "Lê Thị Mai (SmartCA)", "timestamp": "2026-11-18T09:30:15.000Z" },
      { "action": "CANDIDATE_COUNTERSIGNED", "performedBy": "Nguyễn Văn A (SmartCA)", "timestamp": "2026-11-18T10:15:32.000Z" },
      { "action": "PDF_BUFFER_SEALED", "performedBy": "SYSTEM", "timestamp": "2026-11-18T10:15:35.000Z" }
    ]
  }
  ```

---

### 2.3 Proposed Endpoint: `POST /applications/:id/withdraw` with DTO

- **Purpose**: Enables candidates to submit structured withdrawal requests with standardized categorization and audit notes.
- **Controller Route**: `@Post(':id/withdraw')`
- **Request Body DTO (`WithdrawApplicationDto`)**:
  ```typescript
  export class WithdrawApplicationDto {
    @IsOptional()
    @IsEnum(['ACCEPTED_ANOTHER_OFFER', 'SALARY_EXPECTATION_MISMATCH', 'LOCATION_COMMUTE_ISSUE', 'PERSONAL_REASON', 'OTHER'])
    reasonCategory?: string;

    @IsOptional()
    @IsString()
    @MaxLength(500)
    candidateNote?: string;
  }
  ```
- **Guards & Concurrency Defense**:
  - Checks `assertNoSignedContract`:
    ```typescript
    if (contract?.status === ContractStatus.SIGNED || contract?.candidateSignedAt != null) {
      throw new ConflictException('Không thể rút hồ sơ khi ứng viên đã thực hiện ký hợp đồng.');
    }
    ```
  - Appends audit entry into `ApplicationStatusHistory` capturing `reasonCategory` and `candidateNote`.

---

### 2.4 Proposed Endpoint: `GET /contracts/:id/download-signed`

- **Purpose**: Streams the certified, tamper-evident executed PDF for candidate and recruiter download.
- **Controller Route**: `@Get(':id/download-signed')`
- **Guards**: `@UseGuards(SupabaseAuthGuard, RolesGuard)` with `@Roles('CANDIDATE', 'RECRUITER', 'ADMIN')`.
- **Behavior**:
  - Verifies contract is `ContractStatus.SIGNED`.
  - Checks user access via `AccessControlService.getContractActorAccess`.
  - Streams binary PDF with headers:
    - `Content-Type: application/pdf`
    - `Content-Disposition: attachment; filename="Hop-Dong-Lao-Dong-${contract.contractNumber}.pdf"`
    - `X-Contract-SHA256: ${contract.pdfSha256Hash}`

---

## 3. Frontend Component Hierarchy & State Management Strategy

### 3.1 Component Architecture Hierarchy

```
frontend/src/app/candidate/applications/page.tsx (Server Component)
│
└── CandidateApplicationsWorkspace (Client Root: 'use client')
    │
    ├── WorkspaceHeaderStrip (Title, total count, /candidate job link)
    │
    └── MasterDetailContainer (grid grid-cols-12 gap-6)
        │
        ├── ApplicationSwitcherRail (col-span-12 lg:col-span-4 xl:col-span-4)
        │   ├── SearchFilterToolbar (Search input with clear button)
        │   ├── StatusCategoryTabs (All, Screening, Interviews, Offers, Concluded)
        │   ├── SortDropdown (Newest, Nearest Deadline, Highest Salary)
        │   └── CompactApplicationCardList (Virtualized or mapped list)
        │       └── CompactApplicationCard (Logo, title, company, stage badge, unread dot, action teaser)
        │
        └── ApplicationDetailCanvas (col-span-12 lg:col-span-8 xl:col-span-8)
            ├── DetailHeaderStrip (Job title, company link, withdraw action, view JD link)
            │
            ├── VisualMilestoneStepper (Interactive 5-stage progress bar & turnaround SLA)
            │
            ├── StageCommandCenter (Dynamic mount based on currentStage)
            │   ├── InterviewCommandCenter (Meeting link, accept/reschedule/decline, calendar sync)
            │   ├── OfferDecisionArea (Compensation breakdown, accept/decline, contract gateway)
            │   ├── HiredCelebrationCard (Contract access, onboarding info)
            │   └── TerminalAlertBanner (Rejection rationale or withdrawal confirmation)
            │
            └── WorkspaceDetailTabs (Tablist: Timeline, Resume, AI Insights)
                ├── TimelineHistoryTab (Chronological audit logs & status notes)
                ├── SubmittedResumeTab (Inline PDF viewer, proofUrl link)
                └── AiMatchBreakdownTab (Match score %, skill gaps, interview prep tips)

Modal Leaves:
├── CandidateWithdrawModal (Radio reason, confirm barrier, cascade warning)
├── CandidateRescheduleModal (3 proposed slots picker, reason, note)
└── CandidateContractReviewModal (Dual-view: 10 articles HTML + PDF scan viewer)
```

---

### 3.2 SWR State Management & Polling Strategy

To ensure real-time synchronization without WebSockets, the frontend integrates a robust client-side polling hook `useCandidateApplications`:

```typescript
// frontend/src/hooks/use-candidate-applications.ts
import useSWR from 'swr';
import { fetcherWithToken } from '@/lib/api-fetcher';

export function useCandidateApplications(token: string, selectedApplicationId?: string) {
  const swrKey = token ? ['/applications/me', token] : null;

  const { data, error, isLoading, mutate } = useSWR(
    swrKey,
    ([url, t]) => fetcherWithToken(url, t),
    {
      // Adaptive polling cadence: 15s when active, 60s when idle, 0 (paused) when tab hidden
      refreshInterval: () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return 0;
        return 15000;
      },
      revalidateOnFocus: true,
      revalidateOnReconnect: true,
      dedupingInterval: 5000,
      focusThrottleInterval: 10000,
    }
  );

  const applications = data?.data ?? [];
  const selectedApplication = applications.find((a: any) => a.id === selectedApplicationId) ?? applications[0];

  return {
    applications,
    selectedApplication,
    meta: data?.meta,
    isLoading,
    isError: error,
    invalidate: () => mutate(), // Standardized bound mutator for matching composite key
    refresh: mutate,
  };
}
```

#### Cache Invalidation Matrix (Composite Key Aligned):
Whenever a candidate executes a mutation, optimistic UI updates immediately transition the local cache, followed by an authoritative re-fetch using the bound mutator or predicate matcher:

| Mutation | Endpoint | Cache Invalidation Trigger | Optimistic State Update |
|---|---|---|---|
| **Rút hồ sơ (Withdraw)** | `POST /applications/:id/withdraw` | `invalidate()` or `mutate(['/applications/me', token])` | Immediately sets `currentStage = 'WITHDRAWN'` and clears active interviews. |
| **Xác nhận phỏng vấn** | `PATCH /interviews/:id/candidate-response` | `invalidate()` or `mutate(['/applications/me', token])` | Sets `candidateResponse = 'ACCEPTED'`. |
| **Đề xuất dời lịch** | `PATCH /interviews/:id/candidate-response` | `invalidate()` or `mutate(['/applications/me', token])` | Sets `candidateResponse = 'RESCHEDULE_REQUESTED'`. |
| **Chấp nhận đề nghị** | `POST /offers/:id/accept` | `invalidate()` + `mutate('/contracts/application/:id')` | Sets `offer.status = 'ACCEPTED'` and unlocks contract review. |
| **Đọc thông báo cập nhật**| `PATCH /notifications/application/:id/read` | `invalidate()` or `mutate(['/applications/me', token])` | Clears `hasUnreadUpdate` badge. |

---

## 4. Mermaid Workflow Sequence Diagrams

### 4.1 Sequence Diagram 1: Multi-Job Application Tracking & Stage Synchronization

```mermaid
sequenceDiagram
    autonumber
    actor Candidate as Candidate Portal (Browser)
    participant Backend as NestJS Applications Module
    participant DB as PostgreSQL (Prisma)
    participant Recruiter as Recruiter Portal
    participant MQ as RabbitMQ Bus

    Candidate->>Backend: GET /applications/me (Initial Load)
    Backend->>DB: Query applications (where: candidateId)
    DB-->>Backend: Return 3 active applications
    Backend-->>Candidate: Serialized list (hasUnreadUpdate: false)

    Note over Recruiter,Backend: Recruiter evaluates Application B
    Recruiter->>Backend: PATCH /applications/:id/stage (target: INTERVIEW_SCHEDULED)
    Backend->>DB: Update stage & create Notification record
    DB-->>Backend: Commit Transaction
    Backend->>MQ: Publish APPLICATION_STATUS_CHANGED event

    Note over Candidate,Backend: Client Polling Interval (15s elapsed)
    Candidate->>Backend: GET /applications/me (Poll)
    Backend->>DB: Query applications & unread notifications
    DB-->>Backend: Return applications (Application B has unread notification)
    Backend-->>Candidate: Serialized list (Application B: hasUnreadUpdate = true)
    
    Candidate->>Candidate: UI pulses Royal Blue accent bar & "Cập nhật mới" badge
    Candidate->>Backend: PATCH /notifications/application/:id/read
    Backend->>DB: Mark notifications as read
    Candidate->>Candidate: Unread badge cleared
```

---

### 4.2 Sequence Diagram 2: Candidate Interview Reschedule Negotiation Loop

```mermaid
sequenceDiagram
    autonumber
    actor Candidate as Candidate Portal
    participant Backend as Interviews Module
    participant DB as PostgreSQL
    actor Recruiter as Recruiter

    Candidate->>Candidate: Clicks "Đề xuất dời lịch phỏng vấn"
    Candidate->>Candidate: Selects 3 proposed time slots & enters explanation
    Candidate->>Backend: PATCH /interviews/:id/candidate-response
    Note over Candidate,Backend: Payload: response = RESCHEDULE_REQUESTED, proposedSlots: [...]
    
    Backend->>DB: Update interview candidateResponse & proposedSlots
    Backend->>DB: Insert ApplicationStatusHistory note
    DB-->>Backend: Commit
    Backend-->>Candidate: 200 OK (Status: RESCHEDULE_REQUESTED)
    Candidate->>Candidate: Display toast "Đã gửi đề xuất dời lịch"

    Backend->>Recruiter: Dispatches Notification "Ứng viên yêu cầu dời lịch phỏng vấn"
    Recruiter->>Backend: PATCH /interviews/:id/reschedule (Selects Slot 2)
    Backend->>DB: Update scheduledAt = Slot 2, candidateResponse = PENDING
    Backend->>DB: Insert ApplicationStatusHistory "Dời lịch thành công"
    DB-->>Backend: Commit

    Candidate->>Backend: GET /applications/me (SWR Poll)
    Backend-->>Candidate: Updated interview with new scheduledAt
    Candidate->>Candidate: Display banner "Lịch phỏng vấn mới đã được cập nhật"
```

---

### 4.3 Sequence Diagram 3A: Homogeneous Electronic OTP Signing Flow

```mermaid
sequenceDiagram
    autonumber
    actor Candidate as Candidate Portal
    actor Employer as Employer / HR
    participant Contracts as Contracts Module
    participant DB as PostgreSQL
    participant Outbox as ContractSignedOutbox
    participant MQ as RabbitMQ
    participant Consumer as ContractSignedConsumer
    participant Apps as Applications Module

    Note over Candidate,Contracts: Step 1: Candidate signs electronically via OTP
    Candidate->>Contracts: POST /contracts/:id/request-otp
    Contracts-->>Candidate: 6-digit OTP emailed (5 min TTL)
    Candidate->>Contracts: POST /contracts/:id/e-sign (otpCode, signatureCanvas)
    Contracts->>DB: Update candidateSignatureUrl, candidateSignedAt, status = APPROVED
    DB-->>Contracts: Commit

    Note over Employer,Contracts: Step 2: Employer countersigns via Electronic OTP
    Employer->>Contracts: POST /contracts/:id/request-otp (Employer signer)
    Contracts-->>Employer: 6-digit OTP emailed
    Employer->>Contracts: POST /contracts/:id/e-sign (otpCode, signatureCanvas)
    Contracts->>DB: Update employerSignedAt, status = SIGNED
    Contracts->>Contracts: Render final executed PDF buffer & compute SHA-256 binary hash
    Contracts->>DB: Store pdfSha256Hash, write auditCertificate JSON & Outbox Record
    DB-->>Contracts: Commit Transaction

    Note over Outbox,Consumer: Step 3: Outbox Publisher & Quota-Guarded Promotion
    Outbox->>MQ: Publish CONTRACT_SIGNED event
    MQ->>Consumer: Consume CONTRACT_SIGNED event
    Consumer->>DB: SELECT id FROM job_postings WHERE id = ... FOR UPDATE
    Consumer->>DB: Count current hiredCount
    alt hiredCount < targetHires
        Consumer->>Apps: Advance Application currentStage from OFFERED -> HIRED
        Apps->>DB: Update ApplicationStage = HIRED, hrDecision = ACCEPTED
        Apps->>DB: Insert ApplicationStatusHistory "Hợp đồng đã ký hoàn tất. Trúng tuyển."
        DB-->>Apps: Commit Transaction
    else Quota Reached
        Consumer->>DB: Record outcome STAGE_CONFLICT (Keep candidate at OFFERED)
        Consumer->>DB: Alert hiring manager for administrative reconciliation
    end
```

---

### 4.4 Sequence Diagram 3B: Homogeneous SmartCA Digital Certificate Signing Flow

```mermaid
sequenceDiagram
    autonumber
    actor Employer as Employer / HR
    actor Candidate as Candidate Portal
    participant Contracts as Contracts Module
    participant SmartCA as VNPT SmartCA Engine
    participant DB as PostgreSQL
    participant Outbox as ContractSignedOutbox
    participant MQ as RabbitMQ
    participant Consumer as ContractSignedConsumer

    Note over Employer,SmartCA: Step 1: Employer signs FIRST via VNPT SmartCA (Mandatory Sequential Order)
    Employer->>Contracts: POST /contracts/smartca/:id/connect (Terms version verified)
    Employer->>Contracts: POST /contracts/smartca/:id/attempts (side: EMPLOYER)
    Contracts->>SmartCA: Dispatch signature request to VNPT Remote Signing HSM
    SmartCA-->>Contracts: Return signed PDF Buffer (Employer signature embedded)
    Contracts->>DB: Store employerSignedAt, employerSmartcaAttemptId, firstSignaturePath
    DB-->>Contracts: Commit Transaction
    Contracts->>Candidate: Notify "NTD đã ký số SmartCA. Vui lòng ký đối ứng."

    Note over Candidate,SmartCA: Step 2: Candidate signs SECOND via VNPT SmartCA
    Candidate->>Contracts: POST /contracts/smartca/:id/connect
    Candidate->>Contracts: POST /contracts/smartca/:id/attempts (side: CANDIDATE)
    Contracts->>Contracts: Verify employerSignedAt != null (Order guard)
    Contracts->>SmartCA: Incremental update signing on employer-signed PDF
    SmartCA-->>Contracts: Return dual-signed PDF Buffer
    Contracts->>Contracts: pyHanko cryptographic verification (Two distinct cert chains)
    Contracts->>DB: Update candidateSignedAt, status = SIGNED
    Contracts->>Contracts: Compute SHA-256 seal on executed binary PDF
    Contracts->>DB: Store pdfSha256Hash, auditCertificate & Outbox Record
    DB-->>Contracts: Commit Transaction

    Note over Outbox,Consumer: Step 3: Outbox Publisher & Quota-Guarded Promotion
    Outbox->>MQ: Publish CONTRACT_SIGNED event
    MQ->>Consumer: Consume event with Job row lock (FOR UPDATE)
    Consumer->>Consumer: Verify hiredCount < targetHires before promotion
```

---

### 4.5 Sequence Diagram 5: 48-Hour Warranty Counter-Evidence Rebuttal & Dispute Resolution Flow

```mermaid
sequenceDiagram
    autonumber
    actor Recruiter as Recruiter / Employer
    actor Candidate as Candidate
    participant Backend as Contracts Module
    participant DB as PostgreSQL
    actor Admin as Platform Admin

    Recruiter->>Backend: POST /contracts/:id/warranty-claim (Report No-Show / Resignation)
    Backend->>DB: Create WarrantyClaim (status: PENDING, rebuttalDeadline: now + 48h)
    Backend->>Candidate: Urgent Notification (Email & In-App) "48 giờ đối chất bảo hành"

    opt Admin attempts premature approval
        Admin->>Backend: POST /admin/contracts/warranty/:id/approve
        Backend->>Backend: Check (!candidateResponse && now < rebuttalDeadline)
        Backend-->>Admin: 400 Bad Request ("Chưa hết thời hạn 48 giờ đối chất của ứng viên")
    end

    alt Candidate submits counter-evidence within 48h
        Candidate->>Backend: POST /contracts/:id/warranty/candidate-feedback
        Note over Candidate,Backend: Submits timesheet proof, handover log, explanation
        Backend->>DB: Update WarrantyClaim (status: INVESTIGATING, candidateResponse: feedback)
        Backend->>DB: Freeze recruiter warranty credit refund in escrow
        Admin->>Backend: Reviews counter-evidence & arbitrates dispute
        alt Dispute resolved in candidate's favor (Company misconduct/mutual)
            Admin->>DB: Update WarrantyClaim status = REJECTED
            Admin->>DB: Set contract status = TERMINATED (neutral, NOT REJECTED)
        else Claim validated
            Admin->>DB: Update WarrantyClaim status = APPROVED
            Admin->>DB: Set application stage = REJECTED, refund credit to employer
        end
    else 48 hours elapse without candidate response
        Backend->>DB: Cron sets candidateResponse = 'NO_RESPONSE_TIMEOUT'
        Admin->>Backend: POST /admin/contracts/warranty/:id/approve
        Backend->>DB: Update WarrantyClaim status = APPROVED, cancel contract
    end
```

---

## 5. Quality Assurance, Testing Strategy & Verification Plan

### 5.1 Test Suites Structure

| Test Level | Target Target / File | Test Objective | Framework |
|---|---|---|---|
| **Unit Test** | `application-stage-machine.spec.ts` | Verify all permitted and forbidden transitions across 9 stages, note requirements, and terminal invariants. | Jest |
| **Unit Test** | `contracts.service.spec.ts` | Verify OTP generation, cooldown, canvas signature hashing, and dual-party signing completion. | Jest |
| **Integration Test** | `contract-signed.consumer.spec.ts` | Verify RabbitMQ contract signed consumption, row-level locking, `HIRED` transition, and quota auto-closing. | Jest + Supertest |
| **Concurrency Test** | `challenger-concurrency.spec.ts` | Verify quota overrun block inside FOR UPDATE, partial-sign withdrawal guard, ABA optimistic versioning, closed job reopen guard, and interview scheduling row lock. | Jest |
| **Integration Test** | `candidate-application-link.spec.ts` | Verify `GET /applications/me` scoping by `candidateId` and deep-linking by `applicationId`. | Jest |
| **Frontend Component** | `VisualMilestoneStepper.test.tsx` | Verify rendering of 5 stages across active, completed, and terminal alert states. | Vitest / RTL |
| **Frontend Component** | `ApplicationSwitcherRail.test.tsx` | Verify search substring filtering, status category tabs, and sort dropdown triggers. | Vitest / RTL |
| **E2E Scenario** | `candidate-tracking-journey.e2e.ts` | Full journey: Login -> Switch applications -> Reschedule interview -> Accept offer -> Review contract -> Download certificate. | Playwright |

---

### 5.2 Performance Benchmarks & Core Web Vitals Targets
- **Largest Contentful Paint (LCP)**: ≤ 1.8 seconds (SSR initial paint of selected application detail).
- **Cumulative Layout Shift (CLS)**: ≤ 0.05 (Strict skeleton dimensions matching loaded card dimensions).
- **Interaction to Next Paint (INP)**: ≤ 150ms (Instant tab and application switching).
- **Client Polling Footprint**: Peak background network payload < 4KB per poll via gzip compression.

---

## 6. Rollout, Feature Flags & Rollback Plan

### 6.1 Feature Flag Configuration
The new user interfaces are guarded by environment feature flags:
```env
# Frontend Configuration (.env)
NEXT_PUBLIC_ENABLE_NEW_TRACKING_UI=true
NEXT_PUBLIC_ENABLE_CONTRACT_HUB=true
```

### 6.2 Phased Canary Deployment Strategy
1. **Phase 1: Internal Dogfooding (Day 1)**: Enabled exclusively for internal team candidate accounts (`@company.internal`).
2. **Phase 2: Beta Pilot (Day 2)**: 10% of active candidates randomly assigned via cookie bucket. Monitor error logs, Sentry alerts, and SWR polling server load.
3. **Phase 3: Half Rollout (Day 3)**: 50% traffic allocation. Validate PostgreSQL connection pool stability under 15s polling.
4. **Phase 4: Full Release (Day 4)**: 100% traffic allocation. Deprecate legacy vertical stack code.

### 6.3 Rollback Trigger Conditions & Contingency Protocol
- **Trigger Conditions**:
  - API 5xx error rate exceeds 0.5% over a 5-minute sliding window.
  - PostgreSQL database connection pool exceeds 85% capacity.
  - Sentry reports critical uncaught JavaScript errors in `ApplicationWorkspace`.
- **Contingency Action**:
  - Instantly toggle `NEXT_PUBLIC_ENABLE_NEW_TRACKING_UI=false` in deployment environment variables (takes effect within 60s without code rebuild).
  - Platform automatically reverts to the proven legacy Server-Component view.
