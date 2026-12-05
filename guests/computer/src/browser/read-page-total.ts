import { findPageTotal } from './find-page-total';
import type { Tab } from './types';

// The checkout's total as `8.00 EUR`, read from the text that the top frame shows, or null when the
// page shows none that names a single currency
export async function readPageTotal(tab: Tab): Promise<string | null> {
  const text: unknown = await tab.page
    .mainFrame()
    .evaluate(`document.body ? document.body.innerText : ''`)
    .catch(() => '');

  return typeof text === 'string' ? findPageTotal(text) : null;
}
