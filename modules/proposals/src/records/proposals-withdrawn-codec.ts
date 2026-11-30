import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const proposalsWithdrawnCodec = defineRecordCodec(
  'proposals.withdrawn',
  z.object({ proposalID: z.string() }),
);
