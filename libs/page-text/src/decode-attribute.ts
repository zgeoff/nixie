import { decodeNumberReference } from './decode-number-reference.ts';
import { findNamedCharacter } from './find-named-character.ts';

// Turns the character references of an attribute's value, such as an address, into their characters. A
// name with no semicolon stays when a letter, a digit or = follows it, as in ?a=1&copy=2.
export function decodeAttribute(value: string): string {
  return value.replaceAll(
    /&(?:#[xX][\da-fA-F]+;?|#\d+;?|[a-zA-Z][\da-zA-Z]*(?:;|(?![\da-zA-Z=])))/gu,
    (written) => decodeReference(written),
  );
}

function decodeReference(written: string): string {
  const isEnded = written.endsWith(';');
  const name = isEnded ? written.slice(1, -1) : written.slice(1);

  return name.startsWith('#')
    ? decodeNumberReference(name)
    : (findNamedCharacter(name, isEnded) ?? written);
}
