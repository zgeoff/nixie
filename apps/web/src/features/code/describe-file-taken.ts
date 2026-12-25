import type { OutputOf } from '@heynixie/contract';

// What goes when you forget a file that a code run wrote, with the files that the run wrote, or null
// when they did not load. The tile of the file and the question before a forget both say it.
export function describeFileTaken(made: OutputOf<'files.list'> | null): string {
  return `Forgetting a file forgets the whole code run: ${describeRunTaken(made)}.`;
}

// What goes with a code run.
export function describeRunTaken(made: OutputOf<'files.list'> | null): string {
  if (made === null || made.next !== null) {
    return 'its output and all of its files';
  }

  return made.files.length === 0
    ? 'its output'
    : `its output and all ${String(made.files.length)} of its files`;
}
