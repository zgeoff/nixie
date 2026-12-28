import type { WorkerContext } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';
import { collectOldCopies } from './collect-old-copies.ts';
import { COPY_KINDS, COPY_SUBJECT_TYPE } from './constants.ts';
import type { RequestCopies } from './create-request-copies.ts';
import { writeCopyEvent } from './write-copy-event.ts';

// Removes the copies that were deleted, that a crash cut or that are past the days or bytes to keep,
// with their keys. Until the user lets a restored store go on, the bytes may be the original's, so it
// ages out none, and only the records of copies that aren't there go.
export async function runCopiesUpkeep(
  copies: RequestCopies,
  context: WorkerContext<ModelsScope>,
): Promise<void> {
  const holds = await context.read((tx) => tx.readHolds());

  const isRestored = holds.some((hold) => hold.reason.kind === 'restored');

  await writeCutDropped(copies, context, isRestored);

  const rows = await context.read((tx) => tx.db.selectFrom('models_copies').selectAll().execute());

  const kept = rows.filter((row) => row.state === 'kept');

  // Whoever still writes the bytes of a dropped copy removes them, and a later round takes the record.
  const dropped = rows
    .filter((row) => row.state === 'dropped' && !copies.writing.has(row.request_id))
    .map((row) => row.request_id);

  const over = isRestored
    ? await readMissingCopies(
        copies,
        kept.map((row) => row.request_id),
      )
    : collectOldCopies(kept, copies, context.atMs);

  const failures: unknown[] = [];

  for (const requestID of [...dropped, ...over]) {
    try {
      await copies.storage.remove(requestID);

      await context.write(async (tx) => {
        await tx.dropWords({ type: COPY_SUBJECT_TYPE, id: requestID });

        await writeCopyEvent(tx, { kind: COPY_KINDS.removed, requestID });
      });
    } catch (error) {
      failures.push(error);
    }
  }

  if (failures.length > 0) {
    throw new AggregateError(
      failures,
      `${String(failures.length)} copies of requests could not be removed`,
    );
  }
}

// Whoever writes a copy names it in a write transaction too, so a copy is kept or dropped, never both.
async function writeCutDropped(
  copies: RequestCopies,
  context: WorkerContext<ModelsScope>,
  isRestored: boolean,
): Promise<void> {
  await context.write(async (tx) => {
    const staged = await tx.db
      .selectFrom('models_copies')
      .select('request_id')
      .where('state', '=', 'staged')
      .execute();

    for (const row of staged.filter((one) => !copies.writing.has(one.request_id))) {
      // The original may have kept the copy after the backup was taken, so only its note goes.
      const kind = isRestored ? COPY_KINDS.removed : COPY_KINDS.dropped;

      await writeCopyEvent(tx, { kind, requestID: row.request_id });
    }
  });
}

async function readMissingCopies(
  copies: RequestCopies,
  requestIDs: readonly string[],
): Promise<readonly string[]> {
  const missing: string[] = [];

  for (const requestID of requestIDs) {
    const sealed = await copies.storage.read(requestID);

    if (sealed === null) {
      missing.push(requestID);
    }
  }

  return missing;
}
