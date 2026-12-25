import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { ENTRY_SUBJECT_TYPE, ERASES_VAULT } from '../constants.ts';
import { readEntry } from '../state/read-entry.ts';
import type { Entry, VaultKit, VaultPlan, VaultReadTx } from '../types.ts';
import { buildEntryUses } from './build-entry-uses.ts';
import { readEntryFields } from './read-entry-fields.ts';
import { readIsLocked } from './read-is-locked.ts';
import { vaultInputs } from './vault-inputs.ts';
import { refuseVault, vaultRefusal } from './vault-refusal.ts';
import type { Refused } from './vault-refusal.ts';
import { writeEntryChange } from './write-entry-change.ts';

// One lock holds all that the entry has, so one tap opens it.
export function buildLockEntry(kit: VaultKit, plan: VaultPlan) {
  return kit.operation({
    description:
      'Locks an entry, so that nixie can’t open it without your passkey. It is refused until locks are set up.',
    input: vaultInputs.entry,
    output: z.object({}),
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    check: async (input, tx) => {
      const found = await readLockable(plan, tx, input.entryID);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: async (input, tx) => {
      const entry = await readEntry(tx, input.entryID);

      return { ...ERASES_VAULT, uses: entry === null ? [] : buildEntryUses(entry) };
    },
    describe: async (input, tx) => ({
      sentence: 'Lock an entry of the vault',
      fields: await readEntryFields(tx, input.entryID),
    }),
    apply: async (tx, input) => {
      const found = await readLockable(plan, tx, input.entryID);

      if (found.kind === 'refused') {
        return found;
      }

      const entry = found.entry;

      // first, for a sign-up that waits its turn, as an edit does
      await writeEntryChange(tx, entry, { refs: entry.refs });

      await plan.secrets.lock(tx, [
        ...entry.refs,
        ...(entry.nextRef === null ? [] : [entry.nextRef]),
      ]);

      await tx.withdrawQuestions({ type: ENTRY_SUBJECT_TYPE, id: entry.entryID });

      return done({});
    },
  });
}

async function readLockable(
  plan: VaultPlan,
  tx: VaultReadTx,
  entryID: string,
): Promise<Refused | { readonly kind: 'found'; readonly entry: Entry }> {
  const entry = await readEntry(tx, entryID);

  if (entry === null) {
    return refuseVault('unknown-entry', 'No entry has that ID.');
  }

  if (entry.kind === 'card' && !plan.takesCards) {
    return refuseVault('cards-off', 'A card takes no change while the wallet is off.');
  }

  const isLocked = await readIsLocked(tx, plan.secrets, entry);

  if (isLocked) {
    return refuseVault('is-locked', 'That entry is locked already.');
  }

  const canLock = await plan.readCanLock(tx);

  return canLock
    ? { kind: 'found', entry }
    : refuseVault('no-lock', 'No locks are set up that a passkey of yours opens.');
}
