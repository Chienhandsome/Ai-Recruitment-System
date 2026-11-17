# RESEARCH REPORT: Candidate Application Tracking Architecture (Single & Multiple Jobs)

**Document Reference**: ARCH-RES-2026-R1  
**Project**: AI-Powered Recruitment & Electronic Contract Management Platform  
**Target Modules**: `backend/src/modules/applications/`, `interviews/`, `jobs/`, `offers/`, `contracts/`, `notifications/`, `contract-verification/`  
**Frontend Reference**: `frontend/src/app/candidate/applications/page.tsx`  
**Prisma Schema**: `backend/prisma/schema.prisma`  
**Author**: Plan & Design Synthesis Specialist  
**Status**: Publication-Grade Architectural Specification  

---

## 1. Executive Summary & Domain Context

In modern digital recruitment systems, candidate application tracking represents the core workflow engine connecting four key participant classes:
1. **Candidates**: Seeking transparency, predictable evaluation timelines, prompt interview scheduling, and clear offer/contract terms.
2. **Recruiters & Hiring Managers**: Managing pipelines, reviewing resumes, scheduling multi-round evaluations, issuing offers, and drafting employment contracts.
3. **AI Matching & Screening Workers**: Asynchronously scoring resumes, generating match explanations, conducting automated screening sessions, and triggering threshold-based pipeline promotions.
4. **Platform & Legal Authorities**: Enforcing regulatory compliance (e.g., Vietnam Labor Code 2019, Law on E-Transactions 2023), identity verification, and tamper-evident audit trails.

Candidates frequently submit multiple applications concurrently across different job positions and hiring organizations. An application may be at the `RECEIVED` stage for Job A, at `INTERVIEW_SCHEDULED` for Job B, and at `OFFERED` for Job C. The recruitment platform must guarantee absolute state consistency across these parallel lifecycles, isolate data boundaries between independent companies, prevent scheduling collisions, and enforce strict state machine invariants.

This research report provides an exhaustive, code-level architectural analysis of the end-to-end tracking pipeline from the NestJS backend to the Next.js candidate portal. Grounded in the codebase ground truth, it systematically breaks down data flows, state machines, synchronization transports, and concurrency defenses governing the application lifecycle.

---

## 2. End-to-End Tracking Architecture & Module Topology

### 2.1 Backend Module Topology

The backend application tracking and contract execution engine comprises seven cooperating NestJS modules:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                                   NESTJS BACKEND MODULES                                │
└────────────────────────────────────────────────────────────────────────────────────────┘
          │                                 │                                │
          ▼                                 ▼                                ▼
┌──────────────────┐              ┌──────────────────┐             ┌──────────────────┐
│   Applications   │◄────────────►│    Interviews    │◄───────────►│      Offers      │
│     Module       │              │      Module      │             │      Module      │
└─────────┬────────┘              └─────────┬────────┘             └─────────┬────────┘
          │                                 │                                │
          │                                 │                                │
          ▼                                 ▼                                ▼
┌──────────────────┐              ┌──────────────────┐             ┌──────────────────┐
│  Notifications   │              │    Contracts     │◄───────────►│  SmartCA/Crypto  │
│     Module       │              │      Module      │             │   Verification   │
└──────────────────┘              └─────────┬────────┘             └──────────────────┘
                                            │
                                            ▼
                                  ┌──────────────────┐
                                  │   RabbitMQ Bus   │
                                  │ (Outbox/Inbox)   │
                                  └──────────────────┘
```

1. **`ApplicationsModule` (`backend/src/modules/applications/`)**:
   - Manages candidate application submissions (`applyForJob`), query filtering (`findMine`, `findAllForRecruiter`), stage progression (`updateStage`), and candidate withdrawal (`withdraw`).
   - Implements the stage machine invariant rules (`application-stage-machine.ts`).
   - Consumes AI evaluation results via RabbitMQ (`applications.consumer.ts`) and contract execution events (`contract-signed.consumer.ts`).
2. **`InterviewsModule` (`backend/src/modules/interviews/`)**:
   - Manages interview pipelines (`InterviewProcess`), sequential rounds (`InterviewRound`), standalone interviews (`Interview`), and AI video screening sessions (`AiInterviewSession`).
   - Automatically synchronizes application stage to `INTERVIEW_SCHEDULED` upon booking, and to `INTERVIEWED` upon evaluation feedback submission.
   - Executes background cron jobs to auto-reject unexcused no-show candidates after a 24-hour grace period.
3. **`JobsModule` (`backend/src/modules/jobs/`)**:
   - Governs job postings (`JobPosting`), recruiter subscription tier applicant caps, and automated closing when target hire quotas are fulfilled (`autoCloseOnQuota`).
4. **`OffersModule` (`backend/src/modules/offers/`)**:
   - Governs formal job offers (`Offer`), salary terms, expiration deadlines, and candidate acceptance/decline workflows.
   - Manages transition to `OFFERED` and outbox event dispatching upon acceptance.
5. **`ContractsModule` (`backend/src/modules/contracts/`)**:
   - Manages the lifecycle of employment contracts (`Contract`), revision negotiation, and dual e-signature methods:
     - 6-digit email OTP + HTML5 canvas signature (DocuSign model).
     - VNPT SmartCA cloud digital certificate signing.
     - Wet-ink physical scan upload and verification (`MANUAL`).
   - Emits transactional outbox events (`CONTRACT_SIGNED`) when both parties complete execution.
6. **`ContractVerificationModule` (`backend/src/modules/contract-verification/`)**:
   - Handles signer identity verification (CCCD / Passport) and legal prerequisite checks before signing.
7. **`NotificationsModule` (`backend/src/modules/notifications/`)**:
   - Dispatches in-app alerts on status changes and computes the unread change indicator (`hasUnreadUpdate`).

---

### 2.2 Database Schema & Relational Model

The relational architecture is defined in `backend/prisma/schema.prisma`. Below is the entity-relationship mapping governing candidate applications:

```
┌───────────────────────────┐         1:N         ┌───────────────────────────┐
│     CandidateProfile      │────────────────────►│        Application        │
└───────────────────────────┘                     │  id: UUID (PK)            │
                                                  │  jobId: UUID (FK)         │
