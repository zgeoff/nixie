import { z } from 'zod';

const threadID = z.string();
const turnID = z.string();

// The model loop's live view of a turn. A stream gets these only when it asks, and a reconnect
// never replays one: the durable record is the event log.
export const wirePreview = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('turn-started'), threadID, turnID }),
  z.object({ kind: z.literal('text-delta'), threadID, turnID, text: z.string() }),
  z.object({ kind: z.literal('tool-use'), threadID, turnID, name: z.string() }),
  z.object({
    kind: z.literal('tool-use-ended'),
    threadID,
    turnID,
    name: z.string(),
    outcome: z.enum([
      'done',
      'refused',
      'denied',
      'rejected',
      'asked',
      'withdrawn',
      'expired',
      'sending',
      'sent',
      'invalid',
      'unreachable',
      'revoked',
      'failed',
      'stopped',
      'diverged',
      'gated',
      'interrupted',

      // A use that a restart cut before its result was recorded, so it may or may not have run.
      'unknown',
    ]),
  }),
  z.object({
    kind: z.literal('turn-ended'),
    threadID,
    turnID,
    outcome: z.enum(['finished', 'interrupted', 'failed', 'limit']),
  }),
]);
