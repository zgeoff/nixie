import { done } from '@heynixie/kernel';
import type { WiredPort } from '@heynixie/kernel';
import { z } from 'zod';
import { CARDS_OFF_MESSAGE, ENTRY_SUBJECT_TYPE, ERASES_VAULT } from '../constants.ts';
import { readEntry } from '../state/read-entry.ts';
import type { Entry, VaultKit, VaultPlan, VaultReadTx } from '../types.ts';
import { buildEntryUses } from './build-entry-uses.ts';
import { readEntryFields } from './read-entry-fields.ts';
import { readIsLocked } from './read-is-locked.ts';
import { vaultInputs } from './vault-inputs.ts';
import { refuseVault, vaultRefusal } from './vault-refusal.ts';
import type { Refused } from './vault-refusal.ts';
import { writeEntryEnd } from './write-entry-end.ts';

export function buildForgetEntry(
  kit: VaultKit,
  plan: VaultPlan & { readonly clearSite: WiredPort<[origins: readonly string[]], void> },
) {
  return kit.operation({
    description:
      'Forgets an entry: its password or its card, its label, username and sites, and the pages kept of it. The browser signs out of its sites. Nothing brings the entry back.',
    input: vaultInputs.entry,
    output: z.object({ mayLeaveQuotes: z.literal(true).exactOptional() }),
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    effects: ['vault.forget', 'vault.end-locked'],
    check: async (input, tx) => {
      const found = await readForgettable(plan, tx, input.entryID);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: async (input, tx) => {
      const entry = await readEntry(tx, input.entryID);

      const isLocked = entry === null ? false : await readIsLocked(tx, plan.secrets, entry);

      return {
        ...ERASES_VAULT,
        effects: isLocked ? ['vault.forget', 'vault.end-locked'] : ['vault.forget'],
        uses: entry === null ? [] : buildEntryUses(entry),
      };
    },
    describe: async (input, tx) => ({
      sentence: 'Forget an entry of the vault',
      fields: await readEntryFields(tx, input.entryID),
    }),
    apply: async (tx, input) => {
      const found = await readForgettable(plan, tx, input.entryID);

      if (found.kind === 'refused') {
        return found;
      }

      const entry = found.entry;

      await tx.withdrawQuestions({ type: ENTRY_SUBJECT_TYPE, id: entry.entryID });

      if (entry.sites.length > 0) {
        await plan.clearSite(tx.wired, entry.sites);
      }

      const erased = await writeEntryEnd(tx, plan, entry);

      return erased.mayLeaveQuotes === true ? done({ mayLeaveQuotes: true }) : done({});
    },
  });
}

async function readForgettable(
  plan: VaultPlan,
  tx: VaultReadTx,
  entryID: string,
): Promise<Refused | { readonly kind: 'found'; readonly entry: Entry }> {
  const entry = await readEntry(tx, entryID);

  if (entry === null) {
    return refuseVault('unknown-entry', 'No entry has that ID.');
  }

  return entry.kind === 'card' && !plan.takesCards
    ? refuseVault('cards-off', CARDS_OFF_MESSAGE)
    : { kind: 'found', entry };
}
