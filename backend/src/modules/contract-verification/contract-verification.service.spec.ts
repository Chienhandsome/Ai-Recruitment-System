import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { ContractVerificationService } from './contract-verification.service';

describe('ContractVerificationService signing evidence', () => {
  const application = {
    candidate: { id: 'candidate' },
    job: { recruiter: { userId: 'signer', company: { id: 'company' } } },
  };

  function harness(expiresAt: Date | null) {
    const rows = [
      {
        id: 'one',
        scopeKey: 'CANDIDATE:candidate',
        legalName: 'Ứng viên',
        expiresAt: null,
      },
      {
        id: 'two',
        scopeKey: 'COMPANY:company',
        legalName: 'Công ty',
        expiresAt: null,
      },
      {
        id: 'three',
        scopeKey: 'SIGNER:company:signer',
        legalName: 'Người ký',
        expiresAt,
      },
    ];
    const findMany = jest.fn().mockResolvedValue(rows);
    const db = {
      contractVerification: { findMany },
    } as unknown as Prisma.TransactionClient;
    const service = new ContractVerificationService({} as never, {} as never, {} as never);
    return { db, service, findMany };
  }

  it('rejects an employer account other than the contract signer', async () => {
    const { db, service, findMany } = harness(null);
    await expect(
      service.signingEvidence(db, application, 'other'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('rejects an expired delegation even when the verification is approved', async () => {
    const { db, service } = harness(new Date(0));
    await expect(
      service.signingEvidence(db, application, 'signer'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('returns the legal names and evidence IDs for the designated signer', async () => {
    const { db, service } = harness(null);
    await expect(
      service.signingEvidence(db, application, 'signer'),
    ).resolves.toEqual({
      candidateId: 'one',
      candidateName: 'Ứng viên',
      companyId: 'two',
      companyName: 'Công ty',
      signerId: 'three',
      signerName: 'Người ký',
      signerUserId: 'signer',
    });
  });
});
