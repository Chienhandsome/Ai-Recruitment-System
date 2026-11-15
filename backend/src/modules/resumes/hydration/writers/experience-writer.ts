import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { ParsedResumeData } from '../../resume.types';

@Injectable()
export class ExperienceWriter {
  async write(
    tx: Prisma.TransactionClient,
    candidateProfileId: string,
    resumeId: string,
    experiences: ParsedResumeData['work_experiences'],
  ): Promise<void> {
    await tx.workExperience.deleteMany({
      where: { candidateProfileId, source: 'EXTRACTED' },
    });

    const fallbackStartDate = new Date(
      Date.UTC(new Date().getUTCFullYear(), 0, 1),
    );
    const validExperiences = experiences.filter((experience) =>
      Boolean(
        experience.company_name?.trim() || experience.position_title?.trim(),
      ),
    );
    if (validExperiences.length === 0) return;

    await tx.workExperience.createMany({
      data: validExperiences.map((experience) => {
        const hasStartDate = Boolean(experience.start_date);
        return {
          candidateProfileId,
          resumeId,
          source: 'EXTRACTED',
          companyName: experience.company_name || 'Unknown',
          positionTitle: experience.position_title || 'Unknown',
          startDate: hasStartDate
            ? new Date(experience.start_date!)
            : fallbackStartDate,
          endDate: experience.end_date ? new Date(experience.end_date) : null,
          isCurrent: experience.is_current,
          description: experience.description ?? null,
          achievements: experience.achievements ?? null,
          isInferred: hasStartDate ? (experience.is_inferred ?? false) : true,
          sourceText: experience.source_text ?? null,
        };
      }),
    });
  }
}
