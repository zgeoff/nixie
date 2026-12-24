// Words of memory as the assistant reads them, in quotes that nothing in them can end, on one line.
// JSON leaves some control characters and line separators as they are, so those are escaped too.
export function toQuoted(text: string): string {
  return JSON.stringify(text).replaceAll(
    /[\p{Cc}\p{Zl}\p{Zp}]/gu,
    (character) => `\\u${(character.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`,
  );
}
