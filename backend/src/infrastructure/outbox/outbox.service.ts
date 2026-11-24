import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { RabbitMQService } from '../rabbitmq/rabbitmq.service';

type OutboxClient = Pick<Prisma.TransactionClient, 'outboxEvent'>;

const BATCH_SIZE = 100;

/**
 * Transactional outbox: write the event in the SAME transaction as the
 * business change, then publish asynchronously. If RabbitMQ is down the
 * event waits in the table instead of being lost.
 */
@Injectable()
export class OutboxService {
  private readonly logger = new Logger(OutboxService.name);
  private relaying = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbit: RabbitMQService,
  ) {}

  /** Pass the transaction client to make the event atomic with the business write. */
  async enqueue(
    routingKey: string,
    payload: Prisma.InputJsonValue,
    client: OutboxClient = this.prisma,
  ) {
    await client.outboxEvent.create({ data: { routingKey, payload } });
  }

  @Interval(2_000)
  async relayPending() {
    if (this.relaying) return;
    this.relaying = true;
    try {
      const events = await this.prisma.outboxEvent.findMany({
        where: { publishedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: BATCH_SIZE,
      });

      for (const event of events) {
        const published = await this.rabbit.publish(
          event.routingKey,
          event.payload,
        );
        if (!published) {
          // Broker unavailable: keep order, retry the whole batch next tick.
          await this.prisma.outboxEvent.update({
            where: { id: event.id },
            data: {
              attempts: { increment: 1 },
              lastError: 'RabbitMQ publish failed',
            },
          });
          break;
        }
        await this.prisma.outboxEvent.updateMany({
          where: { id: event.id, publishedAt: null },
          data: { publishedAt: new Date(), lastError: null },
        });
      }
    } catch (error) {
      this.logger.error(
        `Outbox relay failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.relaying = false;
    }
  }
}
