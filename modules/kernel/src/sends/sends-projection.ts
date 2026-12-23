import type { Transaction } from 'kysely';
import { match } from 'ts-pattern';
import type { EventEnvelope, JsonObject, Projection } from '../core-tier/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { defaultSettlesWithinMs } from './constants.ts';
import { isAskedMidway } from './decide/is-asked-midway.ts';
import { isOwnerRetry } from './decide/is-owner-retry.ts';
import { parseSendClear } from './parse-send-clear.ts';
import { sendClearSchemas } from './send-clear-schemas.ts';
import type { SendEventKind, SendRow } from './types.ts';

const sendEventKinds = Object.keys(sendClearSchemas).filter(
  (kind): kind is SendEventKind => kind in sendClearSchemas,
);

// Each row comes from clear fields, which an erase keeps. So a rebuild takes an erased event as apply
// took it live, and a forget of an event the row already holds changes nothing.
export const sendsProjection: Projection<KernelTables> = {
  name: 'kernel-sends',
  version: 8,
  kinds: sendEventKinds,
  reset: async (db) => {
    await db.deleteFrom('kernel_sends').execute();
  },
  apply: (db, event) => writeSendEvent(db, event),
  forget: (db, envelope) => writeSendEvent(db, envelope),
};

async function writeSendEvent(db: Transaction<KernelTables>, event: EventEnvelope): Promise<void> {
  const sendID = event.subject.id;

  const held = await db
    .selectFrom('kernel_sends')
    .select('last_seq')
    .where('send_id', '=', sendID)
    .executeTakeFirst();

  if (held !== undefined && held.last_seq >= event.seq) {
    return;
  }

  await writeNewSendEvent(db, event);

  await db
    .updateTable('kernel_sends')
    .set({ last_seq: event.seq })
    .where('send_id', '=', sendID)
    .execute();
}

