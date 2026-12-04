// Matches each secret as a page, URL, form body or file can carry it: as it is, percent-encoded in
// whole or in part with hex digits in any case, with a plus for a space, or escaped for JSON or
// HTML. The longest secret comes first, so a secret that holds another matches whole.
export function buildSecretPattern(secrets: readonly string[]): RegExp | null {
  const alternatives = [...new Set(secrets)]
    .filter((secret) => secret !== '')
    .toSorted((left, right) => right.length - left.length)
    .flatMap((secret) => [
      buildEncodedPattern(secret),
      escapeRegex(JSON.stringify(secret).slice(1, -1)),
      escapeRegex(escapeHTML(secret)),
    ]);

  return alternatives.length === 0 ? null : new RegExp(alternatives.join('|'), 'gu');
}

// Each character as it is or as its UTF-8 bytes percent-encoded, so a URL that escapes only some
// characters, or writes some escapes in lower case, still matches
function buildEncodedPattern(secret: string): string {
  return [...secret]
    .map((character) => {
      const escapes = [...new TextEncoder().encode(character)]
        .map((byte) => `%${buildHexPattern(byte)}`)
        .join('');

      const plus = character === ' ' ? String.raw`|\+` : '';

      return `(?:${escapeRegex(character)}|${escapes}${plus})`;
    })
    .join('');
}

function buildHexPattern(byte: number): string {
  return [...byte.toString(16).padStart(2, '0')]
    .map((digit) => (/[a-f]/u.test(digit) ? `[${digit}${digit.toUpperCase()}]` : digit))
    .join('');
}

function escapeRegex(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
}

function escapeHTML(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
