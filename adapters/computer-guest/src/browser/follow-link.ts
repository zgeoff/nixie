import invariant from 'tiny-invariant';
import type { ControlAsk } from './act-on-control.ts';
import { readExpectedControl, stopChanged } from './act-on-control.ts';
import type { TabReply } from './build-stop.ts';
import { buildStop } from './build-stop.ts';
import { goTab } from './go-tab.ts';
import type { Tab } from './types.ts';

// Sends the tab to the address of a plain link and never presses it, because no page says which of
// its links a script handles. It goes in the same tab, whatever window or frame the link names.
export async function followLink(
  tab: Tab,
  ask: ControlAsk,
  signal: AbortSignal,
): Promise<TabReply> {
  const found = await readExpectedControl(tab, ask);

  if (found === null) {
    return stopChanged(tab, ask.withPicture);
  }

  if (signal.aborted) {
    return buildStop('failed');
  }

  const address = found.facts.address;

  invariant(address !== null, 'a plain link has an address');

  return goTab(tab, { address, withPicture: ask.withPicture });
}
