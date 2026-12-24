import type { Feature } from '../types.ts';

// The operations that come with a grant of this one, as their grantedWith says.
export function listGrantedWith(
  operations: Readonly<Record<string, Pick<Feature['operations'][string], 'grantedWith'>>>,
  granted: string,
): readonly string[] {
  return Object.keys(operations).filter((name) => operations[name]?.grantedWith === granted);
}
