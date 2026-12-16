import type { Hold } from '../types.ts';

// Which task and job made the held call, from nixie's own record; null for a call made outside a
// task.
export function formatHoldContext(context: Hold['context']): string | null {
  if (context.taskID === null) {
    return context.jobID === null ? null : `Job ${context.jobID} asked for it.`;
  }

  return context.jobID === null
    ? `Task ${context.taskID} asked for it.`
    : `Task ${context.taskID} asked for it, in job ${context.jobID}.`;
}
