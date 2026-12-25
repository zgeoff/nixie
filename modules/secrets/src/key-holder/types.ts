import type { ActionID, FeatureKit, ReadTx, WiredReadPort } from '@heynixie/kernel';
import type { ServiceTables } from '../service/sites-projection.ts';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import type { StoredSecrets } from '../stored/types.ts';

export type SecretsKit = Pick<
  FeatureKit<ServiceScope>,
  'operation' | 'port' | 'readPort' | 'worker'
>;

export type SecretsTx = ReadTx<ServiceScope>;

export type Stored = StoredSecrets<'secrets', 'secret', ServiceTables>;

// The 32 bytes that seal a value, under the ID that the secret keeps. The holder of the key makes
// both. Secrets stores the ID, and never the bytes.
export interface ValueKey {
  readonly keyID: string;
  readonly key: Uint8Array;
}

interface KeyRequest {
  readonly actionID: ActionID;
  readonly keyID: string;

  // The secrets that the key would open.
  readonly refs: readonly string[];

  // The work that asks: the action's own apply, or an attempt of its send, which waits in each hold.
  readonly reader: 'apply' | 'attempt';
}

// Whom secrets asks to open a sealed value for one action. The distribution wires it, and no feature
// gets it.
export interface KeyHolder {
  // The one feature whose secrets may be sealed.
  readonly feature: string;

  // What opens a sealed secret, as a sentence for a refusal and a card. The assistant can read it too.
  readonly howToOpen: string;

  // The key that the action may use now, or null for none. It throws for an action that may not open
  // these secrets at all.
  readonly readKey: WiredReadPort<[request: KeyRequest], Uint8Array | null>;

  // Uses the key up, so the action opens nothing more with it. False when it is gone already.
  readonly takeKey: (actionID: ActionID, keyID: string) => boolean;

  // Forgets every key it holds in memory, as nixie stops.
  readonly dropKeys: () => void;
}
