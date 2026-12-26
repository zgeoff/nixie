import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_VAULT } from '../constants.ts';
import { readEntryList } from '../state/read-entry-list.ts';
import { readGroups } from '../state/read-groups.ts';
import type { VaultKit, VaultPlan } from '../types.ts';

const entry = z.object({
  entryID: z.string(),
  shortID: z.string().nullable(),
  kind: z.enum(['card', 'password']),
  groupID: z.string(),

  // Null for a forgotten entry, and for one that nixie can't read.
  label: z.string().nullable(),
  username: z.string().nullable(),
  sites: z.array(z.string()).readonly(),
  isAssistantOwned: z.boolean(),
  isPending: z.boolean(),
  isLocked: z.boolean(),
  isForgotten: z.boolean(),

  // What secrets.reveal takes: one for a password, or for a card as JSON of its parts.
  refs: z.array(z.string()).readonly(),
  warning: z.string().nullable(),
});

const group = z.object({ groupID: z.string(), name: z.string(), isDefault: z.boolean() });

export function buildReadEntries(kit: VaultKit, plan: Pick<VaultPlan, 'secrets' | 'takesCards'>) {
  return kit.operation({
    description:
      'Gives every entry and group of the vault, with no password and no part of a card. takesCards is false while the wallet is off.',
    input: z.object({}),
    output: z.object({
      entries: z.array(entry).readonly(),
      groups: z.array(group).readonly(),
      takesCards: z.boolean(),
    }),
    impact: () => READS_VAULT,
    describe: () => ({ sentence: 'Read the vault', fields: [] }),
    apply: async (tx) => {
      const listed = await readEntryList(tx, plan.secrets);

      return done({
        entries: listed.map((one) => ({
          entryID: one.entryID,
          shortID: one.shortID,
          kind: one.kind,
          groupID: one.groupID,
          label: one.words?.label ?? null,
          username: one.words?.username ?? null,
          sites: one.sites,
          isAssistantOwned: one.isAssistantOwned,
          isPending: one.isPending,
          isLocked: one.isLocked,
          isForgotten: one.isForgotten,
          refs: one.refs,
          warning: one.warning,
        })),
        groups: await readGroups(tx),
        takesCards: plan.takesCards,
      });
    },
  });
}
