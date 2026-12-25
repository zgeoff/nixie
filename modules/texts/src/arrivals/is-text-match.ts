import type { ArrivedMatch } from './text-offers.ts';

interface MatchedText {
  // null when nixie can't read them any more, which fits only a match that asks for nothing.
  readonly from: string | null;
  readonly body: string | null;
}

// Whether the text is what a wait asks for: a whole sender and a part of the words, each in any case
// and in any of the forms that Unicode has for the same letters.
export function isTextMatch(match: ArrivedMatch, text: MatchedText): boolean {
  const from = text.from === null ? null : normalize(text.from);

  const isSender =
    match.from === undefined || match.from.some((sender) => normalize(sender) === from);

  const hasWords =
    match.body === undefined ||
    (text.body !== null && normalize(text.body).includes(normalize(match.body)));

  return isSender && hasWords;
}

function normalize(words: string): string {
  return words.normalize('NFC').toLowerCase();
}
