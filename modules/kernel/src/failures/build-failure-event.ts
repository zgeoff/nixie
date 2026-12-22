import type { FailingWorker } from '../types.ts';

export type FailureChange = 'failing' | 'recovered';

// The event of a failure that starts to show, or of a shown one that cleared. It names the work in
// clear, for whoever reads the list again. The reason may quote what the work was on, so it is
// sealed, and the reason of a send goes with its action when that is forgotten.
export function buildFailureEvent(change: FailureChange, failure: FailingWorker) {
  const send = failure.send;

  const clear = {
    worker: failure.worker,
    sinceMs: failure.sinceMs,
    ...(send === undefined ? {} : { actionID: send.actionID, operation: send.operation }),
    ...(failure.untilRestart === true ? { untilRestart: true } : {}),
  };

  if (change === 'recovered') {
    return { kind: 'kernel.worker-recovered', clear } as const;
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
