import { subscribeToRecordCommits } from '@heynixie/log/records';
import { toErrorFields } from '@heynixie/logger';
import type { ServerParts } from '../types';
import type { VaultPart } from './start-vault-part';

type TapSweepParts = Pick<ServerParts, 'log' | 'apiContext' | 'background'> & {
  readonly cleanup: Pick<ServerParts['cleanup'], 'defer'>;
};

// After each commit, drops the key that a tap holds for an action that no longer waits for its
// attempt: a stop cancelled it, its deadline passed, or a rule denied it. The tap's own lifetime
// and the end of each attempt drop the rest.
export async function startVaultTapSweep(
  parts: TapSweepParts,
  vault: Pick<VaultPart, 'service'>,
): Promise<void> {
  const sweep = async () => {
    try {
      await vault.service.sweepTaps();
    } catch (error) {
      parts.log('vault.tap_sweep_failed', toErrorFields(error), 'warn');
    }
  };

  const unsubscribe = subscribeToRecordCommits(parts.apiContext.log.writer, () => {
    parts.background.run('drop the keys of finished taps', sweep);
  });

  await parts.cleanup.defer(() => {
    unsubscribe();
  });
}
