import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

export const actionAnsweredCodec = defineRecordCodec(
  'policy.action_answered',
  z.object({
    proposalID: z.string(),
    shortID: z.string(),
    answer: z.enum(['approved', 'declined']),
    identityID: z.string().exactOptional(),

    // which button answered; a record without it came before Always allow told itself apart
    choice: z.enum(['approve', 'always_allow', 'decline']).exactOptional(),

    // true when the approval marked the call's place known, beside its action
    markedKnown: z.literal(true).exactOptional(),

    // the level an older release's approval trusted the call's place at; a reader still decodes it
    trust: z.enum(['read', 'act']).exactOptional(),

    // the gap group of a no_rule Approve or Decline, never of Always allow
    groupHash: z.string().exactOptional(),

    // the action that an approval queued or released
    actionID: z.string().exactOptional(),

    // the hash of the call as the user edited it, which an approval with an edit queued
    editedActionHash: z.string().exactOptional(),
  }),
);
