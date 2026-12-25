import { ENTRY_KINDS, ENTRY_SUBJECT_TYPE } from '../constants.ts';
import type { Entry, VaultWriteTx } from '../types.ts';

type EntryChange = Partial<Pick<Entry, 'groupID' | 'isPending' | 'nextRef' | 'refs' | 'sites'>>;

// Writes what changed of an entry. Each change but a password that waits for the site's answer makes
// a new version, which refuses a fill that was asked for before it.
export async function writeEntryChange(
  tx: Pick<VaultWriteTx, 'append'>,
  entry: Entry,
  change: EntryChange,
): Promise<void> {
  const { sites, ...now } = { ...entry, ...change };
  const isWaitingOnly = Object.keys(change).every((key) => key === 'nextRef');

  await tx.append({
    kind: ENTRY_KINDS.changed,
    subject: { type: ENTRY_SUBJECT_TYPE, id: entry.entryID },
    copies: [],
    clear: {
      groupID: now.groupID,
      isPending: now.isPending,
      version: isWaitingOnly ? entry.version : entry.version + 1,
      refs: [...now.refs],
      nextRef: now.nextRef,
    },
    payload: change.sites === undefined ? {} : { sites: [...sites] },
  });
}
