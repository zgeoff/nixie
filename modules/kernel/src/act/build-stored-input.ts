import invariant from 'tiny-invariant';
import type { JsonValue } from '../core-tier/types.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import { buildStoredFields } from './build-stored-fields.ts';
import { buildTextDigest } from './build-text-digest.ts';
import { parsePlainData } from './parse-plain-data.ts';
import type { ActDeps } from './types.ts';

// The input as the log keeps it, each secret field as its digest.
export function buildStoredInput(
  deps: ActDeps,
  installed: InstalledOperation,
  input: JsonValue,
): JsonValue {
  const digest = (text: string) => buildTextDigest(deps.env.fingerprint, installed.feature, text);
  const fields = installed.operation.secret?.input ?? [];
  const plain = parsePlainData(buildStoredFields(input, fields, digest));

  invariant(plain.kind === 'valid', 'an input with digested fields is still plain data');

  return plain.input;
}
