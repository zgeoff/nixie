import { done } from '@heynixie/kernel';
import type { Effect } from '@heynixie/kernel';
import { z } from 'zod';
import {
  CARDS_OFF_MESSAGE,
  CHANGES_VAULT,
  ENTRY_SUBJECT_TYPE,
  GROUP_SUBJECT_TYPE,
  TOO_SHORT_WARNING,
  UNKNOWN_LENGTH_WARNING,
} from '../constants.ts';
import { readEntry } from '../state/read-entry.ts';
import { readGroups } from '../state/read-groups.ts';
import type { Entry, VaultKit, VaultPlan, VaultReadTx } from '../types.ts';
import { buildEntryUses } from './build-entry-uses.ts';
import { readEntryFields } from './read-entry-fields.ts';
import { readIsLocked } from './read-is-locked.ts';
import { vaultInputs } from './vault-inputs.ts';
import { refuseVault, vaultRefusal } from './vault-refusal.ts';
import type { Refused } from './vault-refusal.ts';
import { writeEntryChange } from './write-entry-change.ts';

export function buildEditEntry(kit: VaultKit, plan: VaultPlan) {
  return kit.operation({
    description:
      'Moves an entry to another group, gives it a new password, or both. A locked entry takes a new password only with your passkey.',
    input: vaultInputs.edit,
    secret: { input: ['password'] },
    output: z.object({ warning: z.string().exactOptional() }),
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    effects: ['vault.edit', 'vault.end-locked', 'vault.widen-group'],
    check: async (input, tx) => {
      const found = await readEditable(plan, tx, input);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: async (input, tx) => {
      const found = await readEditable(plan, tx, input);

      if (found.kind === 'refused') {
        return { ...CHANGES_VAULT, effects: ['vault.edit'] };
      }

      const entry = found.entry;

      const isLocked = await readIsLocked(tx, plan.secrets, entry);

      const isWider =
        input.groupID === undefined || input.groupID === entry.groupID
          ? false
          : await plan.isWider(
              tx.wired,
              { type: GROUP_SUBJECT_TYPE, id: entry.groupID },
              { type: GROUP_SUBJECT_TYPE, id: input.groupID },
            );

      const effects: readonly Effect[] = [
        'vault.edit',
        ...(isLocked && input.password !== undefined ? ['vault.end-locked' as const] : []),
        ...(isWider ? ['vault.widen-group' as const] : []),
      ];

      return {
        ...CHANGES_VAULT,
        undoable: input.password === undefined,
        widensAccess: isWider,
        effects,
        uses: buildEntryUses(entry),
      };
    },
    describe: async (input, tx) => {
      const groups = await readGroups(tx);

      const group = groups.find((one) => one.groupID === input.groupID);

      return {
        sentence: 'Change an entry of the vault',
        fields: [
          ...(await readEntryFields(tx, input.entryID)),
          ...(group === undefined ? [] : [{ label: 'New group', value: group.name }]),
          ...(input.password === undefined
            ? []
            : [{ label: 'Password', value: 'a new one that you typed' }]),
        ],
      };
    },
    apply: async (tx, input) => {
      const found = await readEditable(plan, tx, input);

      if (found.kind === 'refused') {
        return found;
      }

      const entry = found.entry;
      const [ref, ...others] = entry.refs;
      let warning: string | null = null;

      // First, because a new password ends a sign-up that waits its turn, and that one removes the
      // entry unless it changed.
      await writeEntryChange(tx, entry, {
        groupID: input.groupID ?? entry.groupID,
        ...(input.password === undefined ? {} : { refs: entry.refs.slice(0, 1) }),
      });

      if (input.password !== undefined && ref !== undefined) {
        const kept = await plan.secrets.put(tx, { ref, value: input.password });

        warning = pickWarning(kept.isTooShortToScrub);

        // The one that you typed settles which password works.
        for (const other of others) {
          await plan.secrets.remove(tx, other);
        }
      }

      await tx.withdrawQuestions({ type: ENTRY_SUBJECT_TYPE, id: entry.entryID });

      return warning === null ? done({}) : done({ warning });
    },
  });
}

type EditInput = z.infer<typeof vaultInputs.edit>;

async function readEditable(
  plan: Pick<VaultPlan, 'takesCards'>,
  tx: VaultReadTx,
  input: EditInput,
): Promise<Refused | { readonly kind: 'found'; readonly entry: Entry }> {
  const entry = await readEntry(tx, input.entryID);

  if (entry === null) {
    return refuseVault('unknown-entry', 'No entry has that ID.');
  }

  if (entry.kind === 'card' && !plan.takesCards) {
    return refuseVault('cards-off', CARDS_OFF_MESSAGE);
  }

  if (entry.kind === 'card' && input.password !== undefined) {
    return refuseVault('wrong-kind', 'A card has no password. Forget the card and add it again.');
  }

  const groups = await readGroups(tx);

  return input.groupID === undefined || groups.some((group) => group.groupID === input.groupID)
    ? { kind: 'found', entry }
    : refuseVault('unknown-group', 'No group has that ID.');
}

// Null for a length that nixie knows and that is long enough.
function pickWarning(isTooShort: boolean | null): string | null {
  if (isTooShort === null) {
    return UNKNOWN_LENGTH_WARNING;
  }

  return isTooShort ? TOO_SHORT_WARNING : null;
}
