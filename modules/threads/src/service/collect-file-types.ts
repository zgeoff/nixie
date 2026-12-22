import { fieldMarks } from '@heynixie/kernel';
import { z } from 'zod';
import { hasFileMark } from '../messages/has-file-mark.ts';
import type { AnyMessageType } from '../types.ts';

// The stored names of the types whose schema marks a file.
export function collectFileTypes(types: ReadonlyMap<string, AnyMessageType>): ReadonlySet<string> {
  const marking = [...types].filter(([, type]) =>
    hasFileMark(z.toJSONSchema(type.value, { unrepresentable: 'any', metadata: fieldMarks })),
  );

  return new Set(marking.map(([name]) => name));
}
