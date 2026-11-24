import { WarrantyClaimStatus, WarrantyReason } from '@prisma/client';
import { ContractsService } from './contracts.service';
import { BILLING_ROUTING_KEYS } from '../../infrastructure/billing/billing-contracts';

/**
 * Warranty approval used to write package_entitlements / package_usage_logs
 * directly. After the billing split it sends billing.quota.credit.requested.v1
 * through the outbox, inside the approval transaction.
 */
describe('ContractsService.adminApproveWarranty -> billing credit via outbox', () => {
  const claim = {
    id: 'claim-1',
    claimNumber: 'WC-001',
    status: WarrantyClaimStatus.PENDING,
    recruiterUserId: 'hr-user',
    reason: WarrantyReason.NO_SHOW,
    contract: {
      id: 'contract-1',
      jobTitle: 'Backend Engineer',
      application: {
        id: 'application-1',
        currentStage: 'HIRED',
        candidateId: 'cp-1',
        candidate: {
          id: 'cp-1',
          userId: 'cand-user',
          fullName: 'Nguyen Van A',
        },
        job: {
          id: 'job-1',
          title: 'Backend Engineer',
          recruiter: { userId: 'hr-user' },
        },
      },
    },
  };

  function setup(entitlement: {
    entitlementId: string | null;
    isVirtualFree: boolean;
  }) {
    const tx = {
      warrantyClaim: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn(({ data }: { data: { creditRefunded: number } }) =>
          Promise.resolve({ ...claim, ...data }),
        ),
      },
      contract: { update: jest.fn() },
      application: { update: jest.fn() },
      applicationStatusHistory: { create: jest.fn() },
      $queryRaw: jest.fn().mockResolvedValue([]),
      jobPosting: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: 'job-1',
          expiryDate: null,
          status: 'PUBLISHED',
          closeReason: null,
        }),
        update: jest.fn(),
      },
      contractHistory: { create: jest.fn() },
      candidateProfile: { findUnique: jest.fn(), update: jest.fn() },
    };
    const prisma = {
      warrantyClaim: { findUnique: jest.fn().mockResolvedValue(claim) },
      $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
    };
    const outbox = { enqueue: jest.fn().mockResolvedValue(undefined) };
    const entitlements = {
      getEffectiveEntitlement: jest.fn().mockResolvedValue(entitlement),
    };
    const notifications = {
      createNotification: jest.fn().mockResolvedValue(null),
    };
    const service = new ContractsService(
      prisma as never,
      {} as never,
      notifications as never,
      {} as never,
      undefined,
      undefined,
      entitlements as never,
      undefined,
      undefined,
      outbox as never,
    );
    return { service, tx, outbox };
  }

  it('enqueues an idempotent CV-unlock credit in the approval transaction for a paid recruiter', async () => {
    const { service, tx, outbox } = setup({
      entitlementId: 'ent-hr',
      isVirtualFree: false,
    });

    const result = await service.adminApproveWarranty('admin-1', 'claim-1', {});

    expect(outbox.enqueue).toHaveBeenCalledWith(
      BILLING_ROUTING_KEYS.QUOTA_CREDIT_REQUESTED,
      expect.objectContaining({
        userId: 'hr-user',
        audience: 'EMPLOYER',
        quotaField: 'cvUnlockRemaining',
        amount: 1,
        requestId: 'warranty:claim-1',
        refType: 'WARRANTY_CLAIM',
        refId: 'claim-1',
      }),
      tx,
    );
    expect(tx.warrantyClaim.update).toHaveBeenCalledWith({
      where: { id: 'claim-1' },
      data: { creditRefunded: 1 },
    });
    expect(result).toMatchObject({ creditRefunded: 1 });
  });

  it('sends no credit and records 0 when the recruiter is on the Free tier', async () => {
    const { service, tx, outbox } = setup({
      entitlementId: null,
      isVirtualFree: true,
    });

    await service.adminApproveWarranty('admin-1', 'claim-1', {});

    expect(outbox.enqueue).not.toHaveBeenCalled();
    expect(tx.warrantyClaim.update).toHaveBeenCalledWith({
      where: { id: 'claim-1' },
      data: { creditRefunded: 0 },
    });
  });
});
