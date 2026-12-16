import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import { parseStartTaskInput } from '../inputs/parse-start-task-input.ts';
import { parseToolsColumn } from '../state/parse-tools-column.ts';
import type {
  StartTaskInput,
  StartTaskOutput,
  TaskStartedOpen,
  TaskStartedPayload,
  ToolSpec,
} from '../types.ts';
import { pickTaskTools } from './pick-task-tools.ts';

// A start that repeats the name and the brief of a running task returns that task, so a model that
// asks twice in one answer, or asks again before the first report, starts the work once.
export function buildStartTask(
  tools: readonly ToolSpec[],
): Operation<StartTaskInput, StartTaskOutput> {
  const available = tools.map((tool) => tool.name);

  return operation<StartTaskInput, StartTaskOutput>({
    parse: parseStartTaskInput,
    run(tx, input) {
      const picked = pickTaskTools(input.tools, available);

      if (picked.kind === 'unknown-tools') {
        return picked;
      }

      const nameDigest = tx.fingerprint(input.name);
      const briefDigest = tx.fingerprint(input.brief);

      const running = tx.get(
        `SELECT task_id, tools FROM tasks_items
          WHERE name_digest = ? AND brief_digest = ? AND state = 'running' AND job_id IS NULL`,
        nameDigest,
        briefDigest,
      );

      const runningID = running?.['task_id'];
      const runningTools = running?.['tools'];

      if (typeof runningID === 'string' && typeof runningTools === 'string') {
        return {
          kind: 'started',
          taskID: runningID,
          tools: parseToolsColumn(runningTools),
          isRepeat: true,
        };
      }

      const taskID = tx.newID();
      const open: TaskStartedOpen = { nameDigest, briefDigest, tools: picked.tools };
      const payload: TaskStartedPayload = { name: input.name, brief: input.brief };

      tx.append({
        kind: 'tasks.started',
        subject: { type: TASK_SUBJECT_TYPE, id: taskID },
        open: { ...open, tools: [...open.tools] },
        payload: { ...payload },
      });

      return { kind: 'started', taskID, tools: picked.tools, isRepeat: false };
    },
  });
}
