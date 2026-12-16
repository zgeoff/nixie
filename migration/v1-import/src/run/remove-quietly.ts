import { rmSync } from 'node:fs';

// A failed cleanup must not turn a finished import into a reported failure, or hide a refusal.
export function removeQuietly(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true });
  } catch {
    process.stderr.write(`could not remove ${path}; delete it by hand\n`);
  }
}
