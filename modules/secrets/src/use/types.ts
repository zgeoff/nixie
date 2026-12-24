import type { AskedNetwork, NetworkSocket, NetworkSocketRequest } from '@heynixie/kernel';
import type { SecretRef } from '../stored/types.ts';
import type { Binding, HttpSend, SecretSource } from '../types.ts';

type OpenSocket = (url: string, request: NetworkSocketRequest) => Promise<NetworkSocket>;

// How one request leaves, once its pass covers the place.
export interface WayOut {
  // Whether a secret may go over plain http there.
  readonly mayGoPlain: boolean;

  // Ends with the work that asked.
  readonly signal: AbortSignal;
}

export interface RequestOut extends WayOut {
  readonly send: HttpSend;
}

export interface SocketOut extends WayOut {
  readonly connect: OpenSocket;
}

// One request the browser is about to make, in the text a scan reads.
export interface LeavingRequest {
  readonly url: string;
  readonly text: string;
}

// What the browser's own code asks before it lets anything out of a page.
export interface PageChecks {
  // Why the browser must drop the request, or null. It asks about every request it makes.
  readonly findRequestRefusal: (request: LeavingRequest) => string | null;

  // Why it must refuse a picture, a click, a scroll, any other act or a download in the tab, or on
  // the whole screen for null, or null when it may. Reading the page and filling it stay allowed.
  readonly findTabRefusal: (tab: string | null) => string | null;
}

interface ValueToType {
  readonly control: string;
  readonly value: string;

  // the sites whose own frame may hold the control
  readonly origins: readonly string[];
}

interface TypeRequest {
  // the address the page must still have in the same step that types each value
  readonly origin: string;
  readonly values: readonly ValueToType[];
  readonly submit: string;
  readonly signal: AbortSignal;
}

export type TypeReport =
  | { readonly kind: 'typed'; readonly text: string }

  // the page or a control had changed, and no value is left on it
  | { readonly kind: 'refused'; readonly reason: string };

// The page a tab shows now. It stands for that page alone: once the tab leaves it, typing refuses.
export interface BrowserPage {
  // the address the browser itself reports
  readonly origin: string;
  readonly type: (request: TypeRequest) => Promise<TypeReport>;

  // ends when the tab leaves the page or closes
  readonly left: Promise<void>;

  // ends when no field of the page names a card part and holds a value, in any frame
  readonly cardGone: Promise<void>;
}

export interface Browser {
  readonly readPage: (tab: string) => Promise<BrowserPage | null>;
}

interface SlotVersion {
  readonly kind: 'present';
  readonly value: string;
  readonly version: number;

  // an earlier renewal was sent and nixie never learned what became of it
  readonly isUnsure: boolean;

  // the provider accepts this version no more, so nothing sends it
  readonly isEnded: boolean;
}

// What nixie knows of a version that it sent to be renewed.
export interface GrantMark {
  // the provider may have replaced it with one nixie never saw
  readonly isUnsure: boolean;
  readonly isEnded: boolean;
}

// One stored secret that nixie renews. A write applies only to the version that was read.
export interface SecretSlot {
  readonly read: () => Promise<SlotVersion | { readonly kind: 'missing' }>;
  readonly write: (value: string, base: number) => Promise<'saved' | 'stale' | 'missing'>;

  // Answers false when the version is no longer the stored one.
  readonly mark: (base: number, mark: GrantMark) => Promise<boolean>;
}

// One request to a sign-in's provider, which the rules judge as work of the feature that holds it.
export interface GrantAsked {
  readonly work: GrantWork;
  readonly origin: string;

  // A request that got past its own pass waits for it, so a held restored store lets it out too.
  readonly runsWhileHeld: boolean;
  readonly signal: AbortSignal;
}

export type GrantWork = 'secrets.renew' | 'secrets.revoke' | 'secrets.sign-in';

type LastRead =
  | { readonly kind: 'present'; readonly value: string; readonly isUnsure: boolean }
  | { readonly kind: 'missing' };

// A withdrawn secret for its last use.
export interface LastSource {
  readonly read: (signal: AbortSignal) => Promise<LastRead>;
}

// Why a sign-in's renewals bring no token, since the first that failed in a row.
export interface SignInTrouble {
  readonly sinceMs: number;

  // denied: nixie may not contact the provider. refused: the provider said no, and not that the
  // sign-in ended. busy: it asked to be tried later, or broke. no-answer: nothing came back.
  readonly reason: 'denied' | 'refused' | 'busy' | 'no-answer';
}

// An OAuth grant: the stored secret is the refresh token, and requests carry a short-lived one.
export interface OAuthGrant extends GrantSite {
  readonly slot: SecretSlot;

  // Whether another kept sign-in uses the same grant, which telling the provider would end too.
  readonly readIsShared: () => Promise<boolean>;

  // Records that renewals keep failing. It changes nothing for one that is known to.
  readonly noteFailing: (reason: SignInTrouble['reason']) => Promise<void>;
}

// A client's secret and the sites that may read it, from one read, so the value never goes by sites
// that it no longer has.
export type ClientRead =
  | {
      readonly kind: 'present';
      readonly value: string;

      // left out when each of the provider's sites may read it
      readonly origins?: readonly string[];
    }
  | { readonly kind: 'missing' };

export interface ClientSource {
  readonly read: (signal: AbortSignal) => Promise<ClientRead>;
}

// A provider's token site, as a request to it needs.
export interface GrantSite {
  readonly openNetwork: (asked: GrantAsked) => Promise<AskedNetwork>;
  readonly tokenURL: string;

  // Where the user signs in, which the token is never sent to.
  readonly authorizeURL?: string;

  // Left out, the provider has no way to be told, so ending the secret only erases it.
  readonly revokeURL?: string;

  // the provider's sites, as they were when the user signed in
  readonly origins: readonly string[];
  readonly clientID: string;

  // Left out for a public client, such as an app that signs in with a device code.
  readonly clientSecret?: ClientSource;

  // The server that the token is for, which goes with each request.
  readonly resource?: string;

  // How the provider reads the request. form, as OAuth asks, when left out.
  readonly format?: 'form' | 'json';
}

export interface SecretUse {
  readonly ref: SecretRef;
  readonly source: SecretSource;
  readonly binding: Binding;
  readonly grant?: OAuthGrant;
}

// A secret whose binding is read once its use is known, so a change in between cuts the use off.
export interface HeldUse {
  readonly ref: SecretRef;
  readonly readUse: () => Promise<SecretUse>;
}

interface FillField {
  readonly control: string;
  readonly use: SecretUse;
}

export interface HeldFill extends Omit<PageFill, 'fields'> {
  readonly fields: readonly { readonly control: string; readonly held: HeldUse }[];
}

// A feature names the tab. Which site it shows is the browser's word, never the feature's.
export interface PageFill {
  readonly tab: string;
  readonly fields: readonly FillField[];
  readonly submit: string;
  readonly signal: AbortSignal;
}
