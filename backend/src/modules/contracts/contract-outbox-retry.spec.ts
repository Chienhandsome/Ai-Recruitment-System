import { RABBITMQ_ROUTING_KEYS } from '../../infrastructure/rabbitmq/rabbitmq.constants';
import { OfferAcceptedOutboxService } from '../offers/offer-accepted-outbox.service';
import { ContractSignedOutboxService } from './contract-signed-outbox.service';

const acceptedAt = new Date('2026-11-16T10:00:00Z');

describe('Contract outbox recovery', () => {
  it.each([
    {
      Publisher: ContractSignedOutboxService,
      delegate: 'contractSignedOutbox',
      route: RABBITMQ_ROUTING_KEYS.CONTRACT_SIGNED,
      row: { id: 'signed-1', contractId: 'contract-1', applicationId: 'app-1', actorId: 'user-1' },
      event: { eventId: 'signed-1', contractId: 'contract-1', applicationId: 'app-1', actorId: 'user-1' },
    },
    {
      Publisher: OfferAcceptedOutboxService,
      delegate: 'offerAcceptedOutbox',
      route: RABBITMQ_ROUTING_KEYS.OFFER_ACCEPTED,
      row: { id: 'accepted-1', offerId: 'offer-1', applicationId: 'app-1', offerVersion: acceptedAt, createdAt: acceptedAt },
      event: { eventId: 'accepted-1', offerId: 'offer-1', applicationId: 'app-1', offerVersion: acceptedAt.toISOString(), acceptedAt: acceptedAt.toISOString() },
    },
  ])('retains $delegate events during broker failure and retries with the same event ID', async ({
    Publisher, delegate, route, row, event,
  }) => {
    const outbox = {
      findMany: jest.fn().mockResolvedValueOnce([row]).mockResolvedValueOnce([row]).mockResolvedValue([]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const broker = { publish: jest.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true) };
    const publisher = new Publisher({ [delegate]: outbox } as never, broker as never);

    await publisher.publishPending();
    expect(outbox.updateMany).not.toHaveBeenCalled();

    await publisher.publishPending();
    expect(broker.publish.mock.calls).toEqual([[route, event], [route, event]]);
    expect(outbox.updateMany).toHaveBeenCalledTimes(1);
    expect(outbox.updateMany).toHaveBeenCalledWith({
      where: { id: row.id, publishedAt: null }, data: { publishedAt: expect.any(Date) },
    });

    await publisher.publishPending();
    expect(broker.publish).toHaveBeenCalledTimes(2);
  });
});
