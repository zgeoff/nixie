import invariant from 'tiny-invariant';
import { writeEntrySeal } from '../lock/write-entry-seal';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';

// Locks an entry the way a lock with no passkey does, because no call seals an entry key yet: a new
// entry key seals the secret, and the lock public key seals the entry key. Give the vault a lock key
// pair and a live passkey's copy first. It returns the key store ID of the sealed entry key.
export async function seedSealedEntry(context: VaultContext, account: string): Promise<string> {
  const sealed = await writeEntrySeal(context, { account, guard: () => Promise.resolve(true) });

  invariant(sealed.kind === 'locked', `the entry is sealed, not ${sealed.kind}`);

  const entry = await readEntryByAccount(context.log.writer.db, account);

  invariant(
    entry !== undefined && entry.entry_key_id !== null,
    'the sealed entry names its entry key',
  );

  return entry.entry_key_id;
}
