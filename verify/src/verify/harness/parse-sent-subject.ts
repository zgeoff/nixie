import { TextDecoder } from 'node:util';

const wordPattern = /=\?(?<charset>[^?\s]+)\?(?<encoding>[bBqQ])\?(?<text>[^?\s]*)\?=/gu;

// The subject that a reader sees: the encoded words of a Subject header, such as
// `=?UTF-8?B?...?=`, decoded, with the whitespace between two adjacent words dropped.
export function parseSentSubject(header: string): string {
  return header
    .replaceAll(/\?=\s+(?==\?)/gu, '?=')
    .replaceAll(wordPattern, (word, charset: string, encoding: string, text: string) =>
      parseWord(word, { charset, encoding, text }),
    );
}

interface EncodedWord {
  readonly charset: string;
  readonly encoding: string;
  readonly text: string;
}

function parseWord(word: string, encoded: EncodedWord): string {
  const bytes =
    encoded.encoding.toLowerCase() === 'b'
      ? Buffer.from(encoded.text, 'base64')
      : Buffer.from(
          encoded.text
            .replaceAll('_', ' ')
            .replaceAll(/=[0-9a-fA-F]{2}/gu, (pair) =>
              String.fromCodePoint(Number.parseInt(pair.slice(1), 16)),
            ),
          'latin1',
        );

  try {
    return new TextDecoder(encoded.charset).decode(bytes);
  } catch {
    return word;
  }
}
