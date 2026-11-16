import { BadRequestException } from '@nestjs/common';
import { ContractStatus, SmartCaStatus } from '@prisma/client';
import { ContractRetentionService } from './contract-retention.service';

describe('ContractRetentionService', () => {
  it('locks contract records and protects signatures, pending scans and active SmartCA attempts', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      contract: { findFirst: jest.fn().mockResolvedValue({ id: 'contract-1' }) },
    };
    await expect(new ContractRetentionService().confirmApplicationDeletion(tx as never, ['app-1']))
      .rejects.toThrow(BadRequestException);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.contract.findFirst.mock.invocationCallOrder[0]);
    expect(tx.contract.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        applicationId: { in: ['app-1'] },
        OR: expect.arrayContaining([
          { status: ContractStatus.SIGNED },
          { candidateSignedAt: { not: null } },
          { signedPdfUrl: { not: null } },
          { histories: { some: { action: 'SCAN_PENDING_REVIEW' } } },
          { smartCaAttempts: { some: { status: { in: [SmartCaStatus.SUBMITTING, SmartCaStatus.PENDING, SmartCaStatus.NEEDS_RECONCILIATION] } } } },
        ]),
      },
    }));
  });
});
