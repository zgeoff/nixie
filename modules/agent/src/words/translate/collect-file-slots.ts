import { collectMarkedValues } from '@heynixie/kernel';
import type { MarkedValue } from '@heynixie/kernel';

export interface FileSlot extends Pick<MarkedValue, 'path' | 'isSure' | 'isName'> {
  readonly value: string;
}

// Each value that names a file, by the walk that the files service checks an input with.
export function collectFileSlots(
  schema: unknown,
  value: unknown,
  textMarks: readonly string[] = [],
): readonly FileSlot[] {
  const byKey = new Map<string, FileSlot>();

  for (const marked of collectMarkedValues(schema, value, { textMarks })) {
    if (marked.mark.kind !== 'file' || typeof marked.value !== 'string') {
      continue;
    }

    const key = JSON.stringify([marked.path, marked.isName]);

    byKey.set(key, {
      path: marked.path,
      value: marked.value,
      isSure: marked.isSure || byKey.get(key)?.isSure === true,
      isName: marked.isName,
    });
  }

  return [...byKey.values()];
}
