import { supportedSchemaVersion } from '../source/collect-source-refusals.ts';
import { readV1SchemaVersion } from '../source/read-v1-schema-version.ts';
import type { V1Database } from '../source/types.ts';
import type { Refusal } from '../types.ts';

// Reads v1's schema version before any other check, so a source at another release refuses as
// unsupported even when its other files would not read. Null when the version is supported or
// does not read; the damage check reports the second.
export function readSchemaRefusal(nixie: V1Database): Refusal | null {
  let version: number | null;

  try {
    version = readV1SchemaVersion(nixie);
  } catch {
    return null;
  }

  if (version === supportedSchemaVersion) {
    return null;
  }

  return {
    code: 'schema-unsupported',
    detail: `the source is at v1 schema version ${String(version)}; start the supported v1 release (schema ${String(supportedSchemaVersion)}) on it once, stop it, and take a new fingerprint`,
  };
}
