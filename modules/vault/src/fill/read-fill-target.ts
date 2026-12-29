import { match } from 'ts-pattern';
import { refuseVault } from '../entry/vault-refusal.ts';
import type { Refused } from '../entry/vault-refusal.ts';
import { readEntryWords } from '../state/read-entry-words.ts';
import { readEntry } from '../state/read-entry.ts';
import type {
  Entry,
  EntryWords,
  FillControls,
  FillPurpose,
  PageView,
  VaultBrowser,
  VaultReadTx,
} from '../types.ts';
import { pickFillControls } from './pick-fill-controls.ts';
import { pickSubmitSite } from './pick-submit-site.ts';

interface PageAsked {
  readonly purpose: FillPurpose;
  readonly viewID: string;
  readonly submit: string;
}

export interface FillPageTarget<View extends PageView> {
  readonly kind: 'found';
  readonly view: View;
  readonly controls: FillControls;
}

export interface FillTarget<View extends PageView> extends FillPageTarget<View> {
  readonly entry: Entry;
  readonly words: EntryWords;
  readonly submitOrigin: string | null;
}

type ReadView<View extends PageView> = Pick<VaultBrowser<View>, 'readView'>;

// The page and the controls that a fill types into, or why it types nothing.
export async function readPageTarget<View extends PageView>(
  browser: ReadView<View>,
  tx: Pick<VaultReadTx, 'wired'>,
  asked: PageAsked & { readonly hasUsername: boolean },
): Promise<Refused | FillPageTarget<View>> {
  const view = await browser.readView(tx.wired, asked.viewID);

  return view === null ? refuseGoneView() : pickPageTarget(view, asked);
}

// The same for an entry, which is typed only on its own sites.
export async function readFillTarget<View extends PageView>(
  browser: ReadView<View>,
  tx: Pick<VaultReadTx, 'db' | 'readPayloads' | 'wired'>,
  asked: PageAsked & { readonly entryID: string },
): Promise<Refused | FillTarget<View>> {
  const entry = await readEntry(tx, asked.entryID);

  const all = entry === null ? null : await readEntryWords(tx, [entry.entryID]);
  const words = all?.get(asked.entryID);

  if (entry === null || words === undefined) {
    return refuseVault(
      'unknown-entry',
      'No account has that ID. vault_list shows the accounts that you can use.',
    );
  }

  if (entry.kind === 'card') {
    return refuseVault('wrong-kind', `“${words.label}” is a card, which this never types.`);
  }

  const view = await browser.readView(tx.wired, asked.viewID);

  if (view === null) {
    return refuseGoneView();
  }

  // Said before the page's own faults, because the wrong page can have any of them.
  if (!entry.sites.includes(view.origin)) {
    return refuseVault(
      'wrong-site',
      `The page is on ${view.origin}, which is no site of “${words.label}”. When that account signs in there too, vault_add_site asks for the site to be added.`,
    );
  }

  const page = pickPageTarget(view, { ...asked, hasUsername: words.username !== null });

  if (page.kind === 'refused') {
    return page;
  }

  const site = pickSubmitSite(view, asked.submit);

  return site !== null && !entry.sites.includes(site)
    ? refuseVault(
        'wrong-site',
        `The form sends to ${site}, which is no site of “${words.label}”. Use vault_add_site with the same view and submit control to add that site.`,
      )
    : { ...page, entry, words, submitOrigin: site };
}

function refuseGoneView(): Refused {
  return refuseVault(
    'page-changed',
    'No view of a web page has that ID now. Read the page again, and ask again with the new view.',
  );
}

function pickPageTarget<View extends PageView>(
  view: View,
  asked: PageAsked & { readonly hasUsername: boolean },
): Refused | FillPageTarget<View> {
  if (!view.controls.some((control) => control.control === asked.submit)) {
    return refuseVault(
      'page-changed',
      `The view has no control ${asked.submit}. Read the page again, and ask again with the control that submits its form.`,
    );
  }

  const picked = pickFillControls(asked, view);

  return match(picked)
    .with({ kind: 'picked' }, (found) => ({
      kind: 'found' as const,
      view,
      controls: found.controls,
    }))
    .with({ kind: 'no-field' }, () =>
      refuseVault(
        'no-field',
        `The form that ${asked.submit} submits holds no field that this may fill. vault_inspect shows the fields of the page, and why each one was skipped.`,
      ),
    )
    .exhaustive();
}
