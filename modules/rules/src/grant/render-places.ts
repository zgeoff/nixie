import { renderCodePoint } from '../mandate/render-code-point.ts';
import { renderPlainValue } from '../mandate/render-plain-value.ts';
import { normalizeHost } from '../match/normalize-host.ts';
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

      return `${entry.kind} ${entry.kind === 'address' ? renderAddress(id) : renderPlainValue(id)}`;
    })
    .join(', ');
}

const BEYOND_ASCII = /[^ -~]/gu;

// An address that can't pass for another one. A letter of another alphabet can look like an English one,
// so such a letter before the @ shows as its code, and such a domain has its ASCII form beside it.
function renderAddress(address: string): string {
  const at = address.lastIndexOf('@');
  const domain = address.slice(at + 1);
  const ascii = normalizeHost(domain);

  const name = address
    .slice(0, at + 1)
    .replaceAll(BEYOND_ASCII, (letter) => renderCodePoint(letter));

  const shown = renderPlainValue(`${name}${domain}`);

  return ascii === domain ? shown : `${shown} (${ascii})`;
}
