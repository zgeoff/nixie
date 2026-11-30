import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const rulesChangeApprovedCodec = defineRecordCodec(
  'rules.change_approved',
  z.object({ proposalID: z.string(), identityID: z.string().exactOptional() }),
);
