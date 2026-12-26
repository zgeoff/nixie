import type { Tab } from '../browser/types.ts';
import { readPage } from '../page/read-page.ts';
import { toOrigin } from '../page/to-origin.ts';

// The words of the page that the site of the fill wrote itself, or null once the tab is on another
// site. A rule may deny any other site, and nixie judges none for the reply of a fill.
export async function readOwnWords(tab: Tab, origin: string): Promise<string | null> {
  const first = await readPage(tab, { withPicture: false });

  const withheld = first?.frames.filter((frame) => frame !== origin) ?? [];

  const page =
    withheld.length === 0 ? first : await readPage(tab, { withPicture: false, withheld });

  const isOwn =
    page !== null &&
    toOrigin(page.address) === origin &&
    page.frames.every((frame) => frame === origin || withheld.includes(frame));

  return isOwn ? page.text : null;
}
