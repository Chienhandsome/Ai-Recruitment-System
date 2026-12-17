import { ApplicationStage, JobStatus } from '@prisma/client';
import { RecruitmentContractSignedConsumer } from './contract-signed.consumer';

const event = { eventId: 'event-1', contractId: 'contract-1', applicationId: 'app-1', actorId: 'user-1' };

function setup() {
  const operations: string[] = [];
  const tx = {
    recruitmentContractInbox: {
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
    },
    contract: { findFirst: jest.fn().mockResolvedValue({ id: event.contractId }) },
    application: {
      findUnique: jest.fn().mockResolvedValue({ jobId: 'job-1', currentStage: ApplicationStage.OFFERED }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      count: jest.fn(async () => { operations.push('count'); return 2; }),
    },
    applicationStatusHistory: { create: jest.fn().mockResolvedValue({}) },
    jobPosting: {
      findUnique: jest.fn().mockResolvedValue({ id: 'job-1', status: JobStatus.PUBLISHED, targetHires: 2, autoCloseOnQuota: true }),
      update: jest.fn().mockResolvedValue({}),
    },
    $queryRaw: jest.fn(async () => { operations.push('lock'); }),
  };
  const prisma = { $transaction: (handler: (client: typeof tx) => unknown) => handler(tx) };
  const consumer = new RecruitmentContractSignedConsumer(prisma as never, {} as never, {} as never);
  return { tx, consumer, operations };
}

describe('RecruitmentContractSignedConsumer', () => {
  it('updates an eligible application and locks the job before counting hires', async () => {
    const { tx, consumer, operations } = setup();
    await consumer.handle(event);
    expect(operations).toEqual(['lock', 'count']);
    expect(tx.application.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ currentStage: ApplicationStage.HIRED }),
    }));
    expect(tx.jobPosting.update).toHaveBeenCalledTimes(1);
    expect(tx.recruitmentContractInbox.update).toHaveBeenCalledWith({
      where: { eventId: event.eventId }, data: { outcome: 'APPLIED' },
    });
  });

  it('skips already processed events', async () => {
    const { tx, consumer } = setup();
    tx.recruitmentContractInbox.createMany.mockResolvedValue({ count: 0 });
    await consumer.handle(event);
    expect(tx.application.updateMany).not.toHaveBeenCalled();
  });

  it('reapplies a reconciled stage conflict only once', async () => {
    const { tx, consumer } = setup();
    tx.recruitmentContractInbox.createMany.mockResolvedValue({ count: 0 });
    tx.recruitmentContractInbox.updateMany.mockResolvedValueOnce({ count: 1 });
    await consumer.handle(event);
    await consumer.handle(event);
    expect(tx.recruitmentContractInbox.updateMany).toHaveBeenCalledWith({
      where: { eventId: event.eventId, contractId: event.contractId, applicationId: event.applicationId, outcome: 'STAGE_CONFLICT' },
      data: { outcome: 'PENDING' },
    });
    expect(tx.applicationStatusHistory.create).toHaveBeenCalledTimes(1);
    expect(tx.jobPosting.update).toHaveBeenCalledTimes(1);
  });

  it('records a withdrawn application for reconciliation without creating hiring history', async () => {
    const { tx, consumer } = setup();
    tx.application.findUnique.mockResolvedValue({ jobId: 'job-1', currentStage: ApplicationStage.WITHDRAWN });
    tx.application.updateMany.mockResolvedValue({ count: 0 });
    await consumer.handle(event);
    expect(tx.applicationStatusHistory.create).not.toHaveBeenCalled();
    expect(tx.recruitmentContractInbox.update).toHaveBeenCalledWith({
      where: { eventId: event.eventId }, data: { outcome: 'STAGE_CONFLICT' },
    });
  });

  it('notifies the recruiter once per signed-contract event with contract number and candidate name', async () => {
    const { tx, consumer: base } = setup();
    const notifications = { createNotificationOnce: jest.fn().mockResolvedValue(undefined) };
    const prisma = { $transaction: (handler: (client: typeof tx) => unknown) => handler(tx) };
    const consumer = new RecruitmentContractSignedConsumer(prisma as never, {} as never, notifications as never);
    void base;
    (tx.contract as Record<string, unknown>).findUnique = jest.fn().mockResolvedValue({ contractNumber: 'HDLD-20261216-1838' });
    tx.application.findUnique.mockImplementation(async (args: { select?: Record<string, unknown> }) =>
      args.select && 'candidate' in args.select
        ? { candidate: { fullName: 'Nguyen Van A', user: { fullName: 'Nguyen Van A' } } }
        : { jobId: 'job-1', currentStage: ApplicationStage.OFFERED },
    );
    tx.jobPosting.findUnique.mockResolvedValue({
      id: 'job-1', title: 'Fullstack', status: JobStatus.PUBLISHED, targetHires: 5,
      autoCloseOnQuota: true, recruiter: { userId: 'hr-1' },
    });
    await consumer.handle(event);
    const signed = notifications.createNotificationOnce.mock.calls.filter(
      (c: unknown[]) => c[1] === 'contract-signed:event-1',
    );
    expect(signed).toHaveLength(1);
    expect(signed[0][2]).toEqual(expect.objectContaining({
      recipientUserId: 'hr-1',
      title: expect.stringContaining('HDLD-20261216-1838'),
      message: expect.stringContaining('Nguyen Van A'),
    }));
  });
});
