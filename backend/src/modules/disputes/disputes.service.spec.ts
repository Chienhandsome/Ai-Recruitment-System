import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DisputeStatus } from '@prisma/client';
import { DisputesService } from './disputes.service';

describe('DisputesService acknowledgeDispute concurrency', () => {
  it('locks the dispute row in a transaction so concurrent candidate and recruiter acknowledgements preserve both entries and close the dispute', async () => {
    let row: any = {
      id: 'disp-1',
      disputeNumber: 'DSP-20261115-1001',
      applicationId: 'app-1',
      status: DisputeStatus.RESOLVED,
      timeline: [],
      candidateAcknowledgedAt: null,
      candidateAcknowledgeNote: null,
      recruiterAcknowledgedAt: null,
      recruiterAcknowledgeNote: null,
      closedAt: null,
      application: {
        id: 'app-1',
        job: {
          id: 'job-1',
          title: 'Backend Engineer',
          recruiter: { userId: 'rec-1', user: { fullName: 'HR One' } },
        },
        candidate: { userId: 'cand-1', fullName: 'Nguyen Van A' },
      },
    };

    // Simple async mutex to mirror PostgreSQL SELECT ... FOR UPDATE behavior on the dispute row
    let lockChain = Promise.resolve();
    const withRowLock = async <T>(fn: () => Promise<T>): Promise<T> => {
      const prev = lockChain;
      let release!: () => void;
      lockChain = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prev;
      try {
        return await fn();
      } finally {
        release();
      }
    };

    let locked = false;
    const queryRawCalls: string[] = [];

    const prisma: any = {
      $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
        queryRawCalls.push(strings.join('?'));
        return [{ id: row.id }];
      }),
      dispute: {
        findUnique: jest.fn(async () => ({
          ...row,
          timeline: [...row.timeline],
        })),
        update: jest.fn(async ({ data }: any) => {
          row = { ...row, ...data };
          return { ...row };
        }),
      },
      $transaction: jest.fn(async (cb: (tx: any) => any) => {
        return withRowLock(async () => {
          locked = true;
          try {
            return await cb(prisma);
          } finally {
            locked = false;
          }
        });
      }),
    };

    // Delay update slightly to expose non-transactional interleaving if present
    const origUpdate = prisma.dispute.update;
    prisma.dispute.update = jest.fn(async (args: any) => {
      await new Promise((r) => setTimeout(r, 15));
      if (!locked) {
        // Without $transaction, both callers read timeline=[] before either updates!
        row = { ...row, ...args.data };
        return { ...row };
      }
      return origUpdate(args);
    });

    const notifications: any = {
      createNotification: jest.fn().mockResolvedValue({}),
    };
    const service = new DisputesService(prisma, notifications, {} as never);

    await Promise.all([
      service.acknowledgeDispute('cand-1', 'disp-1', { note: 'Cand OK' }),
      service.acknowledgeDispute('rec-1', 'disp-1', { note: 'Rec OK' }),
    ]);

    expect(
      queryRawCalls.some((sql) => sql.includes('disputes') && sql.includes('FOR UPDATE')),
    ).toBe(true);
    expect(row.status).toBe(DisputeStatus.CLOSED);
    expect(row.candidateAcknowledgedAt).toBeTruthy();
    expect(row.recruiterAcknowledgedAt).toBeTruthy();
    const ackEntries = (row.timeline as any[]).filter(
      (e) => e.type === 'ACKNOWLEDGEMENT',
    );
    expect(ackEntries).toHaveLength(2);
    expect((row.timeline as any[]).some((e) => e.type === 'SYSTEM_CLOSURE')).toBe(
      true,
    );
  });

  it('rejects duplicate acknowledgement on the locked row inside transaction', async () => {
    const prisma: any = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'disp-1' }]),
      dispute: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'disp-1',
          status: DisputeStatus.RESOLVED,
          timeline: [],
          candidateAcknowledgedAt: new Date(),
          recruiterAcknowledgedAt: null,
          application: {
            job: { id: 'j1', title: 'Dev', recruiter: { userId: 'rec-1', user: {} } },
            candidate: { userId: 'cand-1', fullName: 'A' },
          },
        }),
      },
      $transaction: jest.fn(async (cb: (tx: any) => any) => cb(prisma)),
    };
    const service = new DisputesService(prisma, { createNotification: jest.fn() } as any, {} as never);

    await expect(
      service.acknowledgeDispute('cand-1', 'disp-1', { note: 'Again' }),
    ).rejects.toThrow(BadRequestException);
  });
});


describe('DisputesService contract evidence boundary', () => {
  const actorId = 'candidate-1';
  const application = {
    id: 'app-1', candidate: { userId: actorId, fullName: 'Candidate' },
    job: { title: 'Engineer', recruiter: { userId: 'hr-1' } },
  };
  const dispute = { id: 'dispute-1', applicationId: application.id, contractId: 'contract-1', reportedByUserId: actorId, application };
  const input = { applicationId: application.id, contractId: 'contract-1', title: 'Review', description: 'Review evidence' };

  function setup() {
    const prisma = {
      application: { findUnique: jest.fn().mockResolvedValue(application) },
      dispute: {
        create: jest.fn().mockResolvedValue(dispute),
        findUnique: jest.fn().mockResolvedValue(dispute),
        findMany: jest.fn().mockResolvedValue([dispute]),
      },
      user: { findUnique: jest.fn().mockResolvedValue({ userRoles: [] }) },
    };
    const contracts = {
      validateDisputeContractLink: jest.fn().mockResolvedValue({}),
      getDisputeContractEvidence: jest.fn().mockResolvedValue({ documentSource: 'REVISION', contract: { documentVersion: 2 } }),
    };
    const service = new DisputesService(prisma as never, { createNotification: jest.fn() } as never, contracts as never);
    return { service, prisma, contracts };
  }

  it('rejects an invalid contract link before inserting the dispute', async () => {
    const { service, prisma, contracts } = setup();
    contracts.validateDisputeContractLink.mockRejectedValue(new NotFoundException());
    await expect(service.createDispute(actorId, input as never)).rejects.toThrow(BadRequestException);
    expect(prisma.dispute.create).not.toHaveBeenCalled();
  });

  it('creates a linked dispute only after checking access and keeps offer-only disputes', async () => {
    const { service, prisma, contracts } = setup();
    await service.createDispute(actorId, input as never);
    expect(contracts.validateDisputeContractLink).toHaveBeenCalledWith(actorId, application.id, 'contract-1');
    await service.createDispute(actorId, { ...input, contractId: undefined } as never);
    expect(contracts.validateDisputeContractLink).toHaveBeenCalledTimes(1);
    expect(prisma.dispute.create).toHaveBeenCalledTimes(2);
  });

  it('returns the timeline when Contracts is down and supports evidence-only retry', async () => {
    const { service, contracts } = setup();
    contracts.getDisputeContractEvidence.mockRejectedValueOnce(new Error('Service unavailable'));
    await expect(service.getDisputeById(actorId, dispute.id)).resolves.toMatchObject({
      id: dispute.id, contractEvidence: { status: 'UNAVAILABLE' },
    });
    await expect(service.getDisputeContractEvidence(actorId, dispute.id)).resolves.toMatchObject({
      status: 'AVAILABLE', contract: { documentVersion: 2 },
    });
  });

  it('does not load any contract evidence when listing admin disputes', async () => {
    const { service, contracts } = setup();
    await expect(service.getAdminDisputes()).resolves.toEqual([dispute]);
    expect(contracts.getDisputeContractEvidence).not.toHaveBeenCalled();
  });
});
