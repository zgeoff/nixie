import type { LogRecord, LogTables } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import type { SharedProposal } from '@heynixie/proposals';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';
import { actionProposedCodec } from './action-proposed-codec';
import type { ActionHandlerDeps } from './make-action-proposal-handler';

const bodyIDSchema = z.object({ proposalID: z.string() });

// The record that holds each row's body, keyed by the row's created sequence. The body record
// follows the one that created the row, and names the row's ID.
export async function readProposedRecords(
  deps: Pick<ActionHandlerDeps, 'log'>,
  db: Kysely<unknown>,
  rows: readonly SharedProposal[],
): Promise<ReadonlyMap<number, LogRecord>> {
  if (rows.length === 0) {
    return new Map();
  }

  const found = await db
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select(['sequence', 'payload'])
    .where('kind', '=', actionProposedCodec.kind)
    .where(
      sql`json_extract(payload, '$.proposalID')`,
      'in',
      rows.map((row) => row.id),
    )
    .execute();

  const read = await readRecords(
    { ...deps.log, writer: { ...deps.log.writer, db } },
    { afterSequence: 0, sequences: found.map((entry) => entry.sequence), limit: found.length },
  );

  const bySequence = new Map(read.map((entry) => [entry.record.sequence, entry.record]));

  const sequenceByID = new Map(
    found.map((entry) => [
      bodyIDSchema.parse(JSON.parse(entry.payload)).proposalID,
      entry.sequence,
    ]),
  );

  return new Map(
    rows.flatMap((row) => {
      const sequence = sequenceByID.get(row.id);
      const record = sequence === undefined ? undefined : bySequence.get(sequence);

      return record === undefined ? [] : [[row.createdSequence, record] as const];
    }),
  );
}
