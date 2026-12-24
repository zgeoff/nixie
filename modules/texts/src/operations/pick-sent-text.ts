import type { SentText } from '../types.ts';

// The one text that this attempt must have sent, or null when nobody can tell. A provider that counts
// whole seconds may stamp an earlier text with the second that the attempt began in, so a text stamped
// before the start proves nothing.
export function pickSentText(found: readonly SentText[], startedAtMs: number): SentText | null {
  const [only] = found;

  return only !== undefined && found.length === 1 && only.createdAtMs >= startedAtMs ? only : null;
}
