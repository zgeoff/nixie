import { formatList } from './format-list.ts';

// What a sign-out ended, by the names nixie answers with, null for one it can't read.
export function describeSignedOut(ended: readonly (string | null)[]): string {
  const names = ended.map((name) => (name === null ? 'a browser with no name' : `“${name}”`));

  return names.length === 0 ? 'It was signed out already.' : `Signed out ${formatList(names)}.`;
}
