import { evaluateIsolatedInFrames } from '../screen/evaluate-isolated-in-frames.ts';
import type { Tab } from './types.ts';

const CLEAR_SCRIPT = `(() => {
  for (const el of document.querySelectorAll('input, select')) {
    if (!/(?:^|\\s)cc-(?:number|exp|csc)/i.test(el.getAttribute('autocomplete') || '')) continue;
    if (el.tagName === 'SELECT') el.selectedIndex = 0;
    else Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
})()`;

// Empties every field of the tab that names a card part, in every frame, so a payment that ended
// before its click leaves no card number on the page
export async function clearCardFields(tab: Tab): Promise<void> {
  await evaluateIsolatedInFrames(tab.page, CLEAR_SCRIPT);
}
