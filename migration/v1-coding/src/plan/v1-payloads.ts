import { WATCHED_EVENTS } from '@heynixie/coding';
import { z } from 'zod';

const state = z.enum(['running', 'waiting', 'idle', 'ended', 'gone']);
const watched = z.array(z.enum(WATCHED_EVENTS));

const instant = z
  .string()
  .refine((text) => Number.isFinite(Date.parse(text)), 'not a time')
  .transform((text) => Date.parse(text));

const facts = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('state'), state, wakeOnEnd: z.boolean().exactOptional() }),
  z.object({ kind: z.literal('note'), label: z.enum(['progress', 'blocked', 'decision']) }),
  z.object({ kind: z.literal('answered'), messageRef: z.string() }),
  z.object({ kind: z.literal('unanswered'), messageRef: z.string() }),
]);

// The clear part of each v1 record that the plan reads.
export const V1_PAYLOADS = {
  created: z.object({ briefMessageID: z.string().exactOptional() }),
  message: z.object({ messageID: z.string(), from: z.string() }),
  queued: z.object({
    actionID: z.string(),
    tool: z.string(),
    callSequence: z.int().exactOptional(),
  }),
  bound: z.object({ actionID: z.string().nullable(), wake: watched, state }),
  wakeSet: z.object({ wake: watched }),
  delivered: z.object({ messageRef: z.string(), from: z.string().nullable() }),
  reportRequested: z.object({ outside: z.boolean().exactOptional() }),
  proposed: z.object({ callSequence: z.int() }),
  toolCall: z.object({ callID: z.string() }),
  input: z.object({
    source: z.string(),
    dedupeKey: z.string(),
    occurredAt: instant,
    wake: z.boolean(),
    facts,
  }),
} as const;
