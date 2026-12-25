// A path can hold a key that the call sent, so a name that the form declares and the place of an entry
// stay in it, and any other key reads as *.
export function toFaultPath(
  segments: readonly string[],
  names: ReadonlySet<string>,
): readonly (string | number)[] {
  return segments.map((segment) => {
    if (/^\d+$/u.test(segment)) {
      return Number(segment);
    }

    return names.has(segment) ? segment : '*';
  });
}
