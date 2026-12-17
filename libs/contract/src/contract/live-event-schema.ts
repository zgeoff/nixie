import { z } from 'zod';
import { messageSchema } from './message-schema.ts';

const liveTopicSchema = z.enum(['approvals', 'activity']);

const callOutcomeSchema = z.enum([
  'done',
  'held',
  'denied',
  'invalid',
  'failed',
  'stopped',
  'unknown',
  'interrupted',
  'gated',
]);

const turnOutcomeSchema = z.enum(['finished', 'interrupted', 'failed', 'limit']);

// message and forgotten are durable: a resumed stream sends every later message, and forgotten for
// every forgotten message, again. turn, call and delta are a live preview of the model's work,
// which a reconnect never replays.
export const liveEventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('opened') }),
  z.object({ kind: z.literal('message'), message: messageSchema }),
  z.object({ kind: z.literal('forgotten'), messageID: z.string() }),
  z.object({ kind: z.literal('turn-started'), turnID: z.string() }),
  z.object({ kind: z.literal('turn-ended'), turnID: z.string(), outcome: turnOutcomeSchema }),
  z.object({ kind: z.literal('delta'), turnID: z.string(), text: z.string() }),
  z.object({ kind: z.literal('call'), turnID: z.string(), name: z.string() }),
  z.object({
    kind: z.literal('call-ended'),
    turnID: z.string(),
    name: z.string(),
    outcome: callOutcomeSchema,
  }),
  z.object({ kind: z.literal('changed'), topics: z.array(liveTopicSchema).min(1) }),
]);
