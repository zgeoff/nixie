import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_VAULT, GROUP_KINDS, GROUP_SUBJECT_TYPE } from '../constants.ts';
import { vaultInputs } from '../entry/vault-inputs.ts';
import { refuseVault, vaultRefusal } from '../entry/vault-refusal.ts';
import type { Refused } from '../entry/vault-refusal.ts';
import { readGroups } from '../state/read-groups.ts';
import type { Group, VaultKit, VaultReadTx } from '../types.ts';

export function buildRemoveGroup(kit: VaultKit) {
  return kit.operation({
    description: 'Removes a group that holds no entry and is not the default.',
    input: vaultInputs.group,
    output: z.object({}),
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    check: async (input, tx) => {
      const found = await readRemovable(tx, input.groupID);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      ...CHANGES_VAULT,
      uses: [{ type: GROUP_SUBJECT_TYPE, id: input.groupID }],
    }),
    describe: async (input, tx) => {
      const groups = await readGroups(tx);

      const group = groups.find((one) => one.groupID === input.groupID);

      return {
        sentence: 'Remove a group of the vault',
        fields: group === undefined ? [] : [{ label: 'Name', value: group.name }],
      };
    },
    apply: async (tx, input) => {
      const found = await readRemovable(tx, input.groupID);

      if (found.kind === 'refused') {
        return found;
      }

      await tx.append({
        kind: GROUP_KINDS.removed,
        subject: { type: GROUP_SUBJECT_TYPE, id: input.groupID },
        copies: [],
        payload: { name: found.group.name },
      });

      return done({});
    },
  });
}

async function readRemovable(
  tx: VaultReadTx,
  groupID: string,
): Promise<Refused | { readonly kind: 'found'; readonly group: Group }> {
  const groups = await readGroups(tx);

  const group = groups.find((one) => one.groupID === groupID);

  if (group === undefined) {
    return refuseVault('unknown-group', 'No group has that ID.');
  }

  if (group.isDefault) {
    return refuseVault(
      'default-group',
      'That group is the default. Make another one the default first.',
    );
  }

  // A forgotten entry still sits in its group.
  const entry = await tx.db
    .selectFrom('vault_entries')
    .select('entry_id')
    .where('group_id', '=', groupID)
    .executeTakeFirst();

  return entry === undefined
    ? { kind: 'found', group }
    : refuseVault('group-holds-entries', 'That group holds an entry, or one that you forgot.');
}
