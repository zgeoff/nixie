// The marks that turn the direction of the text around them, or start a new line that no escape shows.
const TURNING = String.raw`\p{Bidi_Control}\p{Zl}\p{Zp}`;

// The marks that a reader takes for a double quote. Two single ones in a row look like one of them.
const DOUBLE = String.raw`\u{AB}\u{BB}\u{2BA}\u{2DD}\u{2EE}\u{2F5}\u{2F6}\u{5F4}\u{1CD3}\u{201C}-\u{201F}\u{2033}\u{2034}\u{2036}\u{2037}\u{2057}\u{275D}\u{275E}\u{2760}\u{2E42}\u{3003}\u{301D}-\u{301F}\u{FF02}\u{1F676}-\u{1F678}`;
const SINGLE = String.raw`'\u{60}\u{B4}\u{2B9}\u{2BB}-\u{2BD}\u{2BF}\u{2C8}\u{2CA}\u{2CB}\u{2F4}\u{374}\u{384}\u{55A}\u{5F3}\u{1FBD}\u{1FBF}\u{1FEF}\u{1FFD}\u{1FFE}\u{2018}-\u{201B}\u{2032}\u{2035}\u{275B}\u{275C}\u{A78C}\u{FF07}\u{FF40}`;

// what shows nothing, so 2 single marks with it between them still look like one
const UNSEEN = String.raw`[\p{Default_Ignorable_Code_Point}\p{Cc}\p{Cf}]`;

const MISLEADING = new RegExp(`[${TURNING}${DOUBLE}]|[${SINGLE}](?:${UNSEEN}*[${SINGLE}])+`, 'gu');

// Text with the code of each mark that could close the quotes around it for a reader, or show it in
// another order, in place of the mark. A code also says that the text holds no plain quote there.
export function renderMisleadingMarks(text: string): string {
  return text.replaceAll(MISLEADING, (marks) =>
    Array.from(marks, (mark) => renderCodePoint(mark)).join(''),
  );
}

function renderCodePoint(mark: string): string {
  return `U+${(mark.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}`;
}
