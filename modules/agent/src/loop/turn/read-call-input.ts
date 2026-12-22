import type { JsonObject, ReadTx } from '@heynixie/kernel';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { isJsonObject } from './to-json-object.ts';

// The input of the newest call under the ID, or null when it would not open.
export async function readCallInput(
  tx: ReadTx<LoopScope>,
  records: readonly LoopRecord[],
  callID: string,
): Promise<JsonObject | null> {
  const record = records.findLast(
    (candidate) => candidate.kind === 'call-input' && candidate.callID === callID,
  );

  if (record === undefined || record.erased) {
    return null;
  }

  const opened = await tx.readPayload(record.eventID);

  const input = opened.kind === 'present' ? opened.payload['input'] : undefined;

  return isJsonObject(input) ? input : null;
}
