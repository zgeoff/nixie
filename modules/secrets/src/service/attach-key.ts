import type { InstalledUse, WiredRead, WiredTx } from '@heynixie/kernel';
import type { SecretHead, SecretReplace } from '../stored/types.ts';
import type { Binding, CardPart } from '../types.ts';
import type { OAuthGrant, SecretSocket } from '../use/types.ts';

// The service key, which is also the owner of the stored secrets.
export const SECRETS_SERVICE = 'secrets';

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.secrets.attach');

// What the provider of a renewing sign-in needs. The stored secret is the refresh token.
export type GrantOptions = Omit<OAuthGrant, 'slot'>;

export interface SecretOptions {
  // What this secret is to the feature, such as card. Each type of one feature is its own.
  readonly type: string;

  // Where it may go, and how it is placed there.
  readonly binding: Binding;
  readonly grant?: GrantOptions;
}

export interface NewSecret {
  readonly value: string;
  readonly label: string;
}

export interface Fill {
  readonly tab: string;
  readonly fields: readonly {
    readonly control: string;
    readonly ref: string;

    // which part of a payment card the value is, when it is one
    readonly cardPart?: CardPart;
  }[];
  readonly submit: string;

  // the action the fill belongs to, whose tap opens a locked secret
  readonly actionID: string;
  readonly signal: AbortSignal;
}

// What the service does for one feature's one type of secret.
export interface SecretsPorts {
  readonly add: (wired: WiredTx, added: NewSecret) => Promise<SecretHead>;
  readonly list: (wired: WiredRead) => Promise<readonly SecretHead[]>;
  readonly replace: (
    wired: WiredTx,
    ref: string,
    value: string,
    base: number,
  ) => Promise<SecretReplace>;
  readonly fetch: (ref: string, url: string, init?: RequestInit) => Promise<Response>;
  readonly connect: (ref: string, url: string, signal: AbortSignal) => Promise<SecretSocket>;
  readonly fillPage: (fill: Fill) => Promise<string>;

  // Ends a secret for good. From this commit nobody can use it. The service then tells the provider, when
  // the secret has one, and erases it, and a crash in between only delays them. Returns false for a
  // secret that is gone already.
  readonly end: (wired: WiredTx, ref: string) => Promise<boolean>;
}

export interface Attachable {
  readonly [attachKey]: {
    readonly options: SecretOptions;
    readonly attach: (ports: SecretsPorts) => () => void;
  };
}

export function readAttachable(installed: InstalledUse): Attachable {
  const use: object = installed.use;

  if (!isAttachable(use)) {
    throw new TypeError(`${installed.feature} names a secrets use that secret() did not build`);
  }

  return use;
}

function isAttachable(use: object): use is Attachable {
  return attachKey in use;
}
