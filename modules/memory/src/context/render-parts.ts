import { PROVENANCES } from '../constants.ts';
import type { Provenance } from '../types.ts';
import { formatPartHeading } from './format-part-heading.ts';

// The items in two parts by the provenance that nixie recorded, each under its heading and in the
// order given. A part with no item is left out.
export function renderParts<Item extends { readonly provenance: Provenance }>(
  items: readonly Item[],
  ownerName: string,
  formatItem: (item: Item) => string,
): readonly string[] {
  const lines: string[] = [];

  for (const provenance of PROVENANCES) {
    const held = items.filter((item) => item.provenance === provenance);

    if (held.length > 0) {
      lines.push(formatPartHeading(provenance, ownerName), ...held.map((item) => formatItem(item)));
    }
  }

  return lines;
}
