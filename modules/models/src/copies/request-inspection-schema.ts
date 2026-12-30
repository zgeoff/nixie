import { field } from '@heynixie/kernel';
import { z } from 'zod';

const REQUEST = z.strictObject({
  requestID: z.string(),
  turnID: z.string(),
  startedAtMs: field.time(),
  purpose: z.enum(['turn', 'compaction']),
  outcome: z.enum(['answered', 'failed', 'interrupted', 'unfinished']),
  provider: z.string(),
  model: z.string(),
  replyID: z.string().nullable(),
});

const laterPeerMessages = z.strictObject({
  threadID: z.string(),
  messageIDs: z.array(z.string()).readonly(),
});

export const REQUEST_INSPECTION_SCHEMA = z.strictObject({
  source: z.enum(['copy', 'reconstructed', 'unavailable']),
  turnID: z.string(),
  requestID: z.string(),
  agent: z.string(),
  requests: z.array(REQUEST).readonly(),
  body: field.outsideText().nullable(),
  gaps: z.array(z.string()).readonly(),
  laterPeerMessages: laterPeerMessages.exactOptional(),
});

export type RequestInspection = z.infer<typeof REQUEST_INSPECTION_SCHEMA>;
