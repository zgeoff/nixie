import type { StopReason } from '@heynixie/computer-wire';
import type { Chord, ScreenTarget } from './types.ts';

// What an act does: a click or a scroll at a point, or text or a chord for the window in front.
export type ScreenCheck =
  | { readonly kind: 'click'; readonly y: number }
  | { readonly kind: 'scroll' }
  | { readonly kind: 'text' }
  | { readonly kind: 'chord'; readonly chord: Chord };

export interface ScreenAim {
  // the window in front, and whether it is the one that the act was decided on
  readonly front: ScreenTarget;
  readonly isExpected: boolean;

  // the window that the act lands on
  readonly target: ScreenTarget;
}

// Why a screen act may not run, or null. The terminal, the browser's own controls and a browser
// window with no known tab belong to other tools. An act that lands on another window than the one
// in front was decided on a picture that no longer holds.
export function pickScreenRefusal(aim: ScreenAim, check: ScreenCheck): StopReason | null {
  if (aim.front.binding.kind === 'terminal' || aim.target.binding.kind === 'terminal') {
    return 'terminal';
  }

  if (!aim.isExpected || aim.target.binding.windowID !== aim.front.binding.windowID) {
    return 'moved';
  }

  return isBrowserWithoutTab(aim.target) || isBrowserControl(aim.target, check)
    ? 'address-bar'
    : null;
}

// A browser window that shows no known tab has no known page top, so a click or a key could land on
// its address bar.
export function isBrowserWithoutTab(target: ScreenTarget): boolean {
  return target.binding.kind === 'browser' && target.binding.tab === undefined;
}

// chords that move focus to the address bar or the toolbar, or open a new window or tab
const BROWSER_CHORDS: ReadonlySet<string> = new Set([
  'ctrl+l',
  'alt+d',
  'f6',
  'ctrl+k',
  'ctrl+e',
  'ctrl+t',
  'ctrl+n',
  'ctrl+shift+n',
  'alt+shift+t',
]);

function isBrowserControl(target: ScreenTarget, check: ScreenCheck): boolean {
  if (target.binding.kind !== 'browser') {
    return false;
  }

  if (check.kind === 'click') {
    return target.pageTop !== null && check.y < target.pageTop;
  }

  return check.kind === 'chord' && BROWSER_CHORDS.has(check.chord.join('+'));
}
