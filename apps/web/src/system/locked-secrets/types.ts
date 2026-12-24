import type { ContractOutputs } from '@heynixie/contract';

export type LockView = NonNullable<ContractOutputs['session']['readLock']>;

export type AskedTap = Extract<ContractOutputs['session']['askTap'], { kind: 'asked' }>;

export type LockNeeds = NonNullable<AskedTap['lock']>;

// PKCS8 or key bytes, which their holder overwrites when it is done.
export type KeyBytes = Uint8Array<ArrayBuffer>;

// Why a passkey that answered opens nothing locked. no-copy: nixie holds no copy of the lock's key for
// it. no-key: it can't derive a key in this browser. bad-copy: its copy didn't open.
export interface LockClosed {
  readonly kind: 'lock-closed';
  readonly why: 'no-copy' | 'no-key' | 'bad-copy';
}

// A new recovery code as text, and the lock that it was found to open.
export interface ConfirmedCode {
  readonly text: string;
  readonly view: LockView;
}

// What opens the private half in this browser: a passkey that holds a copy, or the recovery code.
export type LockOpener =
  | { readonly kind: 'passkey' }
  | { readonly kind: 'recovery-code'; readonly code: KeyBytes };

// Answers at the next press of the button that opens the passkey sheet.
export type WaitForPress = () => Promise<void>;
