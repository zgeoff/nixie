// Text that a card or a list shows in one line, so nothing in it can pass for a line of its own or turn
// the letters after it around. Five signs show as a blank and are no space to a pattern.
export function toOneLine(text: string): string {
  return text
    .replaceAll(/\p{Bidi_Control}/gu, '')
    .replaceAll(/[\s\p{Cc}\p{Zl}\p{Zp}\u{115F}\u{1160}\u{2800}\u{3164}\u{FFA0}]+/gu, ' ')
    .trim();
}
