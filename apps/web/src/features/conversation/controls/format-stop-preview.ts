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
      ? 'Nothing was queued when this list loaded.'
      : `When this list loaded, ${formatActionCount(queued.length)} queued — ${queued.join(', ')}.`,
    'Stop cancels listed actions that are still queued. It also cancels later approvals for this conversation that are still waiting to run.',
    ...(started.length === 0
      ? []
      : [`Already started, so it runs to its outcome: ${started.join(', ')}.`]),
  ];
}

function formatActionCount(count: number): string {
  return `${String(count)} ${count === 1 ? 'action was' : 'actions were'}`;
}