┌───────────────────────────┐         1:N         │  candidateId: UUID (FK)   │
│        JobPosting         │────────────────────►│  resumeId: UUID (FK)      │
└───────────────────────────┘                     │  currentStage: Enum       │
                                                  │  processingStatus: Enum   │
                                                  │  appliedAt: Timestamp     │
                                                  │  hrDecision: Enum         │
                                                  └─────────────┬─────────────┘
                                                                │
           ┌─────────────────────┬──────────────────────────────┼─────────────────────────────┐
           │ 1:N                 │ 1:N                          │ 1:1                         │ 1:1
           ▼                     ▼                              ▼                             ▼
┌─────────────────────┐ ┌─────────────────────┐  ┌─────────────────────┐       ┌─────────────────────┐
│ApplicationStatusHist│ │      Interview      │  │        Offer        │       │      Contract       │
│  previousStage      │ │  scheduledAt        │  │  salary / currency  │       │  contractNumber     │
│  newStage           │ │  candidateResponse  │  │  status: PENDING... │       │  status: DRAFT...   │
│  note / changedBy   │ │  locationOrLink     │  │  expiresAt          │       │  pdfSha256Hash      │
└─────────────────────┘ └─────────────────────┘  └─────────────────────┘       │  auditCertificate   │
                                                                               └─────────────────────┘
