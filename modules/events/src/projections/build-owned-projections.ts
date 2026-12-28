import type { Owner } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import type { BoundProjection, OwnedProjections, Projection } from '../types.ts';

// Hides the projections' table types behind the write transaction, so the log keeps owners with
// different tables in one list. Each call narrows the transaction to the owner's tables. With
// mustForget, a fault in a forget of these projections fails the erase.
export function buildOwnedProjections<Tables extends { readonly [K in keyof Tables]: object }>(
  owner: Owner<Tables>,
  projections: readonly Projection<Tables>[],
  options: { readonly mustForget?: true } = {},
): OwnedProjections {
  return {
    owner: owner.name,
    projections: projections.map((projection) =>
      bindProjection(owner, projection, options.mustForget === true),
    ),
  };
}

function bindProjection<Tables extends { readonly [K in keyof Tables]: object }>(
  owner: Owner<Tables>,
  projection: Projection<Tables>,
  mustForget: boolean,
): BoundProjection {
  invariant(
    Number.isSafeInteger(projection.version) && projection.version > 0,
    () => `the version of ${owner.name}.${projection.name} must be a whole number above 0`,
  );

  return {
    owner: owner.name,
    name: projection.name,
    version: projection.version,
    kinds: projection.kinds,
    mustForget,
    reset: (tx) => projection.reset(owner.toTables(tx)),
    apply: (tx, event) => projection.apply(owner.toTables(tx), event),
    forget: (tx, event, isReplaying) => projection.forget(owner.toTables(tx), event, isReplaying),
  };
}
