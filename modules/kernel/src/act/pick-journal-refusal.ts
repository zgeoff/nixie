import type { InstalledOperation } from '../kernel-parts.ts';

// Why a script may not call the operation, or null when it may. A replay returns the call's first
// result, so an operation whose result the log does not keep whole cannot be replayed.
export function pickJournalRefusal(installed: InstalledOperation): string | null {
  if ((installed.operation.secret?.output?.length ?? 0) > 0) {
    return `${installed.name} keeps secret output, so a script cannot call it`;
  }

  if (!installed.storesResult) {
    return `${installed.name} keeps no result, so a script cannot call it`;
  }

  return null;
}
