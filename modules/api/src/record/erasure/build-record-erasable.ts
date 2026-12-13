import { readImportedImageKeyIDs, readRecordImageUUIDs } from '@heynixie/connectors/image';
import type { Erasable } from '@heynixie/log/erasure';
import type { LogIndexErasure } from '@heynixie/memory';
import { readPlaceIDOfForget } from '@heynixie/policy/place';
import type { APIContext, APITables } from '../../types';
import { buildTransactionContext } from '../../utils/build-transaction-context';
import { readPlaceKeyIDs } from '../read-place-key-ids';
import { readLegacyOpenRecordForgets } from './read-legacy-open-record-forgets';
import { startRecordErasure } from './start-record-erasure';

export interface RecordErasureRequest {
  readonly sequence: number;

  // the thread that the caller names; null for a child, whose caller names none
  readonly thread: string | null;

  // starts from a forget that an earlier release began and never ended
  readonly isResuming?: boolean;
}

// The record's runner methods. A forget captures the key of the record, of its place's records, of
// the start calls that hold its brief, and of what a screen click or an image offer shows. Its
// children include images it holds and device results that copy it.
export function buildRecordErasable(
  context: APIContext,
  logIndex: LogIndexErasure,
  removeFiles: (sequence: number) => Promise<void> = () => Promise.resolve(),
): Erasable<RecordErasureRequest> {
  return {
    start: (tx, request) => startRecordErasure(tx, context, request),
    hide: async (target) => {
      await logIndex.removeRecords([Number(target.targetID)]);

      await removeFiles(Number(target.targetID));
    },
    readChildren: async (tx, target) => {
      const images = await readRecordImageUUIDs(tx, Number(target.targetID));

      const copies = await tx
        .$extendTables<APITables>()
        .selectFrom('device_content_copies')
        .select('result_sequence')
        .where('source_sequence', '=', Number(target.targetID))
        .execute();

      return [
        ...images.map((image) => ({ kind: 'image' as const, targetID: image, version: null })),
        ...copies.map((row) => ({
          kind: 'record' as const,
          targetID: String(row.result_sequence),
          version: null,
        })),
      ];
    },
    readLateKeyIDs: async (tx, target, capture) => {
      const log = buildTransactionContext(context, tx).log;
      const keyIDs = 'ids' in capture.keys ? capture.keys.ids : [];

      const placeID = await readCapturedPlaceID(log, target.targetID, capture.placeID, keyIDs);

      const placeKeyIDs = placeID === null ? [] : await readPlaceKeyIDs(log, placeID);

      const importedKeyIDs = await readImportedImageKeyIDs(tx, Number(target.targetID));

      return [...new Set([...placeKeyIDs, ...importedKeyIDs])];
    },
    toRequest: (target) => ({ sequence: Number(target.targetID), thread: null }),
    cleanIndexes: async (target) => {
      await logIndex.removeRecords([Number(target.targetID)]);
      await logIndex.removeShredded();

      await removeFiles(Number(target.targetID));
    },
    readLegacyOpen: () => readLegacyOpenRecordForgets(context),
  };
}

// The place a forget captured, or null when it captured none. A forget that stored no place ID, such
// as one an earlier release began, takes its place from the record or the open records it captured.
function readCapturedPlaceID(
  log: Parameters<typeof readPlaceIDOfForget>[0],
  targetID: string,
  captured: string | null | undefined,
  keyIDs: readonly string[],
): Promise<string | null> {
  if (captured !== undefined) {
    return Promise.resolve(captured);
  }

  return readPlaceIDOfForget(log, Number(targetID), keyIDs);
}
