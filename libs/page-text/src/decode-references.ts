import { decodeNumberReference } from './decode-number-reference.ts';
import { findNamedCharacter } from './find-named-character.ts';

// Turns the character references of an HTML text, such as &amp; and &#8217;, into their characters. It
// knows the names of HTML 4, and leaves any other name as it is written.
export function decodeReferences(text: string): string {
  return text.replaceAll(/&(?:#[xX][\da-fA-F]+|#\d+|[a-zA-Z][\da-zA-Z]*);?/gu, (written) =>
    decodeReference(written),
  );
}

function decodeReference(written: string): string {
  const isEnded = written.endsWith(';');
  const name = isEnded ? written.slice(1, -1) : written.slice(1);

  if (name.startsWith('#')) {
    return decodeNumberReference(name);
  }

  const whole = findNamedCharacter(name, isEnded);

  if (whole !== null) {
    return whole;
  }

  // An old name needs no semicolon, so it can run into the letters after it. The longest is 6 long.
  for (let length = Math.min(name.length, 6); length > 1; length -= 1) {
    const character = findNamedCharacter(name.slice(0, length), false);

    if (character !== null) {
      return character + written.slice(1 + length);
    }
  }

  return written;
}
