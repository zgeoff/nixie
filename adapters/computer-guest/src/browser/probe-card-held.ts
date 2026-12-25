import { evaluateIsolatedInFrames } from '../screen/evaluate-isolated-in-frames.ts';
import type { Tab } from './types.ts';

// Whether an input that names a card part holds a value. A list always holds one, and only ever a
// month or a year. The script returns a flag and never a value.
const HOLDS_VALUE_SCRIPT = `(() => [...document.querySelectorAll('input')].some((el) =>
  /(?:^|\\s)cc-(?:number|exp|csc)/i.test(el.getAttribute('autocomplete') || '') && el.value !== ''))()`;

// Whether the tab still holds a card that nixie typed, and updates the tab's mark to match. It ends
// when no frame holds a card field with a value, as on the page after the submit. A frame that can't
// be read has closed or moved, and holds nothing.
export async function probeCardHeld(tab: Tab): Promise<boolean> {
  if (!tab.holdsCard) {
    return false;
  }

  // out of reach of the page's own scripts, which could say that a full field is empty
  const held = await evaluateIsolatedInFrames(tab.page, HOLDS_VALUE_SCRIPT);

  tab.holdsCard = held.includes(true);

  return tab.holdsCard;
}
