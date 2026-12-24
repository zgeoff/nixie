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

  const held = await Promise.all(
    tab.page.frames().map(async (frame) => {
      try {
        const holdsValue: unknown = await frame.evaluate(HOLDS_VALUE_SCRIPT);

        return holdsValue === true;
      } catch {
        return false;
      }
    }),
  );

  tab.holdsCard = held.some(Boolean);

  return tab.holdsCard;
}
