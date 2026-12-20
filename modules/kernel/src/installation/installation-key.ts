import type { KeyRing, Store } from '../core-tier/types.ts';
import type { ActorRole } from '../host/types.ts';
import type { Clock, IDSource } from '../types.ts';

// What startHost needs of an opened installation. Only the kernel holds the symbol.
export const installationKey: unique symbol = Symbol('nixie.kernel.installation');

export interface HeldInstallation {
  readonly store: Store;
  readonly keyRing: KeyRing;
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly roles: readonly ActorRole[];

  // Copies the store before the first migration of this start, and does nothing after that, so one
  // copy covers the kernel's tables and the features'.
  readonly beforeUpgrade: () => Promise<void>;

  // Runs the copy's end step once, when a copy was made, after the host is whole.
  readonly endUpgrade: () => Promise<void>;
}
