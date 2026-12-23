import type { JsonObject, ReadTx } from '@heynixie/kernel';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { isJsonObject } from './to-json-object.ts';

// The input of the newest tool use under the ID, or null when it would not open.
export async function readToolUseInput(
  tx: ReadTx<LoopScope>,
  records: readonly LoopRecord[],
  toolUseID: string,
): Promise<JsonObject | null> {
  const record = records.findLast(
    (candidate) => candidate.kind === 'tool-use-input' && candidate.toolUseID === toolUseID,
  );

  if (record === undefined || record.erased) {
    return null;
  }

  const opened = await tx.readPayload(record.eventID);

  const input = opened.kind === 'present' ? opened.payload['input'] : undefined;

  return isJsonObject(input) ? input : null;
}
