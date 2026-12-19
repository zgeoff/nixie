import type { Capability, OperationMap, UntypedCapability } from '../types.ts';

export interface TypedShape extends UntypedCapability {
  readonly act: UntypedCapability['actUnchecked'];
  readonly narrow: UntypedCapability['narrowUnchecked'];
}

// The checks all run in the untyped capability; this only gives it the types of the operations in
// its reach.
export function typeCapability<Ops extends OperationMap>(
  untyped: UntypedCapability,
): Capability<Ops>;

export function typeCapability(untyped: UntypedCapability): TypedShape {
  return {
    ...untyped,
    act: untyped.actUnchecked,
    narrow: (reach, cause, onlyUses) =>
      typeCapability(untyped.narrowUnchecked(reach, cause, onlyUses)),
  };
}
