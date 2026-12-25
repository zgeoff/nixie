import type { ReadTx } from '@heynixie/kernel';
import { readService } from '../state/read-service.ts';
import type { CodingScope } from '../types.ts';

// Whether to show what only a thread may call: while a service is connected.
export async function probeIsConnected(tx: ReadTx<CodingScope>): Promise<boolean> {
  const service = await readService(tx);

  return service !== null;
}