```

#### Detailed Model Specifications

1. **`Application` (`backend/prisma/schema.prisma:894-934`)**:
   - `id`: UUID (Primary Key).
   - `jobId`: UUID (FK referencing `JobPosting.id`, cascade delete).
   - `candidateId`: UUID (FK referencing `CandidateProfile.id`, cascade delete).
   - `resumeId`: UUID (FK referencing `Resume.id`, cascade delete).
   - `source`: `ApplicationSource` (`DIRECT_APPLY`, `TALENT_POOL_INVITATION`, `REFERRAL`).
   - `processingStatus`: `ApplicationProcessingStatus` (`UPLOADED`, `QUEUED`, `PARSING`, `NORMALIZING`, `MATCHING`, `SCORING`, `COMPLETED`, `FAILED`).
   - `currentStage`: `ApplicationStage` (`RECEIVED`, `SCREENING`, `SHORTLISTED`, `INTERVIEW_SCHEDULED`, `INTERVIEWED`, `OFFERED`, `HIRED`, `REJECTED`, `WITHDRAWN`).
   - `hrDecision`: `HrDecision` (`PENDING`, `ACCEPTED`, `REJECTED`, `CONSIDER`).
   - `hrNotes`: Text string for internal recruiter collaboration.
   - `appliedAt`: Timestamp of initial submission.
   - `updatedAt`: Timestamp of last mutation.
   - **Indexes & Invariants**:
     - `@@unique([jobId, candidateId])`: Guarantees a candidate can submit exactly one active application per job posting.
     - `@@index([jobId, currentStage, appliedAt])`: Optimizes recruiter pipeline queries.
     - `@@index([candidateId, appliedAt])`: Optimizes candidate application history queries.
     - `@@index([currentStage])`: Optimizes global status counts.

2. **`ApplicationStatusHistory` (`backend/prisma/schema.prisma:936-948`)**:
   - `id`: UUID (Primary Key).
   - `applicationId`: UUID (FK referencing `Application.id`, cascade delete).
   - `previousStage`: `ApplicationStage?` (Null for initial creation).
   - `newStage`: `ApplicationStage` (Target stage).
   - `changedByUserId`: UUID? (FK referencing `User.id`; null if transition was triggered by automated AI/cron worker).
   - `note`: Text describing the reason for the transition (e.g. AI score justification, interview booking note, rejection reason, or withdrawal note).
   - `createdAt`: Timestamp.
   - **Index**: `@@index([applicationId, createdAt])` for fast chronological audit retrieval.

---

## 3. Candidate Application Query Architecture & Data Flows

### 3.1 Endpoint Contract & Guard Pipeline

Candidate application data retrieval is centralized through a single authenticated endpoint:
```http
GET /applications/me?applicationId={uuid}&stage={stage}&page={page}&limit={limit}
```

- **Controller**: `ApplicationsController.findMine` (`backend/src/modules/applications/applications.controller.ts:66-76`)
- **Service**: `ApplicationsService.findMine` (`backend/src/modules/applications/applications.service.ts:1478-1655`)
- **Guards**: `@UseGuards(SupabaseAuthGuard, RolesGuard)` with `@Roles('CANDIDATE')`.
  - Resolves Supabase JWT bearer token to authenticate user identity (`req.user.id`).
  - Resolves `CandidateProfile` where `userId = req.user.id`. If no profile exists, throws `NotFoundException('Không tìm thấy thông tin hồ sơ ứng viên.')`.

#### Query Parameters Specification (`QueryMyApplicationsDto`):
| Parameter | Type | Validation Rules | Default | Description |
|---|---|---|---|---|
| `applicationId` | `string` (UUID v4) | `@IsOptional()`, `@IsUUID('4')` | `undefined` | Scopes query to exactly one application. When present, overrides `stage` and forces `page = 1`. |
| `stage` | `ApplicationStage` | `@IsOptional()`, `@IsEnum(ApplicationStage)` | `undefined` | Filters applications by pipeline stage (e.g., `OFFERED`, `INTERVIEW_SCHEDULED`). |
| `page` | `number` | `@IsOptional()`, `@Type(() => Number)`, `@IsInt()`, `@Min(1)` | `1` | Pagination page number. |
| `limit` | `number` | `@IsOptional()`, `@Type(() => Number)`, `@IsInt()`, `@Min(1)`, `@Max(50)` | `20` | Page size limit. |

---

### 3.2 Single vs. Multiple Applications Query Execution

The query behavior bifurcates dynamically based on the presence of `applicationId`:

#### Mode A: Single Application Deep-Link Query (`?applicationId={uuid}`)
1. **Query Construction**:
   ```typescript
   const where: Prisma.ApplicationWhereInput = {
     id: query.applicationId,
     candidateId: candidate.id, // Mandatory security scoping
   };
   ```
2. **Behavioral Invariants**:
   - `stage` parameter is ignored to ensure the candidate can retrieve the application regardless of stage changes.
   - `skip` is 0 and `take` is 1.
   - Used when navigating from external email notifications, SMS alerts, or deep-linking from the Candidate Dashboard.

#### Mode B: Multiple Concurrent Applications Listing
1. **Query Construction**:
   ```typescript
   const where: Prisma.ApplicationWhereInput = {
     candidateId: candidate.id,
     ...(query.stage ? { currentStage: query.stage } : {}),
   };
   ```
2. **Behavioral Invariants**:
   - Returns paginated applications sorted by submission date (`appliedAt: 'desc'`).
   - Computes pagination metadata: `total`, `page`, `limit`, `totalPages`.
   - Used for the primary candidate applications workspace.

---

### 3.3 Relational Inclusions & Serialization Boundaries

In both modes, `ApplicationsService.findMine` executes an eager join with the following relational models:

1. **`job`**:
   - Selects job identifiers, title, location, work type (`FULL_TIME`, `REMOTE`, `HYBRID`), and salary terms.
   - Includes `company`: `id`, `name`, `logoUrl`, `verified`.
   - Includes `recruiter`: `title`, `fullName`, `email`, `phone`.
2. **`resume`**:
   - Selects `id`, `originalFileName`, `mimeType`, `fileSizeBytes`, `createdAt`.
3. **`statusHistories`**:
   - Ordered by `createdAt: 'desc'`.
   - Serializes `id`, `previousStage`, `newStage`, `note`, `createdAt`.
   - Exposes human recruiter rationale as well as automated AI match explanations to the candidate.
4. **`interviews`**:
   - Ordered by `scheduledAt: 'desc'`.
   - Includes `id`, `title`, `type` (`ONLINE`, `OFFLINE`), `status`, `scheduledAt`, `durationMinutes`, `locationOrLink`, `candidateResponse`, `candidateNotes`, `proposedSlots`.
   - Includes `round`: `id`, `order`, `title`, `status`.
5. **`interviewProcess`**:
   - Includes overall interview pipeline status (`ACTIVE`, `COMPLETED`, `CANCELLED`), `currentRoundOrder`, and all configured `rounds`.
6. **`aiInterviewSessions`**:
   - Includes `id`, `status` (`CREATED`, `IN_PROGRESS`, `COMPLETED`, `EXPIRED`, `TERMINATED`), `deadlineAt`, `launchUrl`.
7. **`offer`**:
   - Includes complete official offer terms: `id`, `status` (`PENDING`, `ACCEPTED`, `DECLINED`, `EXPIRED`, `CANCELLED`), `salary`, `salaryPeriod`, `currency`, `benefits`, `startDate`, `expiresAt`, `offerLetterUrl`, `workType`, `workLocation`, `contactName`, `contactEmail`, `contactPhone`.

#### CRITICAL ARCHITECTURAL FINDING: The Separation of Contracts
A crucial finding in the backend architecture is that **`Application.contract` is NOT serialized** in `GET /applications/me`:
- **Why Contracts Are Omitted**:
  - Employers draft employment agreements in `DRAFT` status well before releasing them to candidates.
  - If the contract relation were eagerly joined in the general application listing query, internal company draft terms, legal clauses, and pending adjustments would be leaked over the network.
- **Dedicated Contract Access Protocol**:
  - Candidates inspect contracts via `GET /contracts/application/:applicationId` (`contracts.controller.ts:116`).
  - `contracts.service.ts:774` enforces the strict security check:
    ```typescript
    if (isCandidate && contract.status === ContractStatus.DRAFT) {
      return { contract: null };
    }
    ```
  - Contracts only become visible to the candidate once the recruiter transitions the status to `PENDING_REVIEW` via `POST /contracts/:id/send`.
- **Frontend Architectural Implication**: The candidate tracking page must trigger a secondary fetch to `GET /contracts/application/:applicationId` whenever an application is in the `OFFERED` or `HIRED` stages to display the e-signing gateway and post-signing controls.

---

### 3.4 Canonical Response Payload Specification

```json
{
  "data": [
    {
      "id": "c1f7a8e2-9b24-4f81-9b12-8e1234567890",
      "job": {
        "id": "j2a3b4c5-1111-2222-3333-444455556666",
        "title": "Senior Backend Architect (Node.js/PostgreSQL)",
        "location": "Ho Chi Minh City, Vietnam (Hybrid)",
        "company": {
          "id": "comp-001",
          "name": "FinTech Innovations Global",
          "logoUrl": "https://storage.cdn/logos/fintech.png"
        },
        "recruiter": {
          "title": "Lead Talent Acquisition",
          "fullName": "Nguyen Thi Mai",
          "email": "mai.nguyen@fintech.example.com",
          "phone": "+84901234567"
        }
      },
      "currentStage": "INTERVIEW_SCHEDULED",
      "processingStatus": "COMPLETED",
      "hasUnreadUpdate": false,
      "appliedAt": "2026-11-10T08:30:00.000Z",
      "updatedAt": "2026-11-12T09:15:00.000Z",
      "resume": {
        "id": "res-9988",
        "originalFileName": "NguyenVanA_Resume_SeniorBackend.pdf",
        "mimeType": "application/pdf",
        "fileSizeBytes": 245100,
        "createdAt": "2026-11-01T10:00:00.000Z"
      },
      "statusHistories": [
        {
          "id": "hist-002",
          "previousStage": "SHORTLISTED",
          "newStage": "INTERVIEW_SCHEDULED",
          "note": "Lên lịch phỏng vấn: Vòng 1 - Kiến trúc hệ thống (14/11/2026 14:00)",
          "createdAt": "2026-11-12T09:15:00.000Z"
        },
        {
          "id": "hist-001",
          "previousStage": "RECEIVED",
          "newStage": "SHORTLISTED",
          "note": "AI matching score 89 vượt ngưỡng tuyển chọn tự động 80.",
          "createdAt": "2026-11-10T08:35:12.000Z"
        }
      ],
      "interviews": [
        {
          "id": "iv-4401",
          "title": "Phỏng vấn Kiến trúc & Concurrency",
          "type": "ONLINE",
          "status": "SCHEDULED",
          "candidateResponse": "PENDING",
          "scheduledAt": "2026-11-14T14:00:00.000Z",
          "durationMinutes": 60,
          "locationOrLink": "https://meet.google.com/xyz-abcd-efg",
          "round": {
            "order": 1,
            "title": "Vòng 1 - Kỹ thuật chuyên sâu"
          }
        }
      ],
      "offer": null
    }
  ],
  "meta": {
    "total": 1,
    "page": 1,
    "limit": 20,
    "totalPages": 1
  }
}
```

---

## 4. Comprehensive State Transition Mapping across All 9 Lifecycle Stages

The lifecycle of every application is governed by a deterministic finite state machine defined in `backend/src/modules/applications/application-stage-machine.ts`.

### 4.1 State Machine Transition Matrix

```
                      ┌──────────────┐
                      │   RECEIVED   │
                      └──────┬───────┘
                             │
            ┌────────────────┴────────────────┐
            ▼                                 ▼
     ┌──────────────┐                  ┌──────────────┐
     │  SCREENING   │◄────────────────►│ SHORTLISTED  │
     └──────┬───────┘                  └──────┬───────┘
            │                                 │
            └────────────────┬────────────────┘
                             │
                             ▼
                 ┌───────────────────────┐
                 │  INTERVIEW_SCHEDULED  │
                 └───────────┬───────────┘
                             │
                             ▼
                 ┌───────────────────────┐
                 │      INTERVIEWED      │
                 └───────────┬───────────┘
                             │
                             ▼
                 ┌───────────────────────┐
                 │        OFFERED        │
                 └───────────┬───────────┘
                             │
                             ▼
                 ┌───────────────────────┐
                 │         HIRED         │ (Terminal)
                 └───────────────────────┘

    ┌─────────────────────────────────────────────────────────┐
    │ Branching Terminal Stages:                              │
    │  - REJECTED: From any stage (Can reopen to SCREENING)   │
    │  - WITHDRAWN: By Candidate from any non-signed stage    │
    └─────────────────────────────────────────────────────────┘
