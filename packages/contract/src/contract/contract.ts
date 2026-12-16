import { eventIterator } from '@orpc/contract';
import { z } from 'zod';
import { cardLimits } from './card-limits.ts';
import { filesContract } from './features/files-contract.ts';
import { memoryContract } from './features/memory-contract.ts';
import { notebookContract } from './features/notebook-contract.ts';
import { remindersContract } from './features/reminders-contract.ts';
import { sessionsContract } from './features/sessions-contract.ts';
import { tasksContract } from './features/tasks-contract.ts';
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

  // from the event's clear fields: the operation a call named, and how the call or a settled hold ended
  operation: z.string().nullable(),
  outcome: z.string().nullable(),
});

const cardFieldSchema = z.object({
  label: z.string().max(cardLimits.label),
  value: z.string().max(cardLimits.value),
});

// What the held call would do, from its feature's own card. A private note's words never appear on one.
const cardSchema = z.object({
  sentence: z.string().max(cardLimits.sentence),
  fields: z.array(cardFieldSchema).max(cardLimits.fields),
  approveLabel: z.string().max(cardLimits.approveLabel),

  // false when approving would change nothing; show approve disabled. Left out, approve as usual.
  canApprove: z.literal(false).optional(),
});

// A held call shows what it would do and why it waits, and never its raw input, which can quote
// private words. card is null for a call no feature describes: show the operation and the reason.
const holdSchema = z.object({
  holdID: z.string(),
  operation: z.string(),
  reason: z.string(),
  atMs: z.int(),
  actor: roleSchema,
  card: cardSchema.nullable(),

  // Send it back with an approval. nixie refuses the approval as CARD_STALE when the card it would
  // draw now differs, so the owner approves only what the card showed.
  cardHash: z.string(),

  // The task and job that made the call, from nixie's record of the call and never from its input.
  // All are null for a call made outside a task. taskName is the task's name, null once forgotten.
  context: z.object({
    taskID: z.string().nullable(),
    taskName: z.string().nullable(),
    jobID: z.string().nullable(),
  }),
});

// A feature record a message came from, such as a code run that sent a file.
const messageSourceSchema = z.object({ sender: z.string(), type: z.string(), id: z.string() });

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

    // sources names the feature records a message came from, such as a code run's send, so a
    // client can offer to forget them too; it is empty for an already-forgotten message.
    forget: called
      .errors({ NOT_FOUND: { message: 'No message has this ID' } })
      .input(z.object({ messageID: messageIDSchema }))
      .output(
        z.object({
          state: z.enum(['forgotten', 'already-forgotten']),
          sources: z.array(messageSourceSchema),
        }),
      ),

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
  notebook: notebookContract,
  reminders: remindersContract,
  tasks: tasksContract,
  memory: memoryContract,
  files: filesContract,
  sessions: sessionsContract,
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
        CARD_STALE: { message: 'The held call changed since its card was shown; read it again' },
      })
      .input(
        z.object({
          holdID: z.string().min(1).max(200),
          verdict: z.enum(['approve', 'reject']),
          cardHash: z.string().min(1).max(200),
        }),
      )
      .output(
        z.object({
          state: z.enum(['done', 'rejected', 'failed', 'invalid']),
          reason: z.string().optional(),
        }),
      ),
  },
};
