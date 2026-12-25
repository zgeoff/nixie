import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { CLIENT_KINDS } from '../constants.ts';
import type { GoogleClient, GoogleScope } from '../types.ts';

const setPayload = z.object({ clientID: z.string().min(1) });

// The client that you set, or null for none.
export async function readClient(
  tx: Pick<ReadTx<GoogleScope>, 'db' | 'readPayload'>,
): Promise<GoogleClient | null> {
  const row = await tx.db.selectFrom('google_clients').selectAll().executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const opened = await tx.readPayload(row.event_id);

  if (opened.kind !== 'present') {
    throw new Error("nixie can't read which Google client is set");
  }

  return {
    subjectID: row.subject_id,
    clientID: parseStored(CLIENT_KINDS.set, setPayload, opened.payload).clientID,
    secretRef: row.secret_ref,
  };
}
