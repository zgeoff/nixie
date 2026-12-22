import { z } from 'zod';
import { hasFileMark } from '../messages/has-file-mark.ts';
import type { AnyMessageType } from '../types.ts';

// The stored names of the types whose schema marks a file. It throws for a type that no JSON Schema
// can show, whose files nothing could find.
export function collectFileTypes(types: ReadonlyMap<string, AnyMessageType>): ReadonlySet<string> {
  const marking = [...types].filter(([name, type]) => hasFileMark(buildValueSchema(name, type)));

  return new Set(marking.map(([name]) => name));
}

function buildValueSchema(name: string, type: AnyMessageType): unknown {
  try {
    return z.toJSONSchema(type.value, { unrepresentable: 'any' });
  } catch (error) {
    throw new Error(
      `no JSON Schema can show the value of the message type ${name}, so its files can't be found; change the schema of its value`,
      { cause: error },
    );
  }
}
