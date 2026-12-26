import type { SubjectRef } from '@heynixie/kernel';
import type { UseNames } from '../types.ts';

export interface NamedUse {
  readonly subject: SubjectRef;
  readonly name: string;
}

// The names by the short ID that a rule holds. A thing without a short ID can't be in a rule.
export async function readNamesByShortID(
  named: readonly NamedUse[],
  readShortID: (subject: SubjectRef) => Promise<string | null>,
): Promise<UseNames> {
  const names = new Map<string, string>();

  for (const one of named) {
    const shortID = await readShortID(one.subject);

    if (shortID !== null) {
      names.set(shortID, one.name);
    }
  }

  return names;
}
