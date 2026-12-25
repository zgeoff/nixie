import { toBroughtReach } from '@heynixie/kernel';
import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { TaskTool, TasksScope } from '../../types.ts';
import { pickGivenChoice } from '../choice/pick-given-choice.ts';
import { pickGivenOperations } from '../choice/pick-given-operations.ts';
import { pickHeldUses } from '../choice/pick-held-uses.ts';
import { pickRunOperations } from '../choice/pick-run-operations.ts';
import { pickServerUses } from '../choice/pick-server-uses.ts';
import { readTaskTools } from '../read-task-tools.ts';
import type { TaskItem, TaskParts } from '../types.ts';

interface RunOnThread {
  readonly run: SubjectRef;
  readonly threadID: string;
}

// Begins a run on its thread, held to what the task was given and to what nixie has now, and returns
// the tools that nixie has.
export async function writeRunBegun(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  on: RunOnThread,
): Promise<readonly TaskTool[]> {
  const threadID = on.threadID;
  const definition = task.definition;

  const allowed = await parts.work.readAllowed(tx.wired, threadID);

  invariant(allowed !== null, 'a run opens on a thread that nixie knows');

  const tools = readTaskTools(parts);
  const choice = pickGivenChoice(definition, parts.options.settingTools);
  const serverUses = pickServerUses(choice.names, tools);

  // A task without memory has no prompt part that reads it.
  const contextOperations = (parts.options.listContextOperations?.() ?? []).filter(
    (operation) => !choice.without.includes(operation),
  );

  const operations = pickRunOperations(
    {
      ...choice,
      isOngoing: task.is_ongoing === 1,
      kept: [
        ...pickGivenOperations(tools, choice),
        ...contextOperations,
        ...serverUses.map((limit) => toBroughtReach(limit.type)),
      ],
    },
    [...allowed.operations, ...allowed.triggers],
  );

  // A run takes a limit only for an operation it has.
  const maxActions = Object.fromEntries(
    Object.entries(parts.options.maxActions ?? {}).filter(([name]) => operations.includes(name)),
  );

  await parts.work.begin(tx.wired, threadID, {
    run: on.run,
    operations,
    onlyUses: [...serverUses, ...pickHeldUses(parts, definition)],
    maxActions,
  });

  return tools;
}
