import type { SubjectRef } from '../core-tier/types.ts';
import type { Capability, OperationMap, UntypedCapability } from '../types.ts';

export interface TypedShape extends UntypedCapability {
  readonly act: UntypedCapability['actUnchecked'];
  readonly narrow: (reach: readonly string[], cause: readonly SubjectRef[]) => UntypedCapability;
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
    narrow: (reach, cause) => typeCapability(untyped.narrowUnchecked(reach, cause)),
  };
}
