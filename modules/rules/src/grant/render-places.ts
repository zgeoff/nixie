import { renderAddress } from '../mandate/render-address.ts';
import { renderCardEntry } from './render-card-entry.ts';
import { toPlaceEntry } from './to-place-entry.ts';

// A task's parsed places as its card lists them.
export function renderPlaces(places: readonly string[]): string {
  return places
    .map((place) => {
      const entry = toPlaceEntry(place);
      const id = entry.in?.[0];

      if (id === undefined) {
        return `any ${entry.kind}`;
      }

      return `${entry.kind} ${entry.kind === 'address' ? renderAddress(id, renderCardEntry) : renderCardEntry(id)}`;
    })
    .join(', ');
}
