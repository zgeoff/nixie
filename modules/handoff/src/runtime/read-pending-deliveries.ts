import type { LogTables } from '@heynixie/log/records';
import { parseJSONObject } from '@heynixie/log/records';
import type { Kysely } from 'kysely';
import { buildSentStepKey } from '../record/build-sent-step-key';
import { deliverySentCodec } from '../record/delivery-sent-codec';
import { reminderTakenCodec } from '../record/reminder-taken-codec';
import type { TakenOccurrence } from '../types';

// The occurrences the working copy took over that no destination has answered yet, oldest first.
export async function readPendingDeliveries(
  db: Kysely<unknown>,
): Promise<readonly TakenOccurrence[]> {
  const records = db.$extendTables<LogTables>();

  const taken = await records
    .selectFrom('records')
    .select('payload')
    .where('kind', '=', reminderTakenCodec.kind)
    .orderBy('sequence')
    .execute();

  const sent = await records
    .selectFrom('records')
    .select('step_key')
    .where('kind', '=', deliverySentCodec.kind)
    .execute();

  const sentKeys = new Set(sent.map((row) => row.step_key));

  return taken
    .map((row) => reminderTakenCodec.decode(parseJSONObject(row.payload)))
    .filter((occurrence) => !sentKeys.has(buildSentStepKey(occurrence.key)));
}
