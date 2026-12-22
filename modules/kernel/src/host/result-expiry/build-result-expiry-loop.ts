import { ACTION_SETTLED, RESULT_EXPIRY_ACTOR, RESULT_EXPIRY_LOOP } from '../../act/constants.ts';
import { readIntactEnvelopes } from '../../act/read-intact-envelopes.ts';
import type { SubjectRef } from '../../core-tier/types.ts';
import { WORKER_FAILED } from '../../failures/constants.ts';
import type { KernelContext, KernelWriteTx } from '../../kernel-parts.ts';
import { refuseFenced } from '../refuse-fenced.ts';
import type { WorkerFence, WorkerLoop } from '../start-worker-loops.ts';

const EXPIRE_EVERY_MS = 3_600_000;

// Small enough that other writes get a turn between batches.
const BATCH = 100;

// Erases each result older than the distribution keeps it, with each send outcome that repeats it
// and each event that quotes it. The action, who asked, its rulings and its summary stay. No hold
// stops it. It leaves a damaged record alone and logs which, because only the user may destroy it.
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

      // One damaged record can quote results that are due in several batches.
      const reportedIDs = new Set<string>();

      try {
        for (let isDone = false; !isDone;) {
          refuseFenced(fence);

          const expired = await fence.hold(() =>
            writeExpiredResults(context, { settledByMs: atMs - keptMs, atMs, reportedIDs }),
          );

          for (const eventID of expired.reportedIDs) {
            reportedIDs.add(eventID);
          }

          isDone = expired.due < BATCH;
          hasExpired ||= expired.due > 0;
        }
      } finally {
        if (hasExpired) {
          await context.store.scrub();
        }
      }
    },
  };
}

interface ExpiryBatch {
  readonly settledByMs: number;
  readonly atMs: number;

  // the damaged records that an earlier batch of the round reported
  readonly reportedIDs: ReadonlySet<string>;
}

interface ExpiredBatch {
  // how many actions were due, each of which no longer holds a result
  readonly due: number;

  // the damaged records this batch reported
  readonly reportedIDs: ReadonlySet<string>;
}

function writeExpiredResults(context: KernelContext, batch: ExpiryBatch): Promise<ExpiredBatch> {
  return context.write(async (ktx) => {
    const due = await ktx.db
      .selectFrom('kernel_actions')
      .select('action_id')
      .where('holds_result', '=', 1)
      .where('settled_at_ms', '<=', batch.settledByMs)
      .orderBy('settled_at_ms')
      .limit(BATCH)
      .execute();

    const damagedIDs = new Set<string>();

    for (const row of due) {
      const skipped = await eraseResult(
        context,
        ktx,
        { type: 'kernel.action', id: row.action_id },
        batch.atMs,
      );

      for (const eventID of skipped) {
        if (!batch.reportedIDs.has(eventID)) {
          damagedIDs.add(eventID);
        }
      }

      // A damaged result counts too, so it holds up no later batch and is reported once.
      await ktx.db
        .updateTable('kernel_actions')
        .set({ holds_result: 0 })
        .where('action_id', '=', row.action_id)
        .execute();
    }

    // In the same commit, so a later batch that fails can't lose which records were left.
    if (damagedIDs.size > 0) {
      await ktx.append({
        kind: WORKER_FAILED,
        subject: { type: 'kernel.worker', id: ktx.newID() },
        clear: { worker: RESULT_EXPIRY_LOOP },
        payload: { reason: buildDamagedReason([...damagedIDs]) },
      });
    }

    return { due: due.length, reportedIDs: damagedIDs };
  });
}

// Returns the damaged records it left as they were.
async function eraseResult(
  context: KernelContext,
  ktx: KernelWriteTx,
  action: SubjectRef,
  atMs: number,
): Promise<readonly string[]> {
  const log = context.log;
  const by = { actorID: RESULT_EXPIRY_ACTOR.id, atMs };

  const ownIDs = await log.readPresent(ktx.tx, action);
  const copyIDs = await log.readCopies(ktx.tx, action);
  const own = await readIntactEnvelopes(log, ktx.tx, ownIDs);
  const copies = await readIntactEnvelopes(log, ktx.tx, copyIDs);

  // The action's summary, input and rulings copy it too, and stay; only its outcomes go.
  const resultIDs = [
    ...own.envelopes.filter((event) => event.kind === ACTION_SETTLED),
    ...copies.envelopes.filter((event) => event.kind === 'kernel.send-outcome'),
  ].map((event) => event.eventID);

  const payloads = await log.readPayloads(ktx.tx, resultIDs);

  const damagedIDs = resultIDs.filter((eventID) => payloads.get(eventID)?.kind === 'damaged');

  for (const eventID of resultIDs) {
    if (!damagedIDs.includes(eventID)) {
      await log.erase(ktx.tx, { eventID }, by);
    }
  }

  const quoting = await log.eraseQuotes(ktx.tx, action, by);

  return [...own.damagedIDs, ...copies.damagedIDs, ...damagedIDs, ...quoting.damagedEventIDs];
}

function buildDamagedReason(eventIDs: readonly string[]): string {
  return `these records are damaged, so the old results in them stay until a forget: ${eventIDs.join(', ')}`;
}
