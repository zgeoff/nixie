import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskItemRow, TaskTool, TasksScope } from '../../types.ts';
import { parseChoice } from '../choice/parse-choice.ts';
import { pickGoneActions } from '../choice/pick-gone-actions.ts';
import { renderGoneAction } from '../choice/render-gone-action.ts';
import { TASK_KINDS } from '../constants.ts';
import type { TaskParts } from '../types.ts';

interface OpenedRun {
  readonly runID: string;
  readonly threadID: string;
  readonly tools: readonly TaskTool[];
}

// Tells a run, before its other messages, what its task was given that has gone.
export async function writeToolsGone(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItemRow,
  opened: OpenedRun,
): Promise<void> {
  const gone = pickGoneActions(parseChoice(task.actions), opened.tools);

  if (gone.length === 0) {
    return;
  }

  await tx.append({
    kind: TASK_KINDS.toolGone,
    subject: { type: TASK_SUBJECT_TYPE, id: task.task_id },
    clear: { runID: opened.runID, actions: gone.map((action) => ({ ...action })) },
  });

  await parts.messages.deliver(tx.wired, opened.threadID, 'toolGone', {
    key: `gone/${opened.runID}`,
    value: { actions: gone.map((action) => renderGoneAction(action)) },
    copies: [],
    wake: false,
  });
}
