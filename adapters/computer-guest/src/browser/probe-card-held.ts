import { FIND_ALL_SCRIPT } from '../page/find-all-script.ts';
import { evaluateIsolatedInFrames } from '../screen/evaluate-isolated-in-frames.ts';
import { IS_CARD_FIELD_SCRIPT } from './is-card-field-script.ts';
import type { Tab } from './types.ts';

const HOLDS_VALUE_SCRIPT = `(() => {
  const isCardField = ${IS_CARD_FIELD_SCRIPT};
  return (${FIND_ALL_SCRIPT})('input, select, textarea').some((el) =>
    isCardField(el) && el.value !== '');
})()`;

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
