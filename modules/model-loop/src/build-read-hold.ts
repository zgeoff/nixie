import type { EventEnvelope, EventQuery, Hold } from '@heynixie/core';
import type { HoldState, ReadHold } from './types.ts';

export interface HoldView {
  readonly holds: () => readonly Hold[];
  readonly history: (query: EventQuery) => readonly EventEnvelope[];
}

// Reads a hold from what core shows every host: the pending holds, and the settlement event, whose
// envelope keeps the verdict and the outcome after its payload is erased. A hold with neither was
// withdrawn, because forgetting its call removed it before the owner decided.
export function buildReadHold(host: () => HoldView | null): ReadHold {
  return (holdID) => {
    const view = host();

    if (view === null) {
      return { kind: 'unavailable' };
    }

    try {
      if (view.holds().some((hold) => hold.holdID === holdID)) {
        return { kind: 'pending' };
      }

      const settled = view
        .history({ subject: { type: 'hold', id: holdID }, limit: 10 })
        .find((envelope) => envelope.kind === 'core.settled');

      return settled === undefined ? { kind: 'withdrawn' } : pickSettledState(settled);
    } catch {
      return { kind: 'unavailable' };
    }
  };
}

function pickSettledState(envelope: EventEnvelope): HoldState {
  const verdict = envelope.open?.['verdict'];
  const outcome = envelope.open?.['outcome'];

  if (verdict === 'reject') {
    return { kind: 'rejected' };
  }

  if (outcome === 'done' || outcome === 'failed' || outcome === 'invalid' || outcome === 'denied') {
    return { kind: 'approved', outcome };
  }

  return { kind: 'unavailable' };
}
