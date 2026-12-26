import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_VAULT, ENTRY_SUBJECT_TYPE } from '../constants.ts';
import { buildEntryUses } from '../entry/build-entry-uses.ts';
import { buildPasswordSites } from '../entry/build-password-sites.ts';
import { readEntryFields } from '../entry/read-entry-fields.ts';
import { refuseVault, vaultRefusal } from '../entry/vault-refusal.ts';
import type { Refused } from '../entry/vault-refusal.ts';
import { writeEntryChange } from '../entry/write-entry-change.ts';
import { readEntry } from '../state/read-entry.ts';
import { readGroupName } from '../state/read-group-name.ts';
import type { Entry, FillPlan, PageView, VaultKit, VaultReadTx } from '../types.ts';
import type { FillInputs } from './build-fill-inputs.ts';
import { requireTarget } from './require-target.ts';

const siteList = z.array(z.string()).readonly();

export function buildAddSite<View extends PageView>(kit: VaultKit, plan: FillPlan<View>) {
  return kit.operation({
    description: [
      'Adds the site of a page to one of the accounts in the vault, so that its password may be typed there too.',
      'Use it when a site signs in on a second address, such as login.tide.example beside tide.example.',
      'It adds that exact site and no other, and it always asks {{ owner.name }} first.',
    ].join(' '),
    input: plan.inputs.addSite,
    output: z.object({ sites: siteList }),
    refusal: vaultRefusal,
    describeRefusal: (refusal) => refusal.message,
    effects: ['vault.add-site'],
    check: async (input, tx) => {
      const target = await readSiteTarget(plan, tx, input);

      return target.kind === 'refused' ? target : undefined;
    },
    impact: async (input, tx) => {
      const found = await readSiteTarget(plan, tx, input);

      const target = requireTarget(found);

      return {
        ...CHANGES_VAULT,
        undoable: false,
        widensAccess: true,
        uses: buildEntryUses(target.entry),
      };
    },
    describe: async (input, tx) => {
      const found = await readSiteTarget(plan, tx, input);

      const target = requireTarget(found);

      return {
        sentence: 'Let nixie type a password on one more site',
        fields: [
          ...(await readEntryFields(tx, input.entryID)),
          { label: 'Group', value: await readGroupName(tx, target.entry.groupID) },
          { label: 'New site', value: target.view.origin },
          { label: 'Its sites now', value: target.entry.sites.join('\n') },
          ...(target.view.picture === null ? [] : [{ label: 'Page', file: target.view.picture }]),
        ],
        approveLabel: 'Add the site',
        basis: `${String(target.entry.version)} ${input.viewID}`,
      };
    },
    apply: async (tx, input) => {
      const target = await readSiteTarget(plan, tx, input);

      if (target.kind === 'refused') {
        return target;
      }

      const entry = target.entry;
      const sites = [...entry.sites, target.view.origin];

      for (const ref of [...entry.refs, ...(entry.nextRef === null ? [] : [entry.nextRef])]) {
        await plan.secrets.put(tx, { ref, sites: buildPasswordSites(sites) });
      }

      await writeEntryChange(tx, entry, { sites });

      await tx.withdrawQuestions({ type: ENTRY_SUBJECT_TYPE, id: entry.entryID });

      return done({ sites });
    },
  });
}

type AddSiteInput = z.infer<FillInputs['addSite']>;

interface SiteTarget<View extends PageView> {
  readonly kind: 'found';
  readonly entry: Entry;
  readonly view: View;
}

async function readSiteTarget<View extends PageView>(
  plan: Pick<FillPlan<View>, 'browser'>,
  tx: VaultReadTx,
  input: AddSiteInput,
): Promise<Refused | SiteTarget<View>> {
  const entry = await readEntry(tx, input.entryID);

  if (entry === null) {
    return refuseVault(
      'unknown-entry',
      'No account has that ID. vault_list shows the accounts that you can use.',
    );
  }

  if (entry.kind === 'card') {
    return refuseVault('wrong-kind', 'That is a card, which has no sites.');
  }

  const view = await plan.browser.readView(tx.wired, input.viewID);

  if (view === null) {
    return refuseVault(
      'page-changed',
      'No view of a web page has that ID now. Read the page again, and ask again with the new view.',
    );
  }

  if (!view.origin.startsWith('https://')) {
    return refuseVault('wrong-site', 'nixie types a password only on a page over https.');
  }

  return entry.sites.includes(view.origin)
    ? refuseVault('site-known', `That account has ${view.origin} already.`)
    : { kind: 'found', entry, view };
}
