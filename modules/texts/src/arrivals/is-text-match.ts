import type { ArrivedMatch } from './text-offers.ts';

interface MatchedText {
  // null when nixie can't read them any more, which fits only a match that asks for nothing.
  readonly from: string | null;
  readonly body: string | null;
}

// Whether the text is what a wait asks for: a whole sender and a part of the words, each in any case.
export function isTextMatch(match: ArrivedMatch, text: MatchedText): boolean {
  const from = text.from?.toLowerCase();
  const body = text.body?.toLowerCase();

  const isSender =
    match.from === undefined || match.from.some((sender) => sender.toLowerCase() === from);

  const hasWords = match.body === undefined || body?.includes(match.body.toLowerCase()) === true;

  return isSender && hasWords;
}
