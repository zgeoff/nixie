// Drops a byte order mark and writes LF line endings and NFC. The spaces that end a line stay, because
// two of them are a hard break in Markdown.
export function normalizeInstructions(text: string): string {
  return text
    .replace(/^\u{FEFF}/u, '')
    .replaceAll(/\r\n?/gu, '\n')
    .normalize('NFC');
}
