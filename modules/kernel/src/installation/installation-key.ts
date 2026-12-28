import type { KeyRing, Store } from '../core-tier/types.ts';
import type { ActorRole } from '../host/types.ts';
import type { Clock, IDSource } from '../types.ts';
import type { UpgradeRefusal } from './open-installation.ts';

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

  // Copies the store before the first migration or rebuild of this start, and does nothing after that, so one
  // copy covers the kernel's tables and the features'.
  readonly beforeUpgrade: () => Promise<UpgradeRefusal | null>;

  // Ends any upgrade the store holds, on every start, after the host is whole.
  readonly endUpgrade: () => Promise<void>;
}
