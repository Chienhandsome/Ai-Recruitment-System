import { BadRequestException, Injectable } from '@nestjs/common';
import { ContractStatus, Prisma, SmartCaStatus } from '@prisma/client';

@Injectable()
export class ContractRetentionService {
  // Call while holding the Recruitment application rows. Contract signing
  // and scan approval take the same contract row locks before recording signatures.
  async confirmApplicationDeletion(tx: Prisma.TransactionClient, applicationIds: string[]) {
    if (!applicationIds.length) return;

    await tx.$queryRaw`
      SELECT id FROM contracts
      WHERE application_id IN (${Prisma.join(applicationIds)})
      ORDER BY id FOR UPDATE
    `;

    const protectedContract = await tx.contract.findFirst({
      where: {
        applicationId: { in: applicationIds },
        OR: [
          { status: ContractStatus.SIGNED },
          { candidateSignedAt: { not: null } },
          { employerSignedAt: { not: null } },
          { candidateSignatureUrl: { not: null } },
          { employerSignatureUrl: { not: null } },
          { signedPdfUrl: { not: null } },
          { histories: { some: { action: 'SCAN_PENDING_REVIEW' } } },
          { smartCaAttempts: { some: { status: {
            in: [SmartCaStatus.SUBMITTING, SmartCaStatus.PENDING, SmartCaStatus.NEEDS_RECONCILIATION],
          } } } },
        ],
      },
      select: { id: true },
    });
    if (protectedContract) {
      throw new BadRequestException('Không thể xóa hồ sơ có chữ ký, lượt ký SmartCA đang xử lý hoặc bản scan đang chờ duyệt.');
    }
  }
}
