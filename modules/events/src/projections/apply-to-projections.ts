import type { WriteTransaction } from '@heynixie/storage';
import type { BoundProjection, EventEnvelope, JsonObject } from '../types.ts';

export async function applyToProjections(
  tx: WriteTransaction,
  projections: readonly BoundProjection[],
  envelope: EventEnvelope,
  payload: JsonObject,
): Promise<void> {
  for (const projection of projections) {
    if (projection.kinds.includes(envelope.kind)) {
      await projection.apply(tx, { ...envelope, data: payload });
    }
  }
}

export async function forgetInProjections(
  tx: WriteTransaction,
  projections: readonly BoundProjection[],
  envelope: EventEnvelope,
): Promise<void> {
  for (const projection of projections) {
    if (projection.kinds.includes(envelope.kind)) {
      await projection.forget(tx, envelope);
    }
  }
}
