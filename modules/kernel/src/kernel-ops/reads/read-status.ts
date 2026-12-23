import { readHoldFacts } from '../../holds/read-holds.ts';
import type { KernelContext, KernelReadTx, KernelWriteTx } from '../../kernel-parts.ts';
import type { Status } from '../../types.ts';

export async function readStatus(
  ktx: KernelReadTx | KernelWriteTx,
  context: Pick<KernelContext, 'failures' | 'operations' | 'refusedPlaces'>,
): Promise<Status> {
  const facts = await readHoldFacts(ktx);

  return {
    holds: facts.holds,
    failing: context.failures.list(),
    leftOut: context.operations.listLeftOut(),
    refusedPlaces: context.refusedPlaces.list(),
  };
}
