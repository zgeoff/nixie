export interface CutOptions {
  // the field's text before this change
  readonly before: string;

  readonly limit: number;
}

// A field's text held to a limit by cutting what was typed or pasted, so the words after it stay. The
// limits of memory count an emoji as one character, and a field's own maxLength counts it as two.
export function cutText(text: string, options: CutOptions): string {
  const typed = toCodePoints(text);

  if (typed.length <= options.limit) {
    return text;
  }

  const beforeFromEnd = toCodePoints(options.before).toReversed();

  const same = typed
    .toReversed()
    .findIndex((codePoint, index) => codePoint !== beforeFromEnd[index]);

  const kept = Math.min(Math.max(same, 0), options.limit);

  return [...typed.slice(0, options.limit - kept), ...typed.slice(typed.length - kept)].join('');
}

function toCodePoints(text: string): string[] {
  return text.match(/./gsu) ?? [];
}
