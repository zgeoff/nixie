import type { TurnFailure } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { CONVERSATION_ID, RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { renderLimitNotice } from '../../limits/render-limit-notice.ts';
import type { ReachedLimit } from '../../limits/render-limit-notice.ts';
import type { TaskItemRow, TaskRunRow, TasksScope } from '../../types.ts';
import { LIMIT_HOLD_REASON } from '../constants.ts';
import { renderPriceNotice } from '../limits/render-price-notice.ts';
import { cutLastError } from '../messages/cut-last-error.ts';
import { readRun } from '../state/read-run.ts';
import { readTaskName } from '../state/read-task-name.ts';
import type { TaskParts } from '../types.ts';

export interface HeldRun {
  readonly runID: string;

  // Why the run's turn failed as well, or null when it did not.
  readonly failure: TurnFailure | null;
}

// Holds a run at its limit, and tells the conversation why. Only the run is held, so a hold on the
// task itself is always the user's own.
export async function writeRunHeld(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItemRow,
  held: HeldRun,
): Promise<void> {
  const run = await readRun(tx, held.runID);

  invariant(run !== null, 'a run is held only while it works');

  await tx.hold({ type: RUN_SUBJECT_TYPE, id: held.runID }, LIMIT_HOLD_REASON);

  const name = await readTaskName(tx, task);

  const lastError = held.failure?.lastError ?? null;

  await parts.messages.deliver(tx.wired, CONVERSATION_ID, 'limited', {
    key: `limited/${held.runID}/${tx.newID()}`,
    value: {
      text: renderHeldNotice(name, run, {
        failure: held.failure?.text ?? null,
        ownerName: parts.options.ownerName,
      }),
      lastError: lastError === null ? null : cutLastError(lastError),
    },
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    wake: true,
  });
}

function renderHeldNotice(
  name: string,
  run: TaskRunRow,
  facts: Pick<ReachedLimit, 'failure' | 'ownerName'>,
): string {
  if (run.limit_meter === 'no-price' || run.limit_meter === null) {
    return renderPriceNotice(name, facts.ownerName);
  }

  return renderLimitNotice(name, {
    meter: run.limit_meter,
    usedTurns: run.used_turns,
    limitTurns: run.limit_turns,
    ...facts,
  });
}