async function writeNewSendEvent(
  db: Transaction<KernelTables>,
  event: EventEnvelope,
): Promise<void> {
  const sendID = event.subject.id;
  const clear: JsonObject = event.clear ?? {};

  const update = async (values: Partial<SendRow>) => {
    await db.updateTable('kernel_sends').set(values).where('send_id', '=', sendID).execute();
  };

  const readRow = (): Promise<SendRow> =>
    db
      .selectFrom('kernel_sends')
      .selectAll()
      .where('send_id', '=', sendID)
      .executeTakeFirstOrThrow();

  await match(event.kind)
    .with('kernel.send-queued', async (kind) => {
      const queued = parseSendClear(kind, clear);

      await db
        .insertInto('kernel_sends')
        .values({
          send_id: sendID,
          action_id: queued.actionID,
          operation: queued.operation,
          state: 'queued',
          queued_at_ms: event.atMs,
          attempts: 0,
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
          asked_midway_at_ms: null,
          uses: queued.uses === undefined ? null : JSON.stringify(queued.uses),
          retry: JSON.stringify(queued.retry),
          may_have_gone: 0,
          send_key: null,
          refused_keys: 0,
          is_restored: 0,
          when_unknown: queued.whenUnknown,
          brought_by: queued.broughtBy ?? null,
          failed_looks: 0,
          unknown_reason: null,
          found_digest: null,
          last_seq: event.seq,
        })
        .execute();
    })
    .with('kernel.send-restored', async (kind) => {
      const restored = parseSendClear(kind, clear);

      const held = await readRow();

      // A send that waited to go may have gone since the copy was taken, so it counts as tried once
      // from then on. Any other counts its latest attempt already.
      const isWaiting = held.state === 'queued' || held.state === 'waiting-answer';

      await db
        .updateTable('kernel_sends')
        .set((eb) => ({
          attempts: held.attempts + (isWaiting ? 1 : 0),
          last_attempt_at_ms: restored.takenAtMs,
          may_have_gone: 1,
          is_restored: 1,
          asked_midway_at_ms: null,
          key_first_attempt_at_ms: eb.fn.coalesce(
            'key_first_attempt_at_ms',
            eb.val(restored.takenAtMs),
          ),
        }))
        .where('send_id', '=', sendID)
        .execute();
    })
    .with('kernel.send-held', async (kind) => {
      const held = parseSendClear(kind, clear);
      const count = held.isRefusal ? 1 : 0;

      const row = await readRow();

      // An attempt that changed nothing leaves the user's "Send it again" for the next one.
      const isWordKept =
        held.isRefusal && held.mayHaveChanged !== true && row.owner_retry_at_ms !== null;

      // Only the rules' question covers the attempt, so the attempt's own leaves its time alone.
      await db
        .updateTable('kernel_sends')
        .set((eb) => ({
          state: 'waiting-answer',
          next_attempt_at_ms: null,
          held_by: held.isRefusal ? 'attempt' : 'ruling',
          ...(held.isRefusal ? {} : { asked_at_ms: event.atMs }),
          asked_count: eb('asked_count', '+', count),
          ...(isWordKept ? { owner_retry_at_ms: event.atMs } : {}),
          ...(held.mayHaveChanged === true
            ? {
                may_have_gone: 1,

                // The clock may have moved back since the attempt started.
                asked_midway_at_ms: Math.max(event.atMs, row.last_attempt_at_ms ?? 0),
              }
            : {}),
        }))
        .where('send_id', '=', sendID)
        .execute();
    })
    .with('kernel.send-answered', async (kind) => {
      const answered = parseSendClear(kind, clear);

      const held = await readRow();

      // What the user fills in for an attempt never approves it, and an approval for the rules never
      // replaces what they filled in.
      const given: Partial<SendRow> = answered.hasGiven ? { given_event_id: event.eventID } : {};

      const answeredAttempt: Partial<SendRow> =
        held.held_by === 'attempt' ? given : { answered_at_ms: answered.givenAtMs ?? event.atMs };

      const values: Partial<SendRow> =
        answered.choice === 'approve'
          ? {
              // The worker looks at it first. The event after this one says when.
              state: isAskedMidway(held) ? 'unknown' : 'queued',
              next_attempt_at_ms: pickLookFrom(held, event.atMs),
              ...answeredAttempt,
            }
          : {
              state: 'queued',
              next_attempt_at_ms: event.atMs,
              unknown_streak: 0,
              owner_retry_at_ms: answered.givenAtMs ?? event.atMs,
            };

      return update(values);
    })
    .with('kernel.send-attempt-started', async (kind) => {
      const started = parseSendClear(kind, clear);

      const held = await readRow();

      await db
        .updateTable('kernel_sends')
        .set((eb) => ({
          state: 'attempting',
          attempts: started.attempt,
          next_attempt_at_ms: null,
          last_attempt_at_ms: event.atMs,
          send_key: started.key,

          // "Send it again" lets one attempt go, so a later one starts without it.
          owner_retry_at_ms: isOwnerRetry(held) ? held.owner_retry_at_ms : null,
          failed_looks: 0,
          key_first_attempt_at_ms: eb.fn.coalesce('key_first_attempt_at_ms', eb.val(event.atMs)),
        }))
        .where('send_id', '=', sendID)
        .execute();
    })
    .with('kernel.send-retry-scheduled', async (kind) => {
      const retry = parseSendClear(kind, clear);

      const held = await readRow();

      // A service may replay its refusal under the old key. While an earlier attempt under the key may
      // have gone, a new one could send twice.
      const isNewKey = retry.isRefusal && held.may_have_gone === 0;

      await update({
        state: 'queued',
        next_attempt_at_ms: retry.nextAtMs,
        ...(retry.isRefusal ? { unknown_streak: 0 } : {}),
        ...(isNewKey
          ? {
              send_key: null,
              refused_keys: held.refused_keys + 1,
              key_first_attempt_at_ms: null,
            }
          : {}),
      });
    })
    .with('kernel.send-unknown', async (kind) => {
      const unknown = parseSendClear(kind, clear);

      const held = await readRow();

      return update({
        state: 'unknown',
        unknown_streak: unknown.streak,
        next_attempt_at_ms: unknown.probeAtMs,
        may_have_gone: 1,
        failed_looks: 0,
        unknown_reason: unknown.reason,
        ...pickSpentAnswer(held),
      });
    })
    .with('kernel.send-working', async (kind) => {
      const held = await readRow();

      await update({
        state: 'working',
        next_attempt_at_ms: parseSendClear(kind, clear).lookAtMs,
        may_have_gone: 1,
        ...pickSpentAnswer(held),
      });
    })
    .with('kernel.send-probed', async (kind) => {
      const found = parseSendClear(kind, clear).found;

      const held = await readRow();

      const hasFailed = held.state === 'working' && found === 'unknown';

      await update({
        next_attempt_at_ms: null,
        failed_looks: hasFailed ? held.failed_looks + 1 : 0,
        ...(found === 'missing' ? { may_have_gone: 0 } : {}),
      });
    })
    .with('kernel.send-outcome', (kind) => {
      const outcome = parseSendClear(kind, clear);

      return update({
        state: outcome.kind,
        next_attempt_at_ms: null,
        outcome_event_id: event.eventID,
        found_digest: outcome.foundDigest ?? null,
      });
    })
    .otherwise(async () => {});
}

// A replay skips the event that says when to look once it is damaged. The usual wait then stands in,
// so the send never goes again before a look.
function pickLookFrom(held: SendRow, answeredAtMs: number): number {
  return isAskedMidway(held)
    ? Math.max(answeredAtMs, (held.asked_midway_at_ms ?? answeredAtMs) + defaultSettlesWithinMs)
    : answeredAtMs;
}

// An attempt that may have gone uses up the answer that let it go. One that was refused, or that asked
// before it changed anything, leaves the answer for the next attempt.
function pickSpentAnswer(held: SendRow): Partial<SendRow> {
  return held.state === 'attempting' ? { asked_midway_at_ms: null } : {};
}
