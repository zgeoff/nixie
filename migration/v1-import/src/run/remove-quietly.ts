import { lstatSync, unlinkSync } from 'node:fs';

// Unlinks one plain file and never anything else, so a folder or link another process put at the
// path survives. A failure must not hide the refusal being returned.
export function removeQuietly(path: string): void {
  try {
    if (lstatSync(path, { throwIfNoEntry: false })?.isFile() === true) {
      unlinkSync(path);
    }
  } catch {
    process.stderr.write(`could not remove ${path}; delete it by hand\n`);
  }
}
