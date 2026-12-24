import type { ActionID, InstalledUse, SealedSecret, WiredRead, WiredTx } from '@heynixie/kernel';
import type {
  BeginSignIn,
  BeginTx,
  BegunSignIn,
  SignInAccount,
  SignInHooks,
} from '../sign-in/types.ts';
import type { PasswordRules, Sites } from '../types.ts';
import type { GrantSite, SignInTrouble } from '../use/types.ts';
import type { RemovalOutcome } from './sites-projection.ts';

// The service key, which is also the owner of the stored secrets.
export const SECRETS_SERVICE = 'secrets';

// Joins a use to the running service. Only this package holds the symbol.
export const attachUse: unique symbol = Symbol('nixie.secrets.attach');

// What the provider of a renewing sign-in needs. The stored value is the refresh token.
export type DefaultSignIn = Omit<GrantSite, 'openNetwork'>;

// A sign-in of one secret's own, such as one MCP server's. A client secret is sealed with it.
export type SignIn = Omit<DefaultSignIn, 'clientSecret'> & {
  readonly clientSecret?: string;

  // The private range that the server's own host may be in, such as 192.168.1.0/24. It counts only
  // for a provider's address on a host that the secret's sites name.
  readonly within?: string;

  // Whose sign-in it is, for one that shares its grant with another.
  readonly account?: SignInAccount;
};

// A sign-in as nixie keeps it. One made in the browser names its client's secret, read each time.
export type KeptSignIn = SignIn & { readonly clientRef?: string };

export interface SecretOptions {
  // What this secret is to the feature, such as card. Each type of one feature is its own.
  readonly type: string;

  // For each secret that put gives none of its own.
  readonly sites?: Sites;
  readonly signIn?: DefaultSignIn;

  // Whether you may see a value on a page, with secrets.reveal. Left out, nobody sees one.
  readonly isRevealable?: boolean;
}

export interface PutSites {
  readonly sites?: Sites;
  readonly signIn?: SignIn;

  // The action that asked for this sign-in, when a worker keeps it later. Left out, it is the action
  // that the put is part of.
  readonly signedInBy?: ActionID;
}

// A value of the feature's own, or a password that nixie makes, which you see only by revealing it.
type PutValue =
  | { readonly value: string; readonly make?: undefined }
  | { readonly value?: undefined; readonly make: PasswordRules };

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

    // The ref of another secret of the type. While that one is locked, this one takes its lock, and
    // the action needs the key of its own tap for it.
    readonly lockWith?: string;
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
  // value that is locked. False when put changed no value.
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
  // locked value, whose length nixie can't tell.
  readonly isTooShortToScrub: boolean | null;

  // Eight hex digits, so you can tell two values apart. null for one that nixie can't open.
  readonly fingerprint: string | null;

  // null for one that is not locked
  readonly lockID: string | null;

  // Why the last renewals of a sign-in failed, or null while they work. After a restart it is null
  // until one fails.
  readonly trouble: SignInTrouble | null;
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

// A feature's secrets of one type. It never sees a value.
export interface SecretHandle {
  // Adds one, or changes the one ref names. A change of sites or signIn throws
  // unless the action's impact says that it widens access, so the rules always see it. Sites that
  // only take some of the present ones away need no such action.
  readonly put: (tx: PutTx, secret: PutSecret) => Promise<PutResult>;

  // Locks these under one new key, so nixie can't open them without your passkey. From this commit
  // nixie holds none of their values. Only secrets that are typed into a page can be locked.
  readonly lock: (tx: PutTx, refs: readonly string[]) => Promise<{ readonly lockID: string }>;

  // Opens every secret under the lock of the one that ref names. It throws unless this action's tap
  // brought the key of that lock.
  readonly unlock: (tx: PutTx, ref: string) => Promise<void>;

  // From this commit nobody can use it. The service then tells its provider and erases it, and a
  // crash in between only delays them. Returns false for one that is gone already.
  readonly remove: (tx: WriteTx, ref: string) => Promise<boolean>;
  readonly list: (tx: ReadTx) => Promise<SecretsList>;

  // Signs with a key pair by ES256, and gives the 64 raw bytes. It opens a read of its own, so a
  // worker or a send calls it, never a transaction.
  readonly sign: (ref: string, bytes: Uint8Array) => Promise<Uint8Array>;

  // What a fetch, a socket or a page takes in place of the secret.
  readonly seal: (ref: string) => SealedSecret;
}

// Starts a sign-in in the browser of whoever acts. It throws for one that nixie can't keep safe.
type BeginFor = (tx: BeginTx, asked: BeginSignIn) => Promise<BegunSignIn>;

export interface AttachedHandle extends SecretHandle {
  readonly begin: BeginFor;
}

export interface Attachable {
  readonly [attachUse]: {
    readonly options: SecretOptions;

    // Left out by a use whose secrets no browser signs in to.
    readonly hooks?: SignInHooks;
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
