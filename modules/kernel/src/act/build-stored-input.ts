import invariant from 'tiny-invariant';
import type { JsonValue } from '../core-tier/types.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import { buildStoredFields } from './build-stored-fields.ts';
import { parsePlainData } from './parse-plain-data.ts';

// The input as the log keeps it, with a mark in place of each secret field.
export function buildStoredInput(installed: InstalledOperation, input: JsonValue): JsonValue {
  const plain = parsePlainData(buildStoredFields(input, installed.operation.secret?.input ?? []));

  invariant(plain.kind === 'valid', 'an input with marked fields is still plain data');

  return plain.input;
}
