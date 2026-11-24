import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as amqp from 'amqp-connection-manager';
import type { AmqpConnectionManager, ChannelWrapper } from 'amqp-connection-manager';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import {
  BILLING_ROUTING_KEYS,
  BILLING_SERVICE_DEAD_QUEUE,
  BILLING_SERVICE_DEAD_ROUTING_KEY,
  BILLING_SERVICE_QUEUE,
  DEAD_LETTER_EXCHANGE,
  EVENTS_EXCHANGE,
  type EntitlementChangedV1,
  type QuotaCreditRequestedV1,
} from '../contracts/billing-contracts';
import { EntitlementsService } from '../entitlements/entitlements.service';

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 2_000;
const RETRY_HEADER = 'x-billing-retry';

/**
 * Consumes commands from core (quota credit) and publishes
 * billing.entitlement.changed.v1 so core can drop its cached features.
 */
@Injectable()
export class BillingMessagingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BillingMessagingService.name);
  private connection: AmqpConnectionManager | null = null;
  private channel: ChannelWrapper | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly entitlements: EntitlementsService,
  ) {}

  onModuleInit() {
    const url = this.config.get<string>('RABBITMQ_URL', 'amqp://guest:guest@localhost:5672');
    this.connection = amqp.connect([url], { reconnectTimeInSeconds: 5, heartbeatIntervalInSeconds: 10 });
    this.connection.on('connect', () => this.logger.log('Connected to RabbitMQ'));
    this.connection.on('disconnect', ({ err }) =>
      this.logger.warn(`RabbitMQ disconnected: ${err?.message ?? 'broker unavailable'}`),
    );

    this.channel = this.connection.createChannel({
      json: false,
      setup: async (channel: ConfirmChannel) => {
        await channel.assertExchange(EVENTS_EXCHANGE, 'topic', { durable: true });
        await channel.assertExchange(DEAD_LETTER_EXCHANGE, 'topic', { durable: true });
        await channel.assertQueue(BILLING_SERVICE_DEAD_QUEUE, { durable: true });
        await channel.bindQueue(BILLING_SERVICE_DEAD_QUEUE, DEAD_LETTER_EXCHANGE, BILLING_SERVICE_DEAD_ROUTING_KEY);
        await channel.assertQueue(BILLING_SERVICE_QUEUE, {
          durable: true,
          deadLetterExchange: DEAD_LETTER_EXCHANGE,
          deadLetterRoutingKey: BILLING_SERVICE_DEAD_ROUTING_KEY,
        });
        await channel.bindQueue(BILLING_SERVICE_QUEUE, EVENTS_EXCHANGE, BILLING_ROUTING_KEYS.QUOTA_CREDIT_REQUESTED);
        await channel.prefetch(5);
        await channel.consume(BILLING_SERVICE_QUEUE, (msg) => {
          if (msg) void this.onMessage(channel, msg);
        });
      },
    });

    // Avoid a dependency cycle: EntitlementsService publishes through this hook.
    this.entitlements.setChangePublisher((event) => this.publishEntitlementChanged(event));
  }

  async onModuleDestroy() {
    await this.channel?.close();
    await this.connection?.close();
  }

  /** Best effort: core also expires its cache after a short TTL. */
  async publishEntitlementChanged(event: Omit<EntitlementChangedV1, 'occurredAt'>) {
    if (!this.channel) return;
    try {
      await this.channel.publish(
        EVENTS_EXCHANGE,
        BILLING_ROUTING_KEYS.ENTITLEMENT_CHANGED,
        Buffer.from(JSON.stringify({ ...event, occurredAt: new Date().toISOString() })),
        { persistent: true, contentType: 'application/json' },
      );
    } catch (error) {
      this.logger.warn(`entitlement.changed publish failed: ${String(error)}`);
    }
  }

  private async onMessage(channel: ConfirmChannel, msg: ConsumeMessage) {
    const routingKey = msg.fields.routingKey;
    try {
      const body: unknown = JSON.parse(msg.content.toString());
      if (routingKey === BILLING_ROUTING_KEYS.QUOTA_CREDIT_REQUESTED) {
        await this.entitlements.creditQuota(body as QuotaCreditRequestedV1);
      } else {
        this.logger.warn(`Ignoring unknown routing key '${routingKey}'`);
      }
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
}
