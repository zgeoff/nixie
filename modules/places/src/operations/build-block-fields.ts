import type { DescriptionField } from '@heynixie/kernel';
import { formatPlace } from '../parse/format-place.ts';
import { parsePlace } from '../parse/parse-place.ts';
import { formatAskedPlace } from './format-asked-place.ts';
import { toOneLine } from './to-one-line.ts';

// The lines that say which place a block is about, as the list keeps it, and what the block covers
// when that is more than the place itself.
export function buildBlockFields(text: string): readonly DescriptionField[] {
  const parsed = parsePlace(text);
  const place = parsed.kind === 'place' ? formatPlace(parsed.place) : toOneLine(text);
  const covers = formatAskedPlace(text, 'blocked');

  return [
    { label: 'Place', value: place },
    ...(covers === place ? [] : [{ label: 'Covers', value: covers }]),
  ];
}
