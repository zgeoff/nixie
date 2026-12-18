import type { ActorRole, HostPlan, StartMode } from '../types.ts';

// What startHost needs of an opened installation. Only the kernel holds the symbol.
export const installationKey: unique symbol = Symbol('nixie.kernel.installation');

export interface HeldInstallation extends Pick<
  HostPlan<readonly []>,
  'store' | 'keyRing' | 'clock' | 'ids'
> {
  readonly roles: readonly ActorRole[];
  readonly mode: StartMode;

  // Does nothing once the copy is made, so one copy covers the kernel's tables and the features'.
  readonly beforeUpgrade: () => Promise<void>;
}
