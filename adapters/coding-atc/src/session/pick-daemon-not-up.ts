import type { Failure } from '../types.ts';
import type { Target } from './parse-target.ts';

// A daemon as the gateway lists it.
interface ListedDaemon {
  readonly name: string;
  readonly state: string;
}

// Why none of the machines answered, from the first one, or null when a machine is up. A daemon that
// the gateway doesn't name at all counts as missing.
export function pickDaemonNotUp(
  daemons: readonly ListedDaemon[],
  targets: readonly Target[],
): Failure | null {
  const states = targets.map(
    (target) => daemons.find((daemon) => daemon.name === target.daemon)?.state ?? 'missing',
  );

  const [first] = states;

  return first === undefined || states.includes('up')
    ? null
    : { kind: 'refused', canClear: states.includes('down'), reason: `daemon_${first}` };
}
