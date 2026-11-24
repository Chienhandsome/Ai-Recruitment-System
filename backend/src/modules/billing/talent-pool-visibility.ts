import { CandidateProfileStatus, Prisma } from '@prisma/client';

/**
 * Shared by search, detail, unlock and the candidate's visibility indicator.
 *
 * Uses only core data. The package window is the snapshot taken when the
 * candidate enabled job seeking (jobSeekingUntil / jobSeekingEntitlementId);
 * CandidateEntitlementSyncConsumer keeps it in sync with billing-service via
 * billing.entitlement.changed.v1 (replaces the former join on package_entitlements).
 */
export function talentPoolVisibilityWhere(
  now = new Date(),
): Prisma.CandidateProfileWhereInput {
  return {
    isProfilePublic: true,
    jobSeekingEnabled: true,
    jobSeekingConfirmedAt: { not: null },
    jobSeekingUntil: { gt: now },
    desiredTitle: { not: '' },
    professionalSummary: { not: '' },
    isTalentPoolBanned: false,
    AND: [
      {
        OR: [{ suspendedUntil: null }, { suspendedUntil: { lte: now } }],
      },
    ],
    status: {
      in: [CandidateProfileStatus.READY, CandidateProfileStatus.NEEDS_REVIEW],
    },
    jobSeekingEntitlementId: { not: null },
  };
}
