import { erasureFinishedCodec } from '@heynixie/log/erasure';
import type { KeyStoreTables, LogRecord, LogTables, WriteTransaction } from '@heynixie/log/records';
import { modelTranscriptOpenedCodec } from '@heynixie/models';
import { sql } from 'kysely';
import type { LoopStep } from './types';

// True when a forget other than an expiry finished after the step's claim, or when the key of the
// newest opening that the step read with its text is gone: a finish that removed the keys and then
// failed wrote no erasure.finished.
export async function probeStepCut(
  tx: WriteTransaction,
  loop: Pick<LoopStep, 'step' | 'records'>,
): Promise<boolean> {
  const records = tx.$extendTables<LogTables>();

  const finished = await records
    .selectFrom('records')
    .select('sequence')
    .where('sequence', '>', loop.step.input.startSequence)
    .where('kind', '=', erasureFinishedCodec.kind)
    .where(sql`json_extract(payload, '$.kind')`, '!=', 'expiry')
    .limit(1)
    .executeTakeFirst();

  if (finished !== undefined) {
    return true;
  }

  const opening = await records
    .selectFrom('records')
    .select(['sequence', 'key_id'])
    .where('thread', '=', loop.step.input.taskID)
    .where('kind', '=', modelTranscriptOpenedCodec.kind)
    .orderBy('sequence', 'desc')
    .limit(1)
    .executeTakeFirst();

  if (opening === undefined || opening.key_id === null) {
    return false;
  }

  if (!isReadOpening(loop.records, opening.sequence)) {
    return false;
  }

  const held = await loop.step.run.context.log.writer.keys
    .$extendTables<KeyStoreTables>()
    .selectFrom('record_keys')
    .select('key_id')
    .where('key_id', '=', opening.key_id)
    .executeTakeFirst();

  return held === undefined;
}

// An opening that a forget had shredded before the step read it holds no text the step could send,
// and the step opens a new transcript in its place.
function isReadOpening(records: readonly LogRecord[], sequence: number): boolean {
  return records.some(
    (record) => record.sequence === sequence && record.erasable.status === 'readable',
  );
}
