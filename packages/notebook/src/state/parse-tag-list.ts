import invariant from 'tiny-invariant';

// The projection writes tags as a JSON list of strings, or NULL once the content is forgotten.
export function parseTagList(text: string | null): readonly string[] | null {
  if (text === null) {
    return null;
  }

  const parsed: unknown = JSON.parse(text);

  invariant(
    Array.isArray(parsed) && parsed.every((tag) => typeof tag === 'string'),
    'a notebook tags column must hold a JSON list of strings',
  );

  return parsed.filter((tag) => typeof tag === 'string');
}
