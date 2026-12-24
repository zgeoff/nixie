import type {
  ActionID,
  ActionWork,
  AskedAction,
  AskedFrom,
  FeatureKit,
  ReadTx,
  WiredReadPort,
  WriteTx,
} from '@heynixie/kernel';
import type { SealableHandle } from '@heynixie/secrets';
import type { LocksTables } from './locks-projection.ts';

interface VaultScope {
  readonly name: 'vault';
  readonly tables: LocksTables;
  readonly subjects: 'vault.lock';
}

export type LocksKit = Pick<FeatureKit<VaultScope>, 'operation' | 'port' | 'readPort' | 'worker'>;

export type LocksReadTx = ReadTx<VaultScope>;

export type LocksWriteTx = WriteTx<VaultScope>;

// The vault's own secrets. A lock's ID is the ID of the key that seals them.
export type Entries = SealableHandle;

// What a distribution gives the vault for its locks.
export interface LockOptions {
  // A copy of the lock's key goes to a live passkey alone.
  readonly isPasskeyLive: WiredReadPort<[passkeyID: string], boolean>;

  // No for a passkey that nixie holds no record of, whose copy stays.
  readonly hasPasskeyEnded: WiredReadPort<[passkeyID: string], boolean>;

  // Both are the kernel's own ports.
  readonly readAskedAction: WiredReadPort<[from: AskedFrom], AskedAction | null>;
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

  // The key of the one lock that the action opens. Left out for one that changes the lock itself.
  readonly opens?: { readonly keyID: string; readonly sealedKey: string };
  readonly for: KeyFor;
}

export interface AskedAct {
  readonly operation: string;
  readonly input: unknown;
}

// What the page sends beside its tap. keyID is the ID of the lock, and passkeyID comes from the tap as
// the server verified it.
export interface GivenTapKey {
  readonly keyID: string;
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

  // Left out when the browser made none.
  readonly keyCopy?: NewLockCopy;
}
