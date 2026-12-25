import type { ArrivedText } from '../types.ts';

interface KnownTexts {
  // No text from before this counts, because the number was connected then.
  readonly startsAtMs: number;

  // The provider's IDs of the texts that nixie took in, a forgotten one too.
  readonly providerIDs: ReadonlySet<string>;
}

// The texts of a listing that nixie hasn't taken in, each once. A text that arrives while the pages are
// read can push another onto the next page, so a listing can hold one twice.
export function pickNewTexts(
  listed: readonly ArrivedText[],
  known: KnownTexts,
): readonly ArrivedText[] {
  const fresh = new Map(
    listed
      .filter(
        (text) => text.receivedAtMs >= known.startsAtMs && !known.providerIDs.has(text.providerID),
      )
      .map((text) => [text.providerID, text]),
  );

  return [...fresh.values()];
}
