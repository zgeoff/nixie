import type { InstalledOperations } from '../kernel-parts.ts';
import type { SendRow } from './types.ts';

// Whether this start left out the send's feature, or the feature that brought it. Such a send waits
// where it is. A feature that is here and has the operation no more leaves the send nothing to wait
// for.
export function isSendAway(
  operations: Pick<InstalledOperations, 'get' | 'hasFeature'>,
  row: Pick<SendRow, 'brought_by' | 'operation'>,
): boolean {
  const feature = row.brought_by ?? row.operation.slice(0, row.operation.indexOf('.'));

  return !operations.hasFeature(feature) && operations.get(row.operation) === undefined;
}
