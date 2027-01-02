import type {
  ActionID,
  InstalledUse,
  SealedSecret,
  WiredRead,
  WiredReadPort,
  WiredTx,
} from '@heynixie/kernel';
import type { ValueKey } from '../key-holder/types.ts';
import type {
  BeginSignIn,
  BeginTx,
  BegunSignIn,
  SignInAccount,
  SignInHooks,
} from '../sign-in/types.ts';
import type { ExpiryPart, PasswordLimits, Sites } from '../types.ts';
import type { GrantSite } from '../use/types.ts';
import type { RemovalOutcome } from './sites-projection.ts';

// The service key, which is also the owner of the stored secrets.
export const SECRETS_SERVICE = 'secrets';

// Joins a use to the running service. Only this package holds the symbol.
export const attachUse: unique symbol = Symbol('nixie.secrets.attach');

// What the provider of a renewing sign-in needs. The stored value is the refresh token.
export type DefaultSignIn = Omit<GrantSite, 'openNetwork'>;

// A sign-in as nixie keeps it for one secret, such as one MCP server's.
export type KeptSignIn = Omit<DefaultSignIn, 'clientSecret'> & {
  // The client's secret, read each time.
  readonly clientRef?: string;

  // One that is sealed with the sign-in.
  readonly clientSecret?: string;

  // The private range that the server's own host may be in, such as 192.168.1.0/24. It counts only
  // for a provider's address on a host that the secret's sites name.
  readonly within?: string;

  // Whose sign-in it is, for one that shares its grant with another.
  readonly account?: SignInAccount;
};

export interface ScopedSites {
  readonly bindings: Readonly<Record<string, Sites>>;
  readonly readGrant: WiredReadPort<[ref: string, grantID: string, binding: string], Sites | null>;
}

export interface ScopedHandle extends Pick<SecretHandle, 'put' | 'list' | 'remove'> {
  readonly prepareUpload: (
    ref: string,
    binding: string,
    grantID: string,
  ) => { readonly secret: SealedSecret; readonly sealRemoval: (url: string) => SealedSecret };
  readonly sealFor: (ref: string, binding: string, grantID: string) => SealedSecret;
  readonly cutGrant: (ref: string, grantID: string) => void;
}

export interface SecretOptions {
  readonly scoped?: ScopedSites;

  // What this secret is to the feature, such as token. Each type of one feature is its own.
  readonly type: string;

  // For each secret that put gives none of its own.
  readonly sites?: Sites;

  // Where this release sends the secrets that were put with sites. A kept secret goes by the entry that
  // names the same hosts and the same placement as its own sites, so a release can change its paths
  // and methods. A secret that no entry matches keeps its own.
  readonly releaseSites?: readonly Sites[];

  // For each secret that you didn't sign in to in the browser.
  readonly signIn?: DefaultSignIn;

  // Whether you may see a value on a page, with secrets.reveal. Left out, nobody sees one.
  readonly isRevealable?: boolean;

  // Why you may not see this one now, as a sentence for the page, or null. It is asked before the tap.
  readonly readRevealRefusal?: WiredReadPort<[ref: string], string | null>;
}

export interface PutSites {
  readonly sites?: Sites;

  // The action that asked for this sign-in, when a worker keeps it later. Left out, it is the action
  // that the put is part of.
  readonly signedInBy?: ActionID;
}

// A value of the feature's own, or a password that nixie makes, which you see only by revealing it.
type PutValue =
  | { readonly value: string; readonly make?: undefined }
  | { readonly value?: undefined; readonly make: PasswordLimits };

type NoValue = Readonly<Partial<Record<'value' | 'make', undefined>>>;

// It is only signed with, so it has no sites and nothing replaces it.
interface PutKeyPair {
  readonly ref?: undefined;
  readonly value?: undefined;
  readonly make: 'key-pair';
  readonly label: string;
  readonly shortID?: string | null;
}

export type NewSecret = PutSites &
  PutValue & {
    readonly ref?: undefined;
    readonly label: string;

    // The short ID of the feature's record that the secret belongs to, such as acc_7k2d, as the
    // record's own event gave it. The mark that takes the value's place then names it. Later values
    // of the secret keep it.
    readonly shortID?: string | null;
  };

// Changes what it names, and keeps the rest.
export type ChangedSecret = PutSites & (NoValue | PutValue) & { readonly ref: string };

export type PutSecret = NewSecret | ChangedSecret | PutKeyPair;

export interface PutResult {
  readonly ref: string;

  // The public half of a new key pair: the raw point of a P-256 key in base64url, which a browser
  // takes for web push. null for any other secret. nixie gives it once, so the feature keeps it.
  readonly publicKey: string | null;

  // The scrub leaves this value alone, so a reply or a result that repeats it shows it. null for a
  // value that is sealed. False when put changed no value.
  readonly isTooShortToScrub: boolean | null;
}

export interface KeptSecret {
  readonly ref: string;

  // null when nixie can no longer read it
  readonly label: string | null;

  // null for a key pair, and when nixie can no longer read them. Then it goes nowhere.
  readonly sites: Sites | null;

