import { AdminService } from './admin.service';

describe('AdminService job moderation', () => {
  function harness(status = 'PENDING_REVIEW') {
    const update = jest.fn().mockImplementation(async ({ data }) => data);
    const assertCanPublishJob = jest.fn().mockResolvedValue({});
    const prisma = {
      jobPosting: {
        findUnique: jest.fn().mockResolvedValue({
          status,
          recruiter: { userId: 'owner' },
          targetHires: 2,
          updatedAt: new Date(),
        }),
        update,
      },
      application: { count: jest.fn().mockResolvedValue(0) },
    };
    const service = new AdminService(
      prisma as never,
      {} as never,
      { assertCanPublishJob } as never,
    );
    return { service, update, assertCanPublishJob };
  }

  it('approves a submitted job after checking the owner plan', async () => {
    const { service, assertCanPublishJob } = harness();
    await expect(
      service.updateJobStatus('job', 'PUBLISHED'),
    ).resolves.toMatchObject({
      status: 'PUBLISHED',
      moderationApprovedAt: expect.any(Date),
    });
    expect(assertCanPublishJob).toHaveBeenCalledWith('owner', 'job');
  });

  it('keeps drafts out of the approval workflow until submitted', async () => {
    const { service, update } = harness('DRAFT');
    await expect(service.updateJobStatus('job', 'PUBLISHED')).rejects.toThrow(
      'Chỉ duyệt',
    );
    expect(update).not.toHaveBeenCalled();
  });

  it('requires a reason for revisions and saves it for the recruiter', async () => {
    const { service } = harness();
    await expect(
      service.updateJobStatus('job', 'CHANGES_REQUESTED'),
    ).rejects.toThrow('lý do');
    await expect(
      service.updateJobStatus('job', 'CHANGES_REQUESTED', 'Sửa mức lương'),
    ).resolves.toMatchObject({
      status: 'CHANGES_REQUESTED',
      moderationReason: 'Sửa mức lương',
    });
  });
});

describe('AdminService.deleteJob contract retention', () => {
  function setup() {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'app-1', currentStage: 'OFFERED' }]),
      jobPosting: {
        findUnique: jest.fn().mockResolvedValue({ id: 'job-1', title: 'Engineer' }),
        update: jest.fn().mockResolvedValue({ id: 'job-1' }),
      },
      dispute: { findMany: jest.fn().mockResolvedValue([]) },
      application: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      auditLog: { create: jest.fn() },
    };
    const prisma = { $transaction: (cb: (client: typeof tx) => unknown) => cb(tx) };
    const retention = { confirmApplicationDeletion: jest.fn().mockResolvedValue(undefined) };
    const notifications = {
      purgeByApplicationIds: jest.fn().mockResolvedValue(undefined),
    };
    const service = new AdminService(
      prisma as never,
      {} as never,
      {} as never,
      undefined,
      undefined,
      retention as never,
      notifications as never,
    );
    return { service, tx, retention, notifications };
  }

  it('does not delete a job or notifications if Contracts cannot confirm', async () => {
    const { service, tx, retention, notifications } = setup();
    retention.confirmApplicationDeletion.mockRejectedValue(new Error('Contract check unavailable'));
    await expect(service.deleteJob('job-1', 'admin')).rejects.toThrow('Contract check unavailable');
    expect(tx.jobPosting.update).not.toHaveBeenCalled();
    expect(notifications.purgeByApplicationIds).not.toHaveBeenCalled();
  });

  it('confirms with Contracts before deleting and auditing the job', async () => {
    const { service, tx, retention } = setup();
    await expect(service.deleteJob('job-1', 'admin')).resolves.toEqual({ id: 'job-1' });
    expect(retention.confirmApplicationDeletion).toHaveBeenCalledWith(tx, ['app-1']);
    expect(tx.jobPosting.update).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });
});
