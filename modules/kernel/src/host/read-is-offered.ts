import { toErrorFields } from '@heynixie/logger';
import type { ActionsEnv } from '../act/types.ts';
import type { InstalledOperation, KernelContext } from '../kernel-parts.ts';
import { buildFeatureReadTx } from '../transactions/build-feature-read-tx.ts';
import type { WiredRead } from '../types.ts';
import { buildPortScope } from './bind-kits.ts';

interface OfferDeps {
  readonly context: KernelContext;
  readonly env: ActionsEnv;
}

// Whether a list of tools shows the operation now, as its feature says from the store. One that
// fails to say shows, because the operation refuses by itself.
export async function readIsOffered(
  deps: OfferDeps,
  wired: WiredRead,
  entry: InstalledOperation,
): Promise<boolean> {
  const isOffered = entry.operation.isOffered;

  if (isOffered === undefined) {
    return true;
  }

  const context = deps.context;
  const wires = deps.env.wired;

  const scope = buildPortScope(
    entry.feature,
    { env: deps.env, log: context.log, ids: context.ids, clock: context.clock },
    wires.readFacts(wired),
  );

  try {
    return await isOffered(buildFeatureReadTx(wires.readRead(wired), scope));
  } catch (error) {
    context.writeLine(
      'kernel.offer_failed',
      { operation: entry.name, ...toErrorFields(error) },
      'error',
    );

    return true;
  }
}
