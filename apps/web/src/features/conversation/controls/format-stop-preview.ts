import type { ActionRecord } from '../../../system/activity/types.ts';

// What a stop cancels, and what has begun and runs to its end, from the open actions.
export function formatStopPreview(
  records: readonly ActionRecord[],
  approvals: readonly string[] = [],
): readonly string[] {
  const pending = records.flatMap((record) =>
    record.sends
      .filter((send) => send.outcome === 'pending')
      .map((send) => ({ operation: record.operation, isQueued: send.state === 'queued' })),
  );

  const queued = [
    ...pending.filter((send) => send.isQueued).map((send) => send.operation),
    ...approvals,
  ];

  const started = pending.filter((send) => !send.isQueued).map((send) => send.operation);

  return [
    queued.length === 0
      ? 'The stop cancels no queued action.'
      : `The stop cancels ${formatActionCount(queued.length)} not yet started: ${queued.join(', ')}.`,
    ...(started.length === 0
      ? []
      : [`Already started, so it runs to its outcome: ${started.join(', ')}.`]),
  ];
}

function formatActionCount(count: number): string {
  return `${String(count)} ${count === 1 ? 'action' : 'actions'}`;
}
