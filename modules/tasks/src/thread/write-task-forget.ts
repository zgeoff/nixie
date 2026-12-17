import type { ApplyTx, Deferred } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { toThreadID } from '../to-thread-id.ts';
import type { TaskRow, TasksScope, TranscriptEraser } from '../types.ts';
import type { LiveTurns } from './build-live-turns.ts';

export interface TaskForgetPorts {
  readonly runtime: Deferred<TranscriptEraser>;
  readonly turns: LiveTurns;
}

// A turn still running writes on after the forget commits, so the forget leaves a marker, and
// cleanup erases the thread again until that turn ends or its process stops.
export async function writeTaskForget(
  tx: ApplyTx<TasksScope, never>,
  ports: TaskForgetPorts,
  row: TaskRow,
): Promise<void> {
  if (row.run_id !== null && ['running', 'limited'].includes(row.state)) {
    await tx.stopCause({ type: RUN_SUBJECT_TYPE, id: row.run_id });
  }

  await tx.forget({ type: TASK_SUBJECT_TYPE, id: row.task_id });
  await ports.runtime.get().eraseTranscript(tx.wired, toThreadID(row.task_id));

  if (row.run_id === null || !ports.turns.has(row.task_id)) {
    return;
  }

  await tx.append({
    kind: 'tasks.forgotten',
    subject: { type: RUN_SUBJECT_TYPE, id: row.run_id },
    clear: { taskID: row.task_id, bootID: ports.turns.bootID },
  });
}
