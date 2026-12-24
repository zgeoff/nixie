import type { ReadTx } from '@heynixie/kernel';
import { refuseAct } from '../act/refuse-act.ts';
import { findSiteHost } from '../page/find-site-host.ts';
import { readView } from '../state/read-view.ts';
import type { SavedScreen } from '../state/read-view.ts';
import type { ComputerScope } from '../types.ts';

export type ScreenEffect = 'computer.screen-act' | 'computer.window-act';

// The screen as the saved view shows it, which the card, the rules and the act all go by.
export interface ScreenTarget {
  readonly view: SavedScreen;

  // of the page in front, or null for any other window
  readonly host: string | null;

  // A window that shows no site counts apart, so no rule for sites covers it.
  readonly effect: ScreenEffect;
}

export async function readScreenTarget(
  tx: ReadTx<ComputerScope>,
  viewID: string,
): Promise<ScreenTarget | null> {
  const view = await readView(tx, viewID);

  if (view?.kind !== 'screen') {
    return null;
  }

  const host = view.front.kind === 'browser' ? findSiteHost(view.front.address) : null;

  return { view, host, effect: host === null ? 'computer.window-act' : 'computer.screen-act' };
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

export async function checkScreenTarget(tx: ReadTx<ComputerScope>, viewID: string) {
  const target = await readScreenTarget(tx, viewID);

  if (target === null) {
    return refuseAct(
      'no-page',
      'There is no such view of the screen. Take one with computer_screenshot.',
    );
  }

  return target.view.front.kind === 'terminal'
    ? refuseAct('use-run', 'The terminal is in front. Run a command with computer_run instead.')
    : undefined;
}
