// Text that a card or a list shows in one line, so nothing in it can pass for a line of its own or turn
// the letters after it around.
export function toOneLine(text: string): string {
  return text
    .replaceAll(/\p{Bidi_Control}/gu, '')
    .replaceAll(/[\s\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .trim();
}
