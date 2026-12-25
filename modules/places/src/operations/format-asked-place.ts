import { formatPlaceWords } from '../parse/format-place-words.ts';
import { parsePlace } from '../parse/parse-place.ts';
import type { PlaceLevel } from '../types.ts';
import { toOneLine } from './to-one-line.ts';

// The place that some text names, in the words a card shows, because the text itself could look like
// another place. Text that nixie can't read shows as it is, on one line.
export function formatAskedPlace(text: string, level: PlaceLevel): string {
  const parsed = parsePlace(text, level);

  return parsed.kind === 'place' ? formatPlaceWords(parsed.place, level) : toOneLine(text);
}