```

| Current Stage | Permitted Target Stages | Recruiter Permitted Targets | Invariant Enforcements & Preconditions |
|---|---|---|---|
| **RECEIVED** | `SCREENING`, `SHORTLISTED`, `REJECTED`, `WITHDRAWN` | `SCREENING`, `SHORTLISTED`, `REJECTED` | Automatic entry on submission. AI worker auto-promotes based on matching score. |
| **SCREENING** | `SHORTLISTED`, `INTERVIEW_SCHEDULED`, `REJECTED`, `WITHDRAWN` | `SHORTLISTED`, `INTERVIEW_SCHEDULED`, `REJECTED` | Recruiter reviews profile. Mandatory note if moved to `REJECTED`. |
| **SHORTLISTED** | `INTERVIEW_SCHEDULED`, `SCREENING`, `OFFERED`, `REJECTED`, `WITHDRAWN` | `INTERVIEW_SCHEDULED`, `SCREENING`, `OFFERED` (via Offer issuance only), `REJECTED` | Direct offer issuance allowed from Shortlisted for senior hires. Demotion to Screening requires note. |
| **INTERVIEW_SCHEDULED** | `INTERVIEWED`, `SHORTLISTED`, `REJECTED`, `WITHDRAWN` | `INTERVIEWED`, `SHORTLISTED`, `REJECTED` | Triggered automatically when interview is created. Cross-job schedule collision checked. |
| **INTERVIEWED** | `OFFERED`, `INTERVIEW_SCHEDULED`, `SHORTLISTED`, `REJECTED`, `WITHDRAWN` | `OFFERED` (via Offer issuance only), `INTERVIEW_SCHEDULED` (next round), `SHORTLISTED`, `REJECTED` | Triggered automatically when recruiter submits interview evaluation score. |
| **OFFERED** | `HIRED`, `INTERVIEWED`, `SHORTLISTED`, `REJECTED`, `WITHDRAWN` | `INTERVIEWED` (if offer revoked), `SHORTLISTED`, `REJECTED` | **BLOCKED on `PATCH /stage`**. Can ONLY be set by `POST /offers`. Candidate can Accept or Decline. |
| **HIRED** | *None (Terminal)* | *None (Terminal)* | **BLOCKED on `PATCH /stage`**. Can ONLY be set by RabbitMQ `CONTRACT_SIGNED` consumer upon dual signature completion. |
| **REJECTED** | `SCREENING` *(Reopening)* | `SCREENING` *(Reopening)* | Reopening permitted only with non-empty justification note. Cancels pending interviews on entry. |
| **WITHDRAWN** | *None (Terminal)* | *None (Candidate only)* | **BLOCKED for Recruiters**. Candidate only. Strictly blocked if employment contract is already `SIGNED`. |

---

### 4.2 Stage-by-Stage Deep Dive

#### 1. Stage: RECEIVED
- **Business Meaning**: Application successfully ingested into the platform.
- **Entry Trigger**: Candidate submits via `POST /applications` (`applications.controller.ts:59`) or accepts a talent pool invitation (`POST /talent-invitations/:id/accept`).
- **Initiator**: Candidate.
- **Validation Rules**:
  1. Candidate account is not suspended (`candidateProfile.suspendedUntil > now`).
  2. Resume exists, belongs to candidate, and has `parsingStatus === 'PARSED'`.
  3. Unique constraint: Candidate has not already applied to this job posting (`jobId_candidateId` composite unique key).
  4. Job posting status is `PUBLISHED` and expiration date is in the future.
  5. Recruiter applicant cap limit has not been exceeded.
  6. If job requires proof of work (`requiresProofOfWork = true`), candidate provided valid `proofUrl`.
- **Initial Fields**: `currentStage = RECEIVED`, `processingStatus = QUEUED`, `evaluationAttempts = 0`.
- **Side Effects**: Dispatches background CV-Job matching job to RabbitMQ queue `EVALUATION_QUEUE`. Emits recruiter notification `APPLICATION_STATUS_CHANGED`.
- **Audit Trail**: Initial record created in `Application` table; `ApplicationStatusHistory` created on first transition.

#### 2. Stage: SCREENING
- **Business Meaning**: Candidate profile is being actively reviewed by recruiter or AI matching engine.
- **Entry Triggers**:
  - *Automated Trigger*: RabbitMQ consumer `applications.consumer.ts:204` completes scoring; if `overall_score >= autoScreenThreshold` and `< autoShortlistThreshold`, auto-advances from `RECEIVED` to `SCREENING`.
  - *Manual Recruiter Trigger*: Recruiter calls `PATCH /applications/:id/stage` with `targetStage = SCREENING`.
  - *Reopening Trigger*: Recruiter reopens a previously `REJECTED` application.
- **Initiator**: System (AI worker) or Recruiter.
- **Validation Rules**: If transitioning from `SHORTLISTED`, `OFFERED`, or `REJECTED`, non-empty `note` is mandatory (`applicationTransitionRequiresNote`).
- **Audit Trail**: `ApplicationStatusHistory` logged with `previousStage`, `newStage: SCREENING`, `note`, and `changedByUserId` (null if automated worker).

#### 3. Stage: SHORTLISTED
- **Business Meaning**: Candidate passed screening criteria and is prioritized for interview scheduling or offer.
- **Entry Triggers**:
  - *Automated Trigger*: AI worker detects `overall_score >= jobRules.autoShortlistThreshold`.
  - *Manual Trigger*: Recruiter advances application from `RECEIVED` or `SCREENING`.
  - *Interview Evaluation*: Interviewer recommends shortlisting for subsequent rounds.
- **Initiator**: System (AI worker) or Recruiter.
- **Validation Rules**: Permitted from `RECEIVED`, `SCREENING`, `INTERVIEW_SCHEDULED`, `INTERVIEWED`, `OFFERED`.

#### 4. Stage: INTERVIEW_SCHEDULED
- **Business Meaning**: One or more interview rounds are scheduled and pending completion.
- **Entry Triggers**:
  - *Automatic Trigger*: Recruiter books an interview via `POST /interviews` (`interviews.service.ts:229`). Inside the transaction, `application.currentStage` is updated to `INTERVIEW_SCHEDULED`.
  - *Manual Trigger*: Recruiter calls `PATCH /applications/:id/stage` with `targetStage = INTERVIEW_SCHEDULED`.
- **Initiator**: Recruiter.
- **Validation Rules**:
  - Interview timestamp must be in future (`> now - 5min`).
  - Cross-application candidate conflict check: queries candidate active interviews across ALL job applications to guarantee no schedule overlap.
- **Candidate Actions Available**:
  - Accept: `PATCH /interviews/:id/candidate-response` (`response: ACCEPTED`).
  - Reschedule Request: `PATCH /interviews/:id/candidate-response` (`response: RESCHEDULE_REQUESTED`, `proposedSlots: [...]`, `candidateNotes`).
  - Decline: `PATCH /interviews/:id/candidate-response` (`response: DECLINED`).
- **Audit Trail**: Logs interview title, scheduled date, and room/link. Candidate responses also write audit log entries to `ApplicationStatusHistory`.

#### 5. Stage: INTERVIEWED
- **Business Meaning**: Candidate completed the scheduled interview session and feedback has been recorded.
- **Entry Triggers**:
  - *Feedback Submission*: Recruiter submits evaluation via `POST /interviews/:id/feedback` (`interviews.service.ts:983`).
  - *AI Session Evaluation*: Recruiter approves AI screening session via `POST /interviews/ai/sessions/:id/decision`.
- **Initiator**: Recruiter.
- **Audit Trail**: Logs evaluation score and feedback summary.

#### 6. Stage: OFFERED
- **Business Meaning**: Employer has issued a binding formal offer of employment.
- **Entry Trigger**: Recruiter issues offer via `POST /offers` (`offers.service.ts:59`).
- **CRITICAL RESTRICTION**: Direct transition via `PATCH /applications/:id/stage` is **strictly prohibited**. Attempting to do so throws:
  ```
  BadRequestException: "Để chuyển sang giai đoạn Đề nghị (OFFERED), vui lòng phát hành Thư mời nhận việc (Offer) chính thức."
  ```
- **Initiator**: Recruiter (via Offer issuance only).
- **Preconditions**: Application must be in `SHORTLISTED` or `INTERVIEWED`. Offer requires `salary`, `startDate`, `expiresAt`.
- **Candidate Actions Available**:
  - Accept Offer: `POST /offers/:id/accept` -> marks `Offer.status = ACCEPTED`, publishes `contracts_offer_accepted` to RabbitMQ.
  - Decline Offer: `POST /offers/:id/decline` -> prompts decline reason, transitions application to `REJECTED`.
- **Audit Trail**: Logs offer issuance with expiration date and salary currency.

#### 7. Stage: HIRED (Terminal)
- **Business Meaning**: Candidate and Employer have fully executed the employment agreement; onboarding commences.
- **Entry Trigger**: Electronic or SmartCA contract signing completed by both parties -> `Contract.status = SIGNED` -> Transactional Outbox dispatches `CONTRACT_SIGNED` event -> RabbitMQ consumer `RecruitmentContractSignedConsumer` (`contract-signed.consumer.ts:57`) processes event.
- **CRITICAL RESTRICTION**: Direct transition via `PATCH /applications/:id/stage` is **strictly prohibited**. Attempting to do so throws:
  ```
  BadRequestException: "Giai đoạn Đã tuyển dụng (HIRED) được xác nhận tự động khi hoàn tất ký kết Hợp đồng lao động."
  ```
- **Initiator**: System (Automated RabbitMQ event consumer).
- **Preconditions**: Contract is `SIGNED`, Application is in `OFFERED`, Offer is `ACCEPTED`.
- **Side Effects**:
  - `application.currentStage = HIRED`, `hrDecision = ACCEPTED`.
  - Quota evaluation: If `job.autoCloseOnQuota` is enabled and `hiredCount >= job.targetHires`, job status automatically transitions to `CLOSED` (`closeReason = QUOTA_REACHED`).
- **Terminal Invariant**: No outbound transitions permitted (`TRANSITIONS[HIRED] = []`).
- **Audit Trail**: Logs "Hợp đồng đã ký hoàn tất. Hồ sơ được ghi nhận trúng tuyển." with signer user ID.

#### 8. Stage: REJECTED
- **Business Meaning**: Candidate is not selected for this position.
- **Entry Triggers**:
  - Recruiter rejection via `PATCH /applications/:id/stage` (Mandatory justification `note`).
  - Automated AI scoring rejection (score below `autoRejectThreshold`).
  - Candidate declines formal offer (`POST /offers/:id/decline`).
  - Cron timeout: Candidate marked No-Show and fails to request reschedule within 24 hours (`interviews.service.ts:1265`).
- **Initiator**: Recruiter, System, or Candidate.
- **Side Effects**: Cancels all active and draft interview processes, cancels scheduled interviews, and terminates AI sessions.
- **Reopenability & Job Status Invariant**: Reopening to `SCREENING` is permitted ONLY if the recruiter provides an audit note AND the associated job posting remains published (`job.status === JobStatus.PUBLISHED`). In the baseline codebase (`applications.service.ts:1053-1083`), `updateStage` verified `canTransitionApplication` but omitted checking `job.status`, allowing reopening on CLOSED jobs. The revised specification mandates that `updateStage` explicitly verify `job.status === JobStatus.PUBLISHED` before executing the reopening transition, rejecting closed-job reopenings with `ConflictException('Không thể mở lại hồ sơ trên vị trí tuyển dụng đã đóng hoặc tạm dừng.')`.

#### 9. Stage: WITHDRAWN (Terminal)
- **Business Meaning**: Candidate voluntarily withdraws their candidacy.
- **Entry Trigger**: Candidate calls `POST /applications/:id/withdraw` (`applications.controller.ts:89`).
- **CRITICAL RESTRICTION**: Recruiter **cannot** withdraw an application. `WITHDRAWN` is strictly removed from allowed transitions for recruiters (`application-stage-machine.ts:51`).
- **Preconditions & Guards**:
  - Cannot withdraw from `HIRED` or `REJECTED`.
  - **Signed / Partially-Signed Contract Guard (`assertNoSignedContract`)**: `assertNoSignedContract` executes a database query with row lock (`FOR UPDATE`) on the application. It checks both fully executed contracts AND partially signed contracts where the candidate has already committed their signature:
    ```typescript
    private async assertNoSignedContract(tx: Prisma.TransactionClient, applicationId: string) {
      await tx.$queryRaw`SELECT id FROM applications WHERE id = ${applicationId} FOR UPDATE`;
      const contract = await tx.contract.findUnique({
        where: { applicationId },
        select: { status: true, candidateSignedAt: true },
      });
      if (contract?.status === ContractStatus.SIGNED || contract?.candidateSignedAt != null) {
        throw new ConflictException(
          'Hợp đồng lao động đã ký kết hoặc đang chờ đối tác đối ký. Không thể rút hồ sơ ứng tuyển.',
        );
      }
    }
    ```
    *Vulnerability Addressed*: In the baseline codebase, `assertNoSignedContract` only checked `contract?.status === ContractStatus.SIGNED` and threw `ConflictException` (HTTP 409). When a candidate signed first via OTP, `contract.status` remained `APPROVED` while `candidateSignedAt` was non-null. The candidate could invoke `withdraw`, leaving a legally signed document orphaned in legal limbo. Checking `candidateSignedAt != null` closes this critical legal and state machine vulnerability.
- **Side Effects**: Cancels interviews, marks pending offers as `CANCELLED`, cancels AI sessions, and emits notification to recruiter.
- **Terminal Invariant**: No outbound transitions permitted (`TRANSITIONS[WITHDRAWN] = []`).

---

## 5. Real-Time vs. Polling Synchronization Analysis

### 5.1 Transport Architecture Audit

A thorough inspection of `backend/package.json`, module imports, and gateway files reveals:
- **No WebSockets**: Neither `@nestjs/websockets` nor `socket.io` is present in `package.json`.
- **No Server-Sent Events (SSE)**: There are no `@Sse` decorators or observable event streams in the application controllers.
- **Clarification on "SmartCaGateway"**: While `backend/src/modules/contracts/smartca/smartca.gateway.ts` exists, it is an **outbound HTTP client** communicating with VNPT SmartCA REST endpoints. It is **not** a client-facing WebSocket gateway.

### 5.2 Client-Side Polling Architecture & Unread Detection

Because the transport is strictly RESTful HTTP, synchronization between recruiter actions and the candidate portal relies on client-side polling paired with database notification triggers:

```
┌─────────────────────────────────┐                       ┌─────────────────────────────────┐
│     Candidate Web Portal        │                       │         NestJS Backend          │
│   (Next.js App / SWR Hook)      │                       │     (REST API / PostgreSQL)     │
└────────────────┬────────────────┘                       └────────────────┬────────────────┘
                 │                                                         │
                 │ 1. Initial Load: GET /applications/me                   │
                 │────────────────────────────────────────────────────────►│
                 │ 2. Return Applications with hasUnreadUpdate = false     │
                 │◄────────────────────────────────────────────────────────│
                 │                                                         │
                 │                    [Recruiter advances stage to INTERVIEW]
                 │                    [Backend creates Notification record]
                 │                                                         │
                 │ 3. Polling Interval (15s): GET /applications/me         │
                 │────────────────────────────────────────────────────────►│
                 │ 4. Return Applications with hasUnreadUpdate = true      │
                 │◄────────────────────────────────────────────────────────│
                 │                                                         │
                 │ 5. UI displays pulsing blue bar & "Cập nhật mới" badge   │
                 │                                                         │
                 │ 6. Candidate selects item & views details               │
                 │    PATCH /notifications/application/:id/read            │
                 │────────────────────────────────────────────────────────►│
                 │ 7. Unread flags cleared                                 │
                 │◄────────────────────────────────────────────────────────│