  // The provider ended this sign-in. Nothing sends it, and a put of a new value brings it back.
  readonly isEnded: boolean;

  // The scrub leaves this value alone, so a reply or a result that repeats it shows it. null for a
  // sealed value, whose length nixie can't tell.
  readonly isTooShortToScrub: boolean | null;

  // Eight hex digits, so you can tell two values apart. null for one that nixie can't open.
  readonly fingerprint: string | null;

  // The key that seals the value, by its ID. null for a value that nixie can open.
  readonly keyID: string | null;
}

export interface RemovedSecret {
  readonly ref: string;

  // pending: the provider isn't told yet
  readonly outcome: RemovalOutcome | 'pending';
}

export interface SecretsList {
  readonly kept: readonly KeptSecret[];
  readonly removed: readonly RemovedSecret[];
}

// The transaction of whoever writes. Only an action's own has action. A put that signs in names the
// action to the rules at each renewal, so its impact lists the provider's sites in contacts.
export interface PutTx {
  readonly wired: WiredTx;
  readonly action?: { readonly id: ActionID; readonly widensAccess: boolean };
}

interface WriteTx {
  readonly wired: WiredTx;
}

interface ReadTx {
  readonly wired: WiredRead;
}

export interface RemoveOptions {
  // Use 'dropped' only for a value that nixie made and nothing came to use, such as a new password
  // that nixie never typed. The same commit erases the value. A sign-in cannot be dropped.
  readonly old: 'dropped';
}

// A feature's secrets of one type. It never sees a value.
export interface SecretHandle {
  // Adds one, or changes the one ref names. A change of sites throws unless
  // the action's impact says that it widens access, so the rules always see it. Sites that only take
  // some of the present ones away need no such action.
  readonly put: (tx: PutTx, secret: PutSecret) => Promise<PutResult>;

  // From this commit nobody can use it. The service then tells its provider and erases it, and a
  // crash in between only delays them. Returns false for one that is gone already.
  readonly remove: (tx: WriteTx, ref: string, options?: RemoveOptions) => Promise<boolean>;
  readonly list: (tx: ReadTx) => Promise<SecretsList>;

  // Signs with a key pair by ES256, and gives the 64 raw bytes. It opens a read of its own, so a
  // worker or a send calls it, never a transaction.
  readonly sign: (ref: string, bytes: Uint8Array) => Promise<Uint8Array>;

  // What a fetch, a socket or a page takes in place of the secret. For a value with parts, a page
  // takes one part alone, by its name.
  readonly seal: (ref: string, part?: string, expiryPart?: ExpiryPart) => SealedSecret;
}

// Which of a feature's secrets are sealed.
interface SealedList {
  // False while the store lacks a record of a secret, so one that seems gone may come back at the
  // next start.
  readonly isWhole: boolean;

  // oldest first
  readonly sealed: readonly { readonly ref: string; readonly keyID: string }[];
}

// The secrets of the feature that holds the keys. nixie opens none of those that are sealed without
// that feature.
export interface SealableHandle extends Omit<SecretHandle, 'put'> {
  // The same as another feature's put. With a key it seals the value from the start, so nixie never
  // keeps it open. A sealed secret takes a new value only under its own key.
  readonly put: (tx: PutTx, secret: PutSecret, key?: ValueKey) => Promise<PutResult>;

  // Seals these values under the key, so nixie can't open them without it. From this commit nixie
  // holds none of them. Only secrets that are typed into a page can be sealed.
  readonly sealUnder: (tx: PutTx, refs: readonly string[], key: ValueKey) => Promise<void>;

  // Opens every secret that the key seals, so nixie can open them again. It throws when the key fails to
  // open one of them.
  readonly unseal: (tx: PutTx, key: ValueKey) => Promise<void>;
  readonly listSealed: (tx: ReadTx) => Promise<SealedList>;

  // Whether the key opens each secret that it seals, and there is one.
  readonly readDoesOpen: (tx: ReadTx, key: ValueKey) => Promise<boolean>;
}

// Starts a sign-in in the browser of whoever acts. It throws for one that nixie can't keep safe.
type BeginFor = (tx: BeginTx, asked: BeginSignIn) => Promise<BegunSignIn>;

export interface AttachedHandle
  extends SealableHandle, Pick<ScopedHandle, 'sealFor' | 'cutGrant' | 'prepareUpload'> {
  readonly begin: BeginFor;
}

export interface Attachable {
  readonly [attachUse]: {
    readonly options: SecretOptions;

    // Left out by a use whose secrets no browser signs in to.
    readonly hooks?: SignInHooks;

    // Only the feature of the key holder has one.
    readonly isSealable?: true;
    readonly attach: (handle: AttachedHandle) => () => void;
  };
}

export function readAttachable(installed: InstalledUse): Attachable {
  const use: object = installed.use;

  if (!isAttachable(use)) {
    throw new TypeError(`${installed.feature} names a secrets use that secrets.use did not build`);
  }

  return use;
}

function isAttachable(use: object): use is Attachable {
  return attachUse in use;
}
