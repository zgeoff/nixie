import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_VAULT, GROUP_KINDS, GROUP_SUBJECT_TYPE } from '../constants.ts';
import { vaultInputs } from '../entry/vault-inputs.ts';
import { refuseVault, vaultRefusal } from '../entry/vault-refusal.ts';
import { readGroups } from '../state/read-groups.ts';
import type { Group, VaultKit, VaultReadTx } from '../types.ts';

const UNKNOWN = refuseVault('unknown-group', 'No group has that ID.');

export function buildSetDefaultGroup(kit: VaultKit) {
  return kit.operation({
    description: 'Chooses the group of an entry that names none, such as one that a sign-up makes.',
    input: vaultInputs.group,
    output: z.object({}),
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    check: async (input, tx) => {
      const group = await readGroup(tx, input.groupID);

      return group === undefined ? UNKNOWN : undefined;
    },
    impact: (input) => ({
      ...CHANGES_VAULT,
      uses: [{ type: GROUP_SUBJECT_TYPE, id: input.groupID }],
    }),
    describe: async (input, tx) => {
      const group = await readGroup(tx, input.groupID);

      return {
        sentence: 'Make a group the default of the vault',
        fields: group === undefined ? [] : [{ label: 'Name', value: group.name }],
      };
    },
    apply: async (tx, input) => {
      const group = await readGroup(tx, input.groupID);

      if (group === undefined) {
        return UNKNOWN;
      }

      await tx.append({
        kind: GROUP_KINDS.defaultSet,
        subject: { type: GROUP_SUBJECT_TYPE, id: group.groupID },
        copies: [],
        payload: { name: group.name },
      });

      return done({});
    },
  });
}

async function readGroup(tx: VaultReadTx, groupID: string): Promise<Group | undefined> {
  const groups = await readGroups(tx);

  return groups.find((group) => group.groupID === groupID);
}
