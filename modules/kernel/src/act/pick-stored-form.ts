import type { InstalledOperation } from '../kernel-parts.ts';
import { buildStoredFields } from './build-stored-fields.ts';
import type { SettledResult, StoredForm } from './write-settled.ts';

// The form the log keeps a result in: as its kind alone for an operation that keeps no result,
// without its secret output fields, or whole.
export function pickStoredForm(installed: InstalledOperation, result: SettledResult): StoredForm {
  if (!installed.storesResult) {
    return { kind: 'kind-only' };
  }

  const secret = installed.operation.secret?.output ?? [];

  if (result.kind !== 'done' || secret.length === 0) {
    return { kind: 'whole' };
  }

  return { kind: 'value', value: buildStoredFields(result.value, secret) };
}
