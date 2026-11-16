import { z } from 'zod';

export const contractSignedEventSchema = z.object({
  eventId: z.string().min(1),
  contractId: z.string().min(1),
  applicationId: z.string().min(1),
  actorId: z.string().min(1),
});
