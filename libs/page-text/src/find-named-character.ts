// The names that nearly every page uses. Any other name stays as it is written.
const OLD_NAMED: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  nbsp: '\u{A0}',
  copy: '©',
};

const NEWER_NAMED: Readonly<Record<string, string>> = {
  apos: "'",
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
};

// The character of a common name, or null. Only an old name works with no semicolon.
export function findNamedCharacter(name: string, isEnded: boolean): string | null {
  if (Object.hasOwn(OLD_NAMED, name)) {
    return OLD_NAMED[name] ?? null;
  }

  return isEnded && Object.hasOwn(NEWER_NAMED, name) ? (NEWER_NAMED[name] ?? null) : null;
}
