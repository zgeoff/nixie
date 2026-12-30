// One line of words with single spaces between them.
export function flattenText(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').trim();
}
