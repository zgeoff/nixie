import type { ReadTx } from '@heynixie/kernel';
import { refuseAct } from '../act/refuse-act.ts';
import { refuseStop } from '../act/refuse-stop.ts';
import { toSentenceStart } from '../control/tell-thread.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { readControl } from '../state/read-control.ts';
import { readView } from '../state/read-view.ts';
import type { SavedScreen } from '../state/read-view.ts';
import type { ComputerScope } from '../types.ts';

type ScreenEffect = 'computer.screen-act' | 'computer.window-act';

// The screen as the saved view shows it, which the card, the rules and the act all go by.
export interface ScreenTarget {
  readonly view: SavedScreen;

  // of the page in front, or null for any other window
  readonly host: string | null;

  // A window that shows no site counts apart, so no rule for sites covers it.
  readonly effect: ScreenEffect;

  // Whether a person took the desktop over, or handed it back, after the view was saved.
  readonly wasHeldSince: boolean;
}

export async function readScreenTarget(
  tx: ReadTx<ComputerScope>,
  viewID: string,
): Promise<ScreenTarget | null> {
  const view = await readView(tx, viewID);

  if (
    view?.kind !== 'screen' ||
    (view.front.kind === 'browser' && view.front.pageTop === undefined) ||
    (view.front.kind === 'other' && view.front.isBrowser === undefined)
  ) {
    return null;
  }

  const host = view.front.kind === 'browser' ? findSiteHost(view.front.address) : null;

  const control = await readControl(tx);

  return {
    view,
    host,
    effect: host === null ? 'computer.window-act' : 'computer.screen-act',
    wasHeldSince: (control?.held_seq ?? 0) > view.seq,
  };
}

export async function requireScreenTarget(
  tx: ReadTx<ComputerScope>,
  viewID: string,
): Promise<ScreenTarget> {
  const target = await readScreenTarget(tx, viewID);

  if (target === null) {
    throw new Error('an act reached a view of the screen that its check refuses');
  }

  return target;
}

export async function checkScreenTarget(
  tx: ReadTx<ComputerScope>,
  viewID: string,
  ownerName: string,
) {
  const target = await readScreenTarget(tx, viewID);

  if (target === null) {
    return refuseAct(
      'no-page',
      'There is no such view of the screen. Take one with computer_screenshot.',
    );
  }

  if (target.wasHeldSince) {
    return refuseAct('screen-changed', formatHeldSince(ownerName));
  }

  const front = target.view.front;

  if (front.kind === 'terminal') {
    return refuseStop('terminal');
  }

  return front.kind === 'other' && front.isBrowser === true ? refuseStop('address-bar') : undefined;
}

export function formatHeldSince(ownerName: string): string {
  return `${toSentenceStart(ownerName)} held the computer after this was asked for, so the screen may have changed; take a new screenshot.`;
}
