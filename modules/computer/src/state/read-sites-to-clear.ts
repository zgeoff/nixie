import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { COMPUTER_KINDS } from '../constants.ts';
import type { ComputerScope } from '../types.ts';

export interface SitesToClear {
  readonly clearingIDs: readonly string[];
  readonly origins: readonly string[];
}

const noted = z.object({ origins: z.array(z.string()) });

// The sites whose sign-ins the next opening of the desktop takes out of the browser.
export async function readSitesToClear(tx: ReadTx<ComputerScope>): Promise<SitesToClear> {
  const rows = await tx.db.selectFrom('computer_sites_to_clear').selectAll().execute();
  const payloads = await tx.readPayloads(rows.map((row) => row.event_id));

  const origins = [...payloads.values()].flatMap((opened) =>
    opened.kind === 'present'
      ? parseStored(COMPUTER_KINDS.siteNoted, noted, opened.payload).origins
      : [],
  );

  return { clearingIDs: rows.map((row) => row.clearing_id), origins: [...new Set(origins)] };
}