```

#### How `hasUnreadUpdate` Functions:
In `ApplicationsService.findMine` (`applications.service.ts:1620-1648`):
1. The service queries all unread `Notification` records belonging to the candidate where `type IN ['APPLICATION_STATUS_CHANGED', 'SYSTEM_ALERT']` and `isRead = false`.
2. It constructs a Set of `applicationId`s associated with these unread notifications.
3. For each application in the response payload:
   ```typescript
   hasUnreadUpdate: unreadApplicationIds.has(application.id)
   ```
4. When the candidate opens the application detail, the frontend calls `PATCH /notifications/application/:applicationId/read`, marking all related notifications as read and clearing the badge on the subsequent poll.

### 5.3 Mobile Battery Conservation, Cellular Radio RRC Tail Time & PostgreSQL Load Protection

A fixed 15-second client-side polling interval introduces severe operational hazards on mobile networks and database servers:
1. **Radio Resource Control (RRC) Tail Time & Battery Depletion**:
   - On 4G/LTE/5G modems, every HTTP poll causes the cellular baseband radio to transition from low-power `IDLE` / `PCH` to high-power `DCH` (Dedicated Channel) state.
   - After packet transmission completes, cellular firmware maintains the radio in `DCH` for an inactivity timer of 10–15 seconds (tail time) before stepping down to intermediate `FACH` and finally `IDLE`.
   - A rigid 15-second polling interval ensures the cellular modem **never returns to idle**, continuously consuming 200–400mA, causing thermal throttling and aggressive mobile battery drainage.
2. **PostgreSQL Relational Amplification**:
   - `GET /applications/me` eagerly joins 6 related tables (`job`, `company`, `recruiter`, `resume`, `interviews`, `offer`) plus `notifications`.
   - Polling this monolithic payload every 15s across 2,000 active candidates generates >500 complex relational queries per second without any change detection.

#### Architectural Safeguards & Adaptive Polling Specification:
- **Adaptive Cadence**:
  - **Active Focused Window**: 15 seconds polling interval while `document.visibilityState === 'visible'` and window has user focus.
  - **Idle Backoff**: If no user interaction (pointer/keyboard) is detected for >2 minutes, back off polling to 60 seconds.
  - **Page Visibility API Background Suppression**: When candidate switches tabs or locks their mobile phone (`document.visibilityState === 'hidden'` or `window.onblur`), **immediately pause polling completely**. Polling resumes with an instant re-fetch upon tab visibility restoration.
  - **Focus Throttling & Request Deduping**: `focusThrottleInterval: 10000` (max 1 revalidation per 10s on tab focus) and `dedupingInterval: 5000` to prevent rapid burst revalidations.
- **Form State Isolation in Modals**:
  - All interactive dialogs (`CandidateRescheduleModal`, `CandidateWithdrawModal`, `DeclineOfferModal`) must maintain strictly isolated React form state (`useState`).
  - Background SWR cache revalidations must update the underlying cache without unmounting, resetting, or overriding in-flight candidate draft entries.

---

## 6. Concurrency Edge Cases & Backend Defenses

When hundreds of candidates and recruiters interact concurrently, race conditions are inevitable. The backend implements multi-layered concurrency defenses:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                              CONCURRENCY DEFENSE MATRIX                                │
├──────────────────────────────────┬───────────────────────┬─────────────────────────────┤
│ Potential Race Condition         │ Mechanism Applied     │ Implementation Location     │
├──────────────────────────────────┼───────────────────────┼─────────────────────────────┤
│ Candidate Withdraw vs. Recruiter │ Optimistic Stage Lock │ applications.service.ts     │
│ Stage Advancement                │ + Atomic updateMany   │ lines 1113-1129, 1351-1367  │
├──────────────────────────────────┼───────────────────────┼─────────────────────────────┤
│ Withdrawal After Contract        │ DB Row Lock           │ applications.service.ts     │
│ Execution                        │ FOR UPDATE            │ lines 1298-1307             │
├──────────────────────────────────┼───────────────────────┼─────────────────────────────┤
│ AI Matching Evaluator Overwrite  │ Stage-Guarded Update  │ applications.consumer.ts    │
│ of Recruiter Stage Decision      │ where: currentStage   │ lines 221-230               │
├──────────────────────────────────┼───────────────────────┼─────────────────────────────┤
│ Concurrent Contract Signings     │ Job Row Lock          │ contract-signed.consumer.ts │
│ Exceeding Job Hire Quota         │ FOR UPDATE + Inbox    │ lines 56-74                 │
├──────────────────────────────────┼───────────────────────┼─────────────────────────────┤
│ Multi-Application Interview      │ Cross-Application     │ interviews.service.ts       │
│ Booking Time Collision           │ Overlap Query         │ lines 89-119                │
└──────────────────────────────────┴───────────────────────┴─────────────────────────────┘
```

