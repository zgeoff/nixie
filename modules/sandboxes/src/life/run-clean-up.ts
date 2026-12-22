import type { SandboxRow } from '../types.ts';
import { collectCleanUp } from './collect-clean-up.ts';
import type { CleanUpFacts } from './collect-clean-up.ts';
import { removeSandbox } from './remove-sandbox.ts';
import { sleepSandbox } from './sleep-sandbox.ts';
import type { SandboxLife } from './types.ts';
import { writeFailure } from './write-failure.ts';

export interface CleanUpRequest {
  readonly isUnused: CleanUpFacts['isUnused'];
  readonly putsToSleep: boolean;

  // Does work on a persistent sandbox in its key's turn, and only while nobody has it open.
  readonly whileClosed: (row: SandboxRow, work: () => Promise<void>) => Promise<void>;
}

// Throws when one would not go, so the worker backs off and its failure shows.
export async function runCleanUp(life: SandboxLife, request: CleanUpRequest): Promise<void> {
  const rows = await life.notes.readRows();

  const plan = collectCleanUp({ rows, live: life.live, isUnused: request.isUnused });
  const stuck: string[] = [];

  for (const row of rows) {
    if (plan.remove.includes(row.id)) {
      const remove = async () => {
        const isGone = await removeSandbox(life, row.id);

        if (!isGone) {
          stuck.push(row.id);
        }
      };

      await (row.state === 'ready' ? request.whileClosed(row, remove) : remove());
    }

    if (request.putsToSleep && plan.idle.includes(row.id)) {
      await request.whileClosed(row, async () => {
        try {
          await sleepSandbox(life, row.id);
        } catch (error) {
          writeFailure(life, { sandboxID: row.id, doing: 'sleep', error });
        }
      });
    }
  }

  if (stuck.length > 0) {
    throw new Error(`the sandbox runtime would not destroy ${String(stuck.length)} sandboxes`);
  }
}
