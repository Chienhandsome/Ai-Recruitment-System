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
