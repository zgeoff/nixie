import type { SubjectID } from '@heynixie/kernel';
import type { PasswordLimits, PutTx, Sites } from '@heynixie/secrets';
import { ENTRY_KINDS, ENTRY_SUBJECT_TYPE } from '../constants.ts';
import type { EntryKind, VaultPlan, VaultWriteTx } from '../types.ts';

type EntryValue =
  | { readonly value: string; readonly sites: Sites }
  | { readonly make: PasswordLimits; readonly sites: Sites };

export interface NewEntry {
  readonly kind: EntryKind;
  readonly label: string;
  readonly username: string | null;
  readonly sites: readonly string[];
  readonly groupID: string;
  readonly isAssistantOwned: boolean;
  readonly isPending: boolean;

  // the password, or the number, the expiry and the code of a card
  readonly values: readonly EntryValue[];
}

export interface AddedEntry {
  readonly entryID: SubjectID<'vault.entry'>;
  readonly refs: readonly string[];

  // Whether a text that repeats the password shows it.
  readonly isTooShort: boolean;
}

// Adds an entry and its secrets. The first event gives the entry its short ID, which each secret then
// carries for the mark that takes its place in a text, so a second one names the secrets.
export async function writeNewEntry(
  tx: VaultWriteTx & Pick<PutTx, 'action'>,
  secrets: Pick<VaultPlan['secrets'], 'put'>,
  entry: NewEntry,
): Promise<AddedEntry> {
  const subject = tx.newSubject(ENTRY_SUBJECT_TYPE);

  const added = await tx.append({
    kind: ENTRY_KINDS.added,
    subject,
    copies: [],
    clear: {
      kind: entry.kind,
      groupID: entry.groupID,
      isAssistantOwned: entry.isAssistantOwned,
      isPending: entry.isPending,
    },
    payload: { label: entry.label, username: entry.username, sites: [...entry.sites] },
  });

  const refs: string[] = [];
  let isTooShort = false;

  for (const value of entry.values) {
    const kept = await secrets.put(tx, { ...value, label: entry.label, shortID: added.shortID });

    refs.push(kept.ref);

    isTooShort ||= kept.isTooShortToScrub === true;
  }

  await tx.append({
    kind: ENTRY_KINDS.changed,
    subject,
    copies: [],
    clear: {
      groupID: entry.groupID,
      isPending: entry.isPending,
      version: 1,
      refs: [...refs],
      nextRef: null,
    },
    payload: {},
  });

  return { entryID: subject.id, refs, isTooShort };
}
