import type { Capability, OperationMap, UntypedCapability } from '../types.ts';

export interface TypedShape extends UntypedCapability {
  readonly act: UntypedCapability['actByName'];
}

// The checks all run in the untyped capability; this only gives it the types of the operations in
// its reach.
export function typeCapability<Ops extends OperationMap>(
  untyped: UntypedCapability,
): Capability<Ops>;

export function typeCapability(untyped: UntypedCapability): TypedShape {
  return {
    ...untyped,
    act: untyped.actByName,
  };
}
