import { z } from 'zod';

const threadID = z.string();
const turnID = z.string();

// What a turn needs before it can reach its model.
const modelWait = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('sandbox-host') }),

  // text says why no request can go out, in words for the user. provider is null while no model is
  // chosen.
  z.object({
    kind: z.literal('model'),
    provider: z.string().nullable(),
    text: z.string(),
    requiresNewTurn: z.literal(true).exactOptional(),
  }),
  z.object({ kind: z.literal('place'), origin: z.string(), text: z.string() }),
]);

// What is happening now, such as the model loop's live view of a turn. A stream gets these only when
// it asks, and a reconnect replays none of them: the durable record is the event log.
export const wirePreview = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('turn-started'), threadID, turnID }),
  z.object({
    kind: z.literal('text-delta'),
    threadID,
    turnID,
    messageID: z.string(),
    text: z.string(),
  }),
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
      'over-limit',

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

  // The turn waits to try its model again. A stream that opens during the wait gets this at once.
  z.object({
    kind: z.literal('retry-wait'),
    threadID,
    reason: z.enum([
      'overflow',
      'invalid_request',
      'auth',
      'billing',
      'quota',
      'account',
      'model_not_found',
      'rate_limit',
      'overloaded',
      'server_error',
      'sandbox',
      'out_of_memory',
      'not_allowed',
      'unknown',
    ]),
    nextAtMs: z.int(),
  }),

  // The turn waits for what its model needs, and goes on by itself. A stream that opens during the
  // wait gets this at once.
  z.object({
    kind: z.literal('model-wait'),
    threadID,
    waitsFor: modelWait,
  }),

  // Ends either wait.
  z.object({ kind: z.literal('retry-wait-ended'), threadID }),

  // A feature's own, under its name. Its value is JSON that only that feature's page reads.
  z.object({ kind: z.literal('feature'), name: z.string(), threadID, value: z.json() }),
]);
