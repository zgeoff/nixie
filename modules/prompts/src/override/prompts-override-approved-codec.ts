import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const promptsOverrideApprovedCodec = defineRecordCodec(
  'prompts.override_approved',
  z.object({
    proposalID: z.string(),
    approvalID: z.string(),
    proposalHash: z.string(),
    isEdited: z.boolean(),

    // an override that the rules allowed has no approver of its own
    approver: z.enum(['owner', 'rule']),
    channel: z.enum(['host', 'browser']),
    identityID: z.string().exactOptional(),
  }),
);
