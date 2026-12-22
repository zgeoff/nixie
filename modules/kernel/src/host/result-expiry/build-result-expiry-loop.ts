import { ACTION_SETTLED, RESULT_EXPIRY_ACTOR, RESULT_EXPIRY_LOOP } from '../../act/constants.ts';
import { readSubjectEvents } from '../../act/read-subject-events.ts';
import type { SubjectRef } from '../../core-tier/types.ts';
import type { KernelContext, KernelWriteTx } from '../../kernel-parts.ts';
import { refuseFenced } from '../refuse-fenced.ts';
import type { WorkerFence, WorkerLoop } from '../start-worker-loops.ts';

const EXPIRE_EVERY_MS = 3_600_000;

// Small enough that other writes get a turn between batches.
const BATCH = 100;

// Erases each result older than the distribution keeps it, with each send outcome that repeats it
// and each event that quotes it. The action, who asked, its rulings and its summary stay. No hold
// stops it.
export function buildResultExpiryLoop(
  context: KernelContext,
  fence: WorkerFence,
  keptMs: number,
): WorkerLoop {
  return {
    name: RESULT_EXPIRY_LOOP,
    everyMs: EXPIRE_EVERY_MS,
    work: async (atMs) => {
      let hasExpired = false;

      try {
        for (let isDone = false; !isDone;) {
          refuseFenced(fence);

          const due = await fence.hold(() => writeExpiredResults(context, atMs - keptMs, atMs));

          isDone = due < BATCH;
          hasExpired ||= due > 0;
        }
      } finally {
        if (hasExpired) {
          await context.store.scrub();
        }
      }
    },
  };
}

// Returns how many actions were due, each of which no longer holds a result.
function writeExpiredResults(
  context: KernelContext,
  settledByMs: number,
  atMs: number,
): Promise<number> {
  return context.write(async (ktx) => {
    const due = await ktx.db
      .selectFrom('kernel_actions')
      .select('action_id')
      .where('holds_result', '=', 1)
      .where('settled_at_ms', '<=', settledByMs)
      .orderBy('settled_at_ms')
      .limit(BATCH)
      .execute();

    for (const row of due) {
      await eraseResult(context, ktx, { type: 'kernel.action', id: row.action_id }, atMs);

      // A result a damaged record kept from the erase must not hold up every later batch.
      await ktx.db
        .updateTable('kernel_actions')
        .set({ holds_result: 0 })
        .where('action_id', '=', row.action_id)
        .execute();
    }

    return due.length;
  });
}

async function eraseResult(
  context: KernelContext,
  ktx: KernelWriteTx,
  action: SubjectRef,
  atMs: number,
): Promise<void> {
  const log = context.log;
  const by = { actorID: RESULT_EXPIRY_ACTOR.id, atMs };

  const own = await readSubjectEvents(log, ktx.tx, action);
  const copyIDs = await log.readCopies(ktx.tx, action);
  const copies = await log.readEnvelopes(ktx.tx, copyIDs);

  // The action's summary, input and rulings copy it too, and stay; only its outcomes go.
  const resultIDs = [
    ...own.filter((event) => event.kind === ACTION_SETTLED),
    ...[...copies.values()].filter((event) => event.kind === 'kernel.send-outcome'),
  ]
    .filter((event) => event.payload.kind === 'present')
    .map((event) => event.eventID);

  for (const eventID of resultIDs) {
    await log.erase(ktx.tx, { eventID }, by);
  }

  await log.eraseQuotes(ktx.tx, action, by);
}
