type ReaderTokens =
  | { readonly kind: 'parsed'; readonly tokens: readonly string[] }
  | { readonly kind: 'invalid'; readonly issue: string };

// Shorter than 32 characters can be guessed, and the devices service takes none past 200.
const TOKEN = /^[\w.~+/=-]{32,200}$/u;

// The tokens of a file that holds one on each line. An issue names the line and never what it holds.
export function parseReaderTokens(text: string): ReaderTokens {
  const lines = text.split('\n').map((line) => line.trim());
  const wrong = lines.findIndex((line) => line !== '' && !TOKEN.test(line));

  return wrong === -1
    ? { kind: 'parsed', tokens: lines.filter((line) => line !== '') }
    : {
        kind: 'invalid',
        issue: `line ${String(wrong + 1)} is no token: write each on a line of its own, in 32 to 200 letters, digits and . _ ~ + / = -`,
      };
}
