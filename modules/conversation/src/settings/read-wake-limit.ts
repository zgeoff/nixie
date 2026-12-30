import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { DEFAULT_WAKE_LIMIT } from './constants.ts';
import type { WakeLimitSnapshot } from './types.ts';
import { wakeLimitSettings } from './wake-limit-settings.ts';

export async function readWakeLimit(tx: ReadTx<ChatScope>): Promise<WakeLimitSnapshot> {
  const read = await wakeLimitSettings.read(tx);
  const isWhole = await tx.readIsWhole([wakeLimitSettings.projection.name]);

  const isDamaged =
    read.issues.length > 0 || read.values.isImportedDamaged || !(isWhole || read.values.isSetAgain);

  return {
    times: isDamaged ? DEFAULT_WAKE_LIMIT : (read.values.times ?? DEFAULT_WAKE_LIMIT),
    isDamaged,
  };
}
