import { PLACE_LIST_NAME } from '../constants.ts';
import { renderAddress } from '../mandate/render-address.ts';
import { renderPlainValue } from '../mandate/render-plain-value.ts';
import { renderQuoted } from '../mandate/render-quoted.ts';
import { toPlaceEntry } from './to-place-entry.ts';

// A task's parsed places as its card lists them. Beside a place that covers more than itself, a name such
// as except-bank.test could read as a limit on it, so there each name is quoted.
// Beside exact places, only a name that is a whole address or site stands bare.
export function renderPlaces(places: readonly string[]): string {
  const entries = places.map((place) => toPlaceEntry(place));
  const isBroad = entries.some((entry) => isBroadID(entry.in?.[0]));
  const renderID = isBroad ? renderQuoted : renderExactID;

  return entries
    .map((entry) => {
      const id = entry.in?.[0];

      if (id === undefined) {
        return `any ${entry.kind}`;
      }

      return `${entry.kind} ${entry.kind === 'address' ? renderAddress(id, renderID) : renderID(id)}`;
    })
    .join(', ');
}

function isBroadID(id: string | undefined): boolean {
  return id === undefined || id.includes('*') || PLACE_LIST_NAME.test(id);
}

// Text on both sides of each dot, so a word with a stray dot is none.
const WHOLE_NAME = /^[^.]+(?:\.[^.]+)+$/u;

function renderExactID(id: string): string {
  return WHOLE_NAME.test(id) ? renderPlainValue(id) : renderQuoted(id);
}
