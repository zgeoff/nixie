// A path can hold a key that the call sent, so a name that the schema declares and an array index
// stay in it and any other key reads as *.
export function formatErrorPath(segments: readonly string[], names: ReadonlySet<string>): string {
  const shown = segments.map((segment) =>
    /^\d+$/u.test(segment) || names.has(segment) ? segment : '*',
  );

  return shown.length === 0 ? 'data' : `data/${shown.join('/')}`;
}
