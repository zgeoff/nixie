import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext, VaultRowReader } from '../types';
import type { EntryKeyOpening, KeyAnswer } from './open-entry-key';
import { openEntryKey } from './open-entry-key';

export type KeyRefusal = Exclude<EntryKeyOpening['kind'], 'opened'>;

// Why what a call brings does not open the locked entry's key, or null when it opens it. Null too
// for an entry that is missing, forgotten or not locked, which the call itself answers. A call runs
// it in the transaction of its passkey check, so a refused key commits nothing of that check.
export async function readKeyRefusal(
  context: VaultContext,
  reader: VaultRowReader,
  account: string,
  answer: KeyAnswer | undefined,
): Promise<KeyRefusal | null> {
  const entry = await readEntryByAccount(reader, account);

  if (entry === undefined || entry.state === 'forgotten' || entry.is_locked === 0) {
    return null;
  }

  const opening = await openEntryKey(context, entry, answer, reader);

  return opening.kind === 'opened' ? null : opening.kind;
}
