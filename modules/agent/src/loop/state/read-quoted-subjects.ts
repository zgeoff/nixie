import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { FILE_SUBJECT_TYPE } from '../../words/constants.ts';
import type { SentIDs } from '../turn/types.ts';
import type { LoopScope } from '../types.ts';

const REFERENCES = z.array(z.object({ type: z.string(), id: z.string() }));

// Every subject that a request quotes, once each: what its records copy or quote, the files whose
// picture or name it shows, and what its other words quote.
export async function readQuotedSubjects(
  tx: ReadTx<LoopScope>,
  threadID: string,
  sentIDs: SentIDs,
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

  const files = sentIDs.files.map((id) => ({ type: FILE_SUBJECT_TYPE, id }));

  return [
    ...new Map(
      [...references, ...files, ...sentIDs.quoted].map((reference) => [
        JSON.stringify(reference),
        reference,
      ]),
    ).values(),
  ];
}
