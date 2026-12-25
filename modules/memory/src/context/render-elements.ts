import { PROVENANCES } from '../constants.ts';
import type { Provenance } from '../types.ts';
import { formatPartHeading } from './format-part-heading.ts';
import { toPlainMarks } from './to-plain-marks.ts';

export interface ElementsView {
  readonly key: string;
  readonly ownerName: string;
}

// Items that each show as an element, in two blocks by the provenance that nixie recorded, each in the
// order given. A block with no item is left out.
export function renderElements<Item extends { readonly provenance: Provenance }>(
  items: readonly Item[],
  view: ElementsView,
  renderItem: (item: Item) => string,
): readonly string[] {
  const lines: string[] = [];

  for (const provenance of PROVENANCES) {
    const held = items.filter((item) => item.provenance === provenance);

    if (held.length > 0) {
      lines.push(
        `<memories key="${view.key}" from="${formatOrigin(provenance, view.ownerName)}">`,
        formatPartHeading(provenance, view.ownerName),
        ...held.map((item) => renderItem(item)),
        `</memories key="${view.key}">`,
      );
    }
  }

  return lines;
}

function formatOrigin(provenance: Provenance, ownerName: string): string {
  return provenance === 'owner' ? `${toPlainMarks(ownerName)}'s own words` : 'other sources';
}
