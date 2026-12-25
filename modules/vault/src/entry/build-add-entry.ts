import { done, field } from '@heynixie/kernel';
import type { Sites } from '@heynixie/secrets';
import { z } from 'zod';
import {
  CHANGES_VAULT,
  ENTRY_SUBJECT_TYPE,
  GROUP_SUBJECT_TYPE,
  TOO_SHORT_WARNING,
} from '../constants.ts';
import { writeFirstGroup } from '../group/write-first-group.ts';
import { readGroups } from '../state/read-groups.ts';
import type { VaultKit, VaultPlan, VaultReadTx } from '../types.ts';
import { buildPasswordSites } from './build-password-sites.ts';
import { vaultInputs } from './vault-inputs.ts';
import { refuseVault, vaultRefusal } from './vault-refusal.ts';
import type { Refused } from './vault-refusal.ts';
import type { NewEntry } from './write-new-entry.ts';
import { writeNewEntry } from './write-new-entry.ts';

export function buildAddEntry(kit: VaultKit, plan: VaultPlan) {
  return kit.operation({
    description:
      'Keeps a password with the sites that it goes to, or a payment card. Only a page that nixie fills gets the value.',
    input: vaultInputs.add,
    secret: { input: ['password', 'number', 'expiry', 'code'] },
    output: z.object({
      entryID: field.id(ENTRY_SUBJECT_TYPE),
      warning: z.string().exactOptional(),
    }),
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    check: async (input, tx) => {
      const refused = await readRefusal(plan, tx, input);

      return refused ?? undefined;
    },
    impact: (input) => ({
      ...CHANGES_VAULT,
      uses: input.groupID === undefined ? [] : [{ type: GROUP_SUBJECT_TYPE, id: input.groupID }],
    }),
    describe: (input) => ({
      sentence: input.kind === 'card' ? 'Keep a card' : 'Keep a password',
      fields: [
        { label: 'Label', value: input.label },
        ...(input.kind === 'card'
          ? []
          : [
              { label: 'Username', value: input.username ?? 'none' },
              { label: 'Sites', value: input.sites.join('\n') },
            ]),
      ],
    }),
    apply: async (tx, input) => {
      const refused = await readRefusal(plan, tx, input);

      if (refused !== null) {
        return refused;
      }

      const first = await writeFirstGroup(tx);

      const added = await writeNewEntry(
        tx,
        plan.secrets,
        buildNewEntry(input, input.groupID ?? first.groupID),
      );

      return done({
        entryID: added.entryID,
        ...(added.isTooShort ? { warning: TOO_SHORT_WARNING } : {}),
      });
    },
  });
}

type AddInput = z.infer<typeof vaultInputs.add>;

async function readRefusal(
  plan: Pick<VaultPlan, 'takesCards'>,
  tx: VaultReadTx,
  input: AddInput,
): Promise<Refused | null> {
  if (input.kind === 'card' && !plan.takesCards) {
    return refuseVault('cards-off', 'nixie takes no card while the wallet is off.');
  }

  const groups = await readGroups(tx);

  return input.groupID === undefined || groups.some((group) => group.groupID === input.groupID)
    ? null
    : refuseVault('unknown-group', 'No group has that ID.');
}

function buildNewEntry(input: AddInput, groupID: string): NewEntry {
  if (input.kind === 'password') {
    return {
      kind: 'password',
      label: input.label,
      username: input.username,
      sites: input.sites,
      groupID,
      isAssistantOwned: input.isAssistantOwned,
      isPending: false,
      values: [{ value: input.password, sites: buildPasswordSites(input.sites) }],
    };
  }

  return {
    kind: 'card',
    label: input.label,
    username: null,
    sites: [],
    groupID,
    isAssistantOwned: false,
    isPending: false,
    values: [
      { value: input.number, sites: buildCardSites('number') },
      { value: input.expiry, sites: buildCardSites('expiry') },
      { value: input.code, sites: buildCardSites('security-code') },
    ],
  };
}

// A card goes only where an approved payment says.
function buildCardSites(cardPart: 'expiry' | 'number' | 'security-code'): Sites {
  return { approvedByAction: true, placement: { kind: 'typed', cardPart } };
}
