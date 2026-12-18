import type { ApplyTx, InstalledUse, NoIntent, Scope, WiredRead, WiredTx } from '@heynixie/kernel';
import type { SecretHead, SecretReplace } from '../stored/types.ts';
import type { Binding, CardPart } from '../types.ts';
import type { OAuthGrant, SecretSocket } from '../use/types.ts';
import type { EndingOutcome } from './holdings-projection.ts';

// The service key, which is also the owner of the stored secrets.
export const SECRETS_SERVICE = 'secrets';

// Joins a use to the running service. Only this package holds the symbol.
export const attachKey: unique symbol = Symbol('nixie.secrets.attach');

// What the provider of a renewing sign-in needs. The stored secret is the refresh token.
export type GrantOptions = Omit<OAuthGrant, 'slot'>;

export interface SecretOptions {
  // What this secret is to the feature, such as card. Each type of one feature is its own.
  readonly type: string;

  // Where each one may go and how it is placed there, unless add says otherwise for one. Left out, add
  // must say.
  readonly binding?: Binding;
  readonly grant?: GrantOptions;
}

// A sign-in of one secret's own, such as one MCP server's. Its client secret is sealed with it.
export type OwnGrant = Omit<GrantOptions, 'clientSecret'> & { readonly clientSecret: string };

export interface NewSecret {
  readonly value: string;
  readonly label: string;

  // Where this one may go, such as the site of one password, in place of the feature's default.
  readonly binding?: Binding;
  readonly grant?: OwnGrant;
}

export interface HeldSecretHead extends SecretHead {
  // null when nixie can no longer read where it may go, and then it goes nowhere
  readonly binding: Binding | null;

  // the user turned it off, and it keeps its value
  readonly isOff: boolean;
}

// How the end of a secret went. pending: the provider isn't told yet.
export type Ending = EndingOutcome | 'pending';

// An action's own transaction, so a change of sites always passes the rules.
export type WideningTx = Pick<ApplyTx<Scope, NoIntent>, 'wired'> & {
  readonly action: Pick<ApplyTx<Scope, NoIntent>['action'], 'widensAccess'>;
};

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
  readonly add: (wired: WiredTx, added: NewSecret) => Promise<HeldSecretHead>;
  readonly list: (wired: WiredRead) => Promise<readonly HeldSecretHead[]>;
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

  // How an ended secret went, for the feature to tell the user, or null for one that never ended. It
  // stays readable after the secret is erased.
  readonly readEnding: (wired: WiredRead, ref: string) => Promise<Ending | null>;

  // Changes where a secret may go. It throws unless the action's impact says that it widens access, so
  // the rules always see it. Returns false for a secret that is gone.
  readonly rebind: (tx: WideningTx, ref: string, binding: Binding) => Promise<boolean>;

  // Cuts every use and refuses each later one until turnOn, and keeps the value.
  readonly turnOff: (wired: WiredTx, ref: string) => Promise<boolean>;
  readonly turnOn: (wired: WiredTx, ref: string) => Promise<boolean>;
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
