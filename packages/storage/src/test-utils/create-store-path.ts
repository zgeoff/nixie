import { onTestFinished } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A database path inside a fresh temp folder that is removed when the test finishes.
export function createStorePath(): string {
  const folder = mkdtempSync(join(tmpdir(), 'storage-suite-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return join(folder, 'store.db');
}
