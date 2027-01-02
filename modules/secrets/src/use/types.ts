import type {
  CheckedAttempt,
  NetworkSocket,
  NetworkSocketRequest,
  WorkNetwork,
} from '@heynixie/kernel';
import type { SecretRef } from '../stored/types.ts';
import type { ExpiryPart, HttpSend, SecretSource, Sites } from '../types.ts';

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

  // Why it must refuse a click, a scroll, any other act or a download in the tab, or on the whole
  // screen for null, or null when it may. Reading the page and filling it stay allowed.
  readonly findTabRefusal: (tab: string | null) => string | null;

  // The same for a picture, which can show what no scrub of a text finds.
  readonly findPictureRefusal: (tab: string | null) => string | null;
}

// Where the browser found one control: the address of the page or the frame that holds it.
export interface FoundControl {
  readonly control: string;
  readonly origin: string;

  // 0 in the top page, 1 in a frame that sits directly in it, and more for a deeper one
  readonly depth: number;
}

// The page that a tab shows now, in the browser's own words.
export interface FoundPage {
  // the address of the top page
  readonly origin: string;
  readonly submitPostsTo?: string | null;

  // each control of the fill's fields that the browser found
  readonly controls: readonly FoundControl[];

  // ends when the tab leaves the page or closes
  readonly left: Promise<void>;

  // ends when the browser finds that no field of the page, in any frame, still holds such a value
  readonly secretGone: Promise<void>;
}

interface PlainValue {
  readonly control: string;
  readonly value: string;
}

interface ExpectedText {
  readonly control: string;
  readonly text: string;
}

// site: the tab or the control's frame is not where the secret may go. control: it isn't there.
// expect: it shows another text. submit: it can't be pressed. changed: the page, a frame or a control
// is no longer the one that the browser found.
interface FillStop {
  readonly kind: 'site' | 'control' | 'expect' | 'submit' | 'changed';
  readonly control?: string;
}

interface FilledPage {
  readonly text: string;
}

export type FillReport =
  | { readonly kind: 'filled'; readonly hasFilled: true; readonly page: FilledPage }
  | {
      readonly kind: 'stopped';

      // true from the first key typed, so what follows may have happened
      readonly hasFilled: boolean;
      readonly at: FillStop;
      readonly page: FilledPage | null;
    };

export type FillOpening =
  | { readonly kind: 'opened'; readonly values: readonly PlainValue[] }

  // Nothing was opened. The browser types nothing and reports this stop.
  | { readonly kind: 'stopped'; readonly at: FillStop };

// What the feature that drives the browser gets. It finds the controls and reads each expected text,
// then calls open once for the secrets' values. As it types and before it submits, it stops when the
// page, a frame or a control is no longer the one it found, or an expected text has changed.
export interface OpenedFill {
  readonly tab: string;
  readonly values: readonly PlainValue[];

  // the controls that take a secret
  readonly fields: readonly string[];
  readonly cardFields?: readonly {
    readonly control: string;
    readonly part: 'number' | 'expiry' | 'expiryMonth' | 'expiryYear' | 'securityCode';
  }[];
  readonly expect: readonly ExpectedText[];
  readonly submit: string;
  readonly signal: AbortSignal;
  readonly open: (page: FoundPage) => Promise<FillOpening>;
}

export type FillPage = (fill: OpenedFill) => Promise<FillReport>;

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

// Why a sign-in's renewals bring no token.
export interface SignInTrouble {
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
  readonly openNetwork: (asked: GrantAsked) => Promise<WorkNetwork>;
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
  readonly sites: Sites;
  readonly grant?: OAuthGrant;
}

// A secret whose sites are read once its use is known, so a change in between cuts the use off.
export interface HeldUse {
  readonly isUpload?: true;
  readonly removalURL?: string;
  readonly grantID?: string;
  readonly ref: SecretRef;

  // the one part of the value that a fill types, as its feature named it
  readonly part?: string | undefined;
  readonly expiryPart?: ExpiryPart | undefined;
  readonly readUse: () => Promise<SecretUse>;
}

// A fill as a feature asked for it, with its secrets still closed.
export interface HeldFill extends Pick<
  OpenedFill,
  'cardFields' | 'expect' | 'submit' | 'tab' | 'values'
> {
  readonly submitOrigin?: string | null;

  // the send attempt that asks, as the kernel made it
  readonly attempt: Pick<CheckedAttempt, 'actionID' | 'destinations' | 'signal'>;
  readonly fields: readonly { readonly control: string; readonly held: HeldUse }[];
}
