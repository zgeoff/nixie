import { UnreadableEventError } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import { parseCopyKeptPayload } from './parse-copy-kept-payload.ts';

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

  return opened.kind === 'present' ? pickKey(opened.payload) : 'damaged';
}

// Read once more, a payload of another shape stays as it is, so whoever asks hears that it is damaged.
function pickKey(payload: unknown): CopyKey | 'damaged' {
  try {
    return { key: Uint8Array.fromBase64(parseCopyKeptPayload(payload).key) };
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return 'damaged';
    }

    throw error;
  }
}
