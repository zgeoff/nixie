import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copyCombinedV1Import } from '../copy-combined-v1-import.ts';

// Both tests need the shared import. Prepare it before the rules test can run two imports.
const folder = mkdtempSync(join(tmpdir(), 'v1-cli-copy-'));

try {
  await copyCombinedV1Import(folder);
} finally {
  rmSync(folder, { recursive: true, force: true });
}

export { copyCombinedV1Import } from '../copy-combined-v1-import.ts';
