import { sql } from 'kysely';
import { removeKeyIDs } from '../key/remove-key-ids';
import { withWriteTransaction } from '../record/with-write-transaction';
import { writeRecordsInTransaction } from '../record/write-records-in-transaction';
import type { LogTables } from '../types';
import type { ErasureEffects } from './erasure-effects';
import { erasureFinishedCodec } from './erasure-finished-codec';
import type { OpenErasure } from './read-open-erasures';
import type { ErasureEntry, ErasureLogContext } from './types';

// Writes erasure.finished once: a repeat after a crash finds the record and writes nothing. Before
// it writes, it removes the keys of any record that the target gained since the last scan, in the
// same transaction, so no write can land between that scan and the finish.
export function writeErasureFinished(
  context: ErasureLogContext & {
    readonly effects: Pick<
      ErasureEffects,
      'writeBackupFloor' | 'invalidateTranscripts' | 'reachFaultPoint'
    >;
  },
  erasure: OpenErasure,
  entry: Pick<ErasureEntry, 'writeFinished' | 'readLateKeyIDs'>,
): Promise<void> {
  const started = erasure.started;

  return withWriteTransaction(context.log.writer, async (tx) => {
    const existing = await tx
      .$extendTables<LogTables>()
      .selectFrom('records')
      .select('sequence')
      .where('kind', '=', 'erasure.finished')
      .where(sql`json_extract(payload, '$.erasureID')`, '=', started.erasureID)
      .executeTakeFirst();

    if (existing !== undefined) {
      return;
    }

    const late = await entry.readLateKeyIDs(
      tx,
      { kind: started.kind, targetID: started.targetID, version: started.version },
      started.capture,
    );

    if (late.length > 0) {
      await removeKeyIDs(context.log, late);
    }

    // a tool can copy the target's text into a transcript on any thread
    if (started.kind !== 'expiry') {
      await context.effects.invalidateTranscripts(tx);
    }

    if (NIXIE_TEST_BUILD) {
      await context.effects.reachFaultPoint('erasure.transcripts_invalidated', started.erasureID);
    }

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: 'erasure.finished',
        definitions: context.definitions(),
        ...(erasure.thread === null ? {} : { thread: erasure.thread }),
        payload: erasureFinishedCodec.encode({
          erasureID: started.erasureID,
          kind: started.kind,
          targetID: started.targetID,
          shortID: started.shortID,
          by: started.by,
          removedKeys: started.keyCount,
        }),
      },
    ]);

    await entry.writeFinished(tx, {
      target: { kind: started.kind, targetID: started.targetID, version: started.version },
      removedKeys: started.keyCount,
    });

    await context.effects.writeBackupFloor(tx);
  });
}
