import type { Failure } from '../types.ts';
import type { Target } from './parse-target.ts';

// A daemon as the gateway lists it.
interface ListedDaemon {
  readonly name: string;
  readonly state: string;
}

// Why none of the machines answered, from the first daemon that isn't up, or null when each is up. A
// daemon that the gateway doesn't name at all counts as missing.
export function pickDaemonNotUp(
  daemons: readonly ListedDaemon[],
  targets: readonly Target[],
): Failure | null {
  for (const target of targets) {
    const state = daemons.find((daemon) => daemon.name === target.daemon)?.state ?? 'missing';

    if (state !== 'up') {
      return { kind: 'refused', canClear: state === 'down', reason: `daemon_${state}` };
    }
  }

  return null;
}
