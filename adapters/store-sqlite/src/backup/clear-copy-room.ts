import { statfsSync } from 'node:fs';
import { dirname } from 'node:path';
import { EVENTS_OWNER } from '@heynixie/events';
import type { UpgradeRefusal } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { sql } from 'kysely';
import { z } from 'zod';
import { pickCopyPlan } from './pick-copy-plan.ts';
import { readUpgradeCopies } from './read-upgrade-copies.ts';
import { removePartialCopies } from './remove-partial-copies.ts';
import { removeUpgradeCopy } from './remove-upgrade-copy.ts';
import type { UpgradeCopyRequest } from './types.ts';

// Removes the older copies that the new one needs the room of, or refuses with none removed.
export async function clearCopyRoom(
  store: Store,
  request: UpgradeCopyRequest,
): Promise<UpgradeRefusal | null> {
  // What a killed copy left takes room, and nothing can use it.
  removePartialCopies(request.dataPath);

  const freeBytes = (request.readFreeBytes ?? readFreeBytes)(dirname(request.dataPath));

  const dataBytes = await readDataBytes(store);

  const plan = pickCopyPlan({ dataBytes, freeBytes, copies: readUpgradeCopies(request.dataPath) });

  if (plan.kind === 'refused') {
    return {
      kind: 'refused',
      reason: 'no-room',
      detail: `the upgrade needs ${String(plan.neededBytes)} bytes free on the volume that holds the store, and ${String(freeBytes)} are free, or ${String(plan.mostFreeBytes)} without the older upgrade copies: free some room, then start again`,
    };
  }

  for (const copy of plan.removed) {
    removeUpgradeCopy(request, copy, 'no-room');
  }

  return null;
}

function readFreeBytes(folder: string): number {
  const volume = statfsSync(folder);

  return volume.bavail * volume.bsize;
}

const sizes = z.tuple([z.object({ bytes: z.number() })]);

// A copy leaves out the pages that the store no longer uses.
function readDataBytes(store: Store): Promise<number> {
  return store.withReadTransaction(async (tx) => {
    const read = await sql`
      SELECT (pages.page_count - free.freelist_count) * size.page_size AS bytes
      FROM pragma_page_count AS pages, pragma_freelist_count AS free, pragma_page_size AS size
    `.execute(EVENTS_OWNER.toTables(tx));

    const [row] = sizes.parse(read.rows);

    return row.bytes;
  });
}
