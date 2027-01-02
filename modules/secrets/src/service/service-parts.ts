import type { FeatureKit, ServiceContext } from '@heynixie/kernel';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import type { SignInHooks } from '../sign-in/types.ts';
import type { StoredSecrets } from '../stored/types.ts';
import type { SecretDoor } from '../use/create-secret-door.ts';
import type { SecretUse } from '../use/types.ts';
import type { SecretOptions } from './attach-use.ts';
import type { ServiceTables } from './sites-projection.ts';
import type { SealedFor } from './to-secret-use.ts';

export interface Running {
  readonly door: SecretDoor;
  readonly context: ServiceContext;
}

// What each part of the running service works on.
export interface ServiceParts {
  readonly kit: Pick<FeatureKit<ServiceScope>, 'port' | 'readPort' | 'worker'>;
  readonly stored: StoredSecrets<'secrets', 'secret', ServiceTables>;

  // Both by the start of each ref, which names the feature and the type.
  readonly holderOf: (ref: string) => string;
  readonly holders: ReadonlyMap<string, SecretOptions>;
  readonly hooks: ReadonlyMap<string, SignInHooks>;
  readonly getRunning: () => Running;
  readonly readUse: (target: SealedFor) => Promise<SecretUse>;
}
