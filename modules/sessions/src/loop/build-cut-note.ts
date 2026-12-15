import { countTextTokens } from '@heynixie/compaction';

// The text block that follows a tool result whose text the cap cut. It names the event that holds
// the whole result only when `eventID` is given, which the caller does only when that event's
// stored record holds every character the cap removed.
export function buildCutNote(cutText: string, eventID: number | null): string {
  const cut = `[nixie cut the rest of this result: about ${String(countTextTokens(cutText))} tokens left out`;

  return eventID === null
    ? `${cut}, and they are not available.]`
    : `${cut}. Event #${String(eventID)} in the event log holds the whole result.]`;
}
