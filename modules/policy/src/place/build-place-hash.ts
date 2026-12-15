import { createHash } from 'node:crypto';
import { toCanonicalText } from '../utils/to-canonical-text';
import { formatPlaceKey } from './format-place-key';
import type { PlaceKey } from './types';

// The hash a card carries for its answer of "Mark known", over the key the card shows, so an
// answer for one place never marks another.
export function buildPlaceHash(key: PlaceKey): string {
  return createHash('sha256')
    .update(toCanonicalText({ kind: key.kind, place: formatPlaceKey(key) }))
    .digest('hex');
}
