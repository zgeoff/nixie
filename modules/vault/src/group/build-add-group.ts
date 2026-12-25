import { done, field } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_VAULT, GROUP_KINDS, GROUP_SUBJECT_TYPE } from '../constants.ts';
import { vaultInputs } from '../entry/vault-inputs.ts';
import { refuseVault, vaultRefusal } from '../entry/vault-refusal.ts';
import { readGroups } from '../state/read-groups.ts';
import type { VaultKit, VaultReadTx } from '../types.ts';

const EXISTS = refuseVault('group-exists', 'A group has that name already.');

export function buildAddGroup(kit: VaultKit) {
  return kit.operation({
    description: 'Adds a group for entries, so that one rule can cover them all.',
    input: vaultInputs.groupName,
    output: z.object({ groupID: field.id(GROUP_SUBJECT_TYPE) }),
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    check: async (input, tx) => {
      const isTaken = await readIsTaken(tx, input.name);

      return isTaken ? EXISTS : undefined;
    },
    impact: () => CHANGES_VAULT,
    describe: (input) => ({
      sentence: 'Add a group to the vault',
      fields: [{ label: 'Name', value: input.name }],
    }),
    apply: async (tx, input) => {
      const isTaken = await readIsTaken(tx, input.name);

      if (isTaken) {
        return EXISTS;
      }

      const subject = tx.newSubject(GROUP_SUBJECT_TYPE);

      await tx.append({
        kind: GROUP_KINDS.added,
        subject,
        copies: [],
        payload: { name: input.name },
      });

      return done({ groupID: subject.id });
    },
  });
}

async function readIsTaken(tx: VaultReadTx, name: string): Promise<boolean> {
  const groups = await readGroups(tx);

  return groups.some((group) => group.name === name);
}
