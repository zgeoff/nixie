import { toErrorFields } from '@heynixie/logger';
import type { HeldInstallation } from '../installation/installation-key.ts';
import type { Log } from '../types.ts';

// The host is whole by now, so a throw here gets a line, and the host still starts.
export async function runUpgradeEnd(
  upgrade: Pick<HeldInstallation, 'endUpgrade'> | undefined,
  log: Log,
): Promise<void> {
  try {
    await upgrade?.endUpgrade();
  } catch (error) {
    // A copy that keeps its keys can still be read after a forget.
    log('kernel.upgrade_end_failed', { ...toErrorFields(error) }, 'error');
  }
}
