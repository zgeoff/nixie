import { renderQuoted } from '../mandate/render-quoted.ts';
import { collectWiderPlaces } from './collect-wider-places.ts';
import { renderPlaces } from './render-places.ts';
import { toPlaceEntry } from './to-place-entry.ts';
import type { Grant } from './types.ts';

interface CardField {
  readonly label: string;
  readonly value: string;
}

// What a subject has, as its card lists it. For a change that gives it more, only the tools and the
// places that are added, and each setting that differs before and after.
export function collectGrantFields(grant: Grant): readonly CardField[] {
  const had = grant.had;

  const tools = grant.operations.filter(
    (operation) => had?.operations.includes(operation) !== true,
  );

  const listed = grant.places.filter((place) => toPlaceEntry(place).kind !== 'payment-frame');
  const places = had === null ? listed : collectWiderPlaces(listed, had.places);

  return [
    ...(tools.length === 0
      ? []
      : [{ label: had === null ? 'Tools' : 'Added tools', value: tools.join(', ') }]),
    ...(places.length === 0
      ? []
      : [{ label: had === null ? 'Places' : 'Added places', value: renderPlaces(places) }]),
    ...grant.settings.map((setting) => {
      const after = renderEntries(setting.after);

      return {
        label: setting.label,
        value:
          setting.before === null ? after : `from ${renderEntries(setting.before)} to ${after}`,
      };
    }),
  ];
}

const AMOUNT = /^\$?\d+(?:\.\d+)?$/u;

// Any name is quoted, because one such as "none" or "except" could read as a word of the card.
function renderEntries(entries: readonly string[]): string {
  return entries.length === 0
    ? 'none'
    : entries.map((entry) => (AMOUNT.test(entry) ? entry : renderQuoted(entry))).join(', ');
}
