import type { GuestAsk } from '@heynixie/computer-wire';
import { toSettledResult } from '@zgeoff/std';
import type { ElementHandle } from 'playwright-core';
import { readFrameAddress } from '../page/read-frame-address.ts';
import { awaitSettledPage } from './await-settled-page.ts';
import type { TabReply } from './build-stop.ts';
import { buildStop } from './build-stop.ts';
import { readTabReply } from './go-tab.ts';
import type { ControlFacts, FoundControl } from './read-control.ts';
import { readControl } from './read-control.ts';
import { runInput } from './run-input.ts';
import type { RunAct } from './settle-by-abort.ts';
import type { Tab } from './types.ts';

export type ControlAsk = Pick<
  Extract<GuestAsk, { kind: 'click' }>,
  'page' | 'control' | 'expect' | 'withPicture'
>;

export interface ControlAct {
  // Why the control takes no such act, or null.
  readonly refuse?: (facts: ControlFacts) => 'posts-elsewhere' | null;
  readonly run: (element: ElementHandle) => Promise<void>;
  readonly runAct: RunAct;
}

const QUIET_LIMIT_MS = 3000;

// Does one act on the control that an ask names, while the tab still shows the page of the ask and
// the control still reads as it did there. Then it reads the page that follows.
export async function actOnControl(tab: Tab, ask: ControlAsk, act: ControlAct): Promise<TabReply> {
  const found = await readExpectedControl(tab, ask);

  if (found === null) {
    return stopChanged(tab);
  }

  const refusal = act.refuse?.(found.facts) ?? null;

  if (refusal !== null) {
    return buildStop(refusal);
  }

  tab.gate.takeRefusal(tab.frameID);

  const acted = await toSettledResult(
    act.runAct(() => runInput(found.frame, () => act.run(found.element))),
  );

  if (acted.status === 'fulfilled' && acted.value === 'given-up') {
    return buildStop('failed');
  }

  if (tab.page.isClosed()) {
    return buildStop('gone', { mayHaveActed: true });
  }

  await awaitSettledPage(tab, QUIET_LIMIT_MS);

  if (acted.status === 'rejected') {
    return buildStop(tab.gate.takeRefusal(tab.frameID) ?? 'failed', { mayHaveActed: true });
  }

  return readTabReply(tab, { withPicture: ask.withPicture, hasActed: true });
}

// The control as the ask knew it, or null when the page or the control has changed since.
export async function readExpectedControl(
  tab: Tab,
  ask: Pick<ControlAsk, 'page' | 'control' | 'expect'>,
): Promise<FoundControl | null> {
  if (tab.documents !== ask.page) {
    return null;
  }

  const found = await readControl(tab, ask.control);

  if (found === null) {
    return null;
  }

  const frame = await readFrameAddress(found.frame);

  const isSame =
    tab.documents === ask.page &&
    tab.page.url() === ask.expect.pageAddress &&
    frame === ask.expect.frame &&
    found.facts.isPlainLink === ask.expect.isPlainLink &&
    found.facts.role === ask.expect.role &&
    found.facts.name === ask.expect.name &&
    found.facts.address === ask.expect.address;

  return isSame ? found : null;
}

export function stopChanged(tab: Tab): TabReply {
  const reason = tab.page.isClosed() ? 'gone' : 'changed';

  return buildStop(reason);
}
