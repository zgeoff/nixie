import type { GuestAsk } from '@heynixie/computer-wire';
import { refuse } from '@heynixie/kernel';
import type { AttemptContext, ReadTx } from '@heynixie/kernel';
import { findHeld } from '../act/find-held.ts';
import { toActRefused } from '../act/to-act-refused.ts';
import { toPageName } from '../act/to-page-name.ts';
import type { ActRefused } from '../act/types.ts';
import type { ActPlan, AskedPage } from '../page/build-page-operation.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { readTab } from '../state/read-tab.ts';
import type { ComputerScope } from '../types.ts';

type TabAsk = Extract<GuestAsk, { tab: string; withPicture: boolean }>;

// Refuses a tab that nixie never saw, so nobody is asked about it.
export async function checkTab(tx: ReadTx<ComputerScope>, tabID: string) {
  const tab = await readTab(tx, tabID);

  return tab === null
    ? refuse({ kind: 'tab-closed' as const, message: `There is no open tab ${tabID}.` })
    : undefined;
}

// The host of the page that the tab last showed.
export async function readTabHosts(
  tx: ReadTx<ComputerScope>,
  tabID: string,
): Promise<readonly string[]> {
  const tab = await readTab(tx, tabID);

  const host = findSiteHost(tab?.address ?? '');

  return host === null ? [] : [host];
}

// An act that moves the page. It waits while the page holds a card or a password that nixie typed.
export async function readTabAsk(
  plan: ActPlan,
  context: AttemptContext<ComputerScope>,
  tabID: string,
  ask: TabAsk,
): Promise<ActRefused | AskedPage> {
  const tab = await context.read((tx) => readTab(tx, tabID));

  if (tab === null) {
    return toActRefused({ reason: 'gone', mayHaveActed: false });
  }

  const checks = plan.desktop.pageChecks;
  const name = tab.view === null ? tabID : toPageName(tab.view);
  const withPicture = findHeld(checks, name, 'picture') === null;

  return findHeld(checks, name, 'act') ?? { ask: { ...ask, withPicture }, view: null };
}
