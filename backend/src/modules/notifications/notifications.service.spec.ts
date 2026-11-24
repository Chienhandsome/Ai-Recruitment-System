import { NotificationType } from '@prisma/client';
import { NOTIFICATION_ROUTING_KEYS } from '../../infrastructure/outbox/notification-events';
import { NotificationsService } from './notifications.service';

describe('NotificationsService (core facade -> notification-service)', () => {
  const input = {
    recipientUserId: 'user-1',
    applicationId: 'app-1',
    title: 'Cập nhật trạng thái',
    message: 'Hồ sơ đã được duyệt',
    payload: { stage: 'SHORTLISTED' },
  };

  function setup(config: Record<string, string | undefined> = {}) {
    const outbox = { enqueue: jest.fn().mockResolvedValue(undefined) };
    const service = new NotificationsService(
      outbox as never,
      { get: (key: string) => config[key] } as never,
    );
    return { outbox, service };
  }

  afterEach(() => jest.restoreAllMocks());

  it('enqueues the create command inside the caller transaction with its eventKey', async () => {
    const { outbox, service } = setup();
    const tx = { outboxEvent: { create: jest.fn() } };

    await service.createNotificationOnce(tx as never, 'evt-1', input);

    expect(outbox.enqueue).toHaveBeenCalledWith(
      NOTIFICATION_ROUTING_KEYS.CREATE_REQUESTED,
      expect.objectContaining({
        eventKey: 'evt-1',
        recipientUserId: 'user-1',
        applicationId: 'app-1',
        type: NotificationType.APPLICATION_STATUS_CHANGED,
      }),
      tx,
    );
  });

  it('propagates outbox failures so the business transaction rolls back', async () => {
    const { outbox, service } = setup();
    outbox.enqueue.mockRejectedValue(new Error('db down'));

    await expect(
      service.createNotificationOnce({} as never, 'evt-1', input),
    ).rejects.toThrow('db down');
  });

  it('best-effort create never throws and generates a unique eventKey', async () => {
    const { outbox, service } = setup();

    const first = await service.createNotification(input);
    const second = await service.createNotification(input);
    expect(first?.eventKey).toMatch(/^adhoc:/);
    expect(first?.eventKey).not.toBe(second?.eventKey);

    outbox.enqueue.mockRejectedValue(new Error('db down'));
    await expect(service.createNotification(input)).resolves.toBeNull();
  });

  it('skips the purge command for an empty list', async () => {
    const { outbox, service } = setup();

    await service.purgeByApplicationIds({} as never, []);
    expect(outbox.enqueue).not.toHaveBeenCalled();

    await service.purgeByApplicationIds({} as never, ['a']);
    expect(outbox.enqueue).toHaveBeenCalledWith(
      NOTIFICATION_ROUTING_KEYS.PURGE_BY_APPLICATION_REQUESTED,
      expect.objectContaining({ applicationIds: ['a'] }),
      {},
    );
  });

  it('reads the unread summary over the internal API', async () => {
    const { service } = setup({
      NOTIFICATION_SERVICE_URL: 'http://notification-service:3010',
      INTERNAL_SERVICE_TOKEN: 'secret',
    });
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ unreadCount: 2, applicationIdsWithUnread: ['app-1'] }),
        {
          status: 200,
        },
      ),
    );

    const summary = await service.getUnreadSummary('user-1');

    expect(summary.unreadCount).toBe(2);
    expect(summary.applicationIdsWithUnread.has('app-1')).toBe(true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url instanceof URL ? url.href : url).toBe(
      'http://notification-service:3010/api/internal/notifications/unread-summary?userId=user-1',
    );
    expect(init?.headers).toEqual({ 'x-internal-token': 'secret' });
  });

  it('degrades to an empty summary when notification-service is down or not configured', async () => {
    const notConfigured = setup();
    await expect(
      notConfigured.service.getUnreadSummary('u'),
    ).resolves.toMatchObject({
      unreadCount: 0,
    });

    const { service } = setup({
      NOTIFICATION_SERVICE_URL: 'http://notification-service:3010',
      INTERNAL_SERVICE_TOKEN: 'secret',
    });
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));
    const summary = await service.getUnreadSummary('u');
    expect(summary.unreadCount).toBe(0);
    expect(summary.applicationIdsWithUnread.size).toBe(0);
  });
});
