import type { OutputOf } from '@heynixie/contract';

type Hold = OutputOf<'kernel.status'>['holds'][number];

export interface Pause {
  // Who paused all of nixie, as the banner names them.
  readonly by: 'you' | 'a restore' | 'a limit';
  readonly sinceMs: number;

  // Whether a resume lifts the pause. A feature's own hold, such as a limit, stays after it.
  readonly canResume: boolean;
}

const KERNEL_REASONS = new Set(['kernel.paused', 'kernel.restored']);

// The pause of all of nixie, from what holds it, or null while nixie runs. A restore leads, because
// it asks the user to check approvals as well.
export function pickPause(holds: readonly Hold[]): Pause | null {
  const onEverything = holds.filter((hold) => hold.subject.type === 'kernel.everything');

  if (onEverything.length === 0) {
    return null;
  }

  const reasons = new Set(onEverything.map((hold) => hold.reason));

  return {
    by: pickHolder(reasons),
    sinceMs: Math.min(...onEverything.map((hold) => hold.sinceMs)),
    canResume: [...reasons].some((reason) => KERNEL_REASONS.has(reason)),
  };
}

function pickHolder(reasons: ReadonlySet<string>): Pause['by'] {
  if (reasons.has('kernel.restored')) {
    return 'a restore';
  }

  return reasons.has('kernel.paused') ? 'you' : 'a limit';
}
