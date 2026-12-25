import { formatPlace } from '../parse/format-place.ts';
import { parsePlace } from '../parse/parse-place.ts';

// The kind and the text that nixie keeps for a place, or why it keeps none.
export function formatParsedPlace(text: string): string {
  const parsed = parsePlace(text);

  return parsed.kind === 'place'
    ? `${parsed.place.kind} ${formatPlace(parsed.place)}`
    : parsed.kind;
}
