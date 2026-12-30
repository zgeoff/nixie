import { FIND_ALL_SCRIPT } from '../page/find-all-script.ts';
import { evaluateIsolatedInFrames } from '../screen/evaluate-isolated-in-frames.ts';
import { IS_CARD_FIELD_SCRIPT } from './is-card-field-script.ts';
import type { Tab } from './types.ts';

const CLEAR_SCRIPT = `(() => {
  const isCardField = ${IS_CARD_FIELD_SCRIPT};
  for (const el of (${FIND_ALL_SCRIPT})('input, select, textarea')) {
    if (!isCardField(el)) continue;
    if (el.tagName === 'SELECT') el.selectedIndex = -1;
    else el.value = '';
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
})()`;

// Empties every field of the tab that names a card part, in every frame, so a payment that ended
// before its click leaves no card number on the page
export async function clearCardFields(tab: Tab): Promise<void> {
  await evaluateIsolatedInFrames(tab.page, CLEAR_SCRIPT);
}
