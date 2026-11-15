import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { ParsedResumeData } from '../../resume.types';

@Injectable()
export class ProfileWriter {
  async write(
    tx: Prisma.TransactionClient,
    candidateProfileId: string,
    resumeId: string,
    parsedData: ParsedResumeData,
  ): Promise<boolean> {
    const currentProfile = await tx.candidateProfile.findUnique?.({
      where: { id: candidateProfileId },
      select: { professionalSummary: true, desiredTitle: true },
    });
    const hasExistingSummary = Boolean(
      currentProfile?.professionalSummary?.trim(),
    );
    const hasExistingTitle = Boolean(currentProfile?.desiredTitle?.trim());

    const result = await tx.candidateProfile.updateMany({
      where: { id: candidateProfileId, primaryResumeId: resumeId },
      data: {
        status:
          (parsedData.overall_confidence ?? 1) < 0.6 ? 'NEEDS_REVIEW' : 'READY',
        professionalSummary:
          !hasExistingSummary && parsedData.summary !== undefined
            ? parsedData.summary
            : undefined,
        desiredTitle:
          !hasExistingTitle && parsedData.desired_title !== undefined
            ? parsedData.desired_title
            : undefined,
      },
    });
    return result.count === 1;
  }
}
