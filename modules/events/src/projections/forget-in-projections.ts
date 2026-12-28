import type { WriteTransaction } from '@heynixie/storage';
import { isStoreFailure } from '@heynixie/storage';
import type { BoundProjection, EventEnvelope } from '../types.ts';

export async function forgetInProjections(
  tx: WriteTransaction,
  projections: readonly BoundProjection[],
  envelope: EventEnvelope,
  isReplaying = false,
): Promise<void> {
  for (const projection of projections) {
    if (projection.kinds.includes(envelope.kind)) {
      await forgetInProjection(tx, projection, envelope, isReplaying);
    }
  }
}

// A projection that needs clear fields the event lost throws, and then keeps its rows, which never
// hold a person's words. A failure of the store still throws.
export async function forgetInProjection(
  tx: WriteTransaction,
  projection: BoundProjection,
  envelope: EventEnvelope,
  isReplaying = false,
): Promise<void> {
  if (envelope.isClearLost !== true) {
    await projection.forget(tx, envelope, isReplaying);

    return;
  }

  let refusal: unknown;

  try {
    await tx.withSavepoint(async (inner) => {
      try {
        await projection.forget(inner, envelope, isReplaying);
      } catch (error) {
        refusal = isStoreFailure(error) ? undefined : error;
        throw error;
      }
    });
  } catch (error) {
    if (refusal === undefined || error !== refusal) {
      throw error;
    }
  }
}
