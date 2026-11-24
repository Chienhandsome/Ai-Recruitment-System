import { NotFoundException } from '@nestjs/common';
import { InternalBillingContextController } from './internal-billing-context.controller';

describe('InternalBillingContextController (core -> billing-service)', () => {
  function setup(user: Record<string, unknown> | null) {
    const prisma = { user: { findUnique: jest.fn().mockResolvedValue(user) } };
    const entitlements = {
      countActiveJobs: jest.fn().mockResolvedValue(2),
      countJobsCreatedThisMonth: jest.fn().mockResolvedValue(5),
    };
    const controller = new InternalBillingContextController(
      prisma as never,
      entitlements as never,
    );
    return { controller, entitlements };
  }

  it('returns status, roles, profiles and job counts for a recruiter', async () => {
    const { controller } = setup({
      status: 'ACTIVE',
      userRoles: [{ role: { code: 'RECRUITER' } }],
      recruiterProfile: { id: 'rec-1' },
      candidateProfile: null,
    });

    await expect(
      controller.getBillingContext('9a1a4e49-58f1-4f4c-9d2f-6f8a3c1b2d10'),
    ).resolves.toEqual({
      userId: '9a1a4e49-58f1-4f4c-9d2f-6f8a3c1b2d10',
      status: 'ACTIVE',
      roles: ['RECRUITER'],
      hasRecruiterProfile: true,
      hasCandidateProfile: false,
      activeJobCount: 2,
      jobsCreatedThisMonth: 5,
    });
  });

  it('skips job counting for candidates', async () => {
    const { controller, entitlements } = setup({
      status: 'LOCKED',
      userRoles: [{ role: { code: 'CANDIDATE' } }],
      recruiterProfile: null,
      candidateProfile: { id: 'cp-1' },
    });

    const context = await controller.getBillingContext('u');

    expect(context).toMatchObject({
      status: 'LOCKED',
      activeJobCount: 0,
      jobsCreatedThisMonth: 0,
    });
    expect(entitlements.countActiveJobs).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown user so billing can refuse the request', async () => {
    const { controller } = setup(null);
    await expect(controller.getBillingContext('u')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
