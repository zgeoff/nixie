import type { WriteTx } from '@heynixie/core';
import { FORGET_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { toThreadID } from '../to-thread-id.ts';
import type { EraseTranscript, TaskForgottenOpen } from '../types.ts';
import type { LiveTurns } from './build-live-turns.ts';

export interface TaskForgetPorts {
  readonly eraseTranscript: EraseTranscript;
  readonly turns: LiveTurns;
}

// Withdraws the task's waiting calls and erases its words, every copy of them, and its transcript. A turn of its thread that is
// still running writes on after this commit, so the forget leaves a marker for cleanup, which erases
// the thread again until that turn ends, or until a restart ends the process that ran it.
export function writeTaskForget(tx: WriteTx, ports: TaskForgetPorts, taskID: string): void {
  tx.withdrawHolds({ taskID });
  tx.erase({ subject: { type: TASK_SUBJECT_TYPE, id: taskID } });
  ports.eraseTranscript(tx, toThreadID(taskID));

  if (!ports.turns.has(taskID)) {
    return;
  }

  const open: TaskForgottenOpen = { bootID: ports.turns.bootID };

  tx.append({
    kind: 'tasks.forgotten',
    subject: { type: FORGET_SUBJECT_TYPE, id: taskID },
    open: { ...open },
    payload: {},
  });
}
