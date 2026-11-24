import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqp from 'amqp-connection-manager';
import type { AmqpConnectionManager, ChannelWrapper } from 'amqp-connection-manager';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import {
  DEAD_LETTER_EXCHANGE,
  EVENTS_EXCHANGE,
  NOTIFICATION_ROUTING_KEYS,
  NOTIFICATION_SERVICE_DEAD_QUEUE,
  NOTIFICATION_SERVICE_DEAD_ROUTING_KEY,
  NOTIFICATION_SERVICE_QUEUE,
  type NotificationCreateRequestedV1,
  type NotificationPurgeByApplicationRequestedV1,
} from '../contracts/notification-events';
import { NotificationsService } from '../notifications/notifications.service';

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 2_000;
const RETRY_HEADER = 'x-notification-retry';

@Injectable()
export class NotificationCommandsConsumer implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationCommandsConsumer.name);
  private connection: AmqpConnectionManager | null = null;
  private channel: ChannelWrapper | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    const url = this.config.get<string>('RABBITMQ_URL', 'amqp://guest:guest@localhost:5672');
    this.connection = amqp.connect([url], {
      reconnectTimeInSeconds: 5,
      heartbeatIntervalInSeconds: 10,
    });
    this.connection.on('connect', () => this.logger.log('Connected to RabbitMQ'));
    this.connection.on('disconnect', ({ err }) =>
      this.logger.warn(`RabbitMQ disconnected: ${err?.message ?? 'broker unavailable'}`),
    );

    this.channel = this.connection.createChannel({
      json: false,
      setup: async (channel: ConfirmChannel) => {
        await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
        await channel.assertExchange(DEAD_LETTER_EXCHANGE, 'topic', { durable: true });

        await channel.assertQueue(NOTIFICATION_SERVICE_DEAD_QUEUE, { durable: true });
        await channel.bindQueue(
          NOTIFICATION_SERVICE_DEAD_QUEUE,
          DEAD_LETTER_EXCHANGE,
          NOTIFICATION_SERVICE_DEAD_ROUTING_KEY,
        );

        await channel.assertQueue(NOTIFICATION_SERVICE_QUEUE, {
          durable: true,
          deadLetterExchange: DEAD_LETTER_EXCHANGE,
          deadLetterRoutingKey: NOTIFICATION_SERVICE_DEAD_ROUTING_KEY,
        });
        for (const key of Object.values(NOTIFICATION_ROUTING_KEYS)) {
          await channel.bindQueue(NOTIFICATION_SERVICE_QUEUE, EVENTS_EXCHANGE, key);
        }

        await channel.prefetch(10);
        await channel.consume(NOTIFICATION_SERVICE_QUEUE, (msg) => {
          if (msg) void this.onMessage(channel, msg);
        });
      },
    });
  }

  async onModuleDestroy() {
    await this.channel?.close();
    await this.connection?.close();
  }

  private async onMessage(channel: ConfirmChannel, msg: ConsumeMessage) {
    const routingKey = msg.fields.routingKey;
    try {
      const body: unknown = JSON.parse(msg.content.toString());
      await this.dispatch(routingKey, body);
      channel.ack(msg);
    } catch (error) {
      const retries = Number(msg.properties.headers?.[RETRY_HEADER] ?? 0);
      const reason = error instanceof Error ? error.message : String(error);
      if (retries < MAX_RETRIES && !(error instanceof SyntaxError)) {
        this.logger.warn(`Retry ${retries + 1}/${MAX_RETRIES} for '${routingKey}': ${reason}`);
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * (retries + 1)));
        channel.publish(EVENTS_EXCHANGE, routingKey, msg.content, {
          ...msg.properties,
          persistent: true,
          headers: { ...msg.properties.headers, [RETRY_HEADER]: retries + 1 },
        });
        channel.ack(msg);
      } else {
        this.logger.error(`Dead-lettering '${routingKey}': ${reason}`);
        channel.nack(msg, false, false);
      }
    }
  }

  private async dispatch(routingKey: string, body: unknown) {
    switch (routingKey) {
      case NOTIFICATION_ROUTING_KEYS.CREATE_REQUESTED:
        return this.notifications.handleCreateRequested(body as NotificationCreateRequestedV1);
      case NOTIFICATION_ROUTING_KEYS.PURGE_BY_APPLICATION_REQUESTED:
        return this.notifications.handlePurgeByApplicationRequested(
          body as NotificationPurgeByApplicationRequestedV1,
        );
      default:
        this.logger.warn(`Ignoring unknown routing key '${routingKey}'`);
    }
  }
}
