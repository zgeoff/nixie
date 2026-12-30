import type { OutputOf } from '@heynixie/contract';

type Hold = OutputOf<'kernel.status'>['holds'][number];

export interface Pause {
  // Whether a restore paused all of nixie. For any other pause, the hold doesn't say who asked.
  readonly isRestore: boolean;
  readonly sinceMs: number;
}

// The pause of all of nixie, from what holds it, or null while nixie runs. A restore leads, because
// it asks the user to check approvals as well.
export function pickPause(holds: readonly Hold[]): Pause | null {
  const onEverything = holds.filter((hold) => hold.subject.type === 'kernel.everything');

  if (onEverything.length === 0) {
    return null;
  }

  return {
    isRestore: onEverything.some((hold) => hold.reason === 'kernel.restored'),
    sinceMs: Math.min(...onEverything.map((hold) => hold.sinceMs)),
  };
}
