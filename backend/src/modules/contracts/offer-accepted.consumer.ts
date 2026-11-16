import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../database/prisma.service';
import { RABBITMQ_QUEUES, RABBITMQ_ROUTING_KEYS } from '../../infrastructure/rabbitmq/rabbitmq.constants';
import { RabbitMQService } from '../../infrastructure/rabbitmq/rabbitmq.service';

const eventSchema = z.object({
  eventId: z.string().min(1),
  offerId: z.string().min(1),
  applicationId: z.string().min(1),
  offerVersion: z.string().datetime(),
  acceptedAt: z.string().datetime(),
});

@Injectable()
export class ContractsOfferAcceptedConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(ContractsOfferAcceptedConsumer.name);

  constructor(private readonly prisma: PrismaService, private readonly rabbit: RabbitMQService) {}

  onApplicationBootstrap() {
    void this.rabbit.subscribe(
      RABBITMQ_QUEUES.OFFER_ACCEPTED_QUEUE,
      [RABBITMQ_ROUTING_KEYS.OFFER_ACCEPTED],
      (message) => this.handle(message),
      RABBITMQ_ROUTING_KEYS.OFFER_ACCEPTED_DEAD,
    ).catch((error: unknown) => this.logger.error('OfferAccepted subscription failed', error));
  }

  async handle(message: unknown) {
    const event = eventSchema.parse(message);
    await this.prisma.contractAcceptedOffer.createMany({
      data: { ...event, offerVersion: new Date(event.offerVersion), acceptedAt: new Date(event.acceptedAt) },
      skipDuplicates: true,
    });
  }
}