### Detailed Analysis of Defenses & Concurrency Enhancements:

1. **Defense 1: Monotonic Optimistic Versioning & Elimination of ABA Vulnerability**:
   - *Vulnerability in Baseline Implementation*: The baseline codebase (`applications.service.ts:1113-1129`) relies on an enum check: `where: { id: applicationId, currentStage: expectedStage }`. An enum comparison cannot detect the classic **ABA problem** (`SCREENING -> SHORTLISTED -> SCREENING`). If Recruiter A views `SCREENING`, while Recruiter B rejects and subsequently reopens the application back to `SCREENING`, Recruiter A's stale submission succeeds because the enum value matches, blindly overwriting intermediate notes and decisions. Furthermore, `interviews.service.ts:237` and `offers.service.ts:128` execute blind unconditional `prisma.application.update(...)`, completely bypassing optimistic checks.
   - *Architectural Enhancement*:
     - Add a monotonic integer version column to `Application` in `schema.prisma`:
       ```prisma
       model Application {
         id          String   @id @default(uuid())
         version     Int      @default(1)
         // ...
       }
       ```
     - State machine transitions must execute optimistic checks against `version`:
       ```typescript
       const updated = await this.prisma.application.updateMany({
         where: { id: applicationId, version: dto.expectedVersion },
         data: {
           currentStage: dto.targetStage,
           version: { increment: 1 },
         },
       });
       if (updated.count === 0) {
         throw new ConflictException('Dữ liệu hồ sơ đã được cập nhật bởi một thao tác khác. Vui lòng tải lại trang.');
       }
       ```
     - Eliminate blind updates in `interviews.service.ts` and `offers.service.ts` by requiring `expectedVersion` validation on every stage promotion.

