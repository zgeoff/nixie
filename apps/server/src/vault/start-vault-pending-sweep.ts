import { startSweep } from '@heynixie/clock';
import { toErrorFields } from '@heynixie/logger';
import type { ServerParts } from '../types';
import type { VaultPart } from './start-vault-part';

const msPerHour = 3_600_000;

type PendingSweepParts = Pick<ServerParts, 'log'> & {
  readonly context: Pick<ServerParts['context'], 'clock'>;
  readonly cleanup: Pick<ServerParts['cleanup'], 'defer'>;
};

// At the start and then every hour, writes the notice record of each pending entry that waited past
// `pending_notice_after` with no sign-in. The notifier follows those records.
export async function startVaultPendingSweep(
  parts: PendingSweepParts,
  vault: Pick<VaultPart, 'service'>,
): Promise<void> {
  const sweep = startSweep({
    clock: parts.context.clock,
    intervalMs: msPerHour,
    runOnStart: true,
    run: async () => {
      const noticed = await vault.service.noticePending();

      if (noticed > 0) {
        parts.log('vault.pending_noticed', { count: noticed }, 'info');
      }
    },
    onError: (error) => {
      parts.log('vault.pending_sweep_failed', toErrorFields(error), 'warn');
    },
  });

  await parts.cleanup.defer(() => sweep.stop());
}
