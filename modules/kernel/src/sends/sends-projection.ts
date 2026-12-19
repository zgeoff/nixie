import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { JsonObject, ProjectedEvent, Projection } from '../core-tier/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import type { SendClears, SendEventKind, SendRow } from './types.ts';

const timeMs = z.int();
const subject = z.object({ type: z.string(), id: z.string() });

export const sendClearSchemas = {
  'kernel.send-queued': z.object({
    actionID: z.string(),
    operation: z.string(),
    askedAtMs: timeMs.nullable(),
    approvedAtMs: timeMs.nullable(),
    uses: z.array(subject).exactOptional(),
  }),
  'kernel.send-restored': z.object({ takenAtMs: timeMs }),
  'kernel.send-held': z.object({
    attempt: z.int(),
    isRefusal: z.boolean(),
    isLastRefusal: z.literal(true).exactOptional(),
  }),
  'kernel.send-answered': z.object({
    choice: z.enum(['approve', 'retry']),
    hasGiven: z.boolean(),
  }),
  'kernel.send-attempt-started': z.object({ attempt: z.int(), key: z.string() }),
  'kernel.send-retry-scheduled': z.object({ nextAtMs: timeMs, isRefusal: z.boolean() }),
  'kernel.send-unknown': z.object({
    attempts: z.int(),
    streak: z.int(),
    probeAtMs: timeMs.nullable(),
    reason: z
      .enum([
        'unknown-streak',
        'no-retry',
        'key-expired',
        'probe-unknown',
        'retries-exhausted',
        'intent-missing',
        'attempt-closed',
      ])
      .nullable(),
  }),
  'kernel.send-probed': z.object({ found: z.enum(['landed', 'missing', 'unknown']) }),
  'kernel.send-outcome': z.object({
    kind: z.enum(['done', 'failed', 'abandoned']),
    by: z.enum(['owner', 'forget', 'ruling', 'stop']).nullable(),
    confirmedBy: z.string().nullable(),
  }),
} satisfies { readonly [Kind in SendEventKind]: z.ZodType<SendClears[Kind]> };

const sendEventKinds = Object.keys(sendClearSchemas).filter(
  (kind): kind is SendEventKind => kind in sendClearSchemas,
);

// Reads only clear fields, which an erase keeps, so a forget leaves every row as it was.
export const sendsProjection: Projection<KernelTables> = {
  name: 'kernel-sends',
  version: '1',
  kinds: sendEventKinds,
  reset: async (db) => {
    await db.deleteFrom('kernel_sends').execute();
  },
  apply: (db, event) => writeSendEvent(db, event),
  forget: async () => {},
};

