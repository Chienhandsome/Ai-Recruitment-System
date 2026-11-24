import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  Optional,
} from '@nestjs/common';
import {
  BILLING_ROUTING_KEYS,
  type EntitlementChangedV1,
} from '../../infrastructure/billing/billing-contracts';
import { RabbitMQService } from '../../infrastructure/rabbitmq/rabbitmq.service';
import { CandidateJobSeekingService } from './candidate-job-seeking.service';

const QUEUE = 'core.candidates.entitlement-changed';

/**
 * Local read model maintenance: when billing-service reports that a
 * candidate's entitlement changed, refresh the job-seeking snapshot used by
 * the talent-pool visibility filter (no cross-database join any more).
 */
@Injectable()
export class CandidateEntitlementSyncConsumer implements OnApplicationBootstrap {
  private readonly logger = new Logger(CandidateEntitlementSyncConsumer.name);

  constructor(
    private readonly jobSeeking: CandidateJobSeekingService,
    @Optional() private readonly rabbit?: RabbitMQService,
  ) {}

  async onApplicationBootstrap() {
    await this.rabbit?.subscribe(
      QUEUE,
      [BILLING_ROUTING_KEYS.ENTITLEMENT_CHANGED],
      (message) => this.handle(message as Partial<EntitlementChangedV1>),
    );
  }

  async handle(event: Partial<EntitlementChangedV1>) {
    if (typeof event?.userId !== 'string' || event.audience !== 'CANDIDATE')
      return;
    const outcome = await this.jobSeeking.syncWithEntitlement(event.userId);
    if (outcome === 'DISABLED' || outcome === 'UPDATED') {
      this.logger.log(
        `Job-seeking snapshot ${outcome} for user ${event.userId} (${event.reason})`,
      );
    }
  }
}
