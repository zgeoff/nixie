import type { RunningProcess } from './types.ts';

// Collects the processes of the accounts that run nothing but the desktop.
export function collectDesktopPIDs(
  processes: readonly RunningProcess[],
  desktopUIDs: readonly number[],
): readonly number[] {
  return processes
    .filter((process) => desktopUIDs.includes(process.uid))
    .map((process) => process.pid);
}
