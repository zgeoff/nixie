import type { Sql } from '@heynixie/storage';
import type { EventEnvelope, JsonObject, ProjectedEvent, Projection } from '../types.ts';

export function applyToProjections(
  sql: Sql,
  projections: readonly Projection[],
  envelope: EventEnvelope,
  payload: JsonObject,
): void {
  const event: ProjectedEvent = { ...envelope, data: payload };

  for (const projection of projections) {
    if (projection.kinds.includes(envelope.kind)) {
      projection.apply(sql, event);
    }
  }
}

export function forgetInProjections(
  sql: Sql,
  projections: readonly Projection[],
  envelope: EventEnvelope,
): void {
  for (const projection of projections) {
    if (projection.kinds.includes(envelope.kind)) {
      projection.forget(sql, envelope);
    }
  }
}
