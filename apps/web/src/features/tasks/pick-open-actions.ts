import type { OutputOf } from '@heynixie/contract';

type ActionRecord = OutputOf<'kernel.activity'>['records'][number];

export interface OpenActions {
  // What a stop cancels: a card, or a send that no try has begun.
  readonly queued: readonly ActionRecord[];

  // What runs to its end, also after a stop.
  readonly begun: readonly ActionRecord[];
}

// Splits what a task has under way by whether it has begun.
export function pickOpenActions(records: readonly ActionRecord[]): OpenActions {
  return {
    queued: records.filter((record) => !hasBegun(record)),
    begun: records.filter((record) => hasBegun(record)),
  };
}

function hasBegun(record: ActionRecord): boolean {
  if (record.result === 'asked') {
    return false;
  }

  return (
    record.sends.length === 0 ||
    record.sends.some((send) => send.state !== 'queued' && send.state !== 'waiting-answer')
  );
}
