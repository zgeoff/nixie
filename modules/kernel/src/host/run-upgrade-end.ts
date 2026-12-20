import type { HeldInstallation } from '../installation/installation-key.ts';
import type { WorkerFailure } from './start-worker-loops.ts';

// The host is whole by now, so a throw here is reported, and the host still starts.
export async function runUpgradeEnd(
  upgrade: Pick<HeldInstallation, 'endUpgrade'> | undefined,
  onWorkerFailure: (failure: WorkerFailure) => void,
): Promise<void> {
  try {
    await upgrade?.endUpgrade();
  } catch (error) {
    onWorkerFailure({
      worker: 'kernel.upgrade',
      reason: `the upgrade did not end: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
}
