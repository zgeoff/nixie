import { defineRecordCodec } from '@heynixie/log';
import { z } from 'zod';

export const proposalsSeenCodec = defineRecordCodec(
  'proposals.seen',
  z.object({ proposalID: z.string(), shortID: z.string(), seenAt: z.number() }),
);
