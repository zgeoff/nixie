import { match } from 'ts-pattern';
import type { InboxID, LiveEvent } from '../../system/types.ts';
import type { LiveTurn } from './types.ts';

// The open turn of each inbox after the event. The stream tells of each turn that is still open, and
// of its wait, right after it opens.
export function pickLiveTurns(
  current: ReadonlyMap<InboxID, LiveTurn>,
  event: LiveEvent,
): ReadonlyMap<InboxID, LiveTurn> {
  if (event.kind === 'opened') {
    return new Map();
  }

  if (event.kind !== 'preview') {
    return current;
  }

  const inboxID = event.preview.threadID;
  const turnID = current.get(inboxID)?.turnID ?? null;
  const toUpdated = (turn: LiveTurn) => new Map(current).set(inboxID, turn);

  return match(event.preview)
    .returnType<ReadonlyMap<InboxID, LiveTurn>>()
    .with({ kind: 'turn-started' }, (started) =>
      toUpdated({ turnID: started.turnID, retryWait: null }),
    )
    .with({ kind: 'turn-ended' }, () => new Map([...current].filter(([id]) => id !== inboxID)))
    .with({ kind: 'retry-wait' }, (wait) =>
      toUpdated({ turnID, retryWait: { reason: wait.reason, nextAtMs: wait.nextAtMs } }),
    )
    .with({ kind: 'model-wait' }, (wait) =>
      toUpdated({ turnID, retryWait: { waitsFor: wait.waitsFor } }),
    )
    .with({ kind: 'retry-wait-ended' }, () => toUpdated({ turnID, retryWait: null }))
    .otherwise(() => current);
}
