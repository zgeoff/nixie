import { systemActor } from '../authoring/system-actor.ts';
import type { KernelContext } from '../kernel-parts.ts';
import { refuseFenced } from './refuse-fenced.ts';
import type { WorkerFence, WorkerLoop } from './start-worker-loops.ts';

const EXPIRE_EVERY_MS = 3_600_000;

// Small enough that other writes get a turn between batches.
const BATCH = 100;

// Erases what each action returned once it is older than the distribution keeps it. What the action
// did, who asked and how it was ruled stay.
export function buildResultExpiryLoop(
  context: KernelContext,
  fence: WorkerFence,
  keptMs: number,
): WorkerLoop {
  return {
    name: 'kernel.result-expiry',
    everyMs: EXPIRE_EVERY_MS,
    work: async (atMs) => {
      let isDone = false;

      while (!isDone) {
        refuseFenced(fence);

        const erased = await fence.hold(() => eraseOldResults(context, atMs - keptMs, atMs));

        isDone = erased < BATCH;
      }
    },
  };
}

function eraseOldResults(context: KernelContext, beforeMs: number, atMs: number): Promise<number> {
  return context.write(async (ktx) => {
    const due = await ktx.db
      .selectFrom('kernel_actions')
      .select('settled_event_id')
      .where('keeps_result', '=', 1)
      .where('settled_at_ms', '<=', beforeMs)
      .orderBy('settled_at_ms')
      .limit(BATCH)
      .execute();

    const by = { actorID: systemActor('kernel').id, atMs };

    for (const row of due) {
      if (row.settled_event_id !== null) {
        await context.log.erase(ktx.tx, { eventID: row.settled_event_id }, by);
      }
    }

    return due.length;
  });
}
