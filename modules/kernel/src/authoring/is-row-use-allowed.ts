import type { InstalledOperation } from '../kernel-parts.ts';
import { isUseAllowed } from './is-use-allowed.ts';
import type { UseLimit } from './is-use-allowed.ts';

// Whether work under these limits may use an operation that comes and goes. Such an operation counts
// as a thing of its row's type, so a limit can name three tools of a server, and passes to whatever
// the work starts.
export function isRowUseAllowed(
  onlyUses: readonly UseLimit[],
  entry: Pick<InstalledOperation, 'name' | 'row'>,
): boolean {
  return entry.row === null || isUseAllowed(onlyUses, { type: entry.row, id: entry.name });
}
