// The persona as nixie stores it: no byte order mark, LF line endings, NFC. Trailing spaces stay,
// because two of them end a Markdown line with a hard break.
export function normalizeInstructions(text: string): string {
  return text
    .replace(/^\u{FEFF}/u, '')
    .replaceAll(/\r\n?/gu, '\n')
    .normalize('NFC');
}
