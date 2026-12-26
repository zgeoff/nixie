import type { OutputOf } from '@heynixie/contract';

type Hold = OutputOf<'kernel.status'>['holds'][number];

export interface Pause {
  // Who paused all of nixie, as the banner names them.
  readonly by: 'you' | 'a restore';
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
    by: onEverything.some((hold) => hold.reason === 'kernel.restored') ? 'a restore' : 'you',
    sinceMs: Math.min(...onEverything.map((hold) => hold.sinceMs)),
  };
}
