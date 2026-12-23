import type {
  ActionID,
  Scope,
  SealedSecret,
  SubjectRef,
  WiredReadPort,
  WiredTx,
  WriteTx,
} from '@heynixie/kernel';
import type { Sites } from '../service/attach-use.ts';
import type { SitesRead } from '../service/own-sites.ts';
import type { RenewedAt, SecretRef } from '../stored/types.ts';
import type { SignInTrouble } from '../use/types.ts';

// The outside service that you sign in to, in its own words.
export interface SignInProvider {
  readonly authorizeURL: string;
  readonly tokenURL: string;

  // Left out, the provider has no way to be told that a sign-in ended.
  readonly revokeURL?: string;

  // Who its returns and its ID tokens say they are from. Left out only with namesNoIssuer. Take it
  // from the feature's own code, or from a description that the issuer's own address served: a
  // server that could name another's issuer would be handed that provider's codes.
  readonly issuer?: string;

  // Its returns carry no issuer, by its own documents. Set it only for a provider that the feature's
  // own code names, and never from what a server says about itself.
  readonly namesNoIssuer?: true;
}

// The transaction of the action that asks.
export interface BeginTx {
  readonly wired: WiredTx;
  readonly action: {
    readonly id: ActionID;
    readonly cause: readonly SubjectRef[];
    readonly approvedBy: readonly SubjectRef[] | null;
    readonly widensAccess: boolean;
  };
}

// What the distribution knows of the browsers you sign in with.
export interface SignInBrowsers {
  // Whether the session is live and unlocked.
  readonly isSessionOpen: WiredReadPort<[sessionID: string], boolean>;

  // The type of the subject that a session's actions have in their cause.
  readonly sessionType: string;

  // Where each provider sends your browser back to, or null while nixie has no address of its own.
  readonly returnURL: string | null;
}

export interface BeginSignIn {
  readonly provider: SignInProvider;

  // The secret is a sealed one of the feature's own, whose placement is client. Left out for a public
  // client.
  readonly client: { readonly id: string; readonly secret?: SealedSecret };
  readonly scopes: readonly string[];

  // More that the provider's page asks for, such as access_type.
  readonly params?: Readonly<Record<string, string>>;

  // Where the token may go once you have signed in.
  readonly sites: Sites;

  // The path of nixie's own page that opens once the sign-in has finished.
  readonly returnTo: string;

  // The sign-in to renew, which keeps its ref. Left out for a new one.
  readonly replaces?: string;

  // The server that the token is for, as RFC 8707 names it.
  readonly resource?: string;

  // The private range that the server's own host may be in, such as 192.168.1.0/24.
  readonly within?: string;
}

export interface BegunSignIn {
  readonly signIn: string;

  // Holds the state, so the operation that returns it lists it as secret output.
  readonly authorizeURL: string;
  readonly expiresAtMs: number;
}

// Whose sign-in it is, once an ID token said so.
export interface SignInAccount {
  readonly issuer: string;
  readonly subject: string;
}

export interface SignedIn {
  readonly signIn: string;
  readonly ref: string;

  // null when the provider gave no ID token that nixie can check
  readonly account: { readonly subject: string; readonly email: string | null } | null;

  // What you granted, which may be fewer than the feature asked for.
  readonly scopes: readonly string[];
  readonly endsAtMs: number | null;
}

export type SignInFailure =
  | 'refused-by-you'
  | 'expired'
  | 'wrong-issuer'
  | 'other-account'
  | 'nothing-lasting'
  | 'removal-under-way'
  | 'provider-refused'
  | 'provider-unreachable'

  // the browser locked or signed out before the token came, the feature could not take it, or the
  // sign-in that it renews may go to fewer places since
  | 'not-kept';

// The first three change nothing and call no hook. try-again: the code never left nixie.
export type SignInRefusal = 'not-found' | 'other-session' | 'try-again' | SignInFailure;

export interface SignInReturn {
  readonly sessionID: string;
  readonly state: string;
  readonly code: string | null;
  readonly error: string | null;

  // the return's iss
  readonly issuer: string | null;
}

// to is the feature's returnTo.
export type FinishedSignIn =
  | { readonly kind: 'finished'; readonly to: string }
  | { readonly kind: 'refused'; readonly reason: SignInRefusal };

export type FinishSignIn = (asked: SignInReturn) => Promise<FinishedSignIn>;

export interface FailedSignIn {
  readonly signIn: string;
  readonly reason: SignInFailure;
}

export interface ChangedSignIn {
  readonly ref: string;
  readonly now: 'working' | 'failing' | 'ended';
  readonly reason: SignInTrouble['reason'] | null;
}

// Each hook runs as its feature, in the write that it tells of. It has no action and no send.
export interface SignInOptions<S extends Scope> {
  // What these sign-ins are to the feature, such as account.
  readonly type: string;

  // The token is saved in the same commit. A throw keeps nothing, and nixie ends the token.
  readonly onSignedIn: (tx: WriteTx<S>, signedIn: SignedIn) => Promise<void>;
  readonly onFailed: (tx: WriteTx<S>, failed: FailedSignIn) => Promise<void>;

  // A sign-in's renewals began to fail, work again, or the provider ended it.
  readonly onChanged: (tx: WriteTx<S>, changed: ChangedSignIn) => Promise<void>;
}

// The hooks as the service runs them, each in the feature's own scope.
export interface SignInHooks {
  readonly onSignedIn: (wired: WiredTx, signedIn: SignedIn) => Promise<void>;
  readonly onFailed: (wired: WiredTx, failed: FailedSignIn) => Promise<void>;
  readonly onChanged: (wired: WiredTx, changed: ChangedSignIn) => Promise<void>;
}

// One grant at a provider, whichever sign-ins hold a token of it.
export interface GrantName {
  readonly clientID: string;
  readonly account?: SignInAccount | undefined;
}

export interface KeptGrants {
  // every sign-in that nobody removed
  readonly kept: readonly Pick<RenewedAt, 'isEnded' | 'ref'>[];

  // every secret whose removal isn't written yet
  readonly removing: readonly SecretRef[];
  readonly sites: ReadonlyMap<string, SitesRead>;
}

// What nixie seals of a sign-in that waits for its return.
export interface PendingSignIn {
  readonly actionID: ActionID;
  readonly verifier: string;
  readonly redirectURI: string;
  readonly provider: SignInProvider;
  readonly clientID: string;
  readonly clientRef?: string;
  readonly scopes: readonly string[];
  readonly sites: Sites;
  readonly returnTo: string;
  readonly replaces?: string;

  // Whether the action that asked may give a kept sign-in more places to go.
  readonly mayWiden: boolean;
  readonly resource?: string;
  readonly within?: string;
}
