import { sql } from 'kysely';
import type { CopyMark, CopyRequest, StoreEngine } from '../types.ts';
import { splitCopy } from './split-copy.ts';

// Copies the store as it stands at one moment into two new files. Neither step uses the store's own
// connection, so the store reads and writes meanwhile. The caller makes the files appear as one.
export async function writeCopy(
  engine: Pick<StoreEngine, 'openReader' | 'openScratch'>,
  request: CopyRequest,
): Promise<CopyMark> {
  await writeWholeCopy(engine, request.dataPath);

  await using scratch = engine.openScratch();

  return await splitCopy(scratch, request);
}

// Closes its connection before the split, because an open one keeps the store's log from being
// cleared after a forget.
async function writeWholeCopy(
  engine: Pick<StoreEngine, 'openReader'>,
  dataPath: string,
): Promise<void> {
  await using reader = engine.openReader();

  await sql`vacuum into ${dataPath}`.execute(reader);
}
