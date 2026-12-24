// A path can hold a key that the call sent, so a name that the schema declares and an array index
// stay in it and any other key reads as *. null for the input itself.
export function formatErrorPath(
  segments: readonly string[],
  names: ReadonlySet<string>,
): string | null {
  if (segments.length === 0) {
    return null;
  }

  return segments
    .map((segment, index) => {
      if (/^\d+$/u.test(segment)) {
        return `[${segment}]`;
      }

      const shown = names.has(segment) ? segment : '*';

      return index === 0 ? shown : `.${shown}`;
    })
    .join('');
}
