// Matches each secret as a page, URL, form body or file can carry it: as it is, percent-encoded in
// whole or in part with hex digits in any case, with a plus for a space, or escaped for JSON or
// HTML. The longest secret, and each secret's escaped forms, come first, so each matches whole.
export function buildSecretPattern(secrets: readonly string[]): RegExp | null {
  const alternatives = [...new Set(secrets)]
    .filter((secret) => secret !== '')
    .toSorted((left, right) => right.length - left.length)
    .flatMap((secret) => buildAlternatives(secret));

  return alternatives.length === 0 ? null : new RegExp(alternatives.join('|'), 'gu');
}

// Each escaped form that differs from the secret goes first, the longer one before the other, so a
// secret whose last character is escaped matches whole
function buildAlternatives(secret: string): readonly string[] {
  const escaped = [escapeHTML(secret), JSON.stringify(secret).slice(1, -1)]
    .filter((form) => form !== secret)
    .toSorted((left, right) => right.length - left.length)
    .map((form) => escapeRegex(form));

  return [...escaped, buildEncodedPattern(secret)];
}

function escapeHTML(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeRegex(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`);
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

      // the escape goes before the character, so a secret that ends in a percent sign matches its
      // whole escape
      return `(?:${escapes}${plus}|${escapeRegex(character)})`;
    })
    .join('');
}

function buildHexPattern(byte: number): string {
  return [...byte.toString(16).padStart(2, '0')]
    .map((digit) => (/[a-f]/u.test(digit) ? `[${digit}${digit.toUpperCase()}]` : digit))
    .join('');
}
