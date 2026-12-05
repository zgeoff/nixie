import type { Tab } from './types';

// Whether a field that names a card part holds a value. The script returns a flag and never a value.
const holdsValueScript = `(() => [...document.querySelectorAll('input')].some((el) =>
  /(?:^|\\s)cc-(?:number|exp|csc)/i.test(el.getAttribute('autocomplete') || '') && el.value !== ''))()`;

// Whether the tab still holds a filled card field, and updates the tab's mark to match. A tab ends
// its hold when no frame holds a card field with a value, as a page that navigated after the submit
// does. A frame that cannot be read has closed or moved, and holds nothing.
export async function probeCardHeld(tab: Tab): Promise<boolean> {
  if (!tab.holdsCard) {
    return false;
  }

  const results = await Promise.all(
    tab.page.frames().map((frame) =>
      frame
        .evaluate(holdsValueScript)
        .then((held) => held === true)
        .catch(() => false),
    ),
  );

  tab.holdsCard = results.some(Boolean);

  return tab.holdsCard;
}
