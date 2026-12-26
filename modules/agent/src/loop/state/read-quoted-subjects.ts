import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import type { SentIDs } from '../turn/types.ts';
import type { LoopScope } from '../types.ts';

const REFERENCES = z.array(z.object({ type: z.string(), id: z.string() }));

// Every subject that a request quotes, once each: what its records copy or quote, and the files whose
// picture or name it shows. fileType is the type of a file's subject, or null for a nixie that keeps none.
export async function readQuotedSubjects(
  tx: ReadTx<LoopScope>,
  threadID: string,
  sentIDs: SentIDs,
  fileType: string | null,
): Promise<readonly SubjectRef[]> {
  const rows = await tx.db
    .selectFrom('agent_records')
    .select(['event_id', 'references_json'])
    .where('thread_id', '=', threadID)
    .where('references_json', '!=', '[]')
    .execute();

  const references = rows
    .filter((row) => sentIDs.records.has(row.event_id))
    .flatMap((row) => REFERENCES.parse(JSON.parse(row.references_json)));

  const files = fileType === null ? [] : sentIDs.files.map((id) => ({ type: fileType, id }));

  return [
    ...new Map(
      [...references, ...files].map((reference) => [JSON.stringify(reference), reference]),
    ).values(),
  ];
}
