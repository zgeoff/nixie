import type { ValueForm } from './build-value-forms';
import { scrubMarkedBytes } from './scrub-marked-bytes';

export const removedMarker = '[secret removed]';

// Replaces each occurrence of any form with the marker. Where 2 forms start at the same place, the
// longer match is cut whole.
export function scrubBytes(bytes: Uint8Array, forms: readonly ValueForm[]): Uint8Array {
  return scrubMarkedBytes(
    bytes,
    forms.map((form) => ({ form, marker: removedMarker })),
  );
}
