import { sql } from 'kysely';
import { z } from 'zod';
import type { Log, LogTables } from '../types';
import { sealedOverheadBytes } from './encode-attachment';

const sizeRowsSchema = z.array(z.object({ sequence: z.int(), sealedBytes: z.int() }));

// The count of bytes of each attachment of each record, in position order, from the length of its
// sealed bytes, so a caller sizes an attachment without reading or opening it. A record with no
// attachment maps to none.
export async function readRecordAttachmentSizes(
  log: Pick<Log, 'writer'>,
  sequences: readonly number[],
): Promise<ReadonlyMap<number, readonly number[]>> {
  if (sequences.length === 0) {
    return new Map();
  }

  const db = log.writer.db.$extendTables<LogTables>();

  const read = await db
    .selectFrom('record_attachments')
    .select(['sequence', sql`length(sealed)`.as('sealedBytes')])
    .where('sequence', 'in', sequences)
    .orderBy('sequence')
    .orderBy('position')
    .execute();

  const rows = sizeRowsSchema.parse(read);

  return new Map(
    sequences.map((sequence) => [
      sequence,
      rows
        .filter((row) => row.sequence === sequence)
        .map((row) => row.sealedBytes - sealedOverheadBytes),
    ]),
  );
}
