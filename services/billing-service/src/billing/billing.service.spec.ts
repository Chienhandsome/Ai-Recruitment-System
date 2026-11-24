import {
  EntitlementStatus,
  PackageAudience,
  PackageOrderStatus,
  PaymentProvider,
  PaymentTransactionStatus,
} from '@prisma/client';
import { BillingService } from './billing.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { PACKAGE_CODES } from './billing.types';

describe('BillingService & EntitlementsService payment-activation atomicity', () => {
  const proPackage = {
    id: 'pkg-hr-pro',
    code: PACKAGE_CODES.HR_PRO,
    name: 'HR Pro',
    audience: PackageAudience.EMPLOYER,
    priceVnd: 499000,
    durationDays: 30,
    maxActiveJobs: 20,
    monthlyJobCreateLimit: null,
    maxApplicantsPerJob: null,
    cvUnlockQuota: 50,
    aiRanking: true,
    advancedFilters: true,
    recruitmentStats: true,
    talentPoolAccess: true,
    jobSeekingAccess: false,
    jdFitAnalysis: false,
    cvImproveSuggestions: false,
    jdFitQuota: 0,
    aiMockInterview: false,
    mockInterviewQuota: 0,
    isActive: true,
  };

  const freePackage = {
    ...proPackage,
    id: 'pkg-hr-free',
    code: PACKAGE_CODES.HR_FREE,
    name: 'HR Free',
    priceVnd: 0,
    durationDays: null,
    cvUnlockQuota: 0,
    advancedFilters: false,
    recruitmentStats: false,
    talentPoolAccess: false,
  };

  function buildInMemoryHarness() {
    const state = {
      packages: [freePackage, { ...proPackage }],
      orders: [
        {
          id: 'order-1',
          orderCode: 'ORDER-1001',
          userId: 'user-1',
          packageId: proPackage.id,
          amountVnd: 499000,
          currency: 'VND',
          status: PackageOrderStatus.PENDING as PackageOrderStatus,
          paymentProvider: PaymentProvider.MOCK,
          packageCodeSnapshot: proPackage.code,
          durationDaysSnapshot: 30,
          featuresSnapshot: {
            maxActiveJobs: 20,
            monthlyJobCreateLimit: null,
            maxApplicantsPerJob: null,
            cvUnlockQuota: 50,
            aiRanking: true,
            advancedFilters: true,
            recruitmentStats: true,
            talentPoolAccess: true,
            jobSeekingAccess: false,
            jdFitAnalysis: false,
            cvImproveSuggestions: false,
            jdFitQuota: 0,
            aiMockInterview: false,
            mockInterviewQuota: 0,
          },
          expiresAt: new Date(Date.now() + 3600_000),
          paidAt: null as Date | null,
          createdAt: new Date(),
        },
      ],
      transactions: [] as any[],
      entitlements: [
        {
          id: 'ent-old',
          userId: 'user-1',
          packageId: 'pkg-hr-prev',
          orderId: 'order-old',
          status: EntitlementStatus.ACTIVE,
          startsAt: new Date(Date.now() - 86400_000),
          endsAt: new Date(Date.now() + 86400_000 * 10),
          maxActiveJobs: 10,
          monthlyJobCreateLimit: null,
          maxApplicantsPerJob: null,
          cvUnlockRemaining: 5,
          aiRanking: true,
          advancedFilters: false,
          recruitmentStats: false,
          talentPoolAccess: false,
          jobSeekingAccess: false,
          jdFitAnalysis: false,
          cvImproveSuggestions: false,
          jdFitRemaining: 0,
          aiMockInterview: false,
          mockInterviewRemaining: 0,
          package: { ...proPackage, id: 'pkg-hr-prev', code: 'HR_BASIC' },
        },
      ] as any[],
    };

    const cloneState = () => ({
      orders: state.orders.map((o) => ({ ...o })),
      transactions: state.transactions.map((t) => ({ ...t })),
      entitlements: state.entitlements.map((e) => ({ ...e })),
    });

    const restoreState = (snap: ReturnType<typeof cloneState>) => {
      state.orders = snap.orders;
      state.transactions = snap.transactions;
      state.entitlements = snap.entitlements;
    };

    const makeClient = (): any => ({
      $queryRaw: jest.fn().mockResolvedValue([]),
      recruiterProfile: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      jobPosting: {
        count: jest.fn().mockResolvedValue(0),
      },
      servicePackage: {
        findUnique: jest.fn(async ({ where }: any) => {
          return (
            state.packages.find(
              (p) =>
                (where.id && p.id === where.id) ||
                (where.code && p.code === where.code),
            ) ?? null
          );
        }),
        findFirst: jest.fn(async ({ where }: any) => {
          return (
            state.packages.find((p) => {
              if (where.id && p.id !== where.id) return false;
              if (where.audience && p.audience !== where.audience) return false;
              if (where.isActive !== undefined && p.isActive !== where.isActive)
                return false;
              return true;
            }) ?? null
          );
        }),
      },
      packageOrder: {
        findUnique: jest.fn(async ({ where, include }: any) => {
          const found = state.orders.find((o) => o.id === where.id) ?? null;
          if (!found) return null;
          return {
            ...found,
            ...(include?.package
              ? { package: state.packages.find((p) => p.id === found.packageId) }
              : {}),
          };
        }),
        findFirst: jest.fn(async ({ where, include }: any) => {
          const found =
            state.orders.find((o) => {
              if (where.userId && o.userId !== where.userId) return false;
              if (where.id && o.id !== where.id) return false;
              if (where.OR) {
                const matched = where.OR.some(
                  (c: any) =>
                    (c.id && o.id === c.id) ||
                    (c.orderCode && o.orderCode === c.orderCode),
                );
                if (!matched) return false;
              }
              return true;
            }) ?? null;
          if (!found) return null;
          return {
            ...found,
            ...(include?.package
              ? { package: state.packages.find((p) => p.id === found.packageId) }
              : {}),
          };
        }),
        findMany: jest.fn(async ({ where, include }: any) => {
          return state.orders
            .filter((o) => {
              if (where.userId && o.userId !== where.userId) return false;
              if (where.status && o.status !== where.status) return false;
              if (where.entitlement?.is === null) {
                const hasEnt = state.entitlements.some(
                  (e) => e.orderId === o.id,
                );
                if (hasEnt) return false;
              }
              return true;
            })
            .map((o) => ({
              ...o,
              ...(include?.package
                ? { package: state.packages.find((p) => p.id === o.packageId) }
                : {}),
            }));
        }),
        update: jest.fn(async ({ where, data, include }: any) => {
          const idx = state.orders.findIndex((o) => o.id === where.id);
          state.orders[idx] = { ...state.orders[idx], ...data };
          const updated = state.orders[idx];
          return {
            ...updated,
            ...(include?.package
              ? { package: state.packages.find((p) => p.id === updated.packageId) }
              : {}),
          };
        }),
      },
      paymentTransaction: {
        findFirst: jest.fn(async ({ where }: any) => {
          return (
            state.transactions.find(
              (t) => t.orderId === where.orderId && t.status === where.status,
            ) ?? null
          );
        }),
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `txn-${state.transactions.length + 1}`, ...data };
          state.transactions.push(row);
          return row;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const idx = state.transactions.findIndex((t) => t.id === where.id);
          state.transactions[idx] = { ...state.transactions[idx], ...data };
          return state.transactions[idx];
        }),
      },
      packageEntitlement: {
        findUnique: jest.fn(async ({ where, include }: any) => {
          const found =
            state.entitlements.find((e) => e.orderId === where.orderId) ?? null;
          if (!found) return null;
          return {
            ...found,
            ...(include?.package
              ? { package: state.packages.find((p) => p.id === found.packageId) }
              : {}),
          };
        }),
        findMany: jest.fn(async ({ where }: any) => {
          return state.entitlements.filter((e) => {
            if (where.userId && e.userId !== where.userId) return false;
            if (where.status && e.status !== where.status) return false;
            if (
              where.package?.audience &&
              e.package?.audience !== where.package.audience
            )
              return false;
            return true;
          });
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          let count = 0;
          state.entitlements = state.entitlements.map((e) => {
            if (where.userId && e.userId !== where.userId) return e;
            if (where.status && e.status !== where.status) return e;
            if (
              where.package?.audience &&
              e.package?.audience !== where.package.audience
            )
              return e;
            if (
              where.endsAt?.lte &&
              !(e.endsAt && new Date(e.endsAt) <= new Date(where.endsAt.lte))
            )
              return e;
            count += 1;
            return { ...e, ...data };
          });
          return { count };
        }),
        create: jest.fn(async ({ data, include }: any) => {
          const row = {
            id: `ent-${state.entitlements.length + 1}`,
            ...data,
            package: state.packages.find((p) => p.id === data.packageId),
          };
          state.entitlements.push(row);
          return {
            ...row,
            ...(include?.package ? { package: row.package } : {}),
          };
        }),
      },
    });

    const prisma = makeClient();
    prisma.$transaction = jest.fn(async (cb: (tx: any) => any) => {
      const snap = cloneState();
      try {
        return await cb(prisma);
      } catch (err) {
        restoreState(snap);
        throw err;
      }
    });

    const coreClient = { getBillingContext: jest.fn().mockResolvedValue({ userId: 'u', status: 'ACTIVE', roles: [], hasRecruiterProfile: true, hasCandidateProfile: true, activeJobCount: 0, jobsCreatedThisMonth: 0 }) } as any;
    const entitlements = new EntitlementsService(prisma, coreClient);
    const paymentProvider: any = {
      confirmMockPayment: jest.fn().mockResolvedValue({
        provider: PaymentProvider.MOCK,
        providerTxnId: 'mock-txn-1',
        rawPayload: { ok: true },
      }),
    };
    const payosProvider: any = {
      isConfigured: jest.fn().mockReturnValue(true),
      getPaymentInformation: jest
        .fn()
        .mockResolvedValue({ status: 'PAID', id: 'payos-1' }),
    };

    const billing = new BillingService(
      prisma,
      entitlements,
      paymentProvider,
      payosProvider,
      coreClient,
    );

    return { state, prisma, entitlements, billing };
  }

  it('keeps order/transaction and entitlement atomic when entitlement creation fails during completePaidOrder', async () => {
    const { state, prisma, billing } = buildInMemoryHarness();
    prisma.packageEntitlement.create.mockRejectedValueOnce(
      new Error('transient DB outage'),
    );

    await expect(
      billing.completePaidOrder(
        state.orders[0],
        PaymentProvider.MOCK,
        'txn-fail-1',
        {},
      ),
    ).rejects.toThrow('transient DB outage');

    // Transaction rollback must prevent PAID order without entitlement AND preserve existing entitlement.
    expect(state.orders[0].status).toBe(PackageOrderStatus.PENDING);
    expect(state.entitlements[0].status).toBe(EntitlementStatus.ACTIVE);
    expect(state.entitlements).toHaveLength(1);
  });

  it('recovers missing entitlement for an already-PAID order across webhook, checkStatus, confirmMockPayment, and getMyStatus', async () => {
    const scenarios: Array<
      (h: ReturnType<typeof buildInMemoryHarness>) => Promise<void>
    > = [
      async ({ billing, state }) => {
        await billing.handlePayosWebhook({
          code: '00',
          data: {
            orderCode: state.orders[0].orderCode,
            amount: state.orders[0].amountVnd,
            code: '00',
            paymentLinkId: 'pl-1',
          },
        });
      },
      async ({ billing, state }) => {
        await billing.checkPayosOrderStatus('user-1', state.orders[0].orderCode);
      },
      async ({ billing, state }) => {
        await billing.confirmMockPayment('user-1', state.orders[0].id);
      },
      async ({ billing }) => {
        await billing.getMyStatus('user-1', PackageAudience.EMPLOYER);
      },
    ];

    for (const runRecovery of scenarios) {
      const h = buildInMemoryHarness();
      h.state.orders[0].status = PackageOrderStatus.PAID;
      h.state.orders[0].paidAt = new Date();
      // Remove any pro entitlement for order-1 to simulate orphaned PAID order
      expect(
        h.state.entitlements.some((e) => e.orderId === h.state.orders[0].id),
      ).toBe(false);

      await runRecovery(h);

      const activated = h.state.entitlements.find(
        (e) => e.orderId === h.state.orders[0].id,
      );
      expect(activated).toBeDefined();
      expect(activated.status).toBe(EntitlementStatus.ACTIVE);
    }
  });
});