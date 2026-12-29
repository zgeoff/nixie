import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import type { ChatScope } from '../chat/types.ts';
import type { WakeLimitSnapshot } from './types.ts';
import { wakeLimitSettings } from './wake-limit-settings.ts';

export async function writeImportedWakeLimit(
  tx: WriteTx<ChatScope>,
  previous: WakeLimitSnapshot,
): Promise<void> {
  const current = await wakeLimitSettings.read(tx);

  if (current.version !== 0) {
    return;
  }

  const change = await wakeLimitSettings.change(tx, {
    times: previous.times,
    isImportedDamaged: previous.isDamaged,
  });

  invariant(change.kind !== 'invalid', 'the previous wake limit fits the wake limit setting');
}
