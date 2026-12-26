import type { SandboxRow } from '../types.ts';
import { collectCleanUp } from './collect-clean-up.ts';
import type { CleanUpFacts } from './collect-clean-up.ts';
import { removeSandbox } from './remove-sandbox.ts';
import { sleepSandbox } from './sleep-sandbox.ts';
import type { SandboxLife } from './types.ts';
import { writeFailure } from './write-failure.ts';

export interface CleanUpRequest {
  readonly isUnused: CleanUpFacts['isUnused'];

  // The first round puts each persistent one to sleep, because a crash can leave one awake that the
  // notes have asleep. A later one tries only those still noted awake.
  readonly isFirst: boolean;

  // Aborts when nixie begins to stop. From then no other sandbox is destroyed or put to sleep, and
  // the next start's clean-up finds the rest.
  readonly closing: AbortSignal;

  // Does work on a persistent sandbox in its key's turn, and only while nobody has it open.
  readonly whileClosed: (row: SandboxRow, work: () => Promise<void>) => Promise<void>;

  // Ends the move of a given-up sandbox's files, and returns once nothing uses them.
  readonly endCarryOver: (row: SandboxRow) => Promise<void>;
}

// Throws when one would not go or sleep, so the worker backs off and its failure shows.
export async function runCleanUp(life: SandboxLife, request: CleanUpRequest): Promise<void> {
  const rows = await life.notes.readRows();

  const plan = collectCleanUp({ rows, live: life.live, isUnused: request.isUnused });
  const stuck: string[] = [];
  const awake: string[] = [];
  const givenUp = rows.filter((row) => row.state === 'leaving');

  await Promise.all(givenUp.map((row) => request.endCarryOver(row)));

  // Asked again as each piece starts, because one can wait for its key's turn first.
  const runUnlessClosing = async (work: () => Promise<void>) => {
    if (!request.closing.aborted) {
      await work();
    }
  };

  for (const row of rows) {
    if (request.closing.aborted) {
      break;
    }

    if (plan.remove.includes(row.id)) {
      const remove = async () => {
        const isGone = await removeSandbox(life, row.id);

        if (!isGone) {
          stuck.push(row.id);
        }
      };

      await (row.state === 'ready'
        ? request.whileClosed(row, () => runUnlessClosing(remove))
        : runUnlessClosing(remove));
    }

    if ((request.isFirst || row.isAwake) && plan.idle.includes(row.id)) {
      const sleep = async () => {
        try {
          await sleepSandbox(life, row.id);
        } catch (error) {
          awake.push(row.id);

          writeFailure(life, { sandboxID: row.id, doing: 'sleep', error });
        }
      };

      await request.whileClosed(row, () => runUnlessClosing(sleep));
    }
  }

  if (stuck.length > 0) {
    throw new Error(`the sandbox runtime would not destroy ${String(stuck.length)} sandboxes`);
  }

  if (awake.length > 0) {
    throw new Error(`the sandbox runtime would not put ${String(awake.length)} to sleep`);
  }
}
