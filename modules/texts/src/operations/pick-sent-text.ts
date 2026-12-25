import type { SentText } from '../types.ts';

const SECOND_MS = 1000;

// The one text that this attempt must have sent, or null when nobody can tell. A provider that counts
// whole seconds stamps the text with the second that the attempt began in, or a later one. An earlier
// text of that second has a send of its own, whose ID the kernel lets no other send claim.
export function pickSentText(found: readonly SentText[], startedAtMs: number): SentText | null {
  const [only] = found;
  const sinceMs = Math.floor(startedAtMs / SECOND_MS) * SECOND_MS;

  return only !== undefined && found.length === 1 && only.createdAtMs >= sinceMs ? only : null;
}
