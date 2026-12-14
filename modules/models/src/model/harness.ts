import type { GrantSpec, SandboxImageKey, SandboxSizeRow, SecretSpec } from '@heynixie/sandbox';
import type { ModelAPI } from '@heynixie/wire/gateway';
import type { LoopTurnProfile } from '@heynixie/wire/loop';
import type { ModelGrantSecret } from './grant-model-secret';

export interface HarnessGuest {
  // the guest's folder under guests/
  readonly package: string;

  // the file under the guest's src/ that runs a turn
  readonly entries: { readonly turn: string };
}

export interface Harness {
  readonly api: ModelAPI;
  readonly buildGrant: (secret: ModelGrantSecret) => GrantSpec;
  readonly guest: HarnessGuest;

  // the key of the guest's image in the sandbox manifest
  readonly imageKey: SandboxImageKey;

  readonly sizeRows: {
    readonly conversation: SandboxSizeRow;
    readonly systemTask: SandboxSizeRow;
  };

  // the name of the model provider that the owner reads in a failure of its API
  readonly providerName: string;

  // the HTTP header that carries the model secret
  readonly secretHeader: SecretSpec['header'];

  // 'kept': a session nixie resumes. 'one-off': a session nixie never resumes, such as a check's.
  readonly toTurnProfile: (use: 'kept' | 'one-off') => LoopTurnProfile;

  readonly contextWindow: number;
}
