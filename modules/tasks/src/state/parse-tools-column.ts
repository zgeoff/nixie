import invariant from 'tiny-invariant';

// The projection writes the column from a list of names the event parser accepted.
export function parseToolsColumn(text: string): readonly string[] {
  const parsed: unknown = JSON.parse(text);

  invariant(
    Array.isArray(parsed) && parsed.every((name) => typeof name === 'string'),
    'a tasks names column holds a list of names',
  );

  return parsed.filter((name) => typeof name === 'string');
}
