import type { ReadTx } from '@heynixie/kernel';
import { readSessionWords } from '../state/read-session-words.ts';
import { readSession } from '../state/read-session.ts';
import type { CodingScope } from '../types.ts';

export async function readSessionName(tx: ReadTx<CodingScope>, codingID: string): Promise<string> {
  const session = await readSession(tx, codingID);

  if (session === null) {
    return 'a session that nixie no longer has';
  }

  const words = await readSessionWords(tx, [session]);

  return words.get(codingID)?.name ?? 'a session with no name';
}
