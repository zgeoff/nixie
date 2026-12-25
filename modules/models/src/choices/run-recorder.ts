import { declined } from '@heynixie/kernel';
import type { WiredTx, WriteTx } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';

// Runs the distribution's own record of a request. What it wrote is undone when it throws, and the
// text of its error comes back.
export async function runRecorder(
  tx: WriteTx<ModelsScope>,
  record: (wired: WiredTx) => Promise<void>,
) {
  try {
    await record(tx.wired);

    return null;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);

    return declined(detail);
  }
}
