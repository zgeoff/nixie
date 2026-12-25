import { TEXT_LIMIT_CHARACTERS } from '../constants.ts';

// The words of a connected server as the list shows them, cut when they are very long, because a server
// may write any length. Neither a control character nor half of a pair stays, because each would take
// six in the quotes around the words.
export function cutOutsideText(text: string): string {
  const flat = text
    .toWellFormed()
    .replaceAll(/[\s\p{Cc}]+/gu, ' ')
    .trim();

  return flat.length > TEXT_LIMIT_CHARACTERS ? `${flat.slice(0, TEXT_LIMIT_CHARACTERS)}…` : flat;
}
