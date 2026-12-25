import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { wordsPayload } from '../record/words-payload.ts';
import type { CodingScope, SessionRow } from '../types.ts';

export interface SessionWords {
  readonly name: string;

  // Null for a session that nixie only found.
  readonly brief: string | null;
}

// Each session's name and brief under its ID. One whose words can't be opened reads as unnamed.
export async function readSessionWords(
  tx: ReadTx<CodingScope>,
  rows: readonly Pick<SessionRow, 'session_id' | 'words_event_id'>[],
): Promise<ReadonlyMap<string, SessionWords>> {
  const payloads = await tx.readPayloads(rows.map((row) => row.words_event_id));

  return new Map(
    rows.map((row) => {
      const read = payloads.get(row.words_event_id);

      const words =
        read?.kind === 'present'
          ? parseStored('coding.words', wordsPayload, read.payload)
          : { name: 'a session with no name' };

      return [row.session_id, { name: words.name, brief: words.brief ?? null }];
    }),
  );
}
