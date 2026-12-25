// A field's text held to a limit by cutting what was just typed or pasted, which ends at the cursor, so
// the words after it stay. The limits of memory count an emoji as one character, and a field's own
// maxLength counts it as two.
export function cutText(
  field: Pick<HTMLInputElement, 'selectionStart' | 'value'>,
  limit: number,
): string {
  const cursor = field.selectionStart ?? field.value.length;
  const after = toCodePoints(field.value.slice(cursor)).slice(0, limit);
  const before = toCodePoints(field.value.slice(0, cursor)).slice(0, limit - after.length);

  return [...before, ...after].join('');
}

function toCodePoints(text: string): string[] {
  return text.match(/./gsu) ?? [];
}
