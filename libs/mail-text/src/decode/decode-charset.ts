import { TextDecoder } from 'node:util';

// Reads bytes in the named charset. One that nixie doesn't know reads as UTF-8. So does ASCII, which
// some programs name for a text in UTF-8.
export function decodeCharset(bytes: Uint8Array, charset: string): string {
  const name = charset.trim().toLowerCase();

  if (name === 'us-ascii' || name === 'ascii') {
    return new TextDecoder().decode(bytes);
  }

  return makeDecoder(name).decode(bytes);
}

function makeDecoder(name: string): TextDecoder {
  try {
    return new TextDecoder(name);
  } catch {
    return new TextDecoder();
  }
}
