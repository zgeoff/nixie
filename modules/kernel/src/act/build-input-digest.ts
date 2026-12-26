import type { JsonValue } from '../core-tier/types.ts';
import type { InstalledOperation } from '../kernel-parts.ts';
import { buildJSONDigest } from './build-json-digest.ts';
import { buildOpenInput } from './build-open-input.ts';

// What the log keeps to tell one input of an operation from another. It leaves out each secret field,
// because code that holds the root key could match a short one, such as a card's code, by trying each.
// So two inputs that differ only in a secret digest the same.
export function buildInputDigest(
  installed: Pick<InstalledOperation, 'name' | 'operation'>,
  input: JsonValue,
  fingerprint: (purpose: string, value: Uint8Array) => Uint8Array,
): string {
  const open = buildOpenInput(input, installed.operation.secret?.input ?? []);

  return buildJSONDigest(installed.name, open, fingerprint);
}
