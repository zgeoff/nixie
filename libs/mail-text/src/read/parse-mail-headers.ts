import { parseHeaders } from './parse-headers.ts';
import { splitMessage } from './split-message.ts';

// The headers of a raw message by their names in lower case, each with every value that it has.
export function parseMailHeaders(raw: Uint8Array): ReadonlyMap<string, readonly string[]> {
  const split = splitMessage(Buffer.from(raw).toString('latin1'));

  // an 8-bit header holds UTF-8 bytes, which the latin1 reading splits
  return parseHeaders(Buffer.from(split.head, 'latin1').toString('utf8'));
}
