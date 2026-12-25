import { toBroughtReach } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import { pickCappedLimits } from '../../limits/pick-capped-limits.ts';
import { readLimitSettings } from '../../settings/read-limit-settings.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { parseActions } from '../choice/parse-actions.ts';
import { pickGivenOperations } from '../choice/pick-given-operations.ts';
import { pickRunOperations } from '../choice/pick-run-operations.ts';
import { pickServerUses } from '../choice/pick-server-uses.ts';
import { TASK_KINDS } from '../constants.ts';
import { readTaskTools } from '../read-task-tools.ts';
import type { TaskParts } from '../types.ts';
import { writeRunHeld } from './write-run-held.ts';
import { writeToolsGone } from './write-tools-gone.ts';

// Begins the task's next run on its thread, with what the task was given and the limits in force now.
// A dollar limit needs a price, so a run that has one and no price opens held.
export async function writeRunOpened(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItemRow,
  threadID: string,
): Promise<void> {
  const settings = await readLimitSettings(tx);

  const asked = { turns: task.limit_turns, dollars: task.limit_dollars };
  const limits = pickCappedLimits(asked, settings);

  const allowed = await parts.work.readAllowed(tx.wired, threadID);

  invariant(allowed !== null, 'a run opens on a thread that nixie knows');

  const tools = readTaskTools(parts);
  const actions = parseActions(task.actions);
  const onlyUses = pickServerUses(actions, tools);

  const operations = pickRunOperations(
    {
      actions,
      isOngoing: task.is_ongoing === 1,
      kept: [
        parts.options.time.area,
        ...pickGivenOperations(tools, actions),
        ...(parts.options.listContextOperations?.() ?? []),
        ...onlyUses.map((limit) => toBroughtReach(limit.type)),
      ],
    },
    [...allowed.operations, ...allowed.triggers],
  );

  const run = tx.newSubject(RUN_SUBJECT_TYPE);

  // A run takes a limit only for an operation it has.
  const maxActions = Object.fromEntries(
    Object.entries(parts.options.maxActions ?? {}).filter(([name]) => operations.includes(name)),
  );

  await parts.work.begin(tx.wired, threadID, { run, operations, onlyUses, maxActions });

  await tx.append({
    kind: TASK_KINDS.runOpened,
    subject: run,
    clear: { taskID: task.task_id, threadID, limits: { ...limits } },
  });

  await writeToolsGone(tx, parts, task, { runID: run.id, threadID, tools });

  if (limits.dollars === null) {
    return;
  }

  const isPriced = await parts.options.hasPrices(tx.wired);

  if (!isPriced) {
    await tx.append({ kind: TASK_KINDS.limitReached, subject: run, clear: { meter: 'no-price' } });

    await writeRunHeld(tx, parts, task, { runID: run.id, failure: null });
  }
}
