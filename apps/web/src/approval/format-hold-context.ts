import type { Hold } from '../types.ts';

// Which task made the held call, by the name the owner sees in Tasks, from nixie's own record; null
// for a call made outside a task.
export function formatHoldContext(context: Hold['context']): string | null {
  const onSchedule = context.jobID === null ? '' : ', on its schedule';

  if (context.taskID === null) {
    return context.jobID === null ? null : 'A scheduled task asked for it.';
  }

  return context.taskName === null
    ? `A task that was since forgotten asked for it${onSchedule}.`
    : `The task “${context.taskName}” asked for it${onSchedule}.`;
}
