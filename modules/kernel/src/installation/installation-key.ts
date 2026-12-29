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

  // Each form of the root key that the plan must scrub.
  readonly rootKeyTexts: readonly string[];
}
