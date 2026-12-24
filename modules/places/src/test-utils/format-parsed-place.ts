import { formatPlace } from '../parse/format-place.ts';
import { parsePlace } from '../parse/parse-place.ts';
import type { PlaceLevel } from '../types.ts';

// The kind and the text that nixie keeps for a place, or why it keeps none.
export function formatParsedPlace(text: string, level: PlaceLevel = 'known'): string {
  const parsed = parsePlace(text, level);

  return parsed.kind === 'place'
    ? `${parsed.place.kind} ${formatPlace(parsed.place)}`
    : parsed.kind;
}
