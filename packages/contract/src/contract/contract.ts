import { eventIterator } from '@orpc/contract';
import { z } from 'zod';
import { liveEventSchema } from './live-event-schema.ts';
import { messageSchema } from './message-schema.ts';
import { called, signedIn } from './signed-in.ts';

const messageIDSchema = z.string().min(1).max(200);
const roleSchema = z.enum(['owner', 'assistant', 'system', 'unknown']);

// No cursor reads the newest page; before reads the page just older, after the page just newer. A
// cursor no message has answers NOT_FOUND. hasEarlier says whether older messages exist on a newest
// or before page; on an after page it is always true, since the cursor's own message is older.
const readInputSchema = z
  .object({
    before: messageIDSchema.optional(),
    after: messageIDSchema.optional(),
    limit: z.int().min(1).max(200).optional(),
  })
  .refine((input) => input.before === undefined || input.after === undefined, {
    message: 'Send before or after, not both.',
  });

const activityEntrySchema = z.object({
  seq: z.int().nonnegative(),
  atMs: z.int(),
  kind: z.string(),
  actor: roleSchema,
  subject: z.object({ type: z.string(), id: z.string() }),
  origin: z.enum(['native', 'imported']),
  erased: z.boolean(),

  // set only on core's own events: the operation a call named, and how a settled hold ended
  operation: z.string().nullable(),
  outcome: z.string().nullable(),
});

// A held call shows what it would do and why it waits, and never its input, which can quote private words.
const holdSchema = z.object({
  holdID: z.string(),
  operation: z.string(),
  reason: z.string(),
  atMs: z.int(),
  actor: roleSchema,
});

export const contract = {
  conversation: {
    read: called
      .errors({ NOT_FOUND: { message: 'No message has this cursor ID' } })
      .input(readInputSchema)
      .output(z.object({ messages: z.array(messageSchema), hasEarlier: z.boolean() })),

    send: called
      .errors({
        CLIENT_ACTION_ID_REUSED: {
          message: 'The client message ID belongs to a message with other words',
        },
      })
      .input(
        z.object({
          clientMessageID: z.uuid(),
          text: z
            .string()
            .max(100_000)
            .refine((text) => text.trim() !== '', { message: 'Send some words.' }),
        }),
      )
      .output(z.object({ messageID: z.string(), duplicate: z.boolean() })),

    forget: called
      .errors({ NOT_FOUND: { message: 'No message has this ID' } })
      .input(z.object({ messageID: messageIDSchema }))
      .output(z.object({ state: z.enum(['forgotten', 'already-forgotten']) })),

    interrupt: called
      .input(z.object({}))
      .output(z.object({ state: z.enum(['interrupted', 'idle']) })),
  },
  live: {
    // A resume, by last event ID or after, sends forgotten for every forgotten message first, so a
    // client that was away drops the words of a message forgotten while it was gone.
    follow: signedIn
      .errors({ NOT_FOUND: { message: 'No message has this cursor ID' } })
      .input(
        z.strictObject({ after: messageIDSchema.optional(), deltas: z.literal(true).optional() }),
      )
      .output(eventIterator(liveEventSchema)),
  },
  activity: {
    list: signedIn
      .input(
        z.object({
          afterSeq: z.int().nonnegative().optional(),
          limit: z.int().min(1).max(200).optional(),
        }),
      )
      .output(
        z.object({ entries: z.array(activityEntrySchema), nextAfterSeq: z.int().nonnegative() }),
      ),
  },
  approvals: {
    list: signedIn.input(z.object({})).output(z.object({ holds: z.array(holdSchema) })),

    answer: signedIn
      .errors({
        NOT_FOUND: { message: 'No held call has this ID' },
        CLOSED: {
          message: 'The held call was already answered the other way',
          data: z.object({ verdict: z.enum(['approve', 'reject']) }),
        },
        STOPPED: { message: 'nixie is stopping or not started' },
      })
      .input(
        z.object({ holdID: z.string().min(1).max(200), verdict: z.enum(['approve', 'reject']) }),
      )
      .output(
        z.object({
          state: z.enum(['done', 'rejected', 'failed', 'invalid']),
          reason: z.string().optional(),
        }),
      ),
  },
};