async function writeSendEvent(db: Transaction<KernelTables>, event: ProjectedEvent): Promise<void> {
  const sendID = event.subject.id;
  const clear: JsonObject = event.clear ?? {};

  const update = async (values: Partial<SendRow>) => {
    await db.updateTable('kernel_sends').set(values).where('send_id', '=', sendID).execute();
  };

  await match(event.kind)
    .with('kernel.send-queued', async (kind) => {
      const queued = sendClearSchemas[kind].parse(clear);

      await db
        .insertInto('kernel_sends')
        .values({
          send_id: sendID,
          action_id: queued.actionID,
          operation: queued.operation,
          state: 'queued',
          queued_at_ms: event.atMs,
          attempts: 0,
          refused_count: 0,
          asked_count: 0,
          unknown_streak: 0,
          key_first_attempt_at_ms: null,
          last_attempt_at_ms: null,
          asked_at_ms: queued.askedAtMs,
          next_attempt_at_ms: event.atMs,
          answered_at_ms: queued.approvedAtMs,
          held_by: null,
          owner_retry_at_ms: null,
          committed_event_id: event.eventID,
          outcome_event_id: null,
          given_event_id: null,
          uses: queued.uses === undefined ? null : JSON.stringify(queued.uses),
        })
        .execute();
    })
    .with('kernel.send-restored', async (kind) => {
      const restored = sendClearSchemas[kind].parse(clear);

      // The send may have gone since the copy was taken, so it counts as tried once from then on, and
      // a hold after its last refusal no longer shows that nothing went out.
      await db
        .updateTable('kernel_sends')
        .set((eb) => ({
          held_by: eb.fn('nullif', ['held_by', eb.val('refusals')]),
          attempts: eb('attempts', '+', 1),
          last_attempt_at_ms: restored.takenAtMs,
          key_first_attempt_at_ms: eb.fn.coalesce(
            'key_first_attempt_at_ms',
            eb.val(restored.takenAtMs),
          ),
        }))
        .where('send_id', '=', sendID)
        .execute();
    })
    .with('kernel.send-held', async (kind) => {
      const held = sendClearSchemas[kind].parse(clear);
      const isLastRefusal = held.isLastRefusal === true;
      const refusedCount = held.isRefusal ? 1 : 0;

      // A hold after the last refusal counts the refusal, and never as an ask.
      const askedCount = held.isRefusal && !isLastRefusal ? 1 : 0;

      // Only the rules' question covers the attempt, so the attempt's own leaves its time alone.
      await db
        .updateTable('kernel_sends')
        .set((eb) => ({
          state: 'waiting-answer',
          next_attempt_at_ms: null,
          held_by: pickHeldBy(held.isRefusal, isLastRefusal),
          ...(held.isRefusal ? {} : { asked_at_ms: event.atMs }),
          refused_count: eb('refused_count', '+', refusedCount),
          asked_count: eb('asked_count', '+', askedCount),
        }))
        .where('send_id', '=', sendID)
        .execute();
    })
    .with('kernel.send-answered', async (kind) => {
      const answered = sendClearSchemas[kind].parse(clear);

      const held = await db
        .selectFrom('kernel_sends')
        .select('held_by')
        .where('send_id', '=', sendID)
        .executeTakeFirst();

      // What the user fills in for an attempt never approves it, and an approval for the rules never
      // replaces what they filled in.
      const given: Partial<SendRow> = answered.hasGiven ? { given_event_id: event.eventID } : {};

      const answeredAttempt: Partial<SendRow> =
        held?.held_by === 'attempt' ? given : { answered_at_ms: event.atMs };

      const values: Partial<SendRow> =
        answered.choice === 'approve'
          ? { state: 'queued', next_attempt_at_ms: event.atMs, ...answeredAttempt }
          : {
              state: 'queued',
              next_attempt_at_ms: event.atMs,
              unknown_streak: 0,
              owner_retry_at_ms: event.atMs,
            };

      return update(values);
    })
    .with('kernel.send-attempt-started', async (kind) => {
      const started = sendClearSchemas[kind].parse(clear);

      await db
        .updateTable('kernel_sends')
        .set((eb) => ({
          state: 'attempting',
          attempts: started.attempt,
          next_attempt_at_ms: null,
          last_attempt_at_ms: event.atMs,
          key_first_attempt_at_ms: eb.fn.coalesce('key_first_attempt_at_ms', eb.val(event.atMs)),
        }))
        .where('send_id', '=', sendID)
        .execute();
    })
    .with('kernel.send-retry-scheduled', async (kind) => {
      const retry = sendClearSchemas[kind].parse(clear);

      await db
        .updateTable('kernel_sends')
        .set((eb) =>
          retry.isRefusal
            ? {
                state: 'queued',
                next_attempt_at_ms: retry.nextAtMs,
                refused_count: eb('refused_count', '+', 1),
                unknown_streak: 0,
              }
            : { state: 'queued', next_attempt_at_ms: retry.nextAtMs },
        )
        .where('send_id', '=', sendID)
        .execute();
    })
    .with('kernel.send-unknown', (kind) => {
      const unknown = sendClearSchemas[kind].parse(clear);

      return update({
        state: 'unknown',
        unknown_streak: unknown.streak,
        next_attempt_at_ms: unknown.probeAtMs,
      });
    })
    .with('kernel.send-probed', () => update({ next_attempt_at_ms: null }))
    .with('kernel.send-outcome', (kind) =>
      update({
        state: sendClearSchemas[kind].parse(clear).kind,
        next_attempt_at_ms: null,
        outcome_event_id: event.eventID,
      }),
    )
    .otherwise(async () => {});
}

function pickHeldBy(isRefusal: boolean, isLastRefusal: boolean): SendRow['held_by'] {
  if (isLastRefusal) {
    return 'refusals';
  }

  return isRefusal ? 'attempt' : 'ruling';
}
