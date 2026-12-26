// A field's text held to a limit by cutting what was just typed or pasted, which ends at the cursor, so
// the words after it stay. The limits of memory count an emoji as one character, and a field's own
// maxLength counts it as two.
export function cutText(
  field: Pick<HTMLInputElement, 'selectionStart' | 'value'>,
  limit: number,
): string {
  const offset = field.selectionStart ?? field.value.length;

  // A DOM selection uses UTF-16 offsets. Keep both halves of a pair before the cut.
  const cursor = (field.value.codePointAt(offset - 1) ?? 0) > 0xff_ff ? offset + 1 : offset;
  const after = toCodePoints(field.value.slice(cursor)).slice(0, limit);
  const before = toCodePoints(field.value.slice(0, cursor)).slice(0, limit - after.length);

  return [...before, ...after].join('');
}

function toCodePoints(text: string): string[] {
  return text.match(/./gsu) ?? [];
}
