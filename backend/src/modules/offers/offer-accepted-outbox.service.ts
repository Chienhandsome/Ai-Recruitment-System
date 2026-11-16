import { Injectable } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../../database/prisma.service';
import { RABBITMQ_ROUTING_KEYS } from '../../infrastructure/rabbitmq/rabbitmq.constants';
import { RabbitMQService } from '../../infrastructure/rabbitmq/rabbitmq.service';

@Injectable()
export class OfferAcceptedOutboxService {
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
      const events = await this.prisma.offerAcceptedOutbox.findMany({
        where: { publishedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: 50,
      });

      for (const { id, offerId, applicationId, offerVersion, createdAt } of events) {
        const published = await this.rabbit.publish(RABBITMQ_ROUTING_KEYS.OFFER_ACCEPTED, {
          eventId: id, offerId, applicationId, offerVersion: offerVersion.toISOString(), acceptedAt: createdAt.toISOString(),
        });
        if (!published) break;
        await this.prisma.offerAcceptedOutbox.updateMany({
          where: { id, publishedAt: null },
          data: { publishedAt: new Date() },
        });
      }
    } finally {
      this.publishing = false;
    }
  }
}
