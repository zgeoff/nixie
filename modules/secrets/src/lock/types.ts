import type {
  ActionID,
  ActionWork,
  AskedAction,
  FeatureKit,
  QuestionID,
  ReadTx,
  WiredReadPort,
  WriteTx,
} from '@heynixie/kernel';
import type { ServiceTables } from '../service/sites-projection.ts';
import type { ServiceScope } from '../sign-in/sign-ins-plan.ts';
import type { StoredSecrets } from '../stored/types.ts';

export type LocksKit = Pick<FeatureKit<ServiceScope>, 'operation' | 'port' | 'readPort' | 'worker'>;

export type LocksReadTx = Pick<
  ReadTx<ServiceScope>,
  | 'db'
  | 'fingerprint'
  | 'readCauseState'
  | 'readPastHolds'
  | 'readPayload'
  | 'readPayloads'
  | 'wired'
>;

export type LocksWriteTx = WriteTx<ServiceScope>;

export type Stored = StoredSecrets<'secrets', 'secret', ServiceTables>;

// What a distribution gives secrets for its locks.
export interface LockOptions {
  // A copy of the lock's key goes to a live passkey alone.
  readonly isPasskeyLive: WiredReadPort<[passkeyID: string], boolean>;

  // Both are the kernel's own ports.
  readonly readAskedAction: WiredReadPort<[questionID: QuestionID], AskedAction | null>;
  readonly readActionWork: WiredReadPort<[actionID: ActionID], ActionWork | null>;

  // The secrets that each operation opens, by its name. One that is left out opens nothing.
  readonly opens?: Readonly<Record<string, WiredReadPort<[input: unknown], readonly string[]>>>;
}

export interface LockCopy {
  readonly passkeyID: string;
  readonly copy: string;
}

// What a page needs to open the lock. All of it is public or encrypted.
export interface LockView {
  readonly salt: string;
  readonly publicKey: string;
  readonly publicKeyDigest: string;
  readonly copies: readonly LockCopy[];
  readonly recoveryCopy: string;
  readonly recoveryVersion: number;

  // how many secrets are locked
  readonly locked: number;
}

// The action that a tap's key is for: one that waits on a card, or the one that this call starts.
export type KeyFor = { readonly actionID: ActionID } | 'this-call';

export interface LockNeeds {
  // What a passkey derives its key from.
  readonly salt: string;
  readonly copies: readonly LockCopy[];

  // The one lock that the action opens, or null for one that changes the lock itself.
  readonly opens: { readonly lockID: string; readonly sealedKey: string } | null;
  readonly for: KeyFor;
}

export interface AskedAct {
  readonly operation: string;
  readonly input: unknown;
}

// What the page sends beside its tap. passkeyID comes from the tap as the server verified it.
export interface GivenTapKey {
  readonly lockID: string;
  readonly key: string;
  readonly passkeyID: string;
}

// A copy that the browser made for a new passkey, sealed from the pair of that digest.
interface NewLockCopy {
  readonly publicKeyDigest: string;
  readonly copy: string;
}

export interface PasskeyAddition {
  readonly passkeyID: string;

  // The passkey whose tap allowed it, or null for a host code.
  readonly allowedBy: string | null;
  readonly lockCopy: NewLockCopy | null;
}
