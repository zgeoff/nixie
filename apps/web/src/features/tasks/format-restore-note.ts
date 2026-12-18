import type { OutputOf } from '@heynixie/contract';

// What the Tasks page says above its list while a restored nixie waits for the user to resume it.
export function formatRestoreNote(holds: OutputOf<'kernel.status'>['holds']): string | null {
  return holds.some((hold) => hold.reason === 'kernel.restored')
    ? 'Nixie was restored from a copy and is paused. These tasks were at work when the copy was taken, so check them before you resume.'
    : null;
}
