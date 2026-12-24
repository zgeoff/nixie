import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { ModelsScope } from '../types.ts';

const PAYLOAD = z.object({ key: z.base64() });

export interface CopyKey {
  readonly key: Uint8Array;
}

// The key of a kept copy, or null for a request with none.
export async function readCopyKey(
  tx: ReadTx<ModelsScope>,
  requestID: string,
): Promise<CopyKey | 'damaged' | null> {
  const row = await tx.db
    .selectFrom('models_copies')
    .select('event_id')
    .where('request_id', '=', requestID)
    .where('state', '=', 'kept')
    .executeTakeFirst();

  if (row?.event_id === undefined || row.event_id === null) {
    return null;
  }

  const opened = await tx.readPayload(row.event_id);

  if (opened.kind === 'erased') {
    return null;
  }

  const parsed = opened.kind === 'present' ? PAYLOAD.safeParse(opened.payload) : null;

  return parsed?.success === true ? { key: Uint8Array.fromBase64(parsed.data.key) } : 'damaged';
}