2. **Defense 2: Row-Level Locking on Contract Execution & Partial-Signing Guard**:
   - *Vulnerability in Baseline Implementation*: `assertNoSignedContract` checked only `contract.status === ContractStatus.SIGNED`. When a candidate signed first via OTP, `contract.status` remained `APPROVED` while `candidateSignedAt` was non-null. The candidate could invoke `POST /applications/:id/withdraw`, orphaning an executed electronic signature and causing subsequent employer counter-signature attempts to fail with HTTP 409.
   - *Architectural Enhancement*: `withdraw` acquires a pessimistic row lock (`SELECT id FROM applications WHERE id = ... FOR UPDATE`) and checks both fully executed contracts (`status === SIGNED`) AND partially signed contracts (`candidateSignedAt != null`), throwing `ConflictException('Hợp đồng lao động đã ký hoặc đang chờ đối tác đối ký. Không thể rút hồ sơ ứng tuyển.')`.

3. **Defense 3: AI Auto-Promotion Non-Interference**:
   - *Problem*: While an asynchronous AI worker evaluates CV embeddings (which takes 2-5 seconds), recruiter reviews the resume and manually advances the candidate to `INTERVIEW_SCHEDULED`.
   - *Defense*: `applications.consumer.ts` issues `updateMany` explicitly scoped to `currentStage: ApplicationStage.RECEIVED`. Because the recruiter moved the stage away from `RECEIVED`, the AI consumer's stage promotion affects 0 rows. The AI match score is persisted in `AiMatchingResult`, but the recruiter's manual progression is completely preserved.

