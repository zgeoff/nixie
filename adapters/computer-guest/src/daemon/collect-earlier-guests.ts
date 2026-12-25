import type { RunningProcess } from '../desktop/types.ts';

// The guests that still run beside this one: the same program, started the same way by the same
// user.
export function collectEarlierGuests(
  processes: readonly RunningProcess[],
  ownPID: number,
): readonly number[] {
  const own = processes.find((process) => process.pid === ownPID);

  return processes
    .filter(
      (process) =>
        process.pid !== ownPID &&
        process.uid === own?.uid &&
        process.argv[1] === own.argv[1] &&
        process.argv[2] === own.argv[2],
    )
    .map((process) => process.pid);
}
