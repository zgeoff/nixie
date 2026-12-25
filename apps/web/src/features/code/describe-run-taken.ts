import type { OutputOf } from '@heynixie/contract';

// What goes with a code run, with the files that the run wrote, or null when they did not load.
export function describeRunTaken(made: OutputOf<'files.list'> | null): string {
  if (made === null || made.next !== null) {
    return 'its output and all of its files';
  }

  return made.files.length === 0
    ? 'its output'
    : `its output and all ${String(made.files.length)} of its files`;
}
