import type { CallContext } from '@heynixie/core';

// The files a caller sees: a task's own, a scheduled job's own, or the conversation's when the
// client carries no context. Only the distribution sets the context, so no input can claim one.
export function pickScope(context: CallContext): string {
  if (context.taskID !== undefined) {
    return `task/${context.taskID}`;
  }

  return context.jobID === undefined ? 'conversation' : `job/${context.jobID}`;
}
