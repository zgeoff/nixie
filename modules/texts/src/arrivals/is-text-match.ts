import type { ArrivedMatch } from './text-offers.ts';

interface MatchedText {
  // null when nixie can't read them any more, which fits only a match that asks for nothing.
  readonly from: string | null;
  readonly body: string | null;
}

// Whether the text is what a wait asks for: a whole sender and a part of the words, each in any case.
export function isTextMatch(match: ArrivedMatch, text: MatchedText): boolean {
  const from = text.from === null ? null : formatSender(text.from);
  const body = text.body?.toLowerCase();

  const isSender =
    match.from === undefined || match.from.some((sender) => formatSender(sender) === from);

  const hasWords = match.body === undefined || body?.includes(match.body.toLowerCase()) === true;

  return isSender && hasWords;
}

const WRITTEN_NUMBER = /^\+[\d\s().-]+$/u;

// A sender in the one form that nixie compares: a number as a plus and its digits, and a name in lower
// case.
function formatSender(sender: string): string {
  return WRITTEN_NUMBER.test(sender) ? `+${sender.replaceAll(/\D/gu, '')}` : sender.toLowerCase();
}
