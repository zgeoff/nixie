// Text that a card or a list shows in one line, so nothing in it can pass for a line of its own.
export function toOneLine(text: string): string {
  return text.replaceAll(/[\s\p{Cc}]+/gu, ' ').trim();
}
