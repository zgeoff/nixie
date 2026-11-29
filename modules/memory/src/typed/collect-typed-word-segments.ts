import type { OwnerMessage } from '../gate/gate-context';
import type { TextRange } from '../utils/collect-quoted-blocks';
import { collectTypedRanges } from './collect-typed-ranges';

// The typed segments of a message, less any word that typed text only starts or ends: a typed
// "example.org" that a pasted ".au" follows names no place, because the user's word is longer.
export function collectTypedWordSegments(
  message: Pick<OwnerMessage, 'text' | 'spans'>,
): readonly string[] {
  return collectTypedRanges(message)
    .map((range) => trimToWords(message.text, range))
    .filter((range) => range.start < range.end)
    .map((range) => message.text.slice(range.start, range.end));
}

const space = /\s/u;

function trimToWords(text: string, range: TextRange): TextRange {
  const typed = text.slice(range.start, range.end);
  const startsMidWord = range.start > 0 && !space.test(text.charAt(range.start - 1));
  const endsMidWord = range.end < text.length && !space.test(text.charAt(range.end));
  const firstSpace = typed.search(space);
  const lastSpace = typed.search(/\S*$/u) - 1;

  return {
    start: startsMidWord
      ? range.start + (firstSpace === -1 ? typed.length : firstSpace)
      : range.start,
    end: endsMidWord ? range.start + lastSpace + 1 : range.end,
  };
}
