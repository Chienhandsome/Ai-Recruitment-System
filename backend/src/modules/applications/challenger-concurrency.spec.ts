import { ApplicationStage, ContractStatus, HrDecision, JobStatus, OfferStatus, InterviewType } from '@prisma/client';
import { RecruitmentContractSignedConsumer } from './contract-signed.consumer';
import { ApplicationsService } from './applications.service';
import { InterviewsService } from '../interviews/interviews.service';

describe('EMPIRICAL CHALLENGER: Concurrency and State Machine Vulnerability Suite', () => {

  describe('Bug 1: Job Hiring Quota Overrun in RecruitmentContractSignedConsumer', () => {
    it('EMPIRICAL PROOF: consumer advances candidate to HIRED even when job quota is already reached/exceeded', async () => {
      // Scenario: Job has targetHires = 1.
      // Already hiredCount = 1 (or target fulfilled).
      // A new CONTRACT_SIGNED event arrives for a second candidate.
      const event = { eventId: 'event-2', contractId: 'contract-2', applicationId: 'app-2', actorId: 'recruiter-1' };
      
      const operations: string[] = [];
      const tx = {
        recruitmentContractInbox: {
          createMany: jest.fn().mockResolvedValue({ count: 1 }), // first attempt
          update: jest.fn().mockResolvedValue({}),
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        contract: { findFirst: jest.fn().mockResolvedValue({ id: event.contractId, status: ContractStatus.SIGNED }) },
        application: {
          findUnique: jest.fn().mockResolvedValue({ jobId: 'job-1', currentStage: ApplicationStage.OFFERED }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }), // SUCCESSFUL PROMOTION TO HIRED!
          count: jest.fn(async () => 2), // Now hiredCount is 2 (exceeding targetHires = 1)
        },
        applicationStatusHistory: { create: jest.fn().mockResolvedValue({}) },
        jobPosting: {
          findUnique: jest.fn().mockResolvedValue({ 
            id: 'job-1', 
            status: JobStatus.CLOSED, // Already closed from first hire!
            targetHires: 1, 
            autoCloseOnQuota: true 
          }),
          update: jest.fn().mockResolvedValue({}),
        },
        $queryRaw: jest.fn(async () => { operations.push('lock'); }),
      };
      
      const prisma = { $transaction: (handler: (client: typeof tx) => unknown) => handler(tx) };
      const consumer = new RecruitmentContractSignedConsumer(prisma as never, {} as never, {} as never);

      await consumer.handle(event);

      // CRITICAL ASSERTION:
      // Research report claims: "The second consumer detects that the quota is full, sets the inbox event status to STAGE_CONFLICT"
      // Reality: Application was promoted to HIRED despite quota being exceeded!
      expect(tx.application.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          id: 'app-2',
          currentStage: ApplicationStage.OFFERED,
        }),
        data: expect.objectContaining({
          currentStage: ApplicationStage.HIRED,
        }),
      }));

      // Outcome was recorded as 'APPLIED', NOT 'STAGE_CONFLICT'!
      expect(tx.recruitmentContractInbox.update).toHaveBeenCalledWith({
        where: { eventId: 'event-2' },
        data: { outcome: 'APPLIED' }, // BUG: Quota overrun ignored!
      });
    });
  });

  describe('Bug 2: Withdrawal After Candidate Has Signed Contract', () => {
    it('EMPIRICAL PROOF: candidate can withdraw when contract is partially signed (APPROVED), leaving signed doc orphaned', async () => {
      // Candidate signed contract via OTP/SmartCA. Employer has not countersigned yet.
      // Contract status is APPROVED, candidateSignedAt is set.
      const application = {
        id: 'app-1',
        currentStage: ApplicationStage.OFFERED,
        candidate: { fullName: 'Nguyen Van A' },
        job: { id: 'job-1', title: 'Dev', recruiter: { userId: 'recruiter-1' } },
      };

      const tx = {
        $queryRaw: jest.fn().mockResolvedValue([]),
        contract: {
          findUnique: jest.fn().mockResolvedValue({
            status: ContractStatus.APPROVED, // Candidate signed, waiting for employer counter-sign
            candidateSignedAt: new Date(),
          }),
        },
        application: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        interviewProcess: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        interviewRound: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        interview: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        aiInterviewSession: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        offer: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
        applicationStatusHistory: { create: jest.fn().mockResolvedValue({ id: 'hist-1' }) },
      };

      const prisma = {
        application: { findFirst: jest.fn().mockResolvedValue(application) },
        $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
      };
      const access = {
        candidateProfileId: jest.fn().mockResolvedValue('candidate-1'),
      };

      const service = new ApplicationsService(
        prisma as never, {} as never, access as never, {} as never, {} as never,
      );

      // Execution: Candidate calls withdraw()
      const result = await service.withdraw('user-candidate-1', 'app-1');

      // Assert that withdrawal SUCCEEDED despite candidate having already signed the contract!
      expect(result.currentStage).toBe(ApplicationStage.WITHDRAWN);
      expect(tx.application.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ currentStage: ApplicationStage.WITHDRAWN }),
      }));
    });
  });

  describe('Bug 3: Optimistic Locking ABA Problem with expectedStage', () => {
    it('EMPIRICAL PROOF: stale client holding expectedStage=SCREENING succeeds even after intermediate transitions occur', async () => {
      // An application was at SCREENING.
      // Stale Recruiter A opened the page when stage = SCREENING.
      // Concurrently, Recruiter B shortlisted the candidate, and later another recruiter demoted back to SCREENING.
      // Now currentStage is SCREENING again, but with intermediate history.
      const application = {
        id: 'app-1',
        currentStage: ApplicationStage.SCREENING,
        hrNotes: 'Demoted back to screening after review',
      };

      const tx = {
        $queryRaw: jest.fn().mockResolvedValue([]),
        contract: { findUnique: jest.fn().mockResolvedValue(null) },
        application: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }), // Accepts stale expectedStage!
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            id: 'app-1',
            currentStage: ApplicationStage.REJECTED,
            hrDecision: HrDecision.REJECTED,
            hrNotes: 'Stale reject',
            updatedAt: new Date(),
          }),
        },
        applicationStatusHistory: { create: jest.fn().mockResolvedValue({ id: 'hist-new' }) },
        interviewProcess: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        interviewRound: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        interview: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
        aiInterviewSession: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      };

      const prisma = {
        application: { findFirst: jest.fn().mockResolvedValue(application) },
        $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
      };
      const access = {
        recruiterApplicationWhere: jest.fn().mockResolvedValue({}),
      };

      const service = new ApplicationsService(
        prisma as never, {} as never, access as never, {} as never, {} as never,
      );

      // Stale Recruiter A submits rejection with expectedStage = SCREENING
      const result = await service.updateStage('recruiter-a', 'app-1', {
        expectedStage: ApplicationStage.SCREENING,
        targetStage: ApplicationStage.REJECTED,
        note: 'Stale rejection without version check',
      });

      // Assert that updateMany succeeded because expectedStage matched enum value, ignoring missing monotonic version
      expect(result.currentStage).toBe(ApplicationStage.REJECTED);
      expect(tx.application.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: 'app-1', currentStage: ApplicationStage.SCREENING },
      }));
    });
  });

  describe('Bug 4: Reopening REJECTED Application on CLOSED Job', () => {
    it('EMPIRICAL PROOF: updateStage allows reopening REJECTED application to SCREENING on a CLOSED job', async () => {
      // Application belongs to a job that has already been closed.
      const application = {
        id: 'app-1',
        currentStage: ApplicationStage.REJECTED,
        hrNotes: null,
        job: { status: JobStatus.CLOSED, targetHires: 1 }, // Job is CLOSED!
      };

      const tx = {
        $queryRaw: jest.fn().mockResolvedValue([]),
        contract: { findUnique: jest.fn().mockResolvedValue(null) },
        application: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: jest.fn().mockResolvedValue({
            id: 'app-1',
            currentStage: ApplicationStage.SCREENING,
            hrDecision: HrDecision.CONSIDER,
            hrNotes: null,
            updatedAt: new Date(),
          }),
        },
        applicationStatusHistory: { create: jest.fn().mockResolvedValue({ id: 'hist-reopen' }) },
      };

      const prisma = {
        application: { findFirst: jest.fn().mockResolvedValue(application) },
        $transaction: jest.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
      };
      const access = {
        recruiterApplicationWhere: jest.fn().mockResolvedValue({}),
      };

      const service = new ApplicationsService(
        prisma as never, {} as never, access as never, {} as never, {} as never,
      );

      // Recruiter reopens application from REJECTED to SCREENING
      const result = await service.updateStage('recruiter-1', 'app-1', {
        expectedStage: ApplicationStage.REJECTED,
        targetStage: ApplicationStage.SCREENING,
        note: 'Reopening candidate for reconsideration',
      });

      expect(result.currentStage).toBe(ApplicationStage.SCREENING);
      // updateStage never checked job.status, allowing pipeline progression on closed jobs
      expect(tx.application.updateMany).toHaveBeenCalled();
    });
  });

  describe('Bug 5: TOCTOU Double-Booking Race Condition in InterviewsService.create', () => {
    it('EMPIRICAL PROOF: concurrent scheduling requests both read empty candidateInterviews and double-book the same slot', async () => {
      // Two recruiters from different jobs schedule an interview for the same candidate at the same time slot
      const targetTime = new Date('2026-12-01T14:00:00.000Z');
      
      const application1 = {
        id: 'app-1',
        currentStage: ApplicationStage.SHORTLISTED,
        candidate: { id: 'candidate-common-id', userId: 'user-cand' },
      };
      const application2 = {
        id: 'app-2',
        currentStage: ApplicationStage.SHORTLISTED,
        candidate: { id: 'candidate-common-id', userId: 'user-cand' },
      };

      const createdInterviews: any[] = [];
      
      // Shared database state simulating DB without row lock on candidate
      let existingInterviews: any[] = [];

      const createMockPrisma = (app: any) => ({
        application: {
          findFirst: jest.fn().mockResolvedValue(app),
          update: jest.fn().mockResolvedValue(app),
        },
        interview: {
          // TOCTOU: Both read from current committed state simultaneously
          findMany: jest.fn(async () => [...existingInterviews]),
          create: jest.fn(async ({ data }: any) => {
            createdInterviews.push(data);
            existingInterviews.push(data);
            return { id: `interview-${createdInterviews.length}`, ...data };
          }),
        },
        interviewProcess: {
          findUnique: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: 'proc-1', rounds: [] }),
          update: jest.fn().mockResolvedValue({}),
        },
        interviewRound: {
          create: jest.fn().mockResolvedValue({ id: 'round-1' }),
          update: jest.fn().mockResolvedValue({}),
        },
        $transaction: jest.fn(async (cb: any) => cb({
          interview: {
            create: jest.fn(async ({ data }: any) => {
              createdInterviews.push(data);
              return { id: `interview-${createdInterviews.length}`, ...data };
            }),
          },
          interviewRound: { update: jest.fn() },
          application: { update: jest.fn() },
          applicationStatusHistory: { create: jest.fn() },
        })),
      });

      const accessService = {
        recruiterApplicationWhere: jest.fn().mockResolvedValue({}),
      };

      const serviceA = new InterviewsService(createMockPrisma(application1) as any, accessService as any);
      const serviceB = new InterviewsService(createMockPrisma(application2) as any, accessService as any);

      // Concurrently execute booking for both jobs at the exact same scheduledAt
      const [resA, resB] = await Promise.all([
        serviceA.create('recruiter-A', {
          applicationId: 'app-1',
          title: 'Technical Round - Company A',
          type: InterviewType.ONLINE,
          scheduledAt: targetTime.toISOString(),
          durationMinutes: 60,
        }),
        serviceB.create('recruiter-B', {
          applicationId: 'app-2',
          title: 'Architecture Round - Company B',
          type: InterviewType.ONLINE,
          scheduledAt: targetTime.toISOString(),
          durationMinutes: 60,
        }),
      ]);

      // Both returned without ConflictException!
      expect(resA).toBeDefined();
      expect(resB).toBeDefined();
      // Both created interviews at the exact same scheduledAt for candidate-common-id!
      expect(createdInterviews.length).toBe(2);
      expect(createdInterviews[0].scheduledAt).toEqual(createdInterviews[1].scheduledAt);
    });
  });

});
