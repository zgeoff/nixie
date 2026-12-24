import type { FailingWorker } from '../types.ts';

export type FailureChange = 'failing' | 'recovered';

// Names the work in clear, for whoever reads the list again, and seals the reason, which may quote
// what the work was on. Without keepsReason it leaves the reason out, for a send that stopped
// waiting before this was written and whose action may be forgotten by now.
export function buildFailureEvent(
  change: FailureChange,
  failure: FailingWorker,
  keepsReason: boolean,
) {
  const send = failure.send;

  const clear = {
    worker: failure.worker,
    sinceMs: failure.sinceMs,
    ...(send === undefined ? {} : { actionID: send.actionID, operation: send.operation }),
    ...(failure.untilRestart === true ? { untilRestart: true } : {}),
    ...(failure.needsRebuild === true ? { needsRebuild: true } : {}),
    ...(failure.notRetried === true ? { notRetried: true } : {}),
  };

  if (change === 'recovered') {
    return { kind: 'kernel.worker-recovered', clear } as const;
  }

  if (!keepsReason) {
    return { kind: 'kernel.worker-failing', clear } as const;
  }

  return {
    kind: 'kernel.worker-failing',
    clear,
    payload: { reason: failure.reason },
    ...(send === undefined
      ? {}
      : {
          references: [
            { role: 'copies', target: { type: 'kernel.action', id: send.actionID } },
          ] as const,
        }),
  } as const;
}
