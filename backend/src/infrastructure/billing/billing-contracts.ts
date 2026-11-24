/**
 * Contracts between core-service and billing-service.
 * KEEP IN SYNC with services/billing-service/src/contracts/billing-contracts.ts.
 * Breaking changes require a new version (.v2 routing key / new endpoint), never an edit.
 */
export const EVENTS_EXCHANGE = 'ai_recruitment_events';
export const DEAD_LETTER_EXCHANGE = 'ai_recruitment_dlx';

export const BILLING_ROUTING_KEYS = {
  /** core -> billing (outbox): give quota back, e.g. approved warranty claim. */
  QUOTA_CREDIT_REQUESTED: 'billing.quota.credit.requested.v1',
  /** billing -> core: entitlement changed, drop cached features for this user. */
  ENTITLEMENT_CHANGED: 'billing.entitlement.changed.v1',
} as const;

export const BILLING_SERVICE_QUEUE = 'billing_service.commands';
export const BILLING_SERVICE_DEAD_QUEUE = 'billing_service.commands.dead';
export const BILLING_SERVICE_DEAD_ROUTING_KEY = 'billing.commands.dead';

export type QuotaField =
  'jdFitRemaining' | 'mockInterviewRemaining' | 'cvUnlockRemaining';
export const QUOTA_FIELDS: readonly QuotaField[] = [
  'jdFitRemaining',
  'mockInterviewRemaining',
  'cvUnlockRemaining',
];

export interface QuotaCreditRequestedV1 {
  userId: string;
  audience: 'EMPLOYER' | 'CANDIDATE';
  quotaField: QuotaField;
  amount: number;
  /** Idempotency key (unique per user in package_usage_logs). */
  requestId: string;
  featureCode: string;
  refType?: string | null;
  refId?: string | null;
  occurredAt: string;
}

export interface EntitlementChangedV1 {
  userId: string;
  audience: 'EMPLOYER' | 'CANDIDATE';
  reason: 'ACTIVATED' | 'CONSUMED' | 'REFUNDED' | 'CREDITED';
  occurredAt: string;
}

/** core GET /api/internal/billing-context/:userId */
export interface BillingContext {
  userId: string;
  status: string;
  roles: string[];
  hasRecruiterProfile: boolean;
  hasCandidateProfile: boolean;
  activeJobCount: number;
  jobsCreatedThisMonth: number;
}
