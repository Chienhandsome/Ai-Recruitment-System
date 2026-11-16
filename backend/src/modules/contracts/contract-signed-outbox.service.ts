import { Injectable } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma.service';
import { RABBITMQ_ROUTING_KEYS } from '../../infrastructure/rabbitmq/rabbitmq.constants';
import { RabbitMQService } from '../../infrastructure/rabbitmq/rabbitmq.service';

@Injectable()
export class ContractSignedOutboxService {
  private publishing = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbit: RabbitMQService,
  ) {}

  @Interval(5_000)
  async publishPending() {
    if (this.publishing) return;
    this.publishing = true;
    try {
      const events = await this.prisma.contractSignedOutbox.findMany({
        where: { publishedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 50,
      });

      for (const { id, contractId, applicationId, actorId } of events) {
        const published = await this.rabbit.publish(RABBITMQ_ROUTING_KEYS.CONTRACT_SIGNED, {
          eventId: id, contractId, applicationId, actorId,
        });
        if (!published) break;
        await this.prisma.contractSignedOutbox.updateMany({
          where: { id, publishedAt: null },
          data: { publishedAt: new Date() },
        });
      }
    } finally {
      this.publishing = false;
    }
  }
}
