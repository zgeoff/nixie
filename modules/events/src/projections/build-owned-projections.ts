import type { Owner } from '@heynixie/storage';
import type { BoundProjection, OwnedProjections, Projection } from '../types.ts';

// Hides the projections' table types behind the write transaction, so the log keeps owners with
// different tables in one list. Each call narrows the transaction to the owner's tables.
export function buildOwnedProjections<Tables extends { readonly [K in keyof Tables]: object }>(
  owner: Owner<Tables>,
  projections: readonly Projection<Tables>[],
): OwnedProjections {
  return {
    owner: owner.name,
    projections: projections.map((projection) => bindProjection(owner, projection)),
  };
}

function bindProjection<Tables extends { readonly [K in keyof Tables]: object }>(
  owner: Owner<Tables>,
  projection: Projection<Tables>,
): BoundProjection {
  return {
    owner: owner.name,
    name: projection.name,
    version: projection.version,
    kinds: projection.kinds,
    reset: (tx) => projection.reset(owner.toTables(tx)),
    apply: (tx, event) => projection.apply(owner.toTables(tx), event),
    forget: (tx, event) => projection.forget(owner.toTables(tx), event),
  };
}
