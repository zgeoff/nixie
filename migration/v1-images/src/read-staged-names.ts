import type { EventLog } from '@heynixie/events';
import type { ImageImportName } from '@heynixie/images/import';
import type { ReadTransaction } from '@heynixie/storage';
import { z } from 'zod';
import type { V1Mark } from './types.ts';

// A null name took the one before away.
const nameFields = z.object({ name: z.string().nullable() });
const namePayload = z.object({ fields: nameFields });

// The newest name of each image, by its v1 ID. An image whose newest name v1 forgot, or that has none,
// has no entry.
export async function readStagedNames(
  tx: ReadTransaction,
  log: EventLog,
  names: readonly V1Mark[],
  eventIDOf: (sequence: number) => string,
): Promise<ReadonlyMap<string, ImageImportName>> {
  const staged = new Map<string, ImageImportName>();

  for (const mark of names) {
    const sourceEventID = eventIDOf(mark.sequence);

    const read = await log.readPayload(tx, sourceEventID);

    const payload = read.kind === 'present' ? read.payload : null;
    const parsed = namePayload.safeParse(payload);
    const text = parsed.success ? parsed.data.fields.name : null;

    if (text === null) {
      staged.delete(mark.imageID);
    } else {
      staged.set(mark.imageID, { text, atMs: mark.atMs, sourceEventID });
    }
  }

  return staged;
}
