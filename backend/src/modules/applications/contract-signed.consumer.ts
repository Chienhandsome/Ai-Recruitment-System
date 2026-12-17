import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ApplicationStage, ContractStatus, HrDecision, JobCloseReason, JobStatus, OfferStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { contractSignedEventSchema } from '../../infrastructure/rabbitmq/contract-signed.event';
import { RABBITMQ_QUEUES, RABBITMQ_ROUTING_KEYS } from '../../infrastructure/rabbitmq/rabbitmq.constants';
import { RabbitMQService } from '../../infrastructure/rabbitmq/rabbitmq.service';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class RecruitmentContractSignedConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(RecruitmentContractSignedConsumer.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbit: RabbitMQService,
    private readonly notifications: NotificationsService,
  ) {}

  onApplicationBootstrap() {
    void this.rabbit.subscribe(
      RABBITMQ_QUEUES.CONTRACT_SIGNED_QUEUE,
      [RABBITMQ_ROUTING_KEYS.CONTRACT_SIGNED],
      (message) => this.handle(message),
      RABBITMQ_ROUTING_KEYS.CONTRACT_SIGNED_DEAD,
    ).catch((error: unknown) => this.logger.error('ContractSigned subscription failed', error));
  }

  async handle(message: unknown): Promise<void> {
    const { eventId, contractId, applicationId, actorId } = contractSignedEventSchema.parse(message);

    const outcome = await this.prisma.$transaction(async (tx) => {
      const inserted = await tx.recruitmentContractInbox.createMany({
        data: { eventId, contractId, applicationId, outcome: 'PENDING' },
        skipDuplicates: true,
      });
      if (!inserted.count) {
        const contract = await tx.contract.findFirst({
          where: { id: contractId, applicationId, status: ContractStatus.SIGNED },
          select: { id: true },
        });
        if (!contract) return 'DUPLICATE';
        const reclaimed = await tx.recruitmentContractInbox.updateMany({
          where: { eventId, contractId, applicationId, outcome: 'STAGE_CONFLICT' },
          data: { outcome: 'PENDING' },
        });
        if (!reclaimed.count) return 'DUPLICATE';
      }

      const application = await tx.application.findUnique({
        where: { id: applicationId },
        select: { jobId: true, currentStage: true },
      });
      let result = 'APPLICATION_MISSING';

      if (application) {
        await tx.$queryRaw`SELECT id FROM job_postings WHERE id = ${application.jobId} FOR UPDATE`;
        const changed = await tx.application.updateMany({
          where: {
            id: applicationId,
            jobId: application.jobId,
            currentStage: ApplicationStage.OFFERED,
            offer: { is: { status: OfferStatus.ACCEPTED } },
          },
          data: { currentStage: ApplicationStage.HIRED, hrDecision: HrDecision.ACCEPTED },
        });

        if (changed.count) {
          await tx.applicationStatusHistory.create({
            data: {
              applicationId,
              previousStage: ApplicationStage.OFFERED,
              newStage: ApplicationStage.HIRED,
              changedByUserId: actorId,
              note: 'Hợp đồng đã ký hoàn tất. Hồ sơ được ghi nhận trúng tuyển.',
            },
          });

          const job = await tx.jobPosting.findUnique({
            where: { id: application.jobId },
            include: { recruiter: { select: { userId: true } } },
          });

          // Báo HR hợp đồng đã ký hoàn tất (độc lập với thông báo đủ chỉ tiêu).
          if (job?.recruiter?.userId) {
            const [contract, candidateApp] = await Promise.all([
              tx.contract.findUnique({
                where: { id: contractId },
                select: { contractNumber: true },
              }),
              tx.application.findUnique({
                where: { id: applicationId },
                select: { candidate: { select: { fullName: true, user: { select: { fullName: true } } } } },
              }),
            ]);
            const candidateName =
              candidateApp?.candidate?.fullName || candidateApp?.candidate?.user?.fullName || 'Ứng viên';
            const contractNumber = contract?.contractNumber ?? contractId;
            await this.notifications.createNotificationOnce(tx, `contract-signed:${eventId}`, {
              recipientUserId: job.recruiter.userId,
              applicationId,
              title: `Hợp đồng ${contractNumber} đã ký hoàn tất`,
              message: `${candidateName} đã ký hoàn tất hợp đồng ${contractNumber} cho vị trí ${job.title}. Hồ sơ được ghi nhận trúng tuyển.`,
              payload: { contractId, contractNumber, applicationId, type: 'CONTRACT_SIGNED' },
            });
          }
          if (job?.autoCloseOnQuota && job.status === JobStatus.PUBLISHED) {
            const hiredCount = await tx.application.count({
              where: { jobId: job.id, currentStage: ApplicationStage.HIRED },
            });
            if (hiredCount >= job.targetHires) {
              await tx.jobPosting.update({
                where: { id: job.id },
                data: { status: JobStatus.CLOSED, closeReason: JobCloseReason.QUOTA_REACHED, closedAt: new Date() },
              });
              if (job.recruiter?.userId) {
                await this.notifications.createNotificationOnce(tx, `contract-quota:${eventId}`, {
                  recipientUserId: job.recruiter.userId,
                  title: `Đã tuyển đủ chỉ tiêu: ${job.title}`,
                  message: `Tin tuyển dụng đã đạt chỉ tiêu (${hiredCount}/${job.targetHires}) và được tự động đóng.`,
                  payload: { jobId: job.id, type: 'QUOTA_REACHED' },
                });
              }
            }
          }
          result = 'APPLIED';
        } else {
          const current = await tx.application.findUnique({
            where: { id: applicationId },
            select: { currentStage: true },
          });
          result = current?.currentStage === ApplicationStage.HIRED ? 'ALREADY_HIRED' : 'STAGE_CONFLICT';
        }
      }

      await tx.recruitmentContractInbox.update({ where: { eventId }, data: { outcome: result } });
      return result;
    });

    if (outcome === 'STAGE_CONFLICT' || outcome === 'APPLICATION_MISSING') {
      this.logger.warn(`ContractSigned requires reconciliation: ${eventId} (${outcome})`);
    }
  }
}