4. **Defense 4: Job Quota Oversubscription Prevention & Reconciliation**:
   - *Vulnerability in Baseline Implementation*: In `backend/src/modules/applications/contract-signed.consumer.ts:57-65`, `application.updateMany` setting `currentStage = HIRED` executed **BEFORE** evaluating `hiredCount >= targetHires`. The quota check only marked `jobPosting.status = CLOSED`; it never halted or reverted the promotion of excess signers! When two candidates signed concurrently for a job with `targetHires = 1`, both were promoted to `HIRED`, exceeding budgetary and headcount limits. Furthermore, `JobPosting` does not possess a `hired_count` column (it requires `tx.application.count`).
   - *Architectural Enhancement*:
     - Inside `RecruitmentContractSignedConsumer`, wrap quota verification inside a transaction with a pessimistic lock on `JobPosting`:
       ```typescript
       await tx.$queryRaw`SELECT id FROM job_postings WHERE id = ${application.jobId} FOR UPDATE`;
       const job = await tx.jobPosting.findUnique({
         where: { id: application.jobId },
         include: { recruiter: { select: { userId: true } } },
       });

       const hiredCount = await tx.application.count({
         where: { jobId: job.id, currentStage: ApplicationStage.HIRED },
       });

       if (job?.autoCloseOnQuota && hiredCount >= job.targetHires) {
         // Quota is full! Reconcile excess signer without promoting to HIRED
         result = 'STAGE_CONFLICT';
         await tx.applicationStatusHistory.create({
           data: {
             applicationId,
             fromStage: ApplicationStage.OFFERED,
             toStage: ApplicationStage.OFFERED,
             actorRole: 'SYSTEM',
             note: 'Xung đột tuyển dụng: Vị trí đã đủ chỉ tiêu tuyển dụng trước khi ký kết này hoàn tất. Giữ nguyên hồ sơ ở Đề nghị nhận việc để chờ điều phối nhân sự.',
           },
         });
         if (job.status === JobStatus.PUBLISHED) {
           await tx.jobPosting.update({
             where: { id: job.id },
             data: { status: JobStatus.CLOSED, closeReason: JobCloseReason.QUOTA_REACHED, closedAt: new Date() },
           });
         }
       } else {
         // Quota available: promote application to HIRED
         const changed = await tx.application.updateMany({
           where: {
             id: applicationId,
             jobId: application.jobId,
             currentStage: ApplicationStage.OFFERED,
             offer: { is: { status: OfferStatus.ACCEPTED } },
           },
           data: { currentStage: ApplicationStage.HIRED, hrDecision: HrDecision.ACCEPTED },
         });

         if (changed.count) {
           await tx.applicationStatusHistory.create({
             data: {
               applicationId,
               fromStage: ApplicationStage.OFFERED,
               toStage: ApplicationStage.HIRED,
               actorRole: 'SYSTEM',
               note: 'Hợp đồng lao động đã hoàn tất ký kết 2 bên. Trúng tuyển chính thức.',
             },
           });

           if (job?.autoCloseOnQuota && (hiredCount + 1) >= job.targetHires) {
             await tx.jobPosting.update({
               where: { id: job.id },
               data: { status: JobStatus.CLOSED, closeReason: JobCloseReason.QUOTA_REACHED, closedAt: new Date() },
             });
           }
           result = 'APPLIED';
         }
       }
       ```

5. **Defense 5: Cross-Application Interview Double-Booking TOCTOU & Atomic Locking**:
   - *Vulnerability in Baseline Implementation*: In `interviews.service.ts:89-119`, `candidateInterviews` is fetched via an un-locked `findMany` before entering a transaction. The `interviews` table lacks a database-level unique or exclusion constraint on `(candidate_id, scheduled_at)`. Two concurrent scheduling requests from different recruiters for the same candidate will both read empty conflict lists and double-book the candidate for the exact same time slot.
   - *Architectural Enhancement*:
     - Wrap conflict detection inside a transaction holding a pessimistic row lock on `CandidateProfile`:
       ```typescript
       await tx.$queryRaw`SELECT id FROM candidate_profiles WHERE id = ${targetCandidateId} FOR UPDATE`;
       ```
     - And/or implement a PostgreSQL GiST temporal exclusion constraint in schema:
       ```sql
       ALTER TABLE interviews ADD CONSTRAINT exclude_candidate_interview_overlap
       EXCLUDE USING gist (
         candidate_id WITH =,
         tstzrange(scheduled_at, scheduled_at + duration_minutes * INTERVAL '1 minute') WITH &&
       ) WHERE (status IN ('SCHEDULED', 'IN_PROGRESS', 'RESCHEDULED'));
       ```

---

## 7. Strategic Directives for Frontend Architecture & UI Redesign

1. **Embrace Resilient Adaptive Polling with SWR**:
   Because the backend lacks WebSockets, the candidate portal must implement an adaptive polling hook: 15-second polling when active and visible, backing off to 60 seconds when idle (>2 min), and pausing completely when `document.visibilityState === 'hidden'`. Focus revalidation must be throttled to 10 seconds to protect cellular radios and database connection pools.
2. **Handle HTTP 409 Conflict Gracefully with Auto-Revalidation**:
   Due to optimistic versioning (`version`) and state locks, any candidate mutation (rescheduling, withdrawing) may encounter HTTP 409 Conflict if the recruiter modified the record simultaneously. The UI must catch 409 responses, display an informative Sonner toast with explanation, trigger an immediate re-fetch of fresh data, and preserve user draft entries in modals.
3. **Decouple Contract Queries from Application Listing**:
   Because `GET /applications/me` intentionally excludes the contract model to protect employer draft confidentiality, the candidate interface must execute dedicated queries to `GET /contracts/my` or `GET /contracts/application/:applicationId` only when an application reaches `OFFERED` or `HIRED`.
4. **Transition to Master-Detail Architecture**:
   The legacy single-column infinite scroll causes severe cognitive overload when tracking 5-15 applications. A Master-Detail workspace layout (left compact rail 380px + right rich workspace canvas) is essential to provide clarity, speed, and focus.
5. **Isolate Modal Component Form State**:
   All interactive decision dialogs (`CandidateRescheduleModal`, `CandidateWithdrawModal`, `DeclineOfferModal`) must maintain local React state. Background SWR polling revalidations must not overwrite or unmount active candidate form input in modal dialogs.
