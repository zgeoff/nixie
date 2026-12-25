import { ENTRY_SUBJECT_TYPE, GROUP_SUBJECT_TYPE } from '../constants.ts';
import { readEntryList } from '../state/read-entry-list.ts';
import type { Card, EntrySecrets, VaultReadTx } from '../types.ts';

// Every card that you haven't forgotten. One whose record nixie can't read is left out.
export async function listCards(
  tx: Pick<VaultReadTx, 'db' | 'readPayloads' | 'wired'>,
  secrets: Pick<EntrySecrets, 'list'>,
): Promise<readonly Card[]> {
  const listed = await readEntryList(tx, secrets);

  return listed.flatMap((entry) =>
    entry.kind === 'card' && entry.words !== null
      ? [
          {
            entry: { type: ENTRY_SUBJECT_TYPE, id: entry.entryID },
            group: { type: GROUP_SUBJECT_TYPE, id: entry.groupID },
            label: entry.words.label,
            version: entry.version,
            isLocked: entry.isLocked,
            refs: entry.refs,
          },
        ]
      : [],
  );
}
