import { TOO_SHORT_WARNING, UNKNOWN_LENGTH_WARNING } from '../constants.ts';
import type { Entry, EntrySecrets, EntryWords, VaultReadTx } from '../types.ts';
import { parseEntryRow } from './parse-entry-row.ts';
import { readEntryWords } from './read-entry-words.ts';

export interface ListedEntry extends Omit<Entry, 'nextRef'> {
  readonly isForgotten: boolean;
  readonly isLocked: boolean;

  // Null for a forgotten entry, and for one whose record nixie can't read.
  readonly words: EntryWords | null;

  // what a text that repeats the password may show
  readonly warning: string | null;
}

// Every entry, forgotten ones too, with the one that changed last at the end.
export async function readEntryList(
  tx: Pick<VaultReadTx, 'db' | 'readPayloads' | 'wired'>,
  secrets: Pick<EntrySecrets, 'list'>,
): Promise<readonly ListedEntry[]> {
  const rows = await tx.db.selectFrom('vault_entries').selectAll().orderBy('seq').execute();
  const sites = await tx.db.selectFrom('vault_entry_sites').selectAll().orderBy('place').execute();

  const live = rows.filter((row) => row.is_forgotten === 0);

  const words = await readEntryWords(
    tx,
    live.map((row) => row.entry_id),
  );

  const all = await secrets.list(tx);

  return rows.map((row) => {
    const entry = parseEntryRow(
      row,
      sites.filter((one) => one.entry_id === row.entry_id),
    );

    const kept = all.kept.filter((secret) => entry.refs.includes(secret.ref));
    const isLocked = kept.some((secret) => secret.keyID !== null);

    return {
      entryID: entry.entryID,
      shortID: entry.shortID,
      kind: entry.kind,
      groupID: entry.groupID,
      isAssistantOwned: entry.isAssistantOwned,
      isPending: entry.isPending,
      version: entry.version,
      refs: entry.refs,
      sites: entry.sites,
      isForgotten: row.is_forgotten === 1,
      isLocked,
      words: words.get(entry.entryID) ?? null,
      warning:
        entry.kind === 'password'
          ? pickWarning(
              isLocked,
              kept.some((secret) => secret.isTooShortToScrub === true),
            )
          : null,
    };
  });
}

function pickWarning(isLocked: boolean, isTooShort: boolean): string | null {
  if (isLocked) {
    return UNKNOWN_LENGTH_WARNING;
  }

  return isTooShort ? TOO_SHORT_WARNING : null;
}
