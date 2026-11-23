import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../../database/prisma.service';
import { RabbitMQService } from '../../../infrastructure/rabbitmq/rabbitmq.service';
import { RABBITMQ_ROUTING_KEYS } from '../../../infrastructure/rabbitmq/rabbitmq.constants';
import { SupabaseStorageService } from '../../../infrastructure/supabase/supabase-storage.service';
import { AiServiceWakeupService } from '../../../infrastructure/ai/ai-service-wakeup.service';

export interface ResumeUploadFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
  size: number;
}

@Injectable()
export class UploadResumeUseCase {
  private readonly logger = new Logger(UploadResumeUseCase.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService: SupabaseStorageService,
    private readonly rabbitMQService: RabbitMQService,
    private readonly aiServiceWakeupService: AiServiceWakeupService,
  ) {}

  async execute(userId: string, file: ResumeUploadFile) {
    const profile = await this.prisma.candidateProfile.findUnique({
      where: { userId },
    });
    if (!profile) {
      throw new NotFoundException(
        `Candidate profile for user ${userId} not found.`,
      );
    }

    this.validateFile(file);

    const fileSha256 = createHash('sha256').update(file.buffer).digest('hex');
    const resume = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM candidate_profiles WHERE id = ${profile.id} FOR UPDATE`;
      const existing = await tx.resume.findUnique({
        where: { candidateId_fileSha256: { candidateId: profile.id, fileSha256 } },
      });
      if (existing && existing.parsingStatus !== 'FAILED') {
        throw new ConflictException('CV này đã được tải lên.');
      }

      const uploads = await tx.resume.count({
        where: {
          candidateId: profile.id,
          source: 'CANDIDATE_UPLOAD',
          createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        },
      });
      if (uploads >= 10) {
        throw new HttpException('Bạn có thể tải lên tối đa 10 CV trong 24 giờ.', HttpStatus.TOO_MANY_REQUESTS);
      }

      if (existing) {
        await tx.resume.update({ where: { id: existing.id }, data: { fileSha256: null } });
      }

      return tx.resume.create({
        data: {
          candidateId: profile.id,
          source: 'CANDIDATE_UPLOAD',
          originalFileName: file.originalname,
          storageBucket: 'resumes',
          objectPath: '',
          mimeType: file.mimetype,
          fileSizeBytes: file.size,
          fileSha256,
          parsingStatus: 'PENDING',
        },
      });
    });

    try {
      const upload = await this.storageService.uploadCandidateResume(
        file.buffer,
        file.originalname,
        file.mimetype,
        {
          candidateProfileId: profile.id,
          resumeId: resume.id,
          fileName: file.originalname,
        },
      );

      await this.prisma.resume.update({
        where: { id: resume.id },
        data: { objectPath: upload.objectPath, storageBucket: upload.bucket },
      });

      // The primary pointer must be visible before a fast worker result arrives,
      // but PROCESSING is only valid once the request was actually published.
      await this.prisma.candidateProfile.update({
        where: { id: profile.id },
        data: { primaryResumeId: resume.id },
      });

      let published = false;
      try {
        const { signedUrl } = await this.storageService.createSignedDownloadUrl(
          upload.objectPath,
          5 * 60,
        );

        published = await this.rabbitMQService.publish(
          RABBITMQ_ROUTING_KEYS.RESUME_ANALYSIS_REQUESTED,
          {
            resumeId: resume.id,
            candidateProfileId: profile.id,
            objectPath: upload.objectPath,
            mimeType: file.mimetype,
            originalFileName: file.originalname,
            signedDownloadUrl: signedUrl,
            requestedAt: new Date().toISOString(),
          },
        );
      } catch (dispatchError) {
        // The upload is durable and the retry scheduler can issue a fresh URL.
        // Keep this resume PENDING instead of misclassifying dispatch as a
        // permanent file-processing failure.
        this.logger.warn(
          `Resume ${resume.id} dispatch failed and will be retried: ${
            dispatchError instanceof Error
              ? dispatchError.message
              : 'Unknown error'
          }`,
        );
      }

      if (published) {
        // Render Free web services sleep when idle. Wake the co-located AI
        // consumers without making the upload response wait for a cold start.
        void this.aiServiceWakeupService.wake();
        try {
          await this.prisma.$transaction([
            this.prisma.resume.update({
              where: { id: resume.id },
              data: { parsingStatus: 'PROCESSING' },
            }),
            this.prisma.candidateProfile.update({
              where: { id: profile.id },
              data: { status: 'PROCESSING' },
            }),
          ]);
        } catch (statusError) {
          // The message is already durably published. Do not mark the resume as
          // FAILED: the worker can still complete it and hydration is idempotent.
          this.logger.error(
            `Resume ${resume.id} was queued but status update failed: ${
              statusError instanceof Error
                ? statusError.message
                : 'Unknown error'
            }`,
          );
          return {
            id: resume.id,
            originalFileName: resume.originalFileName,
            parsingStatus: 'PENDING',
            createdAt: resume.createdAt,
            warning: 'CV đã vào hàng đợi nhưng trạng thái đang được đồng bộ.',
          };
        }
      } else {
        this.logger.warn(
          `Resume ${resume.id} is stored as PENDING because publish failed.`,
        );
      }

      return {
        id: resume.id,
        originalFileName: resume.originalFileName,
        parsingStatus: published ? 'PROCESSING' : 'PENDING',
        createdAt: resume.createdAt,
        ...(!published && {
          warning: 'CV đã được lưu nhưng chưa thể đưa vào hàng đợi xử lý.',
        }),
      };
    } catch (error) {
      await this.prisma.resume.update({
        where: { id: resume.id },
        data: {
          parsingStatus: 'FAILED',
          parsingErrorMessage:
            error instanceof Error ? error.message : 'Upload failed',
        },
      });

      this.logger.error(
        `Resume ${resume.id} upload failed: ${
          error instanceof Error ? error.message : 'Unknown error'
        }`,
      );
      throw new BadRequestException('Không thể tải lên CV. Vui lòng thử lại.');
    }
  }

  private validateFile(file: ResumeUploadFile): void {
    const allowedMimes = new Set([
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ]);
    if (!allowedMimes.has(file.mimetype)) {
      throw new BadRequestException('Chỉ chấp nhận file PDF hoặc DOCX.');
    }

    if (file.size > 5 * 1024 * 1024) {
      throw new BadRequestException('File vượt quá kích thước tối đa 5MB.');
    }

    if (!file.buffer || file.buffer.length < 4) {
      throw new BadRequestException('Nội dung file không hợp lệ.');
    }

    if (file.mimetype === 'application/pdf') {
      const isPdf = file.buffer.subarray(0, 4).toString('ascii') === '%PDF';
      if (!isPdf) {
        throw new BadRequestException('Nội dung file không phải định dạng PDF hợp lệ.');
      }
    } else if (file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      const isDocx =
        file.buffer.length >= 4 &&
        file.buffer[0] === 0x50 &&
        file.buffer[1] === 0x4b &&
        file.buffer[2] === 0x03 &&
        file.buffer[3] === 0x04;
      if (!isDocx) {
        throw new BadRequestException('Nội dung file không phải định dạng DOCX hợp lệ.');
      }
    }
  }
}
