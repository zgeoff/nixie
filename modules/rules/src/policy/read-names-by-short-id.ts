import type { SubjectRef } from '@heynixie/kernel';
import type { UseNames } from '../types.ts';

export interface NamedUse {
  readonly subject: SubjectRef;
  readonly name: string;
}

// The names of each type by the short ID that a rule holds. A thing without a short ID can't be in a rule.
export async function readNamesByShortID(
  named: readonly NamedUse[],
  readShortID: (subject: SubjectRef) => Promise<string | null>,
  subjects?: readonly SubjectRef[],
): Promise<UseNames> {
  const names = new Map<string, Map<string, string>>();

  for (const one of named) {
    // A card can offer a rule only for things the action uses.
    if (
      subjects &&
      !subjects.some((used) => used.type === one.subject.type && used.id === one.subject.id)
    ) {
      continue;
    }

    const ofType = names.get(one.subject.type) ?? new Map<string, string>();

    const shortID = await readShortID(one.subject);

    if (shortID !== null) {
      ofType.set(shortID, one.name);
    }

    names.set(one.subject.type, ofType);
  }

  return names;
}
