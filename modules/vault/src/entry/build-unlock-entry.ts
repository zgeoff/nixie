import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { CARDS_OFF_MESSAGE, CHANGES_VAULT, ENTRY_SUBJECT_TYPE } from '../constants.ts';
import { readEntry } from '../state/read-entry.ts';
import type { Entry, VaultKit, VaultPlan, VaultReadTx } from '../types.ts';
import { buildEntryUses } from './build-entry-uses.ts';
import { readEntryFields } from './read-entry-fields.ts';
import { readIsLocked } from './read-is-locked.ts';
import { vaultInputs } from './vault-inputs.ts';
import { refuseVault, vaultRefusal } from './vault-refusal.ts';
import type { Refused } from './vault-refusal.ts';
import { writeEntryChange } from './write-entry-change.ts';

export function buildUnlockEntry(kit: VaultKit, plan: VaultPlan) {
  return kit.operation({
    description:
      'Unlocks a vault entry once {{ owner.name }} taps their passkey, so nixie can use the entry again without a tap.',
    input: vaultInputs.entry,
    output: z.object({}),
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    check: async (input, tx) => {
      const found = await readUnlockable(plan, tx, input.entryID);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: async (input, tx) => {
      const entry = await readEntry(tx, input.entryID);

      return {
        ...CHANGES_VAULT,
        widensAccess: true,
        uses: entry === null ? [] : buildEntryUses(entry),
      };
    },
    describe: async (input, tx) => ({
      sentence: 'Unlock an entry of the vault',
      fields: await readEntryFields(tx, input.entryID),
    }),
    apply: async (tx, input) => {
      const found = await readUnlockable(plan, tx, input.entryID);

      if (found.kind === 'refused') {
        return found;
      }

      const entry = found.entry;
      const [ref] = entry.refs;

      if (ref !== undefined) {
        await plan.secrets.unlock(tx, ref);
      }

      await writeEntryChange(tx, entry, { refs: entry.refs });

      await tx.withdrawQuestions({ type: ENTRY_SUBJECT_TYPE, id: entry.entryID });

      return done({});
    },
  });
}

async function readUnlockable(
  plan: VaultPlan,
  tx: VaultReadTx,
  entryID: string,
): Promise<Refused | { readonly kind: 'found'; readonly entry: Entry }> {
  const entry = await readEntry(tx, entryID);

  if (entry === null) {
    return refuseVault('unknown-entry', 'No entry has that ID.');
  }

  if (entry.kind === 'card' && !plan.takesCards) {
    return refuseVault('cards-off', CARDS_OFF_MESSAGE);
  }

  const isLocked = await readIsLocked(tx, plan.secrets, entry);

  return isLocked
    ? { kind: 'found', entry }
    : refuseVault('not-locked', 'That entry is not locked.');
}
