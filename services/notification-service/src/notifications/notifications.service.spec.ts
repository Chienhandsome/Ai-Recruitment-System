import { NotFoundException } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { NotificationStreamService } from './notification-stream.service';
import { NotificationsService } from './notifications.service';

function createPrismaMock() {
  return {
    notification: {
      createMany: jest.fn(),
      deleteMany: jest.fn(),
      count: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  };
}

describe('NotificationsService', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let stream: NotificationStreamService;
  let emit: jest.SpyInstance;
  let service: NotificationsService;

  const baseEvent = {
    eventKey: 'application:1:status:SHORTLISTED',
    recipientUserId: '9a1a4e49-58f1-4f4c-9d2f-6f8a3c1b2d10',
    applicationId: 'app-1',
    title: 'Hồ sơ đã được chọn',
    message: 'Chúc mừng',
    occurredAt: new Date().toISOString(),
  };

  beforeEach(() => {
    prisma = createPrismaMock();
    stream = new NotificationStreamService();
    emit = jest.spyOn(stream, 'emit');
    service = new NotificationsService(prisma as never, stream);
  });

  it('creates the notification with skipDuplicates and pushes a realtime signal', async () => {
    prisma.notification.createMany.mockResolvedValue({ count: 1 });

    await service.handleCreateRequested({ ...baseEvent, type: 'INTERVIEW_SCHEDULED' });

    expect(prisma.notification.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        skipDuplicates: true,
        data: expect.objectContaining({
          eventKey: baseEvent.eventKey,
          type: NotificationType.INTERVIEW_SCHEDULED,
        }),
      }),
    );
    expect(emit).toHaveBeenCalledWith({ userId: baseEvent.recipientUserId, kind: 'created' });
  });

  it('ignores a redelivered event without a second realtime signal', async () => {
    prisma.notification.createMany.mockResolvedValue({ count: 0 });

    await service.handleCreateRequested(baseEvent);

    expect(emit).not.toHaveBeenCalled();
  });

  it('falls back to APPLICATION_STATUS_CHANGED for an unknown type', async () => {
    prisma.notification.createMany.mockResolvedValue({ count: 1 });

    await service.handleCreateRequested({ ...baseEvent, type: 'NOPE' as never });

    expect(prisma.notification.createMany.mock.calls[0][0].data.type).toBe(
      NotificationType.APPLICATION_STATUS_CHANGED,
    );
  });

  it('rejects an invalid payload so the consumer can dead-letter it', async () => {
    await expect(
      service.handleCreateRequested({ ...baseEvent, recipientUserId: '' }),
    ).rejects.toThrow('Invalid');
    expect(prisma.notification.createMany).not.toHaveBeenCalled();
  });

  it('purges notifications by application ids and skips empty lists', async () => {
    prisma.notification.deleteMany.mockResolvedValue({ count: 3 });

    await service.handlePurgeByApplicationRequested({ applicationIds: [], occurredAt: '' });
    expect(prisma.notification.deleteMany).not.toHaveBeenCalled();

    await service.handlePurgeByApplicationRequested({
      applicationIds: ['a', 'b'],
      occurredAt: '',
    });
    expect(prisma.notification.deleteMany).toHaveBeenCalledWith({
      where: { applicationId: { in: ['a', 'b'] } },
    });
  });

  it('summarises unread count and the applications that have unread updates', async () => {
    prisma.notification.count.mockResolvedValue(4);
    (prisma.notification as Record<string, jest.Mock>).groupBy = jest
      .fn()
      .mockResolvedValue([{ applicationId: 'app-1' }, { applicationId: 'app-2' }]);

    await expect(service.getUnreadSummary('user-1')).resolves.toEqual({
      unreadCount: 4,
      applicationIdsWithUnread: ['app-1', 'app-2'],
    });
  });

  it('only marks a notification owned by the caller', async () => {
    prisma.notification.findFirst.mockResolvedValue(null);

    await expect(service.markAsRead('user-1', 'n-1')).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.notification.update).not.toHaveBeenCalled();
  });
});
