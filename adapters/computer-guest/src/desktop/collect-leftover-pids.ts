import { collectDesktopPIDs } from './collect-desktop-pids.ts';
import type { RunningProcess } from './types.ts';

export interface GuestIdentity {
  readonly pid: number;

  // the accounts that run nothing but the desktop
  readonly desktopUIDs: readonly number[];
}

// Collects what an earlier guest left, for a guest that has started no process yet: any guest that
// runs the same command as this one, and every process of the desktop.
export function collectLeftoverPIDs(
  processes: readonly RunningProcess[],
  guest: GuestIdentity,
): readonly number[] {
  const own = processes.find((process) => process.pid === guest.pid);

  const earlierGuests = processes.filter(
    (process) =>
      own !== undefined &&
      process.pid !== own.pid &&
      process.uid === own.uid &&
      Bun.deepEquals(process.argv, own.argv),
  );

  return [
    ...earlierGuests.map((process) => process.pid),
    ...collectDesktopPIDs(processes, guest.desktopUIDs),
  ];
}
