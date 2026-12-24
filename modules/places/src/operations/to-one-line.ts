// signs that show as a blank and are no space to a pattern
const SHOWN_AS_BLANK = /[\u{115F}\u{1160}\u{2800}\u{3164}\u{FFA0}\u{1D159}\u{13441}]/gu;

// Text that a card or a list shows in one line, so nothing in it can pass for a line of its own or turn
// the letters after it around. A mark that doesn't show can keep two blanks apart, so it goes with them.
export function toOneLine(text: string): string {
  return text
    .replaceAll(/\p{Bidi_Control}/gu, '')
    .replaceAll(SHOWN_AS_BLANK, ' ')
    .replaceAll(/[\s\p{Cc}][\s\p{Cc}\p{Default_Ignorable_Code_Point}]*/gu, ' ')
    .trim();
}
