import { done, field } from '@heynixie/kernel';
import { z } from 'zod';
import { ENTRY_SUBJECT_TYPE, GROUP_SUBJECT_TYPE, READS_VAULT } from '../constants.ts';
import { refuseVault, vaultRefusal } from '../entry/vault-refusal.ts';
import { readEntryList } from '../state/read-entry-list.ts';
import { readGroups } from '../state/read-groups.ts';
import type { VaultKit, VaultPlan, VaultReadTx } from '../types.ts';

const UNKNOWN = refuseVault('unknown-group', 'No group has that ID.');

const accountGroup = z.object({
  groupID: z.string().meta({ field: 'id', subjectType: GROUP_SUBJECT_TYPE }),
  name: z.string(),
});

const account = z.object({
  entryID: z.string().meta({ field: 'id', subjectType: ENTRY_SUBJECT_TYPE }),
  label: z.string(),
  group: accountGroup,
  sites: z.array(z.string()).readonly(),
  username: z.string().nullable(),

  // its password opens only with a passkey
  isLocked: z.boolean(),

  // a sign-up that no sign-in has finished yet
  isPending: z.boolean(),
  warning: z.string().exactOptional(),
});

export function buildListAccounts(kit: VaultKit, plan: Pick<VaultPlan, 'secrets'>) {
  return kit.operation({
    description: [
      'Lists the accounts in the vault that you can sign in to, each with its sites and its username, and never a password.',
      'It also lists every group by name, an empty one too.',
      'Use it to find the ID that vault_sign_in takes, or the ID of a group for vault_sign_up.',
      'A locked account needs a tap of the passkey of {{ owner.name }} each time.',
    ].join(' '),
    input: z.strictObject({
      groupID: field
        .id(GROUP_SUBJECT_TYPE)
        .exactOptional()
        .describe('Lists only the accounts of this group. Leave it out for every account.'),
    }),
    output: z.object({
      accounts: z.array(account).readonly(),
      groups: z.array(accountGroup).readonly(),
    }),
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    check: async (input, tx) => {
      const hasGroup = await readHasGroup(tx, input.groupID);

      return hasGroup ? undefined : UNKNOWN;
    },
    impact: () => READS_VAULT,
    describe: () => ({ sentence: 'List the accounts in the vault', fields: [] }),
    apply: async (tx, input) => {
      const groups = await readGroups(tx);
      const listed = await readEntryList(tx, plan.secrets);

      const names = new Map(groups.map((group) => [group.groupID, group.name]));

      return done({
        groups: groups.map((group) => ({ groupID: group.groupID, name: group.name })),
        accounts: listed.flatMap((entry) => {
          const isAsked = input.groupID === undefined || entry.groupID === input.groupID;

          return entry.kind === 'card' || entry.words === null || !isAsked
            ? []
            : [
                {
                  entryID: entry.entryID,
                  label: entry.words.label,
                  group: { groupID: entry.groupID, name: names.get(entry.groupID) ?? '' },
                  sites: entry.sites,
                  username: entry.words.username,
                  isLocked: entry.isLocked,
                  isPending: entry.isPending,
                  ...(entry.warning === null ? {} : { warning: entry.warning }),
                },
              ];
        }),
      });
    },
  });
}

async function readHasGroup(tx: VaultReadTx, groupID: string | undefined): Promise<boolean> {
  const groups = await readGroups(tx);

  return groupID === undefined || groups.some((group) => group.groupID === groupID);
}
