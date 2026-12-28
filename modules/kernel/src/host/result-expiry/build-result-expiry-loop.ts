import { isStoreFailure } from '@heynixie/storage';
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
// stops it. It leaves and logs a record that is damaged, or whose erase throws while the store works.
export function buildResultExpiryLoop(
  context: KernelContext,
  fence: WorkerFence,
  keptMs: number,
): WorkerLoop {
  return {
    name: RESULT_EXPIRY_LOOP,
    everyMs: EXPIRE_EVERY_MS,
    work: async (atMs, signals) => {
      let hasExpired = false;

      // One record that stays can quote results that are due in several batches.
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

          isDone = expired.due < BATCH || signals.closing.aborted;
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

  // the records left in place that an earlier batch of the round reported
  readonly reportedIDs: ReadonlySet<string>;
}

interface ExpiredBatch {
  // how many actions were due, each of which no longer holds a result
  readonly due: number;

  // the records left in place that this batch reported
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

    const leftIDs = new Set<string>();

    for (const row of due) {
      const left = await eraseResult(
        context,
        ktx,
        { type: 'kernel.action', id: row.action_id },
        batch.atMs,
      );

      for (const eventID of left) {
        if (!batch.reportedIDs.has(eventID)) {
          leftIDs.add(eventID);
        }
      }

      // A result that stays counts too, so it holds up no later batch and is reported once.
      await ktx.db
        .updateTable('kernel_actions')
        .set({ holds_result: 0 })
        .where('action_id', '=', row.action_id)
        .execute();
    }

    // In the same commit, so a later batch that fails can't lose which records were left.
    if (leftIDs.size > 0) {
      await ktx.append({
        kind: WORKER_FAILED,
        subject: { type: 'kernel.worker', id: ktx.newID() },
        clear: { worker: RESULT_EXPIRY_LOOP },
        payload: { reason: buildLeftReason([...leftIDs]) },
      });
    }

    return { due: due.length, reportedIDs: leftIDs };
  });
}

// Returns the records it left as they were.
async function eraseResult(
  context: KernelContext,
  ktx: KernelWriteTx,
  action: SubjectRef,
  atMs: number,
): Promise<readonly string[]> {
  const log = context.log;
  const by = { actorID: RESULT_EXPIRY_ACTOR.id, atMs, why: 'expiry' } as const;

  const ownIDs = await log.readPresent(ktx.tx, action);

  const sends = await ktx.db
    .selectFrom('kernel_sends')
    .select('send_id')
    .where('action_id', '=', action.id)
    .execute();

  const ids = [...ownIDs];

  for (const send of sends) {
    ids.push(...(await log.readPresent(ktx.tx, { type: 'kernel.send', id: send.send_id })));
  }

  const intact = await readIntactEnvelopes(log, ktx.tx, ids);

  const resultIDs = intact.envelopes
    .filter((event) => event.kind === ACTION_SETTLED || event.kind === 'kernel.send-outcome')
    .map((event) => event.eventID);

  const payloads = await log.readPayloads(ktx.tx, resultIDs);

  const leftIDs: string[] = [];

  for (const eventID of resultIDs) {
    if (payloads.get(eventID)?.kind === 'damaged') {
      leftIDs.push(eventID);
      continue;
    }

    try {
      await log.erase(ktx.tx, { eventID }, by);
    } catch (error) {
      if (isStoreFailure(error)) {
        throw error;
      }

      leftIDs.push(eventID);
    }
  }

  const quoting = await log.eraseQuotes(ktx.tx, action, by);

  return [...intact.damagedIDs, ...leftIDs, ...quoting.leftEventIDs];
}

function buildLeftReason(eventIDs: readonly string[]): string {
  return `these records could not be erased, so the old results in them stay: ${eventIDs.join(', ')}`;
}
