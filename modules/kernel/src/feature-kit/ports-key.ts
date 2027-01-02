import type { KernelBindings } from '../types.ts';

export const portsKey: unique symbol = Symbol('nixie.kernel-ports');

export interface PortsHandle {
  // Returns the release, which the host calls when it stops.
  readonly bind: (reads: KernelBindings) => () => void;
}
