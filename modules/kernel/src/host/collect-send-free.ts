import type { InstalledOperation } from '../kernel-parts.ts';

type Operations = ReadonlyMap<string, InstalledOperation>;

// Leaves out every operation that declares a send, so neither a new act nor a resumed approval can
// queue one.
export function collectSendFree(operations: Operations): Operations {
  return new Map([...operations].filter(([, entry]) => entry.operation.send === undefined));
}
