import { toBroughtReach } from '@heynixie/kernel';
import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import { pickCappedLimits } from '../../limits/pick-capped-limits.ts';
import { readLimitSettings } from '../../settings/read-limit-settings.ts';
import type { RunMeter, TaskLimits, TasksScope } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickGivenOperations } from '../choice/pick-given-operations.ts';
import { pickRunOperations } from '../choice/pick-run-operations.ts';
import { pickServerUses } from '../choice/pick-server-uses.ts';
import { pickStandingUses } from '../choice/pick-standing-uses.ts';
import { readHeldUses } from '../choice/read-held-uses.ts';
import { TASK_KINDS } from '../constants.ts';
import { readTaskTools } from '../read-task-tools.ts';
import type { StartedBy, TaskItem, TaskParts } from '../types.ts';
import { writeRunHeld } from './write-run-held.ts';
import { writeToolsGone } from './write-tools-gone.ts';

interface RunStart {
  readonly threadID: string;

  // null for a run that a message or the task's own making starts.
  readonly startedBy: StartedBy | null;
}

// Begins the task's next run on its thread, with what the task was given and the limits in force now,
// and returns the run's ID. A dollar limit needs a price, so a run that has one and no price opens held,
// as does any run while the user's limits can't be read.
export async function writeRunOpened(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  start: RunStart,
): Promise<string> {
  const threadID = start.threadID;
  const definition = task.definition;

  const settings = await readLimitSettings(tx);

  const asked = { turns: definition.limits.turns, dollars: definition.limits.dollars };
  const limits = settings === null ? asked : pickCappedLimits(asked, settings);

  const allowed = await parts.work.readAllowed(tx.wired, threadID);

  invariant(allowed !== null, 'a run opens on a thread that nixie knows');

  const tools = readTaskTools(parts);
  const actions = pickActionNames(definition);
  const serverUses = pickServerUses(actions, tools);

  const operations = pickRunOperations(
    {
      actions,
      isOngoing: task.is_ongoing === 1,
      kept: [
        ...pickGivenOperations(tools, actions),
        ...(parts.options.listContextOperations?.() ?? []),
        ...serverUses.map((limit) => toBroughtReach(limit.type)),
      ],
    },
    [...allowed.operations, ...allowed.triggers],
  );

  const run = tx.newSubject(RUN_SUBJECT_TYPE);
  const maxActions = pickStandingUses(definition.limits.uses, tools, actions);

  await parts.work.begin(tx.wired, threadID, {
    run,
    operations,
    onlyUses: [...serverUses, ...(await readHeldUses(tx, parts, definition))],
    ...(Object.keys(maxActions).length === 0 ? {} : { maxActions }),
  });

  await tx.append({
    kind: TASK_KINDS.runOpened,
    subject: run,
    clear: {
      taskID: task.task_id,
      threadID,
      limits: { ...limits },
      startedBy: start.startedBy === null ? null : { ...start.startedBy },
    },
  });

  await writeToolsGone(tx, parts, task, { runID: run.id, threadID, tools });

  const meter =
    settings === null ? 'limits-damaged' : await readPriceMeter(tx, parts, task, limits);

  if (meter !== null) {
    await tx.append({ kind: TASK_KINDS.limitReached, subject: run, clear: { meter } });

    await writeRunHeld(tx, parts, task, { runID: run.id, failure: null });
  }

  return run.id;
}

async function readPriceMeter(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  limits: Pick<TaskLimits, 'dollars'>,
): Promise<Extract<RunMeter, 'no-price'> | null> {
  if (limits.dollars === null) {
    return null;
  }

  const isPriced = await parts.options.hasPrices(tx.wired, task.definition.model);

  return isPriced ? null : 'no-price';
}
