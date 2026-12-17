import type { WakeItem } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';
import { writeNewWake } from './write-new-wake.ts';

// The wake port: a caller learns nothing of whether the key was already queued.
export async function writeWake(tx: WriteTx<LoopScope>, item: WakeItem): Promise<void> {
  await writeNewWake(tx, item);
}
