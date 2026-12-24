import { renderPlainValue } from '../mandate/render-plain-value.ts';
import { toPlaceEntry } from './to-place-entry.ts';

// A task's parsed places as its card lists them.
export function renderPlaces(places: readonly string[]): string {
  return places
    .map((place) => {
      const entry = toPlaceEntry(place);
      const id = entry.in?.[0];

      return id === undefined ? `any ${entry.kind}` : `${entry.kind} ${renderPlainValue(id)}`;
    })
    .join(', ');
}
